package med.voll.api.infra.email;

import med.voll.api.consulta.Consulta;
import med.voll.api.medico.Medico;
import med.voll.api.paciente.Paciente;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.List;

// PROCESADOR DE LA COLA DE AVISOS (spec 003, RF-6 a RF-8, RF-10, RF-12,
// RF-13, RF-16 a RF-18 y RNF).
// Revisa la cola cada 60 s y al arrancar: la primera pasada recupera lo que
// quedó pendiente con la app cerrada o el equipo suspendido (RF-12).
@Component
public class EmailQueueProcessor {

    private static final Logger log = LoggerFactory.getLogger(EmailQueueProcessor.class);

    private final EmailOutbox outbox;
    private final EmailGateway gateway;
    private final EmailProperties properties;
    private final EmailLog emailLog;
    private final Clock clock;

    @Autowired
    public EmailQueueProcessor(EmailOutbox outbox, EmailGateway gateway, EmailProperties properties,
                               EmailLog emailLog) {
        this(outbox, gateway, properties, emailLog, Clock.systemDefaultZone());
    }

    // Constructor con reloj para los tests: nunca se lee la hora real.
    public EmailQueueProcessor(EmailOutbox outbox, EmailGateway gateway, EmailProperties properties,
                               EmailLog emailLog, Clock clock) {
        this.outbox = outbox;
        this.gateway = gateway;
        this.properties = properties;
        this.emailLog = emailLog;
        this.clock = clock;
    }

    @Scheduled(fixedDelay = 60_000, initialDelay = 0)
    public void procesarCola() {
        LocalDateTime ahora = LocalDateTime.now(clock);

        List<EnvioEmail> pendientes;
        try {
            pendientes = outbox.vencidos(ahora);
        } catch (RuntimeException e) {
            // Sin base de datos el ciclo falla y se reintenta en el siguiente.
            log.error("No se pudo leer la cola de avisos: {}", e.getMessage());
            return;
        }

        int procesados = 0;
        for (EnvioEmail envio : pendientes) {
            if (!ReglasDeEnvio.puedeEnviarCiclo(procesados)) {
                break;
            }
            procesados++;
            try {
                procesar(envio, ahora);
            } catch (RuntimeException e) {
                // Un fallo inesperado en una fila no detiene al resto.
                log.error("Fallo al procesar el aviso {}: {}", envio.getId(), e.getMessage());
            }
        }

        try {
            outbox.purgarTerminados(ahora);
        } catch (RuntimeException e) {
            log.warn("No se pudieron purgar los avisos terminados: {}", e.getMessage());
        }
    }

    private void procesar(EnvioEmail envio, LocalDateTime ahora) {
        if (!vigente(envio, ahora)) {
            envio.marcarDescartado("el aviso ya no está vigente", ahora);
            guardarYRegistrar(envio, EstadoEnvio.DESCARTADO.name(), envio.getMotivo());
            return;
        }

        // RF-16: dirección inválida sin llamar al servidor de correo.
        if (!ReglasDeEnvio.direccionValida(envio.getDireccion())) {
            envio.marcarFallido("la dirección del destinatario no es válida", ahora);
            guardarYRegistrar(envio, EstadoEnvio.FALLIDO.name(), envio.getMotivo());
            return;
        }

        EmailMessage mensaje;
        try {
            mensaje = EmailTemplates.construir(datosDe(envio));
        } catch (RuntimeException e) {
            // Un error local de composición no se arregla reintentando (RF-13).
            envio.marcarFallido("no se pudo componer el email", ahora);
            guardarYRegistrar(envio, EstadoEnvio.FALLIDO.name(), envio.getMotivo());
            return;
        }

        ResultadoEnvio resultado;
        try {
            resultado = gateway.enviar(mensaje);
        } catch (RuntimeException e) {
            // Un fallo inesperado del servidor se trata como temporal.
            resultado = ResultadoEnvio.ERROR_TEMPORAL;
        }
        if (resultado == null) {
            resultado = ResultadoEnvio.ERROR_TEMPORAL;
        }

        switch (resultado) {
            case ENTREGADO -> {
                envio.marcarEntregado(ahora);
                guardarYRegistrar(envio, EstadoEnvio.ENTREGADO.name(), null);
            }
            case RECHAZO_DEFINITIVO -> {
                envio.marcarFallido("el servidor rechazó el destinatario", ahora);
                guardarYRegistrar(envio, EstadoEnvio.FALLIDO.name(), envio.getMotivo());
            }
            case ERROR_TEMPORAL -> {
                String motivo = motivoTemporal();
                envio.registrarErrorTemporal(motivo,
                        ReglasDeEnvio.proximoIntento(envio.getIntentos() + 1, ahora), ahora);
                guardarYRegistrar(envio, ResultadoEnvio.ERROR_TEMPORAL.name(), envio.getMotivo());
            }
        }
    }

    // Guarda primero y registra después: si el log falla, el estado ya está a salvo.
    private void guardarYRegistrar(EnvioEmail envio, String resultado, String motivo) {
        outbox.guardar(envio);
        try {
            emailLog.registrar(envio, resultado, motivo);
        } catch (RuntimeException e) {
            log.warn("No se pudo registrar el aviso {} en el log: {}", envio.getId(), e.getMessage());
        }
    }

    private boolean vigente(EnvioEmail envio, LocalDateTime ahora) {
        Consulta consulta = envio.getConsulta();
        boolean cancelada = consulta.getMotivoCancelamiento() != null;
        // Las filas de cancelación nacen al cancelar la consulta, así que su
        // fecha de creación es la fecha de cancelación que exige RF-18.
        LocalDateTime fechaCancelacion = envio.getTipo() == TipoEnvio.CANCELACION
                ? envio.getCreadoEn()
                : null;
        return ReglasDeEnvio.envioVigente(envio.getTipo(), consulta.getFecha(), cancelada,
                fechaCancelacion, ahora);
    }

    // El cuerpo se genera aquí y no se guarda en la cola (RNF de privacidad).
    private DatosAviso datosDe(EnvioEmail envio) {
        Consulta consulta = envio.getConsulta();
        Medico medico = consulta.getMedico();
        Paciente paciente = consulta.getPaciente();

        DatosAviso.Contacto contactoMedico = new DatosAviso.Contacto(
                medico.getNombre(),
                medico.getEspecialidad() == null ? null : medico.getEspecialidad().name(),
                medico.getTelefono(),
                medico.getEmail());
        DatosAviso.Contacto contactoPaciente = new DatosAviso.Contacto(
                paciente.getNombre(), null, paciente.getTelefono(), paciente.getEmail());
        DatosAviso.Clinica clinica = new DatosAviso.Clinica(
                properties.getClinica().getNombre(), properties.getClinica().getDireccion());

        return new DatosAviso(envio.getTipo(), envio.getDestinatario(), envio.getDireccion(),
                consulta.getFecha(), contactoMedico, contactoPaciente, clinica);
    }

    private String motivoTemporal() {
        String pendiente = properties.motivoNoConfigurado();
        if (pendiente != null) {
            return "correo sin configurar: " + pendiente;
        }
        return "error temporal del servidor de correo; se reintentará";
    }
}
