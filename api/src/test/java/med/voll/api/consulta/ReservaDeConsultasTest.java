package med.voll.api.consulta;

// CACHE DE DISPONIBILIDAD EN LA RESERVA (RF-1, RF-2, decision B1): la unica
// lectura real de "disponibilidad" es elegir un medico libre para una fecha
// (query por especialidad + fecha). Se cachea con la clave
// disponibilidad:<ESPECIALIDAD>:<AAAA-MM-DD local>; crear o cancelar una
// consulta invalida el prefijo "disponibilidad".
import med.voll.api.Especialidad;
import med.voll.api.infra.cache.CacheGateway;
import med.voll.api.infra.cache.ClavesCache;
import med.voll.api.infra.email.NotificacionConsultaService;
import med.voll.api.medico.Medico;
import med.voll.api.medico.MedicoRepository;
import med.voll.api.paciente.PacienteRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ReservaDeConsultasTest {

    private final MedicoRepository medicoRepository = mock(MedicoRepository.class);
    private final PacienteRepository pacienteRepository = mock(PacienteRepository.class);
    private final ConsultaRepository consultaRepository = mock(ConsultaRepository.class);
    private final CacheGateway cache = mock(CacheGateway.class);
    private final NotificacionConsultaService notificacion = mock(NotificacionConsultaService.class);
    // sin validadores en el test: solo interesa el camino de la cache
    private final ReservaDeConsultas servicio = new ReservaDeConsultas(
            medicoRepository, pacienteRepository, consultaRepository, List.of(), cache, notificacion);

    private static final LocalDateTime FECHA = LocalDateTime.of(2026, 11, 20, 10, 0);

    private DTOConsultaReserva sinMedico() {
        return new DTOConsultaReserva(null, 5L, FECHA, Especialidad.CARDIOLOGIA);
    }

    @Test
    @DisplayName("SIN copia en cache: corre la query de disponibilidad y guarda el id (RF-1)")
    void elegirMedicoMiss() {
        when(cache.estaDisponible()).thenReturn(true);
        when(cache.obtener(ClavesCache.disponibilidad("CARDIOLOGIA", "2026-11-20"))).thenReturn(null);
        var medico = mock(Medico.class);
        when(medico.getId()).thenReturn(7L);
        when(medicoRepository.elegirMedicoAleatorioDisponibleEnLaFecha(
                eq(Especialidad.CARDIOLOGIA), eq(FECHA), any()))
                .thenReturn(new org.springframework.data.domain.PageImpl<>(List.of(medico)));

        var elegido = servicio.elegirMedico(sinMedico());

        assertEquals(7L, elegido.getId());
        verify(cache).guardar(ClavesCache.disponibilidad("CARDIOLOGIA", "2026-11-20"), "7", 600);
    }

    @Test
    @DisplayName("CON copia vigente: usa el id cacheado y NO corre la query (RF-1)")
    void elegirMedicoHit() {
        when(cache.estaDisponible()).thenReturn(true);
        when(cache.obtener(ClavesCache.disponibilidad("CARDIOLOGIA", "2026-11-20"))).thenReturn("7");

        var elegido = servicio.elegirMedico(sinMedico());

        verify(medicoRepository, never()).elegirMedicoAleatorioDisponibleEnLaFecha(
                any(), any(), any());
        verify(medicoRepository).getReferenceById(7L);
        assertNull(elegido); // el proxy simulado devuelve null; solo importa que no se consulta la BD
    }

    @Test
    @DisplayName("con la CACHE DEGRADADA: query directa, sin errores (RF-3)")
    void elegirMedicoDegradado() {
        when(cache.estaDisponible()).thenReturn(false);
        var medico = mock(Medico.class);
        when(medico.getId()).thenReturn(7L);
        when(medicoRepository.elegirMedicoAleatorioDisponibleEnLaFecha(
                eq(Especialidad.CARDIOLOGIA), eq(FECHA), any()))
                .thenReturn(new org.springframework.data.domain.PageImpl<>(List.of(medico)));

        assertEquals(7L, servicio.elegirMedico(sinMedico()).getId());
    }

    @Test
    @DisplayName("reservar una consulta invalida la disponibilidad (RF-2)")
    void reservarInvalida() {
        when(cache.estaDisponible()).thenReturn(true);
        when(pacienteRepository.existsById(5L)).thenReturn(true);
        when(cache.obtener(ClavesCache.disponibilidad("CARDIOLOGIA", "2026-11-20"))).thenReturn("7");
        var medico = mock(Medico.class);
        when(medicoRepository.getReferenceById(7L)).thenReturn(medico);
        when(pacienteRepository.findById(5L)).thenReturn(java.util.Optional.of(mock(med.voll.api.paciente.Paciente.class)));

        servicio.reservar(sinMedico());

        verify(cache).invalidarPrefijo("disponibilidad");
        verify(notificacion).notificarAgendamiento(any(Consulta.class));
    }

    @Test
    @DisplayName("cancelar una consulta invalida la disponibilidad (RF-2)")
    void cancelarInvalida() {
        when(cache.estaDisponible()).thenReturn(true);
        when(consultaRepository.existsById(9L)).thenReturn(true);
        when(consultaRepository.getReferenceById(9L)).thenReturn(mock(Consulta.class));

        servicio.cancelar(new DTOCancelamientoConsulta(9L, MotivoCancelamiento.PACIENTE_DESISTIO));

        verify(cache).invalidarPrefijo("disponibilidad");
        verify(notificacion).notificarCancelacion(any(Consulta.class));
    }
}
