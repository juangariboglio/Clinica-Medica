package med.voll.api.infra.email;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;

// PLANTILLAS DE LOS AVISOS (spec 003, RF-1, RF-2, RF-3, RF-11 y RF-15).
// Asuntos fijos por tipo, texto plano y HTML con el mismo contenido, en español
// y UTF-8. El destinatario ve los datos y el contacto del otro participante,
// nunca los suyos como si fueran del otro. Sin datos de clínica o de contacto,
// se omiten esas líneas; nunca se incluyen motivo, notas ni diagnósticos.
public final class EmailTemplates {

    private static final Logger log = LoggerFactory.getLogger(EmailTemplates.class);

    private static final DateTimeFormatter FECHA_HORA = DateTimeFormatter.ofPattern("dd/MM/yyyy 'a las' HH:mm");

    private EmailTemplates() {
    }

    public static EmailMessage construir(DatosAviso datos) {
        DatosAviso.Contacto receptor = datos.destinatario() == Destinatario.PACIENTE
                ? datos.paciente()
                : datos.medico();

        String asunto = asunto(datos);
        String saludo = saludo(receptor);
        String introduccion = introduccion(datos.tipo());
        List<String> lineas = lineasDelAviso(datos);

        String texto = saludo + "\n\n" + introduccion + "\n\n" + String.join("\n", lineas);
        String html = "<p>" + ReglasDeEnvio.escaparHtml(saludo) + "</p>"
                + "<p>" + ReglasDeEnvio.escaparHtml(introduccion) + "</p>"
                + "<ul>"
                + String.join("", lineas.stream()
                        .map(linea -> "<li>" + ReglasDeEnvio.escaparHtml(linea) + "</li>")
                        .toList())
                + "</ul>";

        return new EmailMessage(datos.direccionDestinatario(), asunto, texto, html);
    }

    private static String asunto(DatosAviso datos) {
        String cuando = datos.fechaConsulta().format(FECHA_HORA);
        return switch (datos.tipo()) {
            case AGENDAMIENTO -> "Cita confirmada: " + cuando;
            case CANCELACION -> "Cita cancelada: " + cuando;
            case RECORDATORIO -> "Recordatorio: tu cita del " + cuando;
        };
    }

    private static String introduccion(TipoEnvio tipo) {
        return switch (tipo) {
            case AGENDAMIENTO -> "La cita ha quedado confirmada.";
            case CANCELACION -> "La cita ha sido cancelada.";
            case RECORDATORIO -> "Te recordamos que tienes una cita.";
        };
    }

    private static String saludo(DatosAviso.Contacto receptor) {
        if (receptor == null || textoVacio(receptor.nombre())) {
            return "Hola:";
        }
        return "Hola, " + receptor.nombre() + ":";
    }

    private static List<String> lineasDelAviso(DatosAviso datos) {
        List<String> lineas = new ArrayList<>();
        lineas.add("Fecha: " + datos.fechaConsulta().format(FECHA_HORA));

        if (datos.destinatario() == Destinatario.PACIENTE) {
            anadirLinea(lineas, "Especialidad: ", datos.medico() == null ? null : datos.medico().especialidad(), null);
            anadirLinea(lineas, "Médico: ", datos.medico() == null ? null : datos.medico().nombre(), null);
            anadirContacto(lineas, "médico",
                    datos.medico() == null ? null : datos.medico().telefono(),
                    datos.medico() == null ? null : datos.medico().email());
        } else {
            anadirLinea(lineas, "Especialidad: ", datos.medico() == null ? null : datos.medico().especialidad(), null);
            anadirLinea(lineas, "Paciente: ", datos.paciente() == null ? null : datos.paciente().nombre(), null);
            anadirContacto(lineas, "paciente",
                    datos.paciente() == null ? null : datos.paciente().telefono(),
                    datos.paciente() == null ? null : datos.paciente().email());
        }

        if (datos.clinica() != null) {
            anadirLinea(lineas, "Clínica: ", datos.clinica().nombre(), null);
            anadirLinea(lineas, "Dirección: ", datos.clinica().direccion(), null);
        }
        return lineas;
    }

    private static void anadirContacto(List<String> lineas, String rol, String telefono, String email) {
        anadirLinea(lineas, "Teléfono del " + rol + ": ", telefono, "teléfono del " + rol);
        anadirLinea(lineas, "Email del " + rol + ": ", email, "email del " + rol);
    }

    // Añade la línea solo si el valor tiene contenido. Si falta un dato de
    // contacto, deja constancia en el log (RF-1) y la línea desaparece.
    private static void anadirLinea(List<String> lineas, String etiqueta, String valor, String datoQueFalta) {
        if (textoVacio(valor)) {
            if (datoQueFalta != null) {
                log.warn("Aviso sin {}: se omite esa línea del email", datoQueFalta);
            }
            return;
        }
        lineas.add(etiqueta + valor.trim());
    }

    private static boolean textoVacio(String texto) {
        return texto == null || texto.isBlank();
    }
}
