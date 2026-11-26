package med.voll.api.infra.email;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ReglasDeEnvioTest {

    private static final LocalDate CONSULTA = LocalDate.of(2026, 11, 20);
    private static final LocalTime HORA_DEFECTO = LocalTime.of(18, 0);

    // ---------- Hora del recordatorio (RF-3) ----------

    @Test
    @DisplayName("recordatorio: día anterior a las 18:00 por defecto")
    void recordatorioDiaAnteriorHoraPorDefecto() {
        assertEquals(LocalDateTime.of(2026, 11, 19, 18, 0),
                ReglasDeEnvio.horaRecordatorio(CONSULTA, HORA_DEFECTO));
    }

    @Test
    @DisplayName("recordatorio: respeta la hora configurada")
    void recordatorioHoraConfigurada() {
        assertEquals(LocalDateTime.of(2026, 11, 19, 20, 15),
                ReglasDeEnvio.horaRecordatorio(CONSULTA, LocalTime.of(20, 15)));
    }

    @Test
    @DisplayName("recordatorio: hora inexistente por cambio de horario usa la primera válida posterior")
    void recordatorioHoraInexistentePorCambioDeHorario() {
        // En Madrid el 29/03/2026 a las 02:00 se salta a las 03:00.
        assertEquals(LocalDateTime.of(2026, 3, 29, 3, 0),
                ReglasDeEnvio.horaRecordatorio(LocalDate.of(2026, 3, 30),
                        LocalTime.of(2, 30), ZoneId.of("Europe/Madrid")));
    }

    @Test
    @DisplayName("recordatorio: hora repetida por cambio de horario se mantiene tal cual")
    void recordatorioHoraRepetidaPorCambioDeHorario() {
        // En Madrid el 25/10/2026 a las 03:00 se vuelve a las 02:00.
        assertEquals(LocalDateTime.of(2026, 10, 25, 2, 30),
                ReglasDeEnvio.horaRecordatorio(LocalDate.of(2026, 10, 26),
                        LocalTime.of(2, 30), ZoneId.of("Europe/Madrid")));
    }

    // ---------- ¿Toca encolar el recordatorio? (RF-4) ----------

    @Test
    @DisplayName("recordatorio: se encola si la cita se agendó antes de la hora del recordatorio")
    void tocaRecordatorioAntesDeLaHora() {
        assertTrue(ReglasDeEnvio.tocaRecordatorio(CONSULTA, HORA_DEFECTO,
                LocalDateTime.of(2026, 11, 19, 17, 59)));
    }

    @Test
    @DisplayName("recordatorio: no se encola si se agendó justo en la hora del recordatorio")
    void tocaRecordatorioEnLaHoraExacta() {
        assertFalse(ReglasDeEnvio.tocaRecordatorio(CONSULTA, HORA_DEFECTO,
                LocalDateTime.of(2026, 11, 19, 18, 0)));
    }

    @Test
    @DisplayName("recordatorio: no se encola si se agendó después de la hora del recordatorio")
    void tocaRecordatorioDespuesDeLaHora() {
        assertFalse(ReglasDeEnvio.tocaRecordatorio(CONSULTA, HORA_DEFECTO,
                LocalDateTime.of(2026, 11, 19, 18, 1)));
    }

    // ---------- Vigencia de los envíos (RF-8, RF-18) ----------

    @Test
    @DisplayName("agendamiento: vigente mientras la consulta no haya pasado ni se haya cancelado")
    void agendamientoVigente() {
        assertTrue(ReglasDeEnvio.envioVigente(TipoEnvio.AGENDAMIENTO,
                LocalDateTime.of(2026, 11, 20, 10, 0), false, null,
                LocalDateTime.of(2026, 11, 20, 9, 59)));
    }

    @Test
    @DisplayName("agendamiento: se descarta si la consulta ya pasó")
    void agendamientoCaducadoPorConsultaPasada() {
        assertFalse(ReglasDeEnvio.envioVigente(TipoEnvio.AGENDAMIENTO,
                LocalDateTime.of(2026, 11, 20, 10, 0), false, null,
                LocalDateTime.of(2026, 11, 20, 10, 0)));
    }

    @Test
    @DisplayName("recordatorio: se descarta si la consulta se canceló")
    void recordatorioDescartadoPorCancelacion() {
        assertFalse(ReglasDeEnvio.envioVigente(TipoEnvio.RECORDATORIO,
                LocalDateTime.of(2026, 11, 20, 10, 0), true,
                LocalDateTime.of(2026, 11, 19, 12, 0),
                LocalDateTime.of(2026, 11, 19, 19, 0)));
    }

    @Test
    @DisplayName("cancelación: vigente dentro de los 7 días naturales")
    void cancelacionVigenteDentroDeSieteDias() {
        assertTrue(ReglasDeEnvio.envioVigente(TipoEnvio.CANCELACION,
                LocalDateTime.of(2026, 11, 20, 10, 0), true,
                LocalDateTime.of(2026, 11, 21, 9, 0),
                LocalDateTime.of(2026, 11, 28, 9, 0)));
    }

    @Test
    @DisplayName("cancelación: se descarta pasados los 7 días naturales")
    void cancelacionDescartadaAlosSieteDias() {
        assertFalse(ReglasDeEnvio.envioVigente(TipoEnvio.CANCELACION,
                LocalDateTime.of(2026, 11, 20, 10, 0), true,
                LocalDateTime.of(2026, 11, 21, 9, 0),
                LocalDateTime.of(2026, 11, 28, 9, 0).plusNanos(1)));
    }

    @Test
    @DisplayName("cancelación: sin cancelación registrada no hay nada que avisar")
    void cancelacionSinCancelacionRegistrada() {
        assertFalse(ReglasDeEnvio.envioVigente(TipoEnvio.CANCELACION,
                LocalDateTime.of(2026, 11, 20, 10, 0), false, null,
                LocalDateTime.of(2026, 11, 21, 9, 0)));
    }

    // ---------- Espera entre reintentos (RF-7) ----------

    @Test
    @DisplayName("reintentos: 1 min, 5, 15, 1 h y luego cada 6 h, sin tope")
    void secuenciaDeReintentos() {
        LocalDateTime ahora = LocalDateTime.of(2026, 11, 19, 12, 0);
        assertEquals(ahora.plusMinutes(1), ReglasDeEnvio.proximoIntento(1, ahora));
        assertEquals(ahora.plusMinutes(5), ReglasDeEnvio.proximoIntento(2, ahora));
        assertEquals(ahora.plusMinutes(15), ReglasDeEnvio.proximoIntento(3, ahora));
        assertEquals(ahora.plusHours(1), ReglasDeEnvio.proximoIntento(4, ahora));
        assertEquals(ahora.plusHours(6), ReglasDeEnvio.proximoIntento(5, ahora));
        assertEquals(ahora.plusHours(6), ReglasDeEnvio.proximoIntento(50, ahora));
    }

    // ---------- Clasificación de resultados (RF-13) ----------

    @Test
    @DisplayName("clasificación: entregado, rechazo definitivo y error temporal")
    void clasificarResultados() {
        assertEquals(EstadoEnvio.ENTREGADO, ReglasDeEnvio.clasificar(ResultadoEnvio.ENTREGADO));
        assertEquals(EstadoEnvio.FALLIDO, ReglasDeEnvio.clasificar(ResultadoEnvio.RECHAZO_DEFINITIVO));
        assertEquals(EstadoEnvio.PENDIENTE, ReglasDeEnvio.clasificar(ResultadoEnvio.ERROR_TEMPORAL));
    }

    // ---------- Dirección válida (RF-16) ----------

    @Test
    @DisplayName("dirección válida: acepta mayúsculas, alias con + y espacios en los extremos")
    void direccionValidaConMayusculasAliasYEspacios() {
        assertTrue(ReglasDeEnvio.direccionValida("Paciente+Prueba@Clinica.COM"));
        assertTrue(ReglasDeEnvio.direccionValida("  paciente@clinica.com  "));
    }

    @Test
    @DisplayName("dirección inválida: vacía, sin @, dos @ o dominio sin punto")
    void direccionInvalida() {
        assertFalse(ReglasDeEnvio.direccionValida(null));
        assertFalse(ReglasDeEnvio.direccionValida("   "));
        assertFalse(ReglasDeEnvio.direccionValida("paciente.clinica.com"));
        assertFalse(ReglasDeEnvio.direccionValida("paciente@@clinica.com"));
        assertFalse(ReglasDeEnvio.direccionValida("paciente@clinica"));
        assertFalse(ReglasDeEnvio.direccionValida("@clinica.com"));
        assertFalse(ReglasDeEnvio.direccionValida("paciente@"));
    }

    @Test
    @DisplayName("dirección inválida: espacio interior o más de 254 caracteres")
    void direccionInvalidaPorEspacioOLongitud() {
        assertFalse(ReglasDeEnvio.direccionValida("paciente @clinica.com"));
        String sufijo = "@clinica.com";
        assertTrue(ReglasDeEnvio.direccionValida("a".repeat(254 - sufijo.length()) + sufijo));
        assertFalse(ReglasDeEnvio.direccionValida("a".repeat(255 - sufijo.length()) + sufijo));
    }

    @Test
    @DisplayName("dirección inválida: dominio con etiqueta vacía o punto final")
    void direccionInvalidaPorEtiquetasVacias() {
        assertFalse(ReglasDeEnvio.direccionValida("paciente@.clinica.com"));
        assertFalse(ReglasDeEnvio.direccionValida("paciente@clinica.com."));
        assertFalse(ReglasDeEnvio.direccionValida("paciente@clinica..com"));
        assertFalse(ReglasDeEnvio.direccionValida("paciente@.com"));
    }

    @Test
    @DisplayName("dirección inválida: separadores, comillas o caracteres de control")
    void direccionInvalidaPorSeparadores() {
        assertFalse(ReglasDeEnvio.direccionValida("uno,dos@clinica.com"));
        assertFalse(ReglasDeEnvio.direccionValida("uno;dos@clinica.com"));
        assertFalse(ReglasDeEnvio.direccionValida("\"paciente\"@clinica.com"));
        assertFalse(ReglasDeEnvio.direccionValida("paciente'n@clinica.com"));
        assertFalse(ReglasDeEnvio.direccionValida("paciente<b>@clinica.com"));
        assertFalse(ReglasDeEnvio.direccionValida("paciente(1)@clinica.com"));
        assertFalse(ReglasDeEnvio.direccionValida("paciente\nbcc@clinica.com"));
        assertFalse(ReglasDeEnvio.direccionValida("paciente\tbcc@clinica.com"));
    }

    // ---------- Escapado de HTML (RF-1) ----------

    @Test
    @DisplayName("escapado HTML: &, <, > y comillas")
    void escaparHtml() {
        assertEquals("Ana &amp; Luis &lt;Hijo&gt; &quot;A&quot; &#39;B&#39;",
                ReglasDeEnvio.escaparHtml("Ana & Luis <Hijo> \"A\" 'B'"));
        assertEquals("", ReglasDeEnvio.escaparHtml(null));
    }

    // ---------- Ritmo del procesador (RNF) ----------

    @Test
    @DisplayName("ritmo: máximo 10 correos por ciclo")
    void limitePorCiclo() {
        assertEquals(10, ReglasDeEnvio.LIMITE_POR_CICLO);
        assertTrue(ReglasDeEnvio.puedeEnviarCiclo(9));
        assertFalse(ReglasDeEnvio.puedeEnviarCiclo(10));
        assertFalse(ReglasDeEnvio.puedeEnviarCiclo(11));
    }

    @Test
    @DisplayName("cancelación: el plazo es de 7 días naturales")
    void diasDeCaducidadDeLaCancelacion() {
        assertEquals(7, ReglasDeEnvio.DIAS_CADUCIDAD_CANCELACION);
    }
}
