package med.voll.api.infra.monitoring;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;
import org.springframework.validation.annotation.Validated;

// T9 de la spec 004 (RF-10). Configuracion del health de disco.
// application.properties las alimenta desde MONITORING_DISCO_MINIMO_PORCENTAJE
// (10 por defecto) y MONITORING_DISCO_RUTA (directorio de trabajo por defecto).
// Un valor fuera de 1..100 o una ruta en blanco impide el arranque.
@Component
@ConfigurationProperties(prefix = "monitoring.disco")
@Validated
@Getter
@Setter
public class MonitoringProperties {

    @Min(1)
    @Max(100)
    private int minimoPorcentaje = 10;

    @NotBlank
    private String ruta = ".";
}
