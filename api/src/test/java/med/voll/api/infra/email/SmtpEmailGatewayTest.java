package med.voll.api.infra.email;

import jakarta.mail.Address;
import jakarta.mail.BodyPart;
import jakarta.mail.MessagingException;
import jakarta.mail.Multipart;
import jakarta.mail.Session;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import org.eclipse.angus.mail.smtp.SMTPAddressFailedException;
import org.eclipse.angus.mail.smtp.SMTPSendFailedException;
import org.eclipse.angus.mail.util.MailConnectException;
import org.eclipse.angus.mail.util.SocketConnectException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Captor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mail.MailAuthenticationException;
import org.springframework.mail.MailParseException;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.JavaMailSenderImpl;

import java.net.SocketTimeoutException;
import java.util.Properties;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

// PASARELA SMTP (spec 003, RF-1, RF-9, RF-13, RF-15).
// Se usa un JavaMailSender simulado: ningún test abre una conexión real.
@ExtendWith(MockitoExtension.class)
class SmtpEmailGatewayTest {

    @Mock
    private JavaMailSender mailSender;

    @Captor
    private ArgumentCaptor<MimeMessage> captorMensaje;

    private EmailProperties propiedades;
    private SmtpEmailGateway gateway;

    @BeforeEach
    void preparar() {
        propiedades = propiedadesConfiguradas();
        gateway = new SmtpEmailGateway(propiedades, mailSender);
        lenient().when(mailSender.createMimeMessage())
                .thenAnswer(invocacion -> new MimeMessage(Session.getInstance(new Properties())));
    }

    @Test
    @DisplayName("envía el mensaje configurado con texto y HTML en UTF-8")
    void enviaMensajeCompleto() throws Exception {
        ResultadoEnvio resultado = gateway.enviar(mensaje());

        assertThat(resultado).isEqualTo(ResultadoEnvio.ENTREGADO);
        verify(mailSender).send(captorMensaje.capture());

        MimeMessage enviado = captorMensaje.getValue();
        InternetAddress remitente = (InternetAddress) enviado.getFrom()[0];
        assertThat(remitente.getAddress()).isEqualTo("avisos@clinica.es");
        assertThat(remitente.getPersonal()).isEqualTo("Clínica Voll");
        assertThat(enviado.getAllRecipients()[0].toString()).isEqualTo("juan@example.com");
        assertThat(enviado.getSubject()).isEqualTo("Cita confirmada: 24/11/2026 a las 18:30");
        assertThat(enviado.getContentType()).startsWith("multipart/");

        java.util.List<jakarta.mail.BodyPart> hojas = hojasDe((jakarta.mail.Multipart) enviado.getContent());
        java.util.List<String> partes = new java.util.ArrayList<>();
        for (jakarta.mail.BodyPart hoja : hojas) {
            partes.add(hoja.getContentType() + " -> " + hoja.getContent());
        }
        assertThat(partes)
                .anyMatch(parte -> parte.contains("text/plain") && parte.contains("UTF-8")
                        && parte.endsWith("Hola, esto es texto"))
                .anyMatch(parte -> parte.contains("text/html") && parte.contains("UTF-8")
                        && parte.endsWith("<p>Hola, esto es HTML</p>"));
    }

    @Test
    @DisplayName("autenticación rechazada = fallo temporal")
    void autenticacionRechazada() {
        doThrow(new MailAuthenticationException("credenciales incorrectas"))
                .when(mailSender).send(any(MimeMessage.class));

        assertThat(gateway.enviar(mensaje())).isEqualTo(ResultadoEnvio.ERROR_TEMPORAL);
    }

    @Test
    @DisplayName("servidor inaccesible = fallo temporal")
    void servidorInaccesible() {
        MailConnectException conexion = new MailConnectException(
                new SocketConnectException("conexión rechazada", null, "smtp.clinica.es", 587, 5000));
        doThrow(new MailSendException("no conecta", conexion))
                .when(mailSender).send(any(MimeMessage.class));

        assertThat(gateway.enviar(mensaje())).isEqualTo(ResultadoEnvio.ERROR_TEMPORAL);
    }

    @Test
    @DisplayName("tiempo de espera agotado = fallo temporal")
    void tiempoAgotado() {
        doThrow(new MailSendException("timeout", new SocketTimeoutException("Read timed out")))
                .when(mailSender).send(any(MimeMessage.class));

        assertThat(gateway.enviar(mensaje())).isEqualTo(ResultadoEnvio.ERROR_TEMPORAL);
    }

    @Test
    @DisplayName("rechazo 5xx del servidor = definitivo")
    void rechazoPermanente() {
        doThrow(new MailSendException("rechazo", falloEnvio(550)))
                .when(mailSender).send(any(MimeMessage.class));

        assertThat(gateway.enviar(mensaje())).isEqualTo(ResultadoEnvio.RECHAZO_DEFINITIVO);
    }

    @Test
    @DisplayName("rechazo 4xx del servidor = temporal")
    void rechazoCuatroCientos() {
        doThrow(new MailSendException("rechazo temporal", falloEnvio(450)))
                .when(mailSender).send(any(MimeMessage.class));

        assertThat(gateway.enviar(mensaje())).isEqualTo(ResultadoEnvio.ERROR_TEMPORAL);
    }

    @Test
    @DisplayName("rechazo 550 agrupado por Spring en failed messages = definitivo")
    void rechazoPermanenteEnFailedMessages() {
        java.util.Map<Object, Exception> fallos = new java.util.LinkedHashMap<>();
        fallos.put(mensaje(), falloEnvio(550));
        doThrow(new MailSendException(fallos))
                .when(mailSender).send(any(MimeMessage.class));

        assertThat(gateway.enviar(mensaje())).isEqualTo(ResultadoEnvio.RECHAZO_DEFINITIVO);
    }

    @Test
    @DisplayName("dirección rechazada de forma permanente por el servidor = definitivo")
    void direccionRechazadaPermanente() {
        doThrow(new MailSendException("buzón inexistente", direccionRechazada(550)))
                .when(mailSender).send(any(MimeMessage.class));

        assertThat(gateway.enviar(mensaje())).isEqualTo(ResultadoEnvio.RECHAZO_DEFINITIVO);
    }

    @Test
    @DisplayName("dirección rechazada de forma temporal por el servidor = temporal")
    void direccionRechazadaTemporal() {
        doThrow(new MailSendException("buzón ocupado", direccionRechazada(421)))
                .when(mailSender).send(any(MimeMessage.class));

        assertThat(gateway.enviar(mensaje())).isEqualTo(ResultadoEnvio.ERROR_TEMPORAL);
    }

    @Test
    @DisplayName("error local de composición = definitivo, sin reintento")
    void errorDeComposicion() {
        doThrow(new MailParseException("plantilla rota"))
                .when(mailSender).send(any(MimeMessage.class));

        assertThat(gateway.enviar(mensaje())).isEqualTo(ResultadoEnvio.RECHAZO_DEFINITIVO);
    }

    @Test
    @DisplayName("correo sin configurar = temporal y no se conecta")
    void sinConfigurar() {
        propiedades.setHost(" ");

        assertThat(gateway.enviar(mensaje())).isEqualTo(ResultadoEnvio.ERROR_TEMPORAL);
        verifyNoInteractions(mailSender);
    }

    @Test
    @DisplayName("pasarela sin configurar (deshabilitada) = temporal")
    void pasarelaSinConfigurar() {
        assertThat(new UnconfiguredEmailGateway(propiedades).enviar(mensaje()))
                .isEqualTo(ResultadoEnvio.ERROR_TEMPORAL);
    }

    @Test
    @DisplayName("STARTTLS obligatorio: nunca degrada a texto plano")
    void startTlsObligatorio() {
        JavaMailSenderImpl sender = (JavaMailSenderImpl) SmtpEmailGateway.crearJavaMailSender(propiedades);

        assertThat(sender.getHost()).isEqualTo("smtp.clinica.es");
        assertThat(sender.getPort()).isEqualTo(587);
        assertThat(sender.getJavaMailProperties())
                .containsEntry("mail.smtp.starttls.enable", "true")
                .containsEntry("mail.smtp.starttls.required", "true")
                .containsEntry("mail.smtp.auth", "true")
                .doesNotContainKey("mail.smtp.ssl.enable");
    }

    @Test
    @DisplayName("SSL directo cuando la configuración lo pide")
    void sslDirecto() {
        propiedades.setCifrado(EmailProperties.Cifrado.SSL);
        propiedades.setPuerto(465);

        JavaMailSenderImpl sender = (JavaMailSenderImpl) SmtpEmailGateway.crearJavaMailSender(propiedades);

        assertThat(sender.getJavaMailProperties())
                .containsEntry("mail.smtp.ssl.enable", "true")
                .containsEntry("mail.smtp.ssl.checkserveridentity", "true")
                .doesNotContainKey("mail.smtp.starttls.required");
    }

    @Test
    @DisplayName("remitente con dirección inválida = correo no configurado, temporal")
    void remitenteInvalidoNoSeConecta() {
        propiedades.getRemitente().setDireccion("sin arroba");

        assertThat(gateway.enviar(mensaje())).isEqualTo(ResultadoEnvio.ERROR_TEMPORAL);
        verifyNoInteractions(mailSender);
    }

    @Test
    @DisplayName("credenciales a medias = correo no configurado, temporal")
    void credencialesIncompletasNoSeConectan() {
        propiedades.setPassword(null);

        assertThat(gateway.enviar(mensaje())).isEqualTo(ResultadoEnvio.ERROR_TEMPORAL);
        verifyNoInteractions(mailSender);
    }

    @Test
    @DisplayName("sin credenciales no se activa la autenticación")
    void sinCredenciales() {
        propiedades.setUsuario(null);
        propiedades.setPassword(null);

        JavaMailSenderImpl sender = (JavaMailSenderImpl) SmtpEmailGateway.crearJavaMailSender(propiedades);

        assertThat(sender.getJavaMailProperties()).containsEntry("mail.smtp.auth", "false");
        assertThat(sender.getUsername()).isNull();
    }

    @Test
    @DisplayName("rechazo 5xx global (DATA) = temporal, no se pierde el aviso")
    void rechazoGlobalQuinientosEsTemporal() {
        doThrow(new MailSendException("mensaje rechazado", falloEnvio("DATA", 550)))
                .when(mailSender).send(any(MimeMessage.class));

        assertThat(gateway.enviar(mensaje())).isEqualTo(ResultadoEnvio.ERROR_TEMPORAL);
    }

    @Test
    @DisplayName("rechazo 5xx global en MAIL FROM (relay) = temporal")
    void rechazoRelayQuinientosEsTemporal() {
        doThrow(new MailSendException("relay denegado", falloEnvio("MAIL FROM", 550)))
                .when(mailSender).send(any(MimeMessage.class));

        assertThat(gateway.enviar(mensaje())).isEqualTo(ResultadoEnvio.ERROR_TEMPORAL);
    }

    @Test
    @DisplayName("certificado TLS inválido = temporal, sin degradar a texto plano")
    void certificadoTlsInvalidoEsTemporal() {
        doThrow(new MailSendException("handshake fallido",
                new javax.net.ssl.SSLHandshakeException("certificado caducado")))
                .when(mailSender).send(any(MimeMessage.class));

        assertThat(gateway.enviar(mensaje())).isEqualTo(ResultadoEnvio.ERROR_TEMPORAL);
    }

    @Test
    @DisplayName("cierre de conexión sin respuesta = temporal")
    void cierreSinRespuestaEsTemporal() {
        doThrow(new MailSendException("conexión reiniciada", new java.net.SocketException("Connection reset")))
                .when(mailSender).send(any(MimeMessage.class));

        assertThat(gateway.enviar(mensaje())).isEqualTo(ResultadoEnvio.ERROR_TEMPORAL);
    }

    private static EmailProperties propiedadesConfiguradas() {
        EmailProperties propiedades = new EmailProperties();
        propiedades.setEnabled(true);
        propiedades.setHost("smtp.clinica.es");
        propiedades.setPuerto(587);
        propiedades.setUsuario("avisos");
        propiedades.setPassword("secreto");
        propiedades.setCifrado(EmailProperties.Cifrado.STARTTLS);
        propiedades.getRemitente().setNombre("Clínica Voll");
        propiedades.getRemitente().setDireccion("avisos@clinica.es");
        propiedades.getClinica().setNombre("Clínica Voll");
        propiedades.getClinica().setDireccion("Calle Mayor 1, Madrid");
        return propiedades;
    }

    private static EmailMessage mensaje() {
        return new EmailMessage("juan@example.com", "Cita confirmada: 24/11/2026 a las 18:30",
                "Hola, esto es texto", "<p>Hola, esto es HTML</p>");
    }

    // Recorre el árbol MIME: Spring puede anidar alternative dentro de mixed/related.
    private static java.util.List<BodyPart> hojasDe(Multipart multipart)
            throws MessagingException, java.io.IOException {
        java.util.List<BodyPart> hojas = new java.util.ArrayList<>();
        for (int i = 0; i < multipart.getCount(); i++) {
            BodyPart parte = multipart.getBodyPart(i);
            Object contenido = parte.getContent();
            if (contenido instanceof Multipart anidado) {
                hojas.addAll(hojasDe(anidado));
            } else {
                hojas.add(parte);
            }
        }
        return hojas;
    }

    private static SMTPSendFailedException falloEnvio(int codigo) {
        return falloEnvio("RCPT TO", codigo);
    }

    private static SMTPSendFailedException falloEnvio(String comando, int codigo) {
        return new SMTPSendFailedException(comando, codigo, "respuesta del servidor",
                null, new Address[0], new Address[0], new Address[0]);
    }

    private static SMTPAddressFailedException direccionRechazada(int codigo) {
        try {
            return new SMTPAddressFailedException(new InternetAddress("juan@example.com"),
                    "RCPT TO", codigo, "respuesta del servidor");
        } catch (MessagingException e) {
            throw new IllegalStateException(e);
        }
    }
}
