package med.voll.api.infra.email;

import med.voll.api.Especialidad;
import med.voll.api.consulta.Consulta;
import med.voll.api.consulta.MotivoCancelamiento;
import med.voll.api.medico.Medico;
import med.voll.api.paciente.Paciente;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.lang.reflect.Field;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

// ENCOLADO DESDE LA RESERVA Y LA CANCELACIÓN (spec 003, RF-1 a RF-6, RF-14 y
// RF-16). Sin base de datos: el repositorio está simulado y el reloj es fijo.
class NotificacionConsultaServiceTest {

    private static final LocalDateTime AHORA = LocalDateTime.of(2026, 11, 22, 12, 0);
    private static final Clock RELOJ = Clock.fixed(Instant.parse("2026-11-22T12:00:00Z"), ZoneOffset.UTC);
    private static final LocalDateTime FECHA_CONSULTA = LocalDateTime.of(2026, 11, 25, 10, 0);
    private static final LocalDateTime HORA_RECORDATORIO = LocalDateTime.of(2026, 11, 24, 18, 0);

    private final EnvioEmailRepository repository = mock(EnvioEmailRepository.class);
    private final EmailProperties properties = new EmailProperties();
    private final NotificacionConsultaService servicio =
            new NotificacionConsultaService(repository, properties, RELOJ);

    @BeforeEach
    void preparar() {
        properties.setHoraRecordatorio(LocalTime.of(18, 0));
    }

    @Test
    @DisplayName("agendar encola agendamiento y recordatorio para paciente y médico (4 filas)")
    void agendarEncolaCuatroAvisos() {
        Consulta consulta = consultaFutura("juan@example.com", "ana@clinica.es");

        servicio.notificarAgendamiento(consulta);

        List<EnvioEmail> guardados = guardados();
        assertThat(guardados).hasSize(4);

        assertThat(aviso(guardados, TipoEnvio.AGENDAMIENTO, Destinatario.PACIENTE))
                .satisfies(envio -> {
                    assertThat(envio.getDireccion()).isEqualTo("juan@example.com");
                    assertThat(envio.getEstado()).isEqualTo(EstadoEnvio.PENDIENTE);
                    assertThat(envio.getEnviarDesde()).isEqualTo(AHORA);
                    assertThat(envio.getProximoIntento()).isEqualTo(AHORA);
                    assertThat(envio.getCreadoEn()).isEqualTo(AHORA);
                    assertThat(envio.getIntentos()).isZero();
                });
        assertThat(aviso(guardados, TipoEnvio.AGENDAMIENTO, Destinatario.MEDICO).getDireccion())
                .isEqualTo("ana@clinica.es");

        assertThat(aviso(guardados, TipoEnvio.RECORDATORIO, Destinatario.PACIENTE))
                .satisfies(envio -> {
                    assertThat(envio.getDireccion()).isEqualTo("juan@example.com");
                    assertThat(envio.getEnviarDesde()).isEqualTo(HORA_RECORDATORIO);
                    assertThat(envio.getProximoIntento()).isEqualTo(HORA_RECORDATORIO);
                    // El recordatorio se crea ahora, pero no sale hasta el día anterior.
                    assertThat(envio.getCreadoEn()).isEqualTo(AHORA);
                });
        assertThat(aviso(guardados, TipoEnvio.RECORDATORIO, Destinatario.MEDICO).getDireccion())
                .isEqualTo("ana@clinica.es");
    }

    @Test
    @DisplayName("agendar en la hora del recordatorio o después no crea recordatorio (2 filas)")
    void agendarSinRecordatorioSiLaHoraYaPaso() {
        // La cita es hoy a las 18:00; el recordatorio habría sido ayer a las 18:00.
        Consulta consulta = new Consulta(1L, medico("ana@clinica.es"), paciente("juan@example.com"),
                AHORA.plusHours(6), null);

        servicio.notificarAgendamiento(consulta);

        List<EnvioEmail> guardados = guardados();
        assertThat(guardados).hasSize(2);
        assertThat(guardados).allMatch(envio -> envio.getTipo() == TipoEnvio.AGENDAMIENTO);
        assertThat(guardados).extracting(EnvioEmail::getDestinatario)
                .containsExactlyInAnyOrder(Destinatario.PACIENTE, Destinatario.MEDICO);
    }

    @Test
    @DisplayName("agendar con la dirección vacía guarda la fila igualmente (RF-16: fallará al procesar)")
    void agendarConEmailVacioGuardaLaFila() {
        Consulta consulta = consultaFutura(null, "ana@clinica.es");

        servicio.notificarAgendamiento(consulta);

        List<EnvioEmail> guardados = guardados();
        assertThat(guardados).hasSize(4);
        assertThat(guardados).filteredOn(envio -> envio.getDestinatario() == Destinatario.PACIENTE)
                .allMatch(envio -> envio.getDireccion().isEmpty());
    }

    @Test
    @DisplayName("cancelar descarta los avisos pendientes y encola dos cancelaciones")
    void cancelarDescartaPendientesYEncolaCancelaciones() {
        Consulta consulta = consultaFutura("juan@example.com", "ana@clinica.es");
        consulta.cancelar(MotivoCancelamiento.PACIENTE_DESISTIO);
        EnvioEmail agendamientoPendiente = new EnvioEmail(consulta, TipoEnvio.AGENDAMIENTO,
                Destinatario.PACIENTE, "juan@example.com", AHORA.minusHours(1), AHORA.minusHours(1));
        EnvioEmail recordatorioPendiente = new EnvioEmail(consulta, TipoEnvio.RECORDATORIO,
                Destinatario.MEDICO, "ana@clinica.es", HORA_RECORDATORIO, AHORA.minusHours(1));
        List<EnvioEmail> pendientes = List.of(agendamientoPendiente, recordatorioPendiente);
        when(repository.buscarPorConsultaYTiposEnEstado(eq(1L),
                eq(List.of(TipoEnvio.AGENDAMIENTO, TipoEnvio.RECORDATORIO)),
                eq(EstadoEnvio.PENDIENTE))).thenReturn(pendientes);

        servicio.notificarCancelacion(consulta);

        assertThat(pendientes).allMatch(envio -> envio.getEstado() == EstadoEnvio.DESCARTADO);
        assertThat(pendientes).allMatch(envio -> envio.getTerminadoEn().equals(AHORA));
        verify(repository).saveAll(pendientes);

        List<EnvioEmail> nuevos = guardados();
        assertThat(nuevos).hasSize(2);
        assertThat(nuevos).allMatch(envio -> envio.getTipo() == TipoEnvio.CANCELACION);
        assertThat(nuevos).allMatch(envio -> envio.getEnviarDesde().equals(AHORA));
        assertThat(nuevos).allMatch(envio -> envio.getEstado() == EstadoEnvio.PENDIENTE);
        assertThat(nuevos).extracting(EnvioEmail::getDestinatario)
                .containsExactlyInAnyOrder(Destinatario.PACIENTE, Destinatario.MEDICO);
        assertThat(nuevos).extracting(EnvioEmail::getDireccion)
                .containsExactlyInAnyOrder("juan@example.com", "ana@clinica.es");
    }

    @Test
    @DisplayName("cancelar dos veces no duplica los avisos de cancelación (doble clic)")
    void cancelarDosVecesNoDuplica() {
        Consulta consulta = consultaFutura("juan@example.com", "ana@clinica.es");
        consulta.cancelar(MotivoCancelamiento.PACIENTE_DESISTIO);
        when(repository.existsByConsultaIdAndTipo(1L, TipoEnvio.CANCELACION)).thenReturn(true);

        servicio.notificarCancelacion(consulta);

        verify(repository, never()).save(any(EnvioEmail.class));
    }

    @Test
    @DisplayName("RF-5: si el recordatorio ya se entregó, cancelar solo genera la cancelación")
    void cancelarTrasRecordatorioEntregadoSoloEncolaCancelacion() {
        Consulta consulta = consultaFutura("juan@example.com", "ana@clinica.es");
        consulta.cancelar(MotivoCancelamiento.PACIENTE_DESISTIO);
        // No hay avisos pendientes: el recordatorio ya se entregó.
        when(repository.buscarPorConsultaYTiposEnEstado(any(), any(), any())).thenReturn(List.of());

        servicio.notificarCancelacion(consulta);

        List<EnvioEmail> nuevos = guardados();
        assertThat(nuevos).hasSize(2);
        assertThat(nuevos).allMatch(envio -> envio.getTipo() == TipoEnvio.CANCELACION);
        assertThat(nuevos).noneMatch(envio -> envio.getTipo() == TipoEnvio.RECORDATORIO);
    }

    @Test
    @DisplayName("paciente y médico con el mismo buzón reciben dos avisos, no se deduplica")
    void mismoBuzonRecibeDosAvisos() {
        Consulta consulta = consultaFutura("compartido@clinica.es", "compartido@clinica.es");

        servicio.notificarAgendamiento(consulta);

        List<EnvioEmail> guardados = guardados();
        assertThat(guardados).hasSize(4);
        assertThat(guardados).extracting(EnvioEmail::getDireccion)
                .containsOnly("compartido@clinica.es");
        assertThat(guardados).extracting(EnvioEmail::getDestinatario)
                .containsExactlyInAnyOrder(Destinatario.PACIENTE, Destinatario.PACIENTE,
                        Destinatario.MEDICO, Destinatario.MEDICO);
    }

    @Test
    @DisplayName("cancelar una cita pasada solo registra la cancelación, no encola avisos")
    void cancelarCitaPasadaNoEncola() {
        Consulta consulta = new Consulta(1L, medico("ana@clinica.es"), paciente("juan@example.com"),
                AHORA.minusHours(1), null);
        consulta.cancelar(MotivoCancelamiento.OTROS);
        EnvioEmail pendiente = new EnvioEmail(consulta, TipoEnvio.RECORDATORIO, Destinatario.PACIENTE,
                "juan@example.com", AHORA.minusDays(1), AHORA.minusDays(1));
        when(repository.buscarPorConsultaYTiposEnEstado(eq(1L), any(), eq(EstadoEnvio.PENDIENTE)))
                .thenReturn(List.of(pendiente));

        servicio.notificarCancelacion(consulta);

        assertThat(pendiente.getEstado()).isEqualTo(EstadoEnvio.DESCARTADO);
        verify(repository, never()).save(any(EnvioEmail.class));
    }

    @Test
    @DisplayName("un fallo del encolado no se propaga: la cita ya está guardada")
    void falloDelEncoladoNoSePropaga() {
        Consulta consulta = consultaFutura("juan@example.com", "ana@clinica.es");
        when(repository.save(any(EnvioEmail.class))).thenThrow(new RuntimeException("BD caída"));

        assertDoesNotThrow(() -> servicio.notificarAgendamiento(consulta));
    }

    @Test
    @DisplayName("un fallo al descartar tampoco impide responder a la cancelación")
    void falloAlDescartarNoSePropaga() {
        Consulta consulta = consultaFutura("juan@example.com", "ana@clinica.es");
        consulta.cancelar(MotivoCancelamiento.MEDICO_CANCELO);
        when(repository.buscarPorConsultaYTiposEnEstado(any(), any(), any()))
                .thenThrow(new RuntimeException("BD caída"));

        assertDoesNotThrow(() -> servicio.notificarCancelacion(consulta));
    }

    @Test
    @DisplayName("la cola no guarda el cuerpo del email (RNF de privacidad)")
    void laColaNoGuardaCuerpo() {
        assertThat(EnvioEmail.class.getDeclaredFields())
                .extracting(Field::getName)
                .noneMatch(nombre -> nombre.matches("(?i).*(cuerpo|texto|html|asunto|mensaje).*"));
    }

    // ---------- Datos de prueba ----------

    private List<EnvioEmail> guardados() {
        ArgumentCaptor<EnvioEmail> captor = ArgumentCaptor.forClass(EnvioEmail.class);
        verify(repository, org.mockito.Mockito.atLeastOnce()).save(captor.capture());
        return captor.getAllValues();
    }

    private static EnvioEmail aviso(List<EnvioEmail> envios, TipoEnvio tipo, Destinatario destinatario) {
        return envios.stream()
                .filter(envio -> envio.getTipo() == tipo && envio.getDestinatario() == destinatario)
                .findFirst()
                .orElseThrow();
    }

    private static Consulta consultaFutura(String emailPaciente, String emailMedico) {
        return new Consulta(1L, medico(emailMedico), paciente(emailPaciente), FECHA_CONSULTA, null);
    }

    private static Medico medico(String email) {
        return new Medico(1L, "Dra. Ana Pérez", email, "12345678", "611111111",
                Especialidad.CARDIOLOGIA, null, true);
    }

    private static Paciente paciente(String email) {
        return new Paciente(1L, "Juan Ruiz", email, "600000000", "87654321", null, true);
    }
}
