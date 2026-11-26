package med.voll.api.infra.email;

import med.voll.api.Especialidad;
import med.voll.api.consulta.Consulta;
import med.voll.api.medico.Medico;
import med.voll.api.paciente.Paciente;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;

// REGISTRO DE INTENTOS (spec 003, RF-10 y RF-17). Una sola línea con los
// campos exigidos, sin cuerpo del email ni credenciales.
@ExtendWith(OutputCaptureExtension.class)
class EmailLogTest {

    private static final LocalDateTime AHORA = LocalDateTime.of(2026, 11, 22, 12, 0);

    @Test
    @DisplayName("una línea por intento/cambio con fecha, consulta, tipo, destinatario, dirección, intento, resultado y motivo")
    void registraUnaLineaConTodosLosCampos(CapturedOutput salida) {
        Consulta consulta = new Consulta(7L, medico(), paciente(), AHORA.plusDays(1), null);
        EnvioEmail envio = new EnvioEmail(consulta, TipoEnvio.AGENDAMIENTO, Destinatario.PACIENTE,
                "juan@example.com", AHORA, AHORA);
        EmailLog emailLog = new EmailLog();

        emailLog.registrar(envio, "ENTREGADO", null);

        String linea = salida.getOut();
        assertThat(linea)
                .contains("fecha=" + AHORA)
                .contains("consulta=7")
                .contains("tipo=AGENDAMIENTO")
                .contains("destinatario=PACIENTE")
                .contains("direccion=juan@example.com")
                .contains("intento=0")
                .contains("resultado=ENTREGADO")
                .contains("motivo=");
        assertThat(linea).doesNotContain("contraseña", "password", "Cita confirmada");
    }

    @Test
    @DisplayName("el motivo del fallo queda en la misma línea")
    void registraElMotivo(CapturedOutput salida) {
        Consulta consulta = new Consulta(8L, medico(), paciente(), AHORA.plusDays(1), null);
        EnvioEmail envio = new EnvioEmail(consulta, TipoEnvio.CANCELACION, Destinatario.MEDICO,
                "ana@clinica.es", AHORA, AHORA);
        EmailLog emailLog = new EmailLog();

        emailLog.registrar(envio, "ERROR_TEMPORAL", "servidor inaccesible");

        assertThat(salida.getOut()).contains("resultado=ERROR_TEMPORAL").contains("motivo=servidor inaccesible");
    }

    private static Medico medico() {
        return new Medico(1L, "Dra. Ana Pérez", "ana@clinica.es", "12345678", "611111111",
                Especialidad.CARDIOLOGIA, null, true);
    }

    private static Paciente paciente() {
        return new Paciente(1L, "Juan Ruiz", "juan@example.com", "600000000", "87654321", null, true);
    }
}
