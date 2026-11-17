package med.voll.api.infra.cache;

// DEGRADACION Y RECUPERACION DEL GATEWAY REDIS (RF-3, RF-4, RF-10).
// No se usa un servidor Redis de prueba (la constitucion no permite instalar
// dependencias de test extra): se inyecta un StringRedisTemplate simulado que
// lanza excepciones, como si Redis estuviera caido.
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

import java.time.Duration;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class RedisCacheGatewayTest {

    @SuppressWarnings("unchecked")
    private final ValueOperations<String, String> valores = mock(ValueOperations.class);

    private final StringRedisTemplate redis = mock(StringRedisTemplate.class);
    private final RedisCacheGateway gateway = new RedisCacheGateway(redis);

    private void redisCaido() throws Exception {
        when(redis.opsForValue()).thenReturn(valores);
        when(valores.get(anyString())).thenThrow(new IllegalStateException("conection refused"));
        when(valores.getAndDelete(anyString())).thenThrow(new IllegalStateException("connection refused"));
        when(valores.increment(anyString())).thenThrow(new IllegalStateException("connection refused"));
        when(valores.setIfAbsent(anyString(), anyString(), any(Duration.class)))
                .thenThrow(new IllegalStateException("connection refused"));
        doThrow(new IllegalStateException("connection refused"))
                .when(valores).set(anyString(), anyString(), any(Duration.class));
        when(redis.keys(anyString())).thenThrow(new IllegalStateException("connection refused"));
    }

    @Test
    @DisplayName("con Redis arriba: obtener devuelve el valor y esta disponible (RF-1)")
    void obtenerOk() {
        when(redis.opsForValue()).thenReturn(valores);
        when(valores.get("medicos:listado")).thenReturn("el-json");

        assertEquals("el-json", gateway.obtener("medicos:listado"));
        assertTrue(gateway.estaDisponible());
    }

    @Test
    @DisplayName("con Redis caido: obtener devuelve null y marca degradado, sin lanzar (RF-3)")
    void degradacion() throws Exception {
        redisCaido();

        assertNull(gateway.obtener("medicos:listado"));
        assertFalse(gateway.estaDisponible());
    }

    @Test
    @DisplayName("recuperacion perezosa: caido y luego arriba vuelve a disponible (RF-4)")
    void recuperacion() throws Exception {
        redisCaido();
        gateway.obtener("clave");

        // Redis vuelve: el siguiente obtener debe recuperar el estado (sin hilo
        // vigilante). doReturn para no invocar el stub que lanza.
        doReturn("valor").when(valores).get("clave");
        assertEquals("valor", gateway.obtener("clave"));
        assertTrue(gateway.estaDisponible());
    }

    @Test
    @DisplayName("guardar con TTL no lanza aunque Redis este caido (RF-3, RF-10)")
    void guardarEnDegradado() throws Exception {
        redisCaido();

        assertDoesNotThrow(() -> gateway.guardar("clave", "valor", 600));
        assertFalse(gateway.estaDisponible());
    }

    @Test
    @DisplayName("guardar usa el TTL recibido (RF-10: TTL de seguridad 10 min)")
    void guardarConTtl() {
        when(redis.opsForValue()).thenReturn(valores);

        gateway.guardar("clave", "valor", 600);

        verify(valores).set("clave", "valor", Duration.ofSeconds(600));
        assertTrue(gateway.estaDisponible());
    }

    @Test
    @DisplayName("incrementar devuelve -1 en degradado (RF-3)")
    void incrementarDegradado() throws Exception {
        redisCaido();

        assertEquals(-1, gateway.incrementar("login:fail:1.2.3.4", 900));
    }

    @Test
    @DisplayName("guardarSiAusente devuelve null en degradado y Boolean con Redis arriba (RF-6)")
    void guardarSiAusente() throws Exception {
        redisCaido();
        assertNull(gateway.guardarSiAusente("ws:ticket:x", "usuario", 60));

        doReturn(Boolean.TRUE).when(valores).setIfAbsent("ws:ticket:x", "usuario", Duration.ofSeconds(60));
        assertEquals(Boolean.TRUE, gateway.guardarSiAusente("ws:ticket:x", "usuario", 60));
    }

    @Test
    @DisplayName("invalidarPrefijo borra las claves del prefijo (RF-2)")
    void invalidarPrefijo() {
        when(redis.keys("medicos:*")).thenReturn(Set.of("medicos:listado", "medicos:detalle:1"));
        gateway.invalidarPrefijo("medicos");

        verify(redis).delete(Set.of("medicos:listado", "medicos:detalle:1"));
    }

    @Test
    @DisplayName("invalidarPrefijo no lanza en degradado (RF-2: el TTL es la red de seguridad)")
    void invalidarPrefijoDegradado() throws Exception {
        redisCaido();

        assertDoesNotThrow(() -> gateway.invalidarPrefijo("medicos"));
    }

    @Test
    @DisplayName("keys() null no rompe la invalidacion")
    void invalidarPrefijoKeysNull() {
        when(redis.keys(anyString())).thenReturn(null);

        assertDoesNotThrow(() -> gateway.invalidarPrefijo("medicos"));
    }
}
