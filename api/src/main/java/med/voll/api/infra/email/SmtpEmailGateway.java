package med.voll.api.infra.email;

import jakarta.mail.AuthenticationFailedException;
import jakarta.mail.MessagingException;
import jakarta.mail.SendFailedException;
import jakarta.mail.internet.AddressException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.mail.MailAuthenticationException;
import org.springframework.mail.MailParseException;
import org.springframework.mail.MailPreparationException;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;

import java.io.UnsupportedEncodingException;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.net.SocketException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Properties;
import java.util.concurrent.atomic.AtomicBoolean;

// PASARELA SMTP REAL (spec 003, RF-1, RF-9, RF-13 y RF-15).
// TLS obligatorio: STARTTLS exigido o SSL directo, nunca texto plano. Traduce
// las excepciones de Jakarta Mail a los tres resultados que entiende la cola.
@Component
@ConditionalOnProperty(name = "app.email.enabled", havingValue = "true")
public class SmtpEmailGateway implements EmailGateway {

    private static final Logger log = LoggerFactory.getLogger(SmtpEmailGateway.class);
    private static final int TIEMPO_ESPERA_MS = 10_000;

    private final EmailProperties properties;
    private final JavaMailSender mailSender;
    private final AtomicBoolean avisadoSinConfigurar = new AtomicBoolean(false);

    @Autowired
    public SmtpEmailGateway(EmailProperties properties) {
        this(properties, crearJavaMailSender(properties));
    }

    // Constructor para los tests: permite inyectar un JavaMailSender simulado.
    SmtpEmailGateway(EmailProperties properties, JavaMailSender mailSender) {
        this.properties = properties;
        this.mailSender = mailSender;
    }

    @Override
    public ResultadoEnvio enviar(EmailMessage mensaje) {
        String motivo = properties.motivoNoConfigurado();
        if (motivo != null) {
            if (avisadoSinConfigurar.compareAndSet(false, true)) {
                log.warn("Correo no configurado ({}). Los avisos quedan pendientes.", motivo);
            }
            return ResultadoEnvio.ERROR_TEMPORAL;
        }

        try {
            MimeMessageHelper helper = new MimeMessageHelper(
                    mailSender.createMimeMessage(), true, StandardCharsets.UTF_8.name());
            helper.setFrom(properties.getRemitente().getDireccion(), properties.getRemitente().getNombre());
            helper.setTo(mensaje.destinatario());
            helper.setSubject(mensaje.asunto());
            helper.setText(mensaje.texto(), mensaje.html());
            helper.getMimeMessage().saveChanges();
            mailSender.send(helper.getMimeMessage());
            return ResultadoEnvio.ENTREGADO;
        } catch (MessagingException | UnsupportedEncodingException | org.springframework.mail.MailException error) {
            ResultadoEnvio resultado = clasificar(error);
            log.warn("Aviso a {} no enviado ({}): {}", mensaje.destinatario(), resultado, error.toString());
            return resultado;
        }
    }

    // El mensaje solo se considera entregado si el servidor lo aceptó; un fallo
    // local de composición es definitivo y el resto se reintenta más tarde.
    static ResultadoEnvio clasificar(Throwable error) {
        ResultadoEnvio clasificacion = clasificarCadena(error);
        if (clasificacion != null) {
            return clasificacion;
        }
        // Spring agrupa los fallos por mensaje en MailSendException sin dejarlos
        // como causa: el 5xx real está en el mapa de mensajes fallidos.
        if (error instanceof MailSendException mailSend) {
            for (Exception fallo : mailSend.getMessageExceptions()) {
                clasificacion = clasificarCadena(fallo);
                if (clasificacion != null) {
                    return clasificacion;
                }
            }
        }
        return ResultadoEnvio.ERROR_TEMPORAL;
    }

    private static ResultadoEnvio clasificarCadena(Throwable error) {
        for (Throwable actual = error; actual != null; actual = actual.getCause()) {
            if (actual instanceof MailAuthenticationException
                    || actual instanceof AuthenticationFailedException
                    || actual instanceof SocketException) {
                return ResultadoEnvio.ERROR_TEMPORAL;
            }
            if (actual instanceof MailParseException
                    || actual instanceof MailPreparationException
                    || actual instanceof AddressException) {
                return ResultadoEnvio.RECHAZO_DEFINITIVO;
            }
            // 5xx ligado a la dirección del destinatario (RCPT TO) = definitivo;
            // 4xx y los 5xx globales (MAIL FROM, DATA, relay, cuota, tamaño) se
            // reintentan. Un SendFailedException sin código son direcciones inválidas.
            if (actual instanceof SendFailedException) {
                int codigo = codigoSmtp(actual);
                if (codigo == 0) {
                    return ResultadoEnvio.RECHAZO_DEFINITIVO;
                }
                if (!codigoPermanente(codigo)) {
                    return ResultadoEnvio.ERROR_TEMPORAL;
                }
                String comando = comandoSmtp(actual);
                if (comando == null) {
                    // Sin saber si el rechazo es del destinatario, no se pierde el aviso.
                    return ResultadoEnvio.ERROR_TEMPORAL;
                }
                return comando.trim().toUpperCase(Locale.ROOT).startsWith("RCPT")
                        ? ResultadoEnvio.RECHAZO_DEFINITIVO
                        : ResultadoEnvio.ERROR_TEMPORAL;
            }
        }
        return null;
    }

    // El código SMTP vive en clases del proveedor (Angus Mail), que Maven trae
    // solo en runtime. Se lee por reflexión para no añadir otra dependencia ni
    // acoplarse a un proveedor concreto; si no existe el método, no hay código.
    private static int codigoSmtp(Throwable error) {
        try {
            Method metodo = error.getClass().getMethod("getReturnCode");
            Object codigo = metodo.invoke(error);
            return codigo instanceof Integer valor ? valor : 0;
        } catch (NoSuchMethodException | IllegalAccessException | InvocationTargetException e) {
            return 0;
        }
    }

    // El comando SMTP (RCPT TO, MAIL FROM, DATA...) también vive en el
    // proveedor; sin él no se puede saber si el rechazo es del destinatario.
    private static String comandoSmtp(Throwable error) {
        try {
            Method metodo = error.getClass().getMethod("getCommand");
            Object comando = metodo.invoke(error);
            return comando instanceof String valor ? valor : null;
        } catch (NoSuchMethodException | IllegalAccessException | InvocationTargetException e) {
            return null;
        }
    }

    // Solo 5xx es un rechazo permanente del servidor. 4xx, límites y fallos de
    // relay se reintentan (decisión 9 del plan).
    private static boolean codigoPermanente(int codigo) {
        return codigo >= 500 && codigo < 600;
    }

    // El servidor de correo se construye desde app.email para que el shell tenga
    // una sola fuente de configuración. Los tests comprueban estas propiedades.
    static JavaMailSender crearJavaMailSender(EmailProperties properties) {
        JavaMailSenderImpl sender = new JavaMailSenderImpl();
        sender.setHost(properties.getHost());
        sender.setPort(properties.getPuerto());
        sender.setDefaultEncoding(StandardCharsets.UTF_8.name());
        if (properties.credencialesCompletas() && !textoVacio(properties.getUsuario())) {
            sender.setUsername(properties.getUsuario());
            sender.setPassword(properties.getPassword());
        }

        Properties javamail = sender.getJavaMailProperties();
        javamail.put("mail.transport.protocol", "smtp");
        javamail.put("mail.smtp.auth", String.valueOf(!textoVacio(properties.getUsuario())));
        javamail.put("mail.smtp.ssl.checkserveridentity", "true");
        if (properties.getCifrado() == EmailProperties.Cifrado.SSL) {
            javamail.put("mail.smtp.ssl.enable", "true");
        } else {
            // STARTTLS exigido: si el servidor no lo ofrece, la conexión falla y
            // el aviso queda pendiente. Nunca se degrada a texto plano.
            javamail.put("mail.smtp.starttls.enable", "true");
            javamail.put("mail.smtp.starttls.required", "true");
        }
        javamail.put("mail.smtp.connectiontimeout", String.valueOf(TIEMPO_ESPERA_MS));
        javamail.put("mail.smtp.timeout", String.valueOf(TIEMPO_ESPERA_MS));
        javamail.put("mail.smtp.writetimeout", String.valueOf(TIEMPO_ESPERA_MS));
        return sender;
    }

    private static boolean textoVacio(String texto) {
        return texto == null || texto.isBlank();
    }
}
