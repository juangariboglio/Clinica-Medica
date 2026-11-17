package med.voll.api.infra.cache;

// CONTRATO DE CLAVES DE CACHE (Spec 002). Debe coincidir EXACTAMENTE con
// desktop/lib/cache-logica.js (testeadas con node --test en la tarea T1):
// el backend y el shell/QA deben observar las mismas claves en Redis.
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class ClavesCacheTest {

    @Test
    @DisplayName("listado de medicos: clave fija (RF-1)")
    void listadoMedicos() {
        assertEquals("medicos:listado", ClavesCache.listadoMedicos());
    }

    @Test
    @DisplayName("disponibilidad: especialidad + fecha AAAA-MM-DD (cambiado en T3, opcion B1)")
    void disponibilidad() {
        assertEquals("disponibilidad:CARDIOLOGIA:2026-11-15",
                ClavesCache.disponibilidad("CARDIOLOGIA", "2026-11-15"));
    }

    @Test
    @DisplayName("disponibilidad: rechaza especialidad o fecha invalidas")
    void disponibilidadFechaInvalida() {
        assertThrows(IllegalArgumentException.class, () -> ClavesCache.disponibilidad("", "2026-11-15"));
        assertThrows(IllegalArgumentException.class, () -> ClavesCache.disponibilidad(null, "2026-11-15"));
        assertThrows(IllegalArgumentException.class, () -> ClavesCache.disponibilidad("CARDIOLOGIA", "15/11/2026"));
        assertThrows(IllegalArgumentException.class, () -> ClavesCache.disponibilidad("CARDIOLOGIA", null));
    }

    @Test
    @DisplayName("fallos de login por IP (RF-5)")
    void loginFallos() {
        assertEquals("login:fail:10.0.0.8", ClavesCache.loginFallos("10.0.0.8"));
    }

    @Test
    @DisplayName("bloqueo de login por IP (RF-5)")
    void loginBloqueo() {
        assertEquals("login:block:10.0.0.8", ClavesCache.loginBloqueo("10.0.0.8"));
    }

    @Test
    @DisplayName("ticket del WebSocket de un solo uso (RF-6)")
    void ticketWebSocket() {
        assertEquals("ws:ticket:abc-123", ClavesCache.ticketWebSocket("abc-123"));
    }
}
