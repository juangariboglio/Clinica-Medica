package med.voll.api.infra.email;

import med.voll.api.Especialidad;
import med.voll.api.consulta.Consulta;
import med.voll.api.consulta.ConsultaRepository;
import med.voll.api.medico.Medico;
import med.voll.api.medico.MedicoRepository;
import med.voll.api.model.Direccion;
import med.voll.api.paciente.Paciente;
import med.voll.api.paciente.PacienteRepository;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

// INTEGRACIÓN REAL CON MYSQL (spec 003, RF-6 a RF-10 y RNF).
// Desactivada por defecto: la suite normal no depende de MySQL. Se lanza a
// propósito con -Dvollmed.it=true -Dtest=EncoladoEmailIntegrationIT.
@SpringBootTest
@ActiveProfiles("test")
@Transactional
@EnabledIfSystemProperty(named = "vollmed.it", matches = "true")
class EncoladoEmailIntegrationIT {

    @Autowired
    private NotificacionConsultaService notificacion;
    @Autowired
    private EnvioEmailRepository envios;
    @Autowired
    private EmailOutbox outbox;
    @Autowired
    private ConsultaRepository consultas;
    @Autowired
    private MedicoRepository medicos;
    @Autowired
    private PacienteRepository pacientes;
    @Autowired
    private EntityManager em;

    @Test
    @DisplayName("agendar persiste las cuatro filas y la FK las ata a la consulta")
    void agendarPersisteCuatroFilas() {
        Consulta consulta = consultaPersistida();

        notificacion.notificarAgendamiento(consulta);

        List<EnvioEmail> filas = envios.buscarPorConsultaYTiposEnEstado(consulta.getId(),
                List.of(TipoEnvio.AGENDAMIENTO, TipoEnvio.RECORDATORIO), EstadoEnvio.PENDIENTE);
        assertThat(filas).hasSize(4);
        assertThat(filas).allMatch(fila -> fila.getConsulta().getId().equals(consulta.getId()));
    }

    @Test
    @DisplayName("el índice único impide duplicar el mismo aviso para consulta, tipo y destinatario")
    void indiceUnicoImpideDuplicados() {
        Consulta consulta = consultaPersistida();
        LocalDateTime ahora = LocalDateTime.now();
        EnvioEmail primero = new EnvioEmail(consulta, TipoEnvio.CANCELACION, Destinatario.PACIENTE,
                "paciente-it@example.com", ahora, ahora);
        envios.saveAndFlush(primero);

        EnvioEmail duplicado = new EnvioEmail(consulta, TipoEnvio.CANCELACION, Destinatario.PACIENTE,
                "paciente-it@example.com", ahora, ahora);

        assertThatThrownBy(() -> envios.saveAndFlush(duplicado))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("la FK impide borrar una consulta con avisos encolados")
    void fkImpideBorrarConsultaConAvisos() {
        Consulta consulta = consultaPersistida();
        LocalDateTime ahora = LocalDateTime.now();
        envios.saveAndFlush(new EnvioEmail(consulta, TipoEnvio.AGENDAMIENTO, Destinatario.MEDICO,
                "medico-it@example.com", ahora, ahora));

        // Se vacía el contexto para que el fallo venga de la FK en MySQL y no de
        // la comprobación de Hibernate sobre la entidad aún gestionada.
        em.clear();
        Consulta recargada = consultas.findById(consulta.getId()).orElseThrow();

        assertThatThrownBy(() -> {
            consultas.delete(recargada);
            consultas.flush();
        }).isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("la purga borra terminados de más de 30 días y conserva recientes y pendientes antiguos")
    void purgaSoloTerminadosAntiguos() {
        Consulta consulta = consultaPersistida();
        LocalDateTime ahora = LocalDateTime.now();
        EnvioEmail antiguoTerminado = envios.saveAndFlush(new EnvioEmail(consulta,
                TipoEnvio.AGENDAMIENTO, Destinatario.PACIENTE, "paciente-it@example.com",
                ahora.minusDays(40), ahora.minusDays(40)));
        antiguoTerminado.marcarEntregado(ahora.minusDays(40));
        EnvioEmail recienteTerminado = envios.saveAndFlush(new EnvioEmail(consulta,
                TipoEnvio.RECORDATORIO, Destinatario.PACIENTE, "paciente-it@example.com",
                ahora.minusDays(2), ahora.minusDays(2)));
        recienteTerminado.marcarEntregado(ahora.minusDays(2));
        // Un pendiente antiguo (cita a más de 30 días) no se purga nunca.
        EnvioEmail pendienteAntiguo = envios.saveAndFlush(new EnvioEmail(consulta,
                TipoEnvio.CANCELACION, Destinatario.MEDICO, "medico-it@example.com",
                ahora.minusDays(40), ahora.minusDays(40)));

        int borrados = outbox.purgarTerminados(ahora);

        assertThat(borrados).isEqualTo(1);
        em.flush();
        em.clear();
        assertThat(envios.findById(antiguoTerminado.getId())).isEmpty();
        assertThat(envios.findById(recienteTerminado.getId())).isPresent();
        assertThat(envios.findById(pendienteAntiguo.getId())).isPresent();
    }

    private Consulta consultaPersistida() {
        String sufijo = String.valueOf(System.nanoTime());
        String dni = "IT-" + sufijo.substring(Math.max(0, sufijo.length() - 6));
        Medico medico = medicos.save(new Medico(null, "Dra. IT", "medico-it-" + sufijo + "@example.com",
                dni, "611111111", Especialidad.CARDIOLOGIA, direccion(), true));
        Paciente paciente = pacientes.save(new Paciente(null, "Paciente IT",
                "paciente-it-" + sufijo + "@example.com", "600000000", dni, direccion(), true));
        return consultas.save(new Consulta(null, medico, paciente, LocalDateTime.now().plusDays(3), null));
    }

    private static Direccion direccion() {
        return new Direccion("Calle IT", "1", null, "Ciudad IT", "Distrito IT");
    }
}
