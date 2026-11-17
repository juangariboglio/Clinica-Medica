package med.voll.api.infra.cache;

// SEGURIDAD EN REDIS CON FALLBACK A MEMORIA (RF-5, RF-6).
// Mismos limites de hoy (10 fallos / ventana 15 min / bloqueo 15 min) y tickets
// de un solo uso de 60 s. Con Redis caido, el comportamiento es identico al de
// la memoria del proceso (como en la v0.1.0).
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class SeguridadCacheServiceTest {

    private final CacheGateway cache = mock(CacheGateway.class);
    private final SeguridadCacheService servicio = new SeguridadCacheService(cache);

    // ---- RF-5: limite de logins fallidos por IP ----

    @Test
    @DisplayName("con Redis disponible: 10 fallos bloquean la IP y resetean el contador")
    void bloqueoConRedis() {
        when(cache.estaDisponible()).thenReturn(true);
        // El INCR devuelve 1, 2, 3... en cada fallo (stubbing secuencial)
        when(cache.incrementar(ClavesCache.loginFallos("1.2.3.4"), 900))
                .thenReturn(1L, 2L, 3L, 4L, 5L, 6L, 7L, 8L, 9L, 10L);

        for (int n = 1; n <= 10; n++) {
            servicio.registrarIntentoFallido("1.2.3.4");
        }

        // en el fallo 10 escribe el bloqueo (900 s) y limpia el contador
        verify(cache).guardar(ClavesCache.loginBloqueo("1.2.3.4"), "1", 900);
        verify(cache).eliminar(ClavesCache.loginFallos("1.2.3.4"));

        when(cache.obtener(ClavesCache.loginBloqueo("1.2.3.4"))).thenReturn("1");
        assertTrue(servicio.estaBloqueado("1.2.3.4"));
    }

    @Test
    @DisplayName("con Redis disponible: menos de 10 fallos no bloquean")
    void sinBloqueoConPocosFallos() {
        when(cache.estaDisponible()).thenReturn(true);
        when(cache.incrementar(anyString(), org.mockito.ArgumentMatchers.anyLong())).thenReturn(3L);
        when(cache.obtener(anyString())).thenReturn(null);

        servicio.registrarIntentoFallido("1.2.3.4");
        assertFalse(servicio.estaBloqueado("1.2.3.4"));
    }

    @Test
    @DisplayName("con Redis caido: fallback a memoria con los mismos limites (RF-5)")
    void fallbackMemoria() {
        when(cache.estaDisponible()).thenReturn(false);

        assertFalse(servicio.estaBloqueado("5.6.7.8"));
        for (int n = 1; n <= 9; n++) {
            servicio.registrarIntentoFallido("5.6.7.8");
        }
        assertFalse(servicio.estaBloqueado("5.6.7.8"), "9 fallos no bloquean");
        servicio.registrarIntentoFallido("5.6.7.8");
        assertTrue(servicio.estaBloqueado("5.6.7.8"), "10 fallos bloquean");

        // el login exitoso limpia el registro (como hoy)
        servicio.registrarInicioSesionExitoso("5.6.7.8");
        assertFalse(servicio.estaBloqueado("5.6.7.8"));
    }

    // ---- RF-6: tickets del WebSocket de un solo uso ----

    @Test
    @DisplayName("con Redis disponible: el ticket se guarda con TTL 60 s (RF-6)")
    void ticketConRedis() {
        when(cache.estaDisponible()).thenReturn(true);
        when(cache.guardarSiAusente(anyString(), anyString(), org.mockito.ArgumentMatchers.anyLong()))
                .thenReturn(Boolean.TRUE);
        String ticket = servicio.generarTicket("medico.1");
        assertNotNull(ticket);
        verify(cache).guardarSiAusente(ClavesCache.ticketWebSocket(ticket), "medico.1", 60);
    }

    @Test
    @DisplayName("con Redis disponible: consumir devuelve el usuario y borra el ticket (RF-6)")
    void consumirTicketConRedis() {
        when(cache.estaDisponible()).thenReturn(true);
        when(cache.obtenerYEliminar(ClavesCache.ticketWebSocket("t1"))).thenReturn("medico.1");

        assertEquals("medico.1", servicio.consumirTicket("t1"));
        // la segunda lectura devuelve null: el ticket era de un solo uso
        when(cache.obtenerYEliminar(ClavesCache.ticketWebSocket("t1"))).thenReturn(null);
        assertNull(servicio.consumirTicket("t1"));
    }

    @Test
    @DisplayName("con Redis caido: tickets de un solo uso en memoria (RF-6)")
    void ticketsMemoria() {
        when(cache.estaDisponible()).thenReturn(false);

        String ticket = servicio.generarTicket("medico.1");
        assertNotNull(ticket);
        assertEquals("medico.1", servicio.consumirTicket(ticket));
        assertNull(servicio.consumirTicket(ticket), "no se puede reutilizar");
    }

    @Test
    @DisplayName("ticket nulo o vacio devuelve null siempre")
    void ticketInvalido() {
        assertNull(servicio.consumirTicket(null));
        assertNull(servicio.consumirTicket(""));
    }
}
