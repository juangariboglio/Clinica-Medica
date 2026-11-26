package med.voll.api.infra.email;

import med.voll.api.consulta.Consulta;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.List;

// ENCOLADO DE LOS AVISOS AL AGENDAR Y CANCELAR (spec 003, RF-1 a RF-6, RF-14
// y RF-16). Solo escribe filas en la cola: no habla con el servidor de correo,
// así la recepción responde al instante (RNF).
@Service
public class NotificacionConsultaService {

    private static final Logger log = LoggerFactory.getLogger(NotificacionConsultaService.class);

    private final EnvioEmailRepository repository;
    private final EmailProperties properties;
    private final Clock clock;

    @Autowired
    public NotificacionConsultaService(EnvioEmailRepository repository, EmailProperties properties) {
        this(repository, properties, Clock.systemDefaultZone());
    }

    // Constructor con reloj para los tests: nunca se lee la hora real.
    public NotificacionConsultaService(EnvioEmailRepository repository, EmailProperties properties,
                                       Clock clock) {
        this.repository = repository;
        this.properties = properties;
        this.clock = clock;
    }

    // Al agendar: dos avisos de confirmación y, si aún se puede, dos recordatorios.
    // Nunca lanza: la cita ya está guardada y un fallo de la cola no debe deshacerla.
    public void notificarAgendamiento(Consulta consulta) {
        try {
            LocalDateTime ahora = LocalDateTime.now(clock);
            LocalTime horaRecordatorio = properties.getHoraRecordatorio();
            boolean tocaRecordatorio = ReglasDeEnvio.tocaRecordatorio(
                    consulta.getFecha().toLocalDate(), horaRecordatorio, ahora);
            LocalDateTime cuandoRecordatorio = ReglasDeEnvio.horaRecordatorio(
                    consulta.getFecha().toLocalDate(), horaRecordatorio);

            for (Destinatario destinatario : Destinatario.values()) {
                encolar(consulta, TipoEnvio.AGENDAMIENTO, destinatario, ahora, ahora);
                if (tocaRecordatorio) {
                    encolar(consulta, TipoEnvio.RECORDATORIO, destinatario, cuandoRecordatorio, ahora);
                }
            }
        } catch (RuntimeException e) {
            log.error("No se pudieron encolar los avisos de la consulta {}: {}",
                    consulta.getId(), e.getMessage());
        }
    }

    // Al cancelar: se descartan los avisos aún pendientes de esa cita y se
    // encolan dos cancelaciones. Si la cita ya había pasado no se envía nada:
    // la cancelación solo queda registrada en la consulta (RF-5).
    public void notificarCancelacion(Consulta consulta) {
        try {
            LocalDateTime ahora = LocalDateTime.now(clock);

            List<EnvioEmail> pendientes = repository.buscarPorConsultaYTiposEnEstado(
                    consulta.getId(),
                    List.of(TipoEnvio.AGENDAMIENTO, TipoEnvio.RECORDATORIO),
                    EstadoEnvio.PENDIENTE);
            if (!pendientes.isEmpty()) {
                pendientes.forEach(envio -> envio.marcarDescartado("la consulta se canceló", ahora));
                repository.saveAll(pendientes);
            }

            if (!consulta.getFecha().isAfter(ahora)) {
                return;
            }
            // Doble clic o petición repetida: la cancelación ya tiene sus avisos.
            if (repository.existsByConsultaIdAndTipo(consulta.getId(), TipoEnvio.CANCELACION)) {
                return;
            }
            for (Destinatario destinatario : Destinatario.values()) {
                encolar(consulta, TipoEnvio.CANCELACION, destinatario, ahora, ahora);
            }
        } catch (RuntimeException e) {
            log.error("No se pudieron encolar los avisos de cancelación de la consulta {}: {}",
                    consulta.getId(), e.getMessage());
        }
    }

    private void encolar(Consulta consulta, TipoEnvio tipo, Destinatario destinatario,
                         LocalDateTime enviarDesde, LocalDateTime creadoEn) {
        String direccion = destinatario == Destinatario.PACIENTE
                ? consulta.getPaciente().getEmail()
                : consulta.getMedico().getEmail();
        repository.save(new EnvioEmail(consulta, tipo, destinatario,
                direccion == null ? "" : direccion.trim(), enviarDesde, creadoEn));
    }
}
