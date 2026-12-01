package med.voll.api.infra.monitoring;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.file.FileStore;
import java.nio.file.Files;
import java.nio.file.Path;

// T10 de la spec 004 (RF-10 y RNF-11). Indicador propio que sustituye al de
// Spring Boot (mismo nombre de bean, asi el autoconfigurado se retira) y mide
// el porcentaje libre de la ruta configurada. Una sola lectura por consulta y,
// si no se puede medir, queda UP para no tumbar el servicio por el health.
@Component
public class DiskSpaceHealthIndicator implements HealthIndicator {

    private final MonitoringProperties properties;
    private final FileStoreResolver resolver;

    @Autowired
    public DiskSpaceHealthIndicator(MonitoringProperties properties) {
        this(properties, ruta -> Files.getFileStore(Path.of(ruta)));
    }

    DiskSpaceHealthIndicator(MonitoringProperties properties, FileStoreResolver resolver) {
        this.properties = properties;
        this.resolver = resolver;
    }

    @Override
    public Health health() {
        try {
            FileStore store = resolver.resolve(properties.getRuta());
            long total = store.getTotalSpace();
            long libre = store.getUsableSpace();
            boolean suficiente = DiskSpacePolicy.hayEspacioSuficiente(
                    total, libre, properties.getMinimoPorcentaje());
            return suficiente ? Health.up().build() : Health.down().build();
        } catch (Exception ex) {
            // RNF-11: un fallo de medicion no cambia el agregado.
            return Health.up().build();
        }
    }

    @FunctionalInterface
    interface FileStoreResolver {
        FileStore resolve(String ruta) throws IOException;
    }
}
