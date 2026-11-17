package med.voll.api.infra.cache;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

// MODO DEGRADADO (RF-3): implementacion "sin cache" que se usa cuando
// app.cache.enabled no es true (desarrollo, tests, o shell con Redis caido).
// Todas las operaciones son no-op seguras: el resto de la app lee de la base
// de datos y funciona exactamente como en la v0.1.0.
@Component
@ConditionalOnProperty(name = "app.cache.enabled", havingValue = "false", matchIfMissing = true)
public class SinCacheGateway implements CacheGateway {

    @Override
    public String obtener(String clave) {
        return null;
    }

    @Override
    public void guardar(String clave, String valor, long ttlSegundos) {
        // no-op
    }

    @Override
    public long incrementar(String clave, long ttlSegundos) {
        return -1;
    }

    @Override
    public Boolean guardarSiAusente(String clave, String valor, long ttlSegundos) {
        return null;
    }

    @Override
    public String obtenerYEliminar(String clave) {
        return null;
    }

    @Override
    public void eliminar(String clave) {
        // no-op
    }

    @Override
    public void invalidarPrefijo(String prefijo) {
        // no-op
    }

    @Override
    public boolean estaDisponible() {
        return false;
    }
}
