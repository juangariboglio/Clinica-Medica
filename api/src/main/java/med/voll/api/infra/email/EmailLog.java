package med.voll.api.infra.email;

import med.voll.api.consulta.Consulta;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

// REGISTRO DE LOS INTENTOS DE ENVÍO (spec 003, RF-17).
// Una línea por intento o cambio de estado, sin el cuerpo del email ni
// credenciales. El log es auxiliar: quien llama no debe romperse si falla.
@Component
public class EmailLog {

    private static final Logger log = LoggerFactory.getLogger(EmailLog.class);

    public void registrar(EnvioEmail envio, String resultado, String motivo) {
        Consulta consulta = envio.getConsulta();
        log.info("Aviso email: fecha={} consulta={} tipo={} destinatario={} direccion={} intento={} resultado={} motivo={}",
                envio.getActualizadoEn(),
                consulta == null ? null : consulta.getId(),
                envio.getTipo(),
                envio.getDestinatario(),
                envio.getDireccion(),
                envio.getIntentos(),
                resultado,
                motivo == null ? "" : motivo);
    }
}
