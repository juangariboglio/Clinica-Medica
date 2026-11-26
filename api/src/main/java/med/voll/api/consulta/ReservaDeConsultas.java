package med.voll.api.consulta;

import med.voll.api.consulta.validaciones.ValidadorDeConsultas;
import med.voll.api.infra.cache.CacheGateway;
import med.voll.api.infra.cache.ClavesCache;
import med.voll.api.infra.email.NotificacionConsultaService;
import med.voll.api.infra.errores.ValidacionException;
import med.voll.api.medico.Medico;
import med.voll.api.medico.MedicoRepository;
import med.voll.api.paciente.PacienteRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

import java.util.List;

// REGLAS DE NEGOCIO DE LAS CONSULTAS.
// DESDE LA SPEC 002 (T3, decision B1) TAMBIEN GESTIONA LA CACHE DE
// DISPONIBILIDAD (RF-1/RF-2): la lectura "elegir medico libre para una fecha"
// se sirve desde la cache con la clave disponibilidad:<ESPECIALIDAD>:<fecha
// local AAAA-MM-DD>; al crear o cancelar una consulta se invalida el prefijo
// "disponibilidad" antes de responder.
@Service
public class ReservaDeConsultas {
    private static final String PREFIJO_DISPONIBILIDAD = "disponibilidad";

    private final MedicoRepository medicoRepository;
    private final PacienteRepository pacienteRepository;
    private final ConsultaRepository consultaRepository;
    //LISTA CON TODAS LAS VALIDACIONES YA GUARDADAS AUTOMATICAMENTE
    private final List<ValidadorDeConsultas> validadores;
    private final CacheGateway cache;
    private final NotificacionConsultaService notificacion;

    @Value("${app.cache.ttl-segundos:600}")
    private long ttlSegundos = 600;

    // Inyeccion por constructor para que el service sea testeable sin Spring
    public ReservaDeConsultas(MedicoRepository medicoRepository, PacienteRepository pacienteRepository,
                              ConsultaRepository consultaRepository, List<ValidadorDeConsultas> validadores,
                              CacheGateway cache, NotificacionConsultaService notificacion) {
        this.medicoRepository = medicoRepository;
        this.pacienteRepository = pacienteRepository;
        this.consultaRepository = consultaRepository;
        this.validadores = validadores;
        this.cache = cache;
        this.notificacion = notificacion;
    }

    //ACA SE EJECUTAN LAS REGLAS DE NEGOCIO
    public DTODetalleConsulta reservar(DTOConsultaReserva datos){
        //EL ERROR ValidacionException SE CREO
        if(!pacienteRepository.existsById(datos.idPaciente())){
            throw new ValidacionException("No existe paciente con el id informado");
        }
        //datos.idMedico()!=null VERIFICA SI EL ID QUE SE ENVIO NO ES NULO
        if(datos.idMedico()!=null && !medicoRepository.existsById(datos.idMedico())){
            throw new ValidacionException("No existe medico con el id informado");
        }
        //VALIDACIONES (con esto ejecutamos cada una de las validaciones de las reglas de negocio)
        validadores.forEach(v-> v.validar(datos));
        //EL METODO DE ABAJO SE CREA
        var medico=elegirMedico(datos);//BUSCAMOS EL ID DEL MEDICO DE ESTA FORMA
        //datos.idMedico()!=null VERIFICA SI EL ID QUE SE ENVIO NO ES NULO
        if(medico==null){
            throw new ValidacionException("No existe un medico disponible ese horario");
        }
        var paciente=pacienteRepository.findById(datos.idPaciente()).get();//BUSCAMOS EL ID DEL PACIENTE DE ESTA FORMA
        var consulta=new Consulta(null,medico,paciente,datos.fecha(),null);
        consultaRepository.save(consulta);
        // Solo escribe filas en la cola, dentro de la misma transacción: el envío
        // real ocurre después y no bloquea la respuesta (RF-6, RNF).
        notificacion.notificarAgendamiento(consulta);
        //la agenda cambio: ninguna copia de disponibilidad sigue vigente (RF-2)
        cache.invalidarPrefijo(PREFIJO_DISPONIBILIDAD);
        return new DTODetalleConsulta(consulta);
    }

    // package-private para poder testear el camino de la cache sin reservar
    Medico elegirMedico(DTOConsultaReserva datos) {
        if(datos.idMedico()!=null){
            return medicoRepository.getReferenceById(datos.idMedico());
        }
        if(datos.especialidad()==null)
        {
            throw new ValidacionException("Es necesario elegir una especialidad cuando no se elige un medico");
        }
        // DISPONIBILIDAD CON CACHE (RF-1): la fecha local AAAA-MM-DD sale del
        // LocalDateTime elegido por el usuario (sin pasar por UTC)
        var clave = ClavesCache.disponibilidad(datos.especialidad().name(),
                datos.fecha().toLocalDate().toString());
        var idEnCache = cache.obtener(clave);
        if (idEnCache != null) {
            try {
                return medicoRepository.getReferenceById(Long.valueOf(idEnCache));
            } catch (NumberFormatException e) {
                // copia corrupta: se descarta y se corre la query
            }
        }
        var elegido = medicoRepository.elegirMedicoAleatorioDisponibleEnLaFecha(
                        datos.especialidad(), datos.fecha(), PageRequest.of(0, 1))
                .getContent().stream().findFirst().orElse(null);
        if (elegido != null) {
            cache.guardar(clave, String.valueOf(elegido.getId()), ttlSegundos);
        }
        return elegido;
    }

    public void cancelar(DTOCancelamientoConsulta datos) {
        if (!consultaRepository.existsById(datos.idConsulta())) {
            throw new ValidacionException("Id de la consulta informado no existe!");
        }
        validadores.forEach(v-> v.validar(datos));
        var consulta = consultaRepository.getReferenceById(datos.idConsulta());
        consulta.cancelar(datos.motivo());
        // Descarta avisos pendientes y encola la cancelación (RF-14).
        notificacion.notificarCancelacion(consulta);
        //el horario queda libre: ninguna copia de disponibilidad sigue vigente (RF-2)
        cache.invalidarPrefijo(PREFIJO_DISPONIBILIDAD);
    }
}
