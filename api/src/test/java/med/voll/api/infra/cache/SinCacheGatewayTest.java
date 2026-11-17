package med.voll.api.infra.cache;

// EL MODO DEGRADADO SIN CACHE (RF-3): todas las operaciones son no-op seguras
// y el estado siempre es INDISPONIBLE.
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;

class SinCacheGatewayTest {

    private final SinCacheGateway gateway = new SinCacheGateway();

    @Test
    @DisplayName("nunca esta disponible (RF-3)")
    void estado() {
        assertFalse(gateway.estaDisponible());
    }

    @Test
    @DisplayName("todas las operaciones devuelven valores vacios sin lanzar")
    void operacionesNoOp() {
        assertNull(gateway.obtener("clave"));
        assertNull(gateway.obtenerYEliminar("clave"));
        assertNull(gateway.guardarSiAusente("clave", "valor", 600));
        assertEquals(-1, gateway.incrementar("clave", 600));
    }

    @Test
    @DisplayName("escrituras e invalidaciones son no-op sin lanzar")
    void escriturasNoOp() {
        gateway.guardar("clave", "valor", 600);
        gateway.eliminar("clave");
        gateway.invalidarPrefijo("prefijo");
    }
}
