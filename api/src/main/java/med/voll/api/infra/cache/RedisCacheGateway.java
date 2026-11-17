package med.voll.api.infra.cache;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.Set;

// GATEWAY REAL SOBRE REDIS (Lettuce, spring-boot-starter-data-redis).
// Captura TODA excepcion: si Redis cae, el llamador solo ve "vacio" (RF-3) y
// el estado queda degradado; la RECUPERACION es perezosa (RF-4): en cuanto una
// operacion vuelve a funcionar, se marca disponible y se loguea. Sin hilo
// vigilante: Lettuce ya reintenta la conexion por su cuenta.
//
// Solo se activa con app.cache.enabled=true (perfil desktop); en desarrollo y
// en tests el bean es SinCacheGateway (app.cache.enabled ausente = false).
@Component
@ConditionalOnProperty(name = "app.cache.enabled", havingValue = "true")
public class RedisCacheGateway implements CacheGateway {

    private static final Logger log = LoggerFactory.getLogger(RedisCacheGateway.class);

    private final StringRedisTemplate redis;

    // Estado compartido entre hilos de peticiones
    private volatile boolean degradado;

    public RedisCacheGateway(StringRedisTemplate redis) {
        this.redis = redis;
    }

    @Override
    public String obtener(String clave) {
        try {
            var valor = redis.opsForValue().get(clave);
            marcarDisponible();
            return valor;
        } catch (Exception e) {
            marcarDegradado(e);
            return null;
        }
    }

    @Override
    public void guardar(String clave, String valor, long ttlSegundos) {
        try {
            redis.opsForValue().set(clave, valor, Duration.ofSeconds(ttlSegundos));
            marcarDisponible();
        } catch (Exception e) {
            marcarDegradado(e);
        }
    }

    @Override
    public long incrementar(String clave, long ttlSegundos) {
        try {
            var resultado = redis.opsForValue().increment(clave);
            if (resultado == null) {
                marcarDegradado(null);
                return -1;
            }
            if (resultado == 1) {
                // ventana fija desde el PRIMER fallo: los siguientes no renuevan el TTL
                redis.expire(clave, Duration.ofSeconds(ttlSegundos));
            }
            marcarDisponible();
            return resultado;
        } catch (Exception e) {
            marcarDegradado(e);
            return -1;
        }
    }

    @Override
    public Boolean guardarSiAusente(String clave, String valor, long ttlSegundos) {
        try {
            var creado = redis.opsForValue().setIfAbsent(clave, valor, Duration.ofSeconds(ttlSegundos));
            marcarDisponible();
            return creado;
        } catch (Exception e) {
            marcarDegradado(e);
            return null;
        }
    }

    @Override
    public String obtenerYEliminar(String clave) {
        try {
            var usuario = redis.opsForValue().getAndDelete(clave);
            marcarDisponible();
            return usuario;
        } catch (Exception e) {
            marcarDegradado(e);
            return null;
        }
    }

    @Override
    public void eliminar(String clave) {
        try {
            redis.delete(clave);
            marcarDisponible();
        } catch (Exception e) {
            marcarDegradado(e);
        }
    }

    @Override
    public void invalidarPrefijo(String prefijo) {
        try {
            // Las claves separan los niveles con ":" (medicos:*, login:*...);
            // "prefijo:*" es mas preciso que un prefijo de texto suelto
            Set<String> claves = redis.keys(prefijo + ":*");
            if (claves != null && !claves.isEmpty()) {
                redis.delete(claves);
            }
            marcarDisponible();
        } catch (Exception e) {
            // ERROR: invalidacion fallida; el TTL de seguridad (10 min) es la
            // red de seguridad para que no se sirvan datos viejos para siempre
            log.error("Invalidacion de cache fallida para el prefijo {}: {}", prefijo, e.getMessage());
            marcarDegradado(e);
        }
    }

    @Override
    public boolean estaDisponible() {
        return !degradado;
    }

    private void marcarDegradado(Exception e) {
        if (!degradado) {
            log.warn("CACHE DEGRADADA: Redis no responde, la app sigue sin cache. Motivo: {}",
                    e == null ? "respuesta nula" : e.getMessage());
        }
        degradado = true;
    }

    private void marcarDisponible() {
        if (degradado) {
            log.warn("CACHE RECUPERADA: Redis vuelve a responder");
        }
        degradado = false;
    }
}
