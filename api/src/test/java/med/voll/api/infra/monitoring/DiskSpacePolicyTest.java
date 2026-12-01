package med.voll.api.infra.monitoring;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

// T9 de la spec 004 (RF-10): el umbral de disco es una funcion pura y entera.
class DiskSpacePolicyTest {

    @Test
    @DisplayName("disco: el 10 % exacto cumple")
    void diezPorCientoExactoCumple() {
        assertTrue(DiskSpacePolicy.hayEspacioSuficiente(1_000, 100, 10));
    }

    @Test
    @DisplayName("disco: 9,99 % no cumple")
    void nueveComaNoventaYNueveNoCumple() {
        assertFalse(DiskSpacePolicy.hayEspacioSuficiente(10_000, 999, 10));
    }

    @Test
    @DisplayName("disco: un byte por debajo del 10 % no cumple")
    void unBytePorDebajoNoCumple() {
        assertFalse(DiskSpacePolicy.hayEspacioSuficiente(1_000, 99, 10));
    }

    @Test
    @DisplayName("disco: sin espacio libre no cumple")
    void ceroPorCientoNoCumple() {
        assertFalse(DiskSpacePolicy.hayEspacioSuficiente(1_000, 0, 10));
    }

    @Test
    @DisplayName("disco: total cero o negativo no cumple")
    void totalNoPositivoNoCumple() {
        assertFalse(DiskSpacePolicy.hayEspacioSuficiente(0, 0, 10));
        assertFalse(DiskSpacePolicy.hayEspacioSuficiente(-1, 0, 10));
    }

    @Test
    @DisplayName("disco: libre negativo no cumple")
    void libreNegativoNoCumple() {
        assertFalse(DiskSpacePolicy.hayEspacioSuficiente(1_000, -1, 10));
    }

    @Test
    @DisplayName("disco: umbral 1 %")
    void umbralUno() {
        assertTrue(DiskSpacePolicy.hayEspacioSuficiente(1_000, 10, 1));
        assertFalse(DiskSpacePolicy.hayEspacioSuficiente(1_000, 9, 1));
    }

    @Test
    @DisplayName("disco: umbral 100 % exige el total libre")
    void umbralCien() {
        assertTrue(DiskSpacePolicy.hayEspacioSuficiente(1_000, 1_000, 100));
        assertFalse(DiskSpacePolicy.hayEspacioSuficiente(1_000, 999, 100));
    }

    @Test
    @DisplayName("disco: volumenes grandes no desbordan aunque se multipliquen por 100")
    void volumenesGrandesNoDesbordan() {
        long total = 9_000_000_000_000_000_000L;
        long libreExacto = 900_000_000_000_000_000L;
        assertTrue(DiskSpacePolicy.hayEspacioSuficiente(total, libreExacto, 10));
        assertFalse(DiskSpacePolicy.hayEspacioSuficiente(total, libreExacto - 1, 10));
    }
}
