package med.voll.api.infra.email;

// Mensaje ya compuesto, listo para entregar a la pasarela. El cuerpo se genera
// al enviar (nunca se guarda en la cola) y lleva texto y HTML equivalentes.
public record EmailMessage(String destinatario, String asunto, String texto, String html) {
}
