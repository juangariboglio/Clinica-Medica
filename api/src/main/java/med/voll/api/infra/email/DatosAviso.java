package med.voll.api.infra.email;

import java.time.LocalDateTime;

// Datos que necesita una plantilla para componer un aviso (RF-1, RF-2, RF-3).
// Se construyen al enviar desde la consulta, así que reflejan los datos
// vigentes en ese momento. No incluye motivo de consulta, notas ni diagnósticos
// (RF-11): lo que no está aquí no puede acabar en el email.
public record DatosAviso(
        TipoEnvio tipo,
        Destinatario destinatario,
        String direccionDestinatario,
        LocalDateTime fechaConsulta,
        Contacto medico,
        Contacto paciente,
        Clinica clinica) {

    // Contacto de una de las dos partes. La especialidad solo aplica al médico.
    public record Contacto(String nombre, String especialidad, String telefono, String email) {
    }

    // Datos opcionales de la clínica: si faltan, se omiten sus líneas (RF-15).
    public record Clinica(String nombre, String direccion) {
    }
}
