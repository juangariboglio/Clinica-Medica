-- COLA DE AVISOS POR EMAIL (spec 003)
-- No guarda el cuerpo del email: solo la referencia a la consulta y el estado.
CREATE TABLE envios_email (
    id BIGINT NOT NULL AUTO_INCREMENT,
    consulta_id BIGINT NOT NULL,
    tipo VARCHAR(20) NOT NULL,
    destinatario VARCHAR(20) NOT NULL,
    direccion VARCHAR(254) NOT NULL,
    estado VARCHAR(20) NOT NULL,
    intentos INT NOT NULL DEFAULT 0,
    enviar_desde DATETIME NOT NULL,
    proximo_intento DATETIME NOT NULL,
    motivo VARCHAR(500),
    creado_en DATETIME(6) NOT NULL,
    actualizado_en DATETIME(6) NOT NULL,
    terminado_en DATETIME(6),

    PRIMARY KEY (id),
    CONSTRAINT fk_envios_email_consulta_id FOREIGN KEY (consulta_id) REFERENCES consultas(id),
    CONSTRAINT uk_envios_email_consulta_tipo_destinatario UNIQUE (consulta_id, tipo, destinatario)
);

CREATE INDEX idx_envios_email_estado_proximo_intento ON envios_email (estado, proximo_intento);
CREATE INDEX idx_envios_email_terminado_en ON envios_email (terminado_en);
