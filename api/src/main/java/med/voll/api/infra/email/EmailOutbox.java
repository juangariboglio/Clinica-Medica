package med.voll.api.infra.email;

import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.util.List;

// OPERACIONES SOBRE LA COLA PERSISTENTE DE AVISOS (spec 003, RF-7, RF-8,
// RF-18 y RNF). No decide qué se envía: eso es del procesador.
@Component
public class EmailOutbox {

    // Las filas terminadas se conservan 30 días como máximo (RNF de retención).
    static final int DIAS_RETENCION = 30;

    private final EnvioEmailRepository repository;

    public EmailOutbox(EnvioEmailRepository repository) {
        this.repository = repository;
    }

    // Pendientes cuyo momento de envío ya llegó, como máximo 10 por ciclo.
    public List<EnvioEmail> vencidos(LocalDateTime ahora) {
        Pageable limite = PageRequest.of(0, ReglasDeEnvio.LIMITE_POR_CICLO);
        return repository.buscarPendientesVencidos(EstadoEnvio.PENDIENTE, ahora, limite);
    }

    public EnvioEmail guardar(EnvioEmail envio) {
        return repository.save(envio);
    }

    // Purga solo las filas terminadas (entregadas, fallidas o descartadas).
    public int purgarTerminados(LocalDateTime ahora) {
        return repository.purgarTerminados(ahora.minusDays(DIAS_RETENCION));
    }
}
