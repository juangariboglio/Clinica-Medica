package med.voll.api.infra.email;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;

// MIGRACIÓN V10 (spec 003, RF-6 a RF-10 y RNF de retención).
// Se comprueba el contrato del esquema sin necesitar MySQL: la aplicación
// real lo valida al arrancar con Flyway.
class MigracionEnviosEmailTest {

    @Test
    @DisplayName("V10 crea envios_email con FK, índice único por consulta/tipo/destinatario e índices de cola")
    void migracionCreaLaTablaYLosIndices() throws IOException {
        String sql = leer("db/migration/V10__create-table-envios-email.sql");

        assertThat(sql)
                .contains("CREATE TABLE envios_email")
                .contains("consulta_id BIGINT NOT NULL")
                .contains("CONSTRAINT fk_envios_email_consulta_id FOREIGN KEY (consulta_id) REFERENCES consultas(id)")
                .contains("UNIQUE (consulta_id, tipo, destinatario)")
                .contains("CREATE INDEX idx_envios_email_estado_proximo_intento")
                .contains("CREATE INDEX idx_envios_email_terminado_en");
    }

    @Test
    @DisplayName("V10 solo añade: no altera ni borra tablas existentes")
    void migracionSoloAnade() throws IOException {
        String sql = leer("db/migration/V10__create-table-envios-email.sql").toUpperCase();

        assertThat(sql).doesNotContain("ALTER TABLE", "DROP TABLE", "TRUNCATE");
    }

    private static String leer(String ruta) throws IOException {
        try (InputStream entrada = MigracionEnviosEmailTest.class.getClassLoader().getResourceAsStream(ruta)) {
            assertThat(entrada).as("recurso %s en el classpath", ruta).isNotNull();
            return new String(entrada.readAllBytes(), StandardCharsets.UTF_8);
        }
    }
}
