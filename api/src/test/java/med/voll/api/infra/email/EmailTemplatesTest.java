package med.voll.api.infra.email;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;

// PLANTILLAS DE LOS AVISOS (spec 003, RF-1, RF-2, RF-11, RF-15).
// Se comprueban los asuntos fijos, los datos del otro participante, el
// escapado del HTML, la equivalencia texto/HTML y las lineas opcionales.
class EmailTemplatesTest {

    private static final LocalDateTime FECHA = LocalDateTime.of(2026, 11, 24, 18, 30);

    private static final DatosAviso.Contacto MEDICO =
            new DatosAviso.Contacto("Dra. Ana Pérez", "Cardiología", "611111111", "ana@clinica.es");

    private static final DatosAviso.Contacto PACIENTE =
            new DatosAviso.Contacto("Juan Ruiz", null, "600000000", "juan@example.com");

    private static final DatosAviso.Clinica CLINICA =
            new DatosAviso.Clinica("Clínica Voll", "Calle Mayor 1, Madrid");

    @Test
    @DisplayName("asunto fijo para el agendamiento")
    void asuntoAgendamiento() {
        EmailMessage mensaje = EmailTemplates.construir(
                datos(TipoEnvio.AGENDAMIENTO, Destinatario.PACIENTE, PACIENTE, PACIENTE, MEDICO, CLINICA));

        assertThat(mensaje.asunto()).isEqualTo("Cita confirmada: 24/11/2026 a las 18:30");
    }

    @Test
    @DisplayName("asunto fijo para la cancelación")
    void asuntoCancelacion() {
        EmailMessage mensaje = EmailTemplates.construir(
                datos(TipoEnvio.CANCELACION, Destinatario.MEDICO, MEDICO, PACIENTE, MEDICO, CLINICA));

        assertThat(mensaje.asunto()).isEqualTo("Cita cancelada: 24/11/2026 a las 18:30");
    }

    @Test
    @DisplayName("asunto fijo para el recordatorio")
    void asuntoRecordatorio() {
        EmailMessage mensaje = EmailTemplates.construir(
                datos(TipoEnvio.RECORDATORIO, Destinatario.PACIENTE, PACIENTE, PACIENTE, MEDICO, CLINICA));

        assertThat(mensaje.asunto()).isEqualTo("Recordatorio: tu cita del 24/11/2026 a las 18:30");
    }

    @Test
    @DisplayName("el paciente recibe los datos y el contacto del médico, no los suyos")
    void pacienteVeAlMedico() {
        EmailMessage mensaje = EmailTemplates.construir(
                datos(TipoEnvio.AGENDAMIENTO, Destinatario.PACIENTE, PACIENTE, PACIENTE, MEDICO, CLINICA));

        assertThat(mensaje.texto())
                .contains("Dra. Ana Pérez")
                .contains("Cardiología")
                .contains("611111111")
                .contains("ana@clinica.es")
                .contains("24/11/2026 a las 18:30")
                .doesNotContain("600000000")
                .doesNotContain("juan@example.com");
        assertThat(mensaje.destinatario()).isEqualTo("juan@example.com");
    }

    @Test
    @DisplayName("el médico recibe los datos y el contacto del paciente, no los suyos")
    void medicoVeAlPaciente() {
        EmailMessage mensaje = EmailTemplates.construir(
                datos(TipoEnvio.AGENDAMIENTO, Destinatario.MEDICO, MEDICO, PACIENTE, MEDICO, CLINICA));

        assertThat(mensaje.texto())
                .contains("Juan Ruiz")
                .contains("600000000")
                .contains("juan@example.com")
                .contains("24/11/2026 a las 18:30")
                .doesNotContain("611111111")
                .doesNotContain("ana@clinica.es");
        assertThat(mensaje.destinatario()).isEqualTo("ana@clinica.es");
    }

    @Test
    @DisplayName("el email de cancelación no incluye ningún motivo")
    void cancelacionSinMotivo() {
        EmailMessage mensaje = EmailTemplates.construir(
                datos(TipoEnvio.CANCELACION, Destinatario.PACIENTE, PACIENTE, PACIENTE, MEDICO, CLINICA));

        assertThat(mensaje.texto().toLowerCase()).doesNotContain("motivo");
        assertThat(mensaje.html().toLowerCase()).doesNotContain("motivo");
    }

    @Test
    @DisplayName("texto y HTML llevan el mismo contenido en UTF-8")
    void textoYHtmlEquivalentes() {
        EmailMessage mensaje = EmailTemplates.construir(
                datos(TipoEnvio.RECORDATORIO, Destinatario.PACIENTE, PACIENTE, PACIENTE, MEDICO, CLINICA));

        String sinEtiquetasHtml = mensaje.html().replaceAll("<[^>]+>", " ");

        for (String dato : new String[]{"Juan Ruiz", "24/11/2026 a las 18:30", "Cardiología",
                "Dra. Ana Pérez", "611111111", "ana@clinica.es", "Clínica Voll", "Calle Mayor 1, Madrid"}) {
            assertThat(mensaje.texto()).as("texto contiene %s", dato).contains(dato);
            assertThat(sinEtiquetasHtml).as("html contiene %s", dato).contains(dato);
        }
    }

    @Test
    @DisplayName("los nombres se escapan en el HTML pero no en el texto")
    void nombresEscapadosEnHtml() {
        DatosAviso.Contacto medicoConHtml =
                new DatosAviso.Contacto("Ana & <b>López</b>", "Cardiología", "611111111", "ana@clinica.es");

        EmailMessage mensaje = EmailTemplates.construir(
                datos(TipoEnvio.AGENDAMIENTO, Destinatario.PACIENTE, PACIENTE, PACIENTE, medicoConHtml, CLINICA));

        assertThat(mensaje.html())
                .contains("Ana &amp; &lt;b&gt;López&lt;/b&gt;")
                .doesNotContain("Ana & <b>López</b>");
        assertThat(mensaje.texto()).contains("Ana & <b>López</b>");
    }

    @Test
    @DisplayName("los datos de la clínica presentes se muestran")
    void clinicaPresente() {
        EmailMessage mensaje = EmailTemplates.construir(
                datos(TipoEnvio.AGENDAMIENTO, Destinatario.PACIENTE, PACIENTE, PACIENTE, MEDICO, CLINICA));

        assertThat(mensaje.texto()).contains("Clínica Voll").contains("Calle Mayor 1, Madrid");
    }

    @Test
    @DisplayName("sin datos de clínica se omiten esas líneas y el aviso se envía")
    void clinicaAusente() {
        EmailMessage mensaje = EmailTemplates.construir(
                datos(TipoEnvio.AGENDAMIENTO, Destinatario.PACIENTE, PACIENTE, PACIENTE, MEDICO, null));

        assertThat(mensaje.texto())
                .doesNotContain("Clínica:")
                .doesNotContain("Dirección:")
                .contains("Dra. Ana Pérez");
    }

    @Test
    @DisplayName("si falta el teléfono del otro se omite esa línea y se mantiene el email")
    void telefonoAusente() {
        DatosAviso.Contacto medicoSinTelefono =
                new DatosAviso.Contacto("Dra. Ana Pérez", "Cardiología", null, "ana@clinica.es");

        EmailMessage mensaje = EmailTemplates.construir(
                datos(TipoEnvio.AGENDAMIENTO, Destinatario.PACIENTE, PACIENTE, PACIENTE, medicoSinTelefono, CLINICA));

        assertThat(mensaje.texto())
                .doesNotContain("Teléfono del médico")
                .contains("Email del médico: ana@clinica.es");
    }

    @Test
    @DisplayName("si falta el email del otro se omite esa línea y se mantiene el teléfono")
    void emailAusente() {
        DatosAviso.Contacto pacienteSinEmail =
                new DatosAviso.Contacto("Juan Ruiz", null, "600000000", null);

        EmailMessage mensaje = EmailTemplates.construir(
                datos(TipoEnvio.AGENDAMIENTO, Destinatario.MEDICO, MEDICO, pacienteSinEmail, MEDICO, CLINICA));

        assertThat(mensaje.texto())
                .doesNotContain("Email del paciente")
                .contains("Teléfono del paciente: 600000000");
    }

    @Test
    @DisplayName("los datos se leen del aviso en cada construcción (vigentes al enviar)")
    void datosVigentesAlEnviar() {
        DatosAviso.Contacto medicoRenombrado =
                new DatosAviso.Contacto("Dra. Ana Pérez Gómez", "Cardiología", "611111111", "ana@clinica.es");

        EmailMessage antes = EmailTemplates.construir(
                datos(TipoEnvio.AGENDAMIENTO, Destinatario.PACIENTE, PACIENTE, PACIENTE, MEDICO, CLINICA));
        EmailMessage despues = EmailTemplates.construir(
                datos(TipoEnvio.AGENDAMIENTO, Destinatario.PACIENTE, PACIENTE, PACIENTE, medicoRenombrado, CLINICA));

        assertThat(antes.texto()).contains("Dra. Ana Pérez");
        assertThat(despues.texto()).contains("Dra. Ana Pérez Gómez");
    }

    private static DatosAviso datos(TipoEnvio tipo, Destinatario destinatario, DatosAviso.Contacto receptor,
                                    DatosAviso.Contacto paciente, DatosAviso.Contacto medico,
                                    DatosAviso.Clinica clinica) {
        return new DatosAviso(tipo, destinatario, receptor.email(), FECHA, medico, paciente, clinica);
    }
}
