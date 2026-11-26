package med.voll.api.infra.email;

// Contrato único de envío (spec 003). El resto de la aplicación habla con esta
// interfaz y nunca con JavaMail directamente.
public interface EmailGateway {

    // ENTREGADO si el servidor acepta el mensaje; RECHAZO_DEFINITIVO si es un
    // rechazo permanente o un error local de composición; ERROR_TEMPORAL para
    // todo lo demás (sin configurar, conexión, TLS, autenticación, 4xx).
    ResultadoEnvio enviar(EmailMessage mensaje);
}
