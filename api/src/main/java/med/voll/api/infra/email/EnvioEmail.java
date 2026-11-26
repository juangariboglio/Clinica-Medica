package med.voll.api.infra.email;

import jakarta.persistence.*;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import med.voll.api.consulta.Consulta;

import java.time.LocalDateTime;

// COLA PERSISTENTE DE AVISOS (spec 003). No guarda el cuerpo del email:
// se genera al enviar desde la consulta y la configuración (RNF de privacidad).
@Table(name = "envios_email")
@Entity(name = "EnvioEmail")
@Getter
@NoArgsConstructor
@EqualsAndHashCode(of = "id")
public class EnvioEmail {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "consulta_id", nullable = false)
    private Consulta consulta;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private TipoEnvio tipo;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Destinatario destinatario;

    @Column(nullable = false, length = 254)
    private String direccion;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private EstadoEnvio estado;

    @Column(nullable = false)
    private int intentos;

    // Momento a partir del cual el aviso puede salir (el recordatorio nace con
    // fecha futura, RF-3/RF-4).
    @Column(name = "enviar_desde", nullable = false)
    private LocalDateTime enviarDesde;

    @Column(name = "proximo_intento", nullable = false)
    private LocalDateTime proximoIntento;

    @Column(length = 500)
    private String motivo;

    @Column(name = "creado_en", nullable = false)
    private LocalDateTime creadoEn;

    @Column(name = "actualizado_en", nullable = false)
    private LocalDateTime actualizadoEn;

    // Marca el paso a un estado terminal; la purga de 30 días se apoya en ella.
    @Column(name = "terminado_en")
    private LocalDateTime terminadoEn;

    public EnvioEmail(Consulta consulta, TipoEnvio tipo, Destinatario destinatario, String direccion,
                      LocalDateTime enviarDesde, LocalDateTime creadoEn) {
        this.consulta = consulta;
        this.tipo = tipo;
        this.destinatario = destinatario;
        this.direccion = direccion;
        this.estado = EstadoEnvio.PENDIENTE;
        this.intentos = 0;
        this.enviarDesde = enviarDesde;
        this.proximoIntento = enviarDesde;
        this.creadoEn = creadoEn;
        this.actualizadoEn = creadoEn;
    }

    public void registrarErrorTemporal(String motivo, LocalDateTime proximoIntento, LocalDateTime ahora) {
        this.intentos++;
        this.motivo = motivo;
        this.proximoIntento = proximoIntento;
        this.actualizadoEn = ahora;
    }

    public void marcarEntregado(LocalDateTime ahora) {
        this.intentos++;
        this.estado = EstadoEnvio.ENTREGADO;
        this.motivo = null;
        this.actualizadoEn = ahora;
        this.terminadoEn = ahora;
    }

    public void marcarFallido(String motivo, LocalDateTime ahora) {
        // Los fallos locales de RF-16 también cuentan como intento (RF-17).
        this.intentos++;
        this.estado = EstadoEnvio.FALLIDO;
        this.motivo = motivo;
        this.actualizadoEn = ahora;
        this.terminadoEn = ahora;
    }

    public void marcarDescartado(String motivo, LocalDateTime ahora) {
        this.estado = EstadoEnvio.DESCARTADO;
        this.motivo = motivo;
        this.actualizadoEn = ahora;
        this.terminadoEn = ahora;
    }
}
