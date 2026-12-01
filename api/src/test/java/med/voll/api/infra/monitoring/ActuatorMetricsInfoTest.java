package med.voll.api.infra.monitoring;

import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// T12 de la spec 004 (RF-13): info acotada y metricas con plantillas de ruta.
// Levanta el servidor real para que las peticiones queden observadas por Micrometer
// y despues consulta el endpoint de metricas con un ADMIN.
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureMockMvc
class ActuatorMetricsInfoTest {

    @Autowired
    private MockMvc mockMvc;

    @Value("${local.server.port}")
    private int puerto;

    private final HttpClient http = HttpClient.newHttpClient();

    @Test
    @DisplayName("info: solo build, con nombre, version y fecha ISO-8601 UTC")
    void infoSoloBuild() throws Exception {
        String json = mockMvc.perform(get("/actuator/info")
                        .with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.build.name").value("api"))
                .andExpect(jsonPath("$.build.version").isNotEmpty())
                .andExpect(jsonPath("$.build.time").value(
                        org.hamcrest.Matchers.matchesPattern("\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z")))
                .andExpect(jsonPath("$.git").doesNotExist())
                .andExpect(jsonPath("$.env").doesNotExist())
                .andExpect(jsonPath("$.java").doesNotExist())
                .andReturn().getResponse().getContentAsString();

        Map<String, Object> documento = JsonPath.read(json, "$");
        assertEquals(Set.of("build"), documento.keySet(), "info solo debe traer el bloque build");
    }

    @Test
    @DisplayName("metricas: una ruta desconocida se etiqueta NOT_FOUND y no filtra la URL")
    void metricasConPlantillaYNotFound() throws Exception {
        HttpResponse<String> desconocida = pedir("/actuator/no-existe-123");
        assertEquals(404, desconocida.statusCode(), () -> "cuerpo: " + desconocida.body());
        assertEquals(200, pedir("/actuator/health").statusCode());

        String json = mockMvc.perform(get("/actuator/metrics/http.server.requests")
                        .with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("http.server.requests"))
                .andReturn().getResponse().getContentAsString();

        List<Map<String, Object>> etiquetas = JsonPath.read(json, "$.availableTags");
        Map<String, Object> etiquetaUri = etiquetas.stream()
                .filter(etiqueta -> "uri".equals(etiqueta.get("tag")))
                .findFirst()
                .orElseThrow(() -> new AssertionError("la metrica debe traer la etiqueta uri"));

        List<String> valores = (List<String>) etiquetaUri.get("values");
        assertTrue(valores.contains("NOT_FOUND"), () -> "valores uri: " + valores);
        assertTrue(valores.contains("/actuator/health"), () -> "valores uri: " + valores);
        assertFalse(valores.stream().anyMatch(valor -> valor.contains("no-existe-123")),
                "la URL desconocida no debe aparecer literal en las etiquetas");
        assertFalse(valores.stream().anyMatch(valor -> valor.matches(".*\\d{3,}.*")),
                "las etiquetas no deben exponer identificadores numericos");
    }

    private HttpResponse<String> pedir(String ruta) throws Exception {
        HttpRequest peticion = HttpRequest.newBuilder(
                        URI.create("http://127.0.0.1:" + puerto + ruta))
                .GET()
                .build();
        return http.send(peticion, HttpResponse.BodyHandlers.ofString());
    }
}
