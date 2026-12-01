package med.voll.api.infra.monitoring;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.Status;

import java.io.IOException;
import java.nio.file.FileStore;
import java.nio.file.Path;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

// T10 de la spec 004 (RF-10 y RNF-11): el indicador solo mide y delega.
class DiskSpaceHealthIndicatorTest {

    private static MonitoringProperties propiedades(String ruta, int minimo) {
        MonitoringProperties props = new MonitoringProperties();
        props.setRuta(ruta);
        props.setMinimoPorcentaje(minimo);
        return props;
    }

    @Test
    @DisplayName("disco: con espacio suficiente el indicador queda UP")
    void espacioSuficiente() throws IOException {
        FileStore store = mock(FileStore.class);
        when(store.getTotalSpace()).thenReturn(1_000L);
        when(store.getUsableSpace()).thenReturn(500L);

        DiskSpaceHealthIndicator indicador = new DiskSpaceHealthIndicator(
                propiedades("/app/data", 10), ruta -> store);

        Health health = indicador.health();

        assertEquals(Status.UP, health.getStatus());
        assertTrue(health.getDetails().isEmpty());
    }

    @Test
    @DisplayName("disco: por debajo del umbral el indicador queda DOWN")
    void porDebajoDelUmbral() throws IOException {
        FileStore store = mock(FileStore.class);
        when(store.getTotalSpace()).thenReturn(1_000L);
        when(store.getUsableSpace()).thenReturn(99L);

        DiskSpaceHealthIndicator indicador = new DiskSpaceHealthIndicator(
                propiedades("/app/data", 10), ruta -> store);

        Health health = indicador.health();

        assertEquals(Status.DOWN, health.getStatus());
        assertTrue(health.getDetails().isEmpty());
    }

    @Test
    @DisplayName("disco: el borde exacto del 10 % queda UP")
    void bordeExactoDelegaEnLaPolitica() throws IOException {
        FileStore store = mock(FileStore.class);
        when(store.getTotalSpace()).thenReturn(1_000L);
        when(store.getUsableSpace()).thenReturn(100L);

        DiskSpaceHealthIndicator indicador = new DiskSpaceHealthIndicator(
                propiedades("/app/data", 10), ruta -> store);

        assertEquals(Status.UP, indicador.health().getStatus());
    }

    @Test
    @DisplayName("disco: mide una sola vez la ruta configurada")
    void mideUnaSolaVezLaRutaConfigurada() throws IOException {
        FileStore store = mock(FileStore.class);
        when(store.getTotalSpace()).thenReturn(1_000L);
        when(store.getUsableSpace()).thenReturn(500L);

        DiskSpaceHealthIndicator.FileStoreResolver resolver = mock(
                DiskSpaceHealthIndicator.FileStoreResolver.class);
        when(resolver.resolve("/app/data")).thenReturn(store);

        DiskSpaceHealthIndicator indicador = new DiskSpaceHealthIndicator(
                propiedades("/app/data", 10), resolver);
        indicador.health();

        verify(resolver, times(1)).resolve("/app/data");
        verify(store, times(1)).getTotalSpace();
        verify(store, times(1)).getUsableSpace();
    }

    @Test
    @DisplayName("disco: si no puede medir queda UP (RNF-11)")
    void siNoPuedeMedirQuedaUp() {
        DiskSpaceHealthIndicator indicador = new DiskSpaceHealthIndicator(
                propiedades("/app/data", 10), ruta -> {
                    throw new IOException("no medible");
                });

        Health health = indicador.health();

        assertEquals(Status.UP, health.getStatus());
        assertTrue(health.getDetails().isEmpty());
    }

    @Test
    @DisplayName("disco: una ruta inexistente no tumba el health")
    void rutaInexistenteQuedaUp() {
        String ruta = Path.of(System.getProperty("java.io.tmpdir"),
                "vollmed-no-existe-" + UUID.randomUUID()).toString();
        DiskSpaceHealthIndicator indicador = new DiskSpaceHealthIndicator(
                propiedades(ruta, 10));

        Health health = indicador.health();

        assertEquals(Status.UP, health.getStatus());
        assertTrue(health.getDetails().isEmpty());
    }
}
