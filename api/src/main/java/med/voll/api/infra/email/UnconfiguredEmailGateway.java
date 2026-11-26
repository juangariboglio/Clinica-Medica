package med.voll.api.infra.email;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.util.concurrent.atomic.AtomicBoolean;

// MODO SIN CORREO (spec 003, RF-9): app.email.enabled no está activo (desarrollo,
// tests o instalación sin servidor todavía). No envía nada, avisa una sola vez y
// responde ERROR_TEMPORAL para que los avisos sigan pendientes en la cola.
@Component
@ConditionalOnProperty(name = "app.email.enabled", havingValue = "false", matchIfMissing = true)
public class UnconfiguredEmailGateway implements EmailGateway {

    private static final Logger log = LoggerFactory.getLogger(UnconfiguredEmailGateway.class);

    private final EmailProperties properties;
    private final AtomicBoolean avisado = new AtomicBoolean(false);

    public UnconfiguredEmailGateway(EmailProperties properties) {
        this.properties = properties;
    }

    @Override
    public ResultadoEnvio enviar(EmailMessage mensaje) {
        if (avisado.compareAndSet(false, true)) {
            String motivo = properties.isEnabled()
                    ? properties.motivoNoConfigurado()
                    : "el envío de correo está deshabilitado";
            log.warn("Correo sin configurar ({}). Los avisos quedan pendientes en la cola.", motivo);
        }
        return ResultadoEnvio.ERROR_TEMPORAL;
    }
}
