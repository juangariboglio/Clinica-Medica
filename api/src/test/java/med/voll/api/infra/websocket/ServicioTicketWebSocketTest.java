package med.voll.api.infra.websocket;

// T4 (RF-6): ServicioTicketWebSocket DELEGA en SeguridadCacheService
// (tickets en Redis, TTL 60 s, un solo uso; fallback a memoria).
import med.voll.api.infra.cache.SeguridadCacheService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ServicioTicketWebSocketTest {

    private final SeguridadCacheService seguridad = mock(SeguridadCacheService.class);
    private final ServicioTicketWebSocket servicio = new ServicioTicketWebSocket(seguridad);

    @Test
    @DisplayName("generar delega en SeguridadCacheService (RF-6)")
    void generar() {
        when(seguridad.generarTicket("medico.1")).thenReturn("ticket-1");

        assertEquals("ticket-1", servicio.generar("medico.1"));
        verify(seguridad).generarTicket("medico.1");
    }

    @Test
    @DisplayName("consumir delega en SeguridadCacheService (RF-6)")
    void consumir() {
        when(seguridad.consumirTicket("ticket-1")).thenReturn("medico.1");

        assertEquals("medico.1", servicio.consumir("ticket-1"));
        verify(seguridad).consumirTicket("ticket-1");
    }

    @Test
    @DisplayName("ticket nulo o vacio: devuelve null sin tocar el servicio")
    void consumirInvalido() {
        assertNull(servicio.consumir(null));
        assertNull(servicio.consumir("   "));
    }
}
