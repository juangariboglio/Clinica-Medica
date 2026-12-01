package med.voll.api.infra.monitoring;

import jakarta.validation.Validation;
import jakarta.validation.Validator;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

// T9 de la spec 004 (RF-10): configuracion del umbral de disco validada.
class MonitoringPropertiesTest {

    private final Validator validator = Validation.buildDefaultValidatorFactory().getValidator();

    @Test
    @DisplayName("monitoreo: valores por defecto (10 % y directorio de trabajo)")
    void valoresPorDefecto() {
        MonitoringProperties props = new MonitoringProperties();
        assertEquals(10, props.getMinimoPorcentaje());
        assertEquals(".", props.getRuta());
        assertTrue(validator.validate(props).isEmpty());
    }

    @Test
    @DisplayName("monitoreo: umbral fuera de 1..100 no es valido")
    void umbralFueraDeRango() {
        MonitoringProperties cero = new MonitoringProperties();
        cero.setMinimoPorcentaje(0);
        assertFalse(validator.validate(cero).isEmpty());

        MonitoringProperties alto = new MonitoringProperties();
        alto.setMinimoPorcentaje(101);
        assertFalse(validator.validate(alto).isEmpty());
    }

    @Test
    @DisplayName("monitoreo: los limites 1 y 100 si son validos")
    void limitesValidos() {
        MonitoringProperties uno = new MonitoringProperties();
        uno.setMinimoPorcentaje(1);
        assertTrue(validator.validate(uno).isEmpty());

        MonitoringProperties cien = new MonitoringProperties();
        cien.setMinimoPorcentaje(100);
        assertTrue(validator.validate(cien).isEmpty());
    }

    @Test
    @DisplayName("monitoreo: una ruta en blanco no es valida")
    void rutaEnBlancoNoEsValida() {
        MonitoringProperties props = new MonitoringProperties();
        props.setRuta("   ");
        assertFalse(validator.validate(props).isEmpty());
    }
}
