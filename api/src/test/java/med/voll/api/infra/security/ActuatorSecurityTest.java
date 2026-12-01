package med.voll.api.infra.security;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// T11 de la spec 004 (RF-9, RF-11 y RF-12): reglas de Actuator.
// Necesita el contexto completo, como ConsultaControllerTest (MySQL real).
@SpringBootTest
@AutoConfigureMockMvc
class ActuatorSecurityTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    @DisplayName("actuator: health es publico y devuelve solo el estado")
    void healthPublicoConCuerpoMinimo() throws Exception {
        mockMvc.perform(get("/actuator/health"))
                .andExpect(status().isOk())
                .andExpect(content().json("{\"status\":\"UP\"}", true));
    }

    @Test
    @DisplayName("actuator: un token invalido no altera el health publico")
    void healthConTokenInvalidoSigueOk() throws Exception {
        mockMvc.perform(get("/actuator/health")
                        .header("Authorization", "Bearer token-invalido"))
                .andExpect(status().isOk())
                .andExpect(content().json("{\"status\":\"UP\"}", true));
    }

    @Test
    @DisplayName("actuator: info y metrics dan 401 si la peticion es anonima")
    void infoYmetricsAnonimoDevuelve401() throws Exception {
        for (String ruta : List.of("/actuator/info", "/actuator/metrics", "/actuator/metrics/jvm.memory.used")) {
            mockMvc.perform(get(ruta))
                    .andExpect(status().isUnauthorized());
        }
    }

    @Test
    @DisplayName("actuator: info y metrics dan 403 sin ROLE_ADMIN")
    void infoYmetricsRecepcionDevuelve403() throws Exception {
        for (String ruta : List.of("/actuator/info", "/actuator/metrics", "/actuator/metrics/jvm.memory.used")) {
            mockMvc.perform(get(ruta).with(user("recepcion").roles("RECEPCION")))
                    .andExpect(status().isForbidden());
        }
    }

    @Test
    @DisplayName("actuator: info y metrics dan 200 con ROLE_ADMIN")
    void infoYmetricsAdminDevuelve200() throws Exception {
        for (String ruta : List.of("/actuator/info", "/actuator/metrics", "/actuator/metrics/jvm.memory.used")) {
            mockMvc.perform(get(ruta).with(user("admin").roles("ADMIN")))
                    .andExpect(status().isOk());
        }
    }

    @Test
    @DisplayName("actuator: los endpoints no expuestos dan 404 tambien en anonimo")
    void noExpuestosDevuelven404() throws Exception {
        for (String ruta : List.of(
                "/actuator",
                "/actuator/env",
                "/actuator/beans",
                "/actuator/loggers",
                "/actuator/caches",
                "/actuator/threaddump",
                "/actuator/heapdump")) {
            mockMvc.perform(get(ruta))
                    .andExpect(status().isNotFound());
        }
    }
}
