package med.voll.api.infra.email;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;

// CONSULTAS DE LA COLA DE AVISOS (spec 003, RF-7, RF-8, RF-18 y RNF).
public interface EnvioEmailRepository extends JpaRepository<EnvioEmail, Long> {

    // Trae de una vez la consulta y sus dos contactos para no depender de la
    // sesión de Hibernate al componer el email fuera de la transacción.
    @Query("""
            SELECT e FROM EnvioEmail e
            JOIN FETCH e.consulta c
            JOIN FETCH c.medico
            JOIN FETCH c.paciente
            WHERE e.estado = :estado
              AND e.proximoIntento <= :ahora
            ORDER BY e.proximoIntento ASC, e.id ASC
            """)
    List<EnvioEmail> buscarPendientesVencidos(@Param("estado") EstadoEnvio estado,
                                              @Param("ahora") LocalDateTime ahora,
                                              Pageable limite);

    @Query("""
            SELECT e FROM EnvioEmail e
            WHERE e.consulta.id = :consultaId
              AND e.tipo IN :tipos
              AND e.estado = :estado
            """)
    List<EnvioEmail> buscarPorConsultaYTiposEnEstado(@Param("consultaId") Long consultaId,
                                                     @Param("tipos") List<TipoEnvio> tipos,
                                                     @Param("estado") EstadoEnvio estado);

    // Evita duplicar el aviso de cancelación si la operación se repite (doble
    // clic o reenvío de la petición): el índice único también lo impediría, pero
    // así no se rompe la transacción de la cancelación.
    boolean existsByConsultaIdAndTipo(Long consultaId, TipoEnvio tipo);

    // Solo borra filas terminadas: las pendientes se conservan mientras el
    // aviso siga teniendo sentido (RNF de retención).
    @Modifying
    @Transactional
    @Query("""
            DELETE FROM EnvioEmail e
            WHERE e.terminadoEn IS NOT NULL
              AND e.terminadoEn < :limite
            """)
    int purgarTerminados(@Param("limite") LocalDateTime limite);
}
