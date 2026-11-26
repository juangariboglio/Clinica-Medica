package med.voll.api.infra.email;

import med.voll.api.Especialidad;
import med.voll.api.consulta.Consulta;
import med.voll.api.consulta.MotivoCancelamiento;
import med.voll.api.medico.Medico;
import med.voll.api.paciente.Paciente;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Pageable;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

// COLA Y PROCESADOR DE AVISOS (spec 003, RF-6, RF-7, RF-8, RF-10, RF-12,
// RF-13, RF-16, RF-17, RF-18 y RNF). Sin base de datos ni red: repositorio,
// pasarela y log simulados.
@ExtendWith(MockitoExtension.class)
class EmailQueueProcessorTest {

    private static final LocalDateTime AHORA = LocalDateTime.of(2026, 11, 22, 12, 0);
    private static final Clock RELOJ = Clock.fixed(Instant.parse("2026-11-22T12:00:00Z"), ZoneOffset.UTC);

    @Mock
    private EmailOutbox outbox;
    @Mock
    private EmailGateway gateway;
    @Mock
    private EmailLog emailLog;
    @Mock
    private EnvioEmailRepository repository;

    private EmailProperties properties;
    private EmailQueueProcessor procesador;

    @BeforeEach
    void preparar() {
        properties = new EmailProperties();
        properties.getClinica().setNombre("Clínica Voll");
        properties.getClinica().setDireccion("Calle Mayor 1, Madrid");
        procesador = new EmailQueueProcessor(outbox, gateway, properties, emailLog, RELOJ);
    }

    @Test
    @DisplayName("una aceptación del servidor deja el aviso entregado")
    void aceptacionDejaEntregado() {
        EnvioEmail envio = avisoDeAgendamiento(AHORA.minusDays(1), consultaFutura());
        when(outbox.vencidos(AHORA)).thenReturn(List.of(envio));
        when(gateway.enviar(any(EmailMessage.class))).thenReturn(ResultadoEnvio.ENTREGADO);

        procesador.procesarCola();

        assertThat(envio.getEstado()).isEqualTo(EstadoEnvio.ENTREGADO);
        assertThat(envio.getIntentos()).isEqualTo(1);
        assertThat(envio.getTerminadoEn()).isEqualTo(AHORA);
        assertThat(envio.getMotivo()).isNull();
        verify(outbox).guardar(envio);
        verify(emailLog).registrar(envio, "ENTREGADO", null);
        verify(outbox).purgarTerminados(AHORA);
    }

    @Test
    @DisplayName("un rechazo permanente del destinatario queda fallido y no se reintenta")
    void rechazoPermanenteQuedaFallido() {
        EnvioEmail envio = avisoDeAgendamiento(AHORA.minusDays(1), consultaFutura());
        when(outbox.vencidos(AHORA)).thenReturn(List.of(envio));
        when(gateway.enviar(any(EmailMessage.class))).thenReturn(ResultadoEnvio.RECHAZO_DEFINITIVO);

        procesador.procesarCola();

        assertThat(envio.getEstado()).isEqualTo(EstadoEnvio.FALLIDO);
        assertThat(envio.getIntentos()).isEqualTo(1);
        assertThat(envio.getTerminadoEn()).isEqualTo(AHORA);
        assertThat(envio.getMotivo()).isNotBlank();
        verify(gateway, times(1)).enviar(any(EmailMessage.class));
    }

    @Test
    @DisplayName("un fallo de conexión queda pendiente con la espera de 1 minuto")
    void falloConexionReintentaConEspera() {
        EnvioEmail envio = avisoDeAgendamiento(AHORA.minusDays(1), consultaFutura());
        when(outbox.vencidos(AHORA)).thenReturn(List.of(envio));
        when(gateway.enviar(any(EmailMessage.class))).thenReturn(ResultadoEnvio.ERROR_TEMPORAL);

        procesador.procesarCola();

        assertThat(envio.getEstado()).isEqualTo(EstadoEnvio.PENDIENTE);
        assertThat(envio.getIntentos()).isEqualTo(1);
        assertThat(envio.getProximoIntento()).isEqualTo(AHORA.plusMinutes(1));
        assertThat(envio.getTerminadoEn()).isNull();
        assertThat(envio.getMotivo()).isNotBlank();
        verify(emailLog).registrar(envio, "ERROR_TEMPORAL", envio.getMotivo());
    }

    @Test
    @DisplayName("un segundo fallo temporal aplica la espera de 5 minutos")
    void segundoFalloAplicaEsperaDeCincoMinutos() {
        EnvioEmail envio = avisoDeAgendamiento(AHORA.minusDays(1), consultaFutura());
        envio.registrarErrorTemporal("fallo previo", AHORA.minusMinutes(10), AHORA.minusMinutes(10));
        when(outbox.vencidos(AHORA)).thenReturn(List.of(envio));
        when(gateway.enviar(any(EmailMessage.class))).thenReturn(ResultadoEnvio.ERROR_TEMPORAL);

        procesador.procesarCola();

        assertThat(envio.getIntentos()).isEqualTo(2);
        assertThat(envio.getProximoIntento()).isEqualTo(AHORA.plusMinutes(5));
    }

    @Test
    @DisplayName("una dirección inválida queda fallida sin conectar, y no afecta a la otra fila")
    void direccionesInvalidasNoConectan() {
        Consulta consulta = consultaFutura();
        EnvioEmail alPaciente = new EnvioEmail(consulta, TipoEnvio.AGENDAMIENTO, Destinatario.PACIENTE,
                "sin arroba", AHORA.minusDays(1), AHORA.minusDays(1));
        EnvioEmail alMedico = new EnvioEmail(consulta, TipoEnvio.AGENDAMIENTO, Destinatario.MEDICO,
                "dos@@arroba.com", AHORA.minusDays(1), AHORA.minusDays(1));
        when(outbox.vencidos(AHORA)).thenReturn(List.of(alPaciente, alMedico));

        procesador.procesarCola();

        assertThat(alPaciente.getEstado()).isEqualTo(EstadoEnvio.FALLIDO);
        assertThat(alMedico.getEstado()).isEqualTo(EstadoEnvio.FALLIDO);
        assertThat(alPaciente.getIntentos()).isEqualTo(1);
        assertThat(alMedico.getIntentos()).isEqualTo(1);
        verifyNoInteractions(gateway);
    }

    @Test
    @DisplayName("un aviso de una cita pasada se descarta sin enviar")
    void avisoPerdidoPorCitaPasada() {
        EnvioEmail envio = avisoDeAgendamiento(AHORA.minusDays(1), consultaPasada());
        when(outbox.vencidos(AHORA)).thenReturn(List.of(envio));

        procesador.procesarCola();

        assertThat(envio.getEstado()).isEqualTo(EstadoEnvio.DESCARTADO);
        assertThat(envio.getMotivo()).isNotBlank();
        assertThat(envio.getTerminadoEn()).isEqualTo(AHORA);
        verifyNoInteractions(gateway);
    }

    @Test
    @DisplayName("un aviso de una cita cancelada se descarta sin enviar")
    void avisoPerdidoPorCitaCancelada() {
        Consulta consulta = consultaFutura();
        consulta.cancelar(MotivoCancelamiento.PACIENTE_DESISTIO);
        EnvioEmail envio = avisoDeAgendamiento(AHORA.minusDays(1), consulta);
        when(outbox.vencidos(AHORA)).thenReturn(List.of(envio));

        procesador.procesarCola();

        assertThat(envio.getEstado()).isEqualTo(EstadoEnvio.DESCARTADO);
        verifyNoInteractions(gateway);
    }

    @Test
    @DisplayName("una cancelación pendiente más de 7 días naturales se descarta")
    void cancelacionCaducadaSeDescarta() {
        Consulta consulta = consultaFutura();
        consulta.cancelar(MotivoCancelamiento.MEDICO_CANCELO);
        EnvioEmail envio = new EnvioEmail(consulta, TipoEnvio.CANCELACION, Destinatario.PACIENTE,
                "juan@example.com", AHORA.minusDays(8), AHORA.minusDays(8));
        when(outbox.vencidos(AHORA)).thenReturn(List.of(envio));

        procesador.procesarCola();

        assertThat(envio.getEstado()).isEqualTo(EstadoEnvio.DESCARTADO);
        verifyNoInteractions(gateway);
    }

    @Test
    @DisplayName("una cancelación reciente sí se envía")
    void cancelacionRecienteSeEnvia() {
        Consulta consulta = consultaFutura();
        consulta.cancelar(MotivoCancelamiento.MEDICO_CANCELO);
        EnvioEmail envio = new EnvioEmail(consulta, TipoEnvio.CANCELACION, Destinatario.MEDICO,
                "ana@clinica.es", AHORA.minusDays(2), AHORA.minusDays(2));
        when(outbox.vencidos(AHORA)).thenReturn(List.of(envio));
        when(gateway.enviar(any(EmailMessage.class))).thenReturn(ResultadoEnvio.ENTREGADO);

        procesador.procesarCola();

        assertThat(envio.getEstado()).isEqualTo(EstadoEnvio.ENTREGADO);
    }

    @Test
    @DisplayName("el recordatorio vencido con la app cerrada sale si la cita sigue futura")
    void recordatorioRecuperadoAlArrancar() {
        Consulta consulta = consultaFutura();
        EnvioEmail envio = new EnvioEmail(consulta, TipoEnvio.RECORDATORIO, Destinatario.PACIENTE,
                "juan@example.com", AHORA.minusHours(2), AHORA.minusDays(2));
        when(outbox.vencidos(AHORA)).thenReturn(List.of(envio));
        when(gateway.enviar(any(EmailMessage.class))).thenReturn(ResultadoEnvio.ENTREGADO);

        procesador.procesarCola();

        assertThat(envio.getEstado()).isEqualTo(EstadoEnvio.ENTREGADO);
    }

    @Test
    @DisplayName("como máximo se procesan 10 avisos por ciclo")
    void topeDeDiezPorCiclo() {
        Consulta consulta = consultaFutura();
        List<EnvioEmail> muchos = new ArrayList<>();
        for (int i = 0; i < 12; i++) {
            muchos.add(new EnvioEmail(consulta, TipoEnvio.AGENDAMIENTO, Destinatario.PACIENTE,
                    "juan@example.com", AHORA.minusDays(1), AHORA.minusDays(1)));
        }
        when(outbox.vencidos(AHORA)).thenReturn(muchos);
        when(gateway.enviar(any(EmailMessage.class))).thenReturn(ResultadoEnvio.ENTREGADO);

        procesador.procesarCola();

        verify(gateway, times(10)).enviar(any(EmailMessage.class));
        long entregados = muchos.stream().filter(e -> e.getEstado() == EstadoEnvio.ENTREGADO).count();
        assertThat(entregados).isEqualTo(10);
    }

    @Test
    @DisplayName("dos pasadas no reenvían lo ya entregado")
    void dosPasadasNoDuplican() {
        EnvioEmail envio = avisoDeAgendamiento(AHORA.minusDays(1), consultaFutura());
        when(outbox.vencidos(AHORA)).thenReturn(List.of(envio), List.of());
        when(gateway.enviar(any(EmailMessage.class))).thenReturn(ResultadoEnvio.ENTREGADO);

        procesador.procesarCola();
        procesador.procesarCola();

        verify(gateway, times(1)).enviar(any(EmailMessage.class));
    }

    @Test
    @DisplayName("un fallo del log no interrumpe el resto de la cola")
    void falloDeLogNoInterrumpe() {
        Consulta consulta = consultaFutura();
        EnvioEmail primero = avisoDeAgendamiento(AHORA.minusDays(1), consulta);
        EnvioEmail segundo = new EnvioEmail(consulta, TipoEnvio.RECORDATORIO, Destinatario.MEDICO,
                "ana@clinica.es", AHORA.minusMinutes(5), AHORA.minusDays(2));
        when(outbox.vencidos(AHORA)).thenReturn(List.of(primero, segundo));
        when(gateway.enviar(any(EmailMessage.class))).thenReturn(ResultadoEnvio.ENTREGADO);
        doThrow(new RuntimeException("log sin permisos")).when(emailLog).registrar(any(), any(), any());

        assertDoesNotThrow(() -> procesador.procesarCola());

        assertThat(primero.getEstado()).isEqualTo(EstadoEnvio.ENTREGADO);
        assertThat(segundo.getEstado()).isEqualTo(EstadoEnvio.ENTREGADO);
        verify(gateway, times(2)).enviar(any(EmailMessage.class));
    }

    @Test
    @DisplayName("si la base de datos falla, el ciclo no se propaga y se reintenta después")
    void baseDeDatosCaidaNoRompeElCiclo() {
        when(outbox.vencidos(AHORA)).thenThrow(new RuntimeException("DB caída"));

        assertDoesNotThrow(() -> procesador.procesarCola());

        verifyNoInteractions(gateway);
    }

    @Test
    @DisplayName("la cola pide como máximo 10 pendientes vencidos")
    void laColaPideComoMaximoDiezVencidos() {
        EmailOutbox cola = new EmailOutbox(repository);
        when(repository.buscarPendientesVencidos(eq(EstadoEnvio.PENDIENTE), eq(AHORA), any(Pageable.class)))
                .thenReturn(List.of());

        cola.vencidos(AHORA);

        ArgumentCaptor<Pageable> pagina = ArgumentCaptor.forClass(Pageable.class);
        verify(repository).buscarPendientesVencidos(eq(EstadoEnvio.PENDIENTE), eq(AHORA), pagina.capture());
        assertThat(pagina.getValue().getPageSize()).isEqualTo(ReglasDeEnvio.LIMITE_POR_CICLO);
    }

    @Test
    @DisplayName("la purga elimina solo terminadas de más de 30 días")
    void purgaTerminadasAntiguas() {
        EmailOutbox cola = new EmailOutbox(repository);

        cola.purgarTerminados(AHORA);

        verify(repository).purgarTerminados(AHORA.minusDays(30));
    }

    @Test
    @DisplayName("RF-16 tiene prioridad sobre RF-9: sin correo configurado, una dirección inválida queda fallida")
    void direccionInvalidaTienePrioridadSobreCorreoSinConfigurar() {
        properties.setHost(null);
        Consulta consulta = consultaFutura();
        EnvioEmail envio = new EnvioEmail(consulta, TipoEnvio.AGENDAMIENTO, Destinatario.PACIENTE,
                "sin arroba", AHORA.minusDays(1), AHORA.minusDays(1));
        when(outbox.vencidos(AHORA)).thenReturn(List.of(envio));

        procesador.procesarCola();

        assertThat(properties.motivoNoConfigurado()).isNotBlank();
        assertThat(envio.getEstado()).isEqualTo(EstadoEnvio.FALLIDO);
        assertThat(envio.getIntentos()).isEqualTo(1);
        verifyNoInteractions(gateway);
    }

    @Test
    @DisplayName("paciente y médico con el mismo buzón reciben dos envíos distintos")
    void mismoBuzonEnviaDosVeces() {
        Consulta consulta = consultaFutura();
        EnvioEmail alPaciente = new EnvioEmail(consulta, TipoEnvio.AGENDAMIENTO, Destinatario.PACIENTE,
                "compartido@clinica.es", AHORA.minusDays(1), AHORA.minusDays(1));
        EnvioEmail alMedico = new EnvioEmail(consulta, TipoEnvio.AGENDAMIENTO, Destinatario.MEDICO,
                "compartido@clinica.es", AHORA.minusDays(1), AHORA.minusDays(1));
        when(outbox.vencidos(AHORA)).thenReturn(List.of(alPaciente, alMedico));
        when(gateway.enviar(any(EmailMessage.class))).thenReturn(ResultadoEnvio.ENTREGADO);

        procesador.procesarCola();

        verify(gateway, times(2)).enviar(any(EmailMessage.class));
        assertThat(alPaciente.getEstado()).isEqualTo(EstadoEnvio.ENTREGADO);
        assertThat(alMedico.getEstado()).isEqualTo(EstadoEnvio.ENTREGADO);
    }

    @Test
    @DisplayName("cambiar la configuración entre intentos no reinicia el contador del aviso")
    void cambioDeConfiguracionNoReiniciaIntentos() {
        EnvioEmail envio = avisoDeAgendamiento(AHORA.minusDays(1), consultaFutura());
        when(outbox.vencidos(AHORA)).thenReturn(List.of(envio));
        when(gateway.enviar(any(EmailMessage.class))).thenReturn(ResultadoEnvio.ERROR_TEMPORAL);

        procesador.procesarCola();
        assertThat(envio.getIntentos()).isEqualTo(1);

        properties.setHost("otro.smtp.clinica.es");
        properties.setUsuario("otra-cuenta");
        properties.setPassword("otra-clave");
        procesador.procesarCola();

        assertThat(envio.getIntentos()).isEqualTo(2);
        assertThat(envio.getProximoIntento()).isEqualTo(AHORA.plusMinutes(5));
    }

    @Test
    @DisplayName("una cancelación de una cita ya pasada se envía dentro de los 7 días")
    void cancelacionDeCitaPasadaDentroDeSieteDiasSeEnvia() {
        Consulta consulta = consultaPasada();
        consulta.cancelar(MotivoCancelamiento.MEDICO_CANCELO);
        EnvioEmail envio = new EnvioEmail(consulta, TipoEnvio.CANCELACION, Destinatario.PACIENTE,
                "juan@example.com", AHORA.minusDays(2), AHORA.minusDays(2));
        when(outbox.vencidos(AHORA)).thenReturn(List.of(envio));
        when(gateway.enviar(any(EmailMessage.class))).thenReturn(ResultadoEnvio.ENTREGADO);

        procesador.procesarCola();

        assertThat(envio.getEstado()).isEqualTo(EstadoEnvio.ENTREGADO);
        verify(gateway, times(1)).enviar(any(EmailMessage.class));
    }

    @Test
    @DisplayName("un pendiente de una cita a más de 30 días no se descarta por antigüedad")
    void pendienteDeCitaLejanaSobreviveALaRetencion() {
        Consulta consulta = new Consulta(9L, medico(), paciente(), AHORA.plusDays(60), null);
        EnvioEmail envio = new EnvioEmail(consulta, TipoEnvio.AGENDAMIENTO, Destinatario.PACIENTE,
                "juan@example.com", AHORA.minusDays(40), AHORA.minusDays(40));
        when(outbox.vencidos(AHORA)).thenReturn(List.of(envio));
        when(gateway.enviar(any(EmailMessage.class))).thenReturn(ResultadoEnvio.ENTREGADO);

        procesador.procesarCola();

        assertThat(envio.getEstado()).isEqualTo(EstadoEnvio.ENTREGADO);
        verify(gateway, times(1)).enviar(any(EmailMessage.class));
    }

    // ---------- Datos de prueba ----------

    private static Consulta consultaFutura() {
        return new Consulta(1L, medico(), paciente(), AHORA.plusDays(1), null);
    }

    private static Consulta consultaPasada() {
        return new Consulta(2L, medico(), paciente(), AHORA.minusHours(1), null);
    }

    private static Medico medico() {
        return new Medico(1L, "Dra. Ana Pérez", "ana@clinica.es", "12345678", "611111111",
                Especialidad.CARDIOLOGIA, null, true);
    }

    private static Paciente paciente() {
        return new Paciente(1L, "Juan Ruiz", "juan@example.com", "600000000", "87654321", null, true);
    }

    private static EnvioEmail avisoDeAgendamiento(LocalDateTime enviarDesde, Consulta consulta) {
        return new EnvioEmail(consulta, TipoEnvio.AGENDAMIENTO, Destinatario.PACIENTE,
                "juan@example.com", enviarDesde, enviarDesde.minusDays(1));
    }
}
