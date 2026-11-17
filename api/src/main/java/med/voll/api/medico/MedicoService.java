package med.voll.api.medico;

import med.voll.api.dto.DTODireccion;
import med.voll.api.infra.auditoria.AuditoriaService;
import med.voll.api.infra.cache.CacheGateway;
import med.voll.api.infra.cache.ClavesCache;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;

// LOGICA DE NEGOCIO DEL CATALOGO DE MEDICOS (A1): el controller pasa a delegar
// aqui y deja de usar el repositorio directamente (constitucion punto 3).
//
// CACHE (RF-1, RF-2): las lecturas se sirven desde la cache si hay copia
// vigente (via CacheGateway, que ya gestiona el modo degradado); si no hay
// copia, se lee la BD y se guarda la copia con TTL de seguridad. Cada escritura
// (alta/edicion/baja) invalida el prefijo "medicos" ANTES de responder.
// Por decision del plan (§5.1) NO se usan anotaciones @Cacheable: un solo
// punto de degradacion y de invalidacion, auditable.
@Service
public class MedicoService {

    private static final String PREFIJO_MEDICOS = "medicos";

    private final MedicoRepository medicoRepository;
    private final CacheGateway cache;
    private final AuditoriaService auditoria;
    // Jackson 3 (Spring Boot 4): el bean autoconfigurado es JsonMapper.
    private final JsonMapper json;

    @Value("${app.cache.ttl-segundos:600}")
    private long ttlSegundos = 600;

    public MedicoService(MedicoRepository medicoRepository, CacheGateway cache,
                         AuditoriaService auditoria, JsonMapper json) {
        this.medicoRepository = medicoRepository;
        this.cache = cache;
        this.auditoria = auditoria;
        this.json = json;
    }

    // ---- Lecturas (RF-1) ----

    public Page<DTOListadoMedico> listar(Pageable paginacion) {
        // La clave del contrato es fija ("medicos:listado"), asi que SOLO se
        // cachea la paginacion por defecto de la app (pagina 0 sin orden); el
        // frontend portable siempre pide esa. Otra paginacion: lectura directa.
        if (!esPaginacionPorDefecto(paginacion)) {
            return medicoRepository.findByActivoTrue(paginacion).map(DTOListadoMedico::new);
        }

        var enCache = cache.obtener(ClavesCache.listadoMedicos());
        if (enCache != null) {
            try {
                var copia = json.readValue(enCache, ListadoMedicosCopia.class);
                return new PageImpl<>(copia.contenido(), paginacion, copia.total());
            } catch (JacksonException e) {
                // copia corrupta: se descarta y se relee de la BD
            }
        }

        var pagina = medicoRepository.findByActivoTrue(paginacion).map(DTOListadoMedico::new);
        guardarCopiaListado(pagina);
        return pagina;
    }

    public DTORespuestaMedico detalle(Long id) {
        var clave = ClavesCache.detalleMedico(id);
        var enCache = cache.obtener(clave);
        if (enCache != null) {
            try {
                return json.readValue(enCache, DTORespuestaMedico.class);
            } catch (JacksonException e) {
                // copia corrupta: se descarta y se relee de la BD
            }
        }
        var medico = medicoRepository.getReferenceById(id);
        var dto = new DTORespuestaMedico(medico.getId(), medico.getNombre(),
                medico.getEspecialidad().toString(), medico.getEmail(), medico.getTelefono(),
                medico.getDni(), new DTODireccion(medico.getDireccion().getCalle(),
                medico.getDireccion().getDistrito(), medico.getDireccion().getCiudad(),
                medico.getDireccion().getNumero(), medico.getDireccion().getComplemento()));
        var copia = escribirJson(dto);
        if (copia != null) {
            cache.guardar(clave, copia, ttlSegundos);
        }
        return dto;
    }

    // ---- Escrituras (RF-2: invalidar ANTES de responder) ----

    public Medico registrar(DTORegistroMedico datos) {
        var medico = medicoRepository.save(new Medico(datos));
        auditoria.registrar("CREAR", "MEDICO", medico.getId(), medico.getNombre());
        invalidarCatalogoYDisponibilidad();
        return medico;
    }

    public Medico actualizar(DTOActualizarMedico datos) {
        var medico = medicoRepository.getReferenceById(datos.id());
        medico.actualizarDatos(datos);
        auditoria.registrar("ACTUALIZAR", "MEDICO", medico.getId(), medico.getNombre());
        invalidarCatalogoYDisponibilidad();
        return medico;
    }

    public Medico eliminar(Long id) {
        var medico = medicoRepository.getReferenceById(id);
        medico.desactivarMedico();
        auditoria.registrar("ELIMINAR", "MEDICO", id, medico.getNombre());
        invalidarCatalogoYDisponibilidad();
        return medico;
    }

    // Un cambio de medico (sobre todo la baja) afecta tambien a la
    // disponibilidad cacheada: si no, un medico inactivo podria seguir
    // apareciendo como elegible para una fecha futura
    private void invalidarCatalogoYDisponibilidad() {
        cache.invalidarPrefijo(PREFIJO_MEDICOS);
        cache.invalidarPrefijo("disponibilidad");
    }

    // ---- Internos ----

    private boolean esPaginacionPorDefecto(Pageable paginacion) {
        return paginacion.getPageNumber() == 0 && !paginacion.getSort().isSorted();
    }

    private void guardarCopiaListado(Page<DTOListadoMedico> pagina) {
        var copia = new ListadoMedicosCopia(pagina.getContent().stream().toList(), pagina.getTotalElements());
        var jsonCopia = escribirJson(copia);
        if (jsonCopia != null) {
            cache.guardar(ClavesCache.listadoMedicos(), jsonCopia, ttlSegundos);
        }
    }

    private String escribirJson(Object valor) {
        try {
            return json.writeValueAsString(valor);
        } catch (JacksonException e) {
            // sin serializacion no hay copia: la proxima lectura rellena la cache
            return null;
        }
    }

    // Copia serializada del listado: contenido + total para reconstruir la Page
    record ListadoMedicosCopia(List<DTOListadoMedico> contenido, long total) {
    }
}
