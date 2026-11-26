package med.voll.api.infra.email;

// Estados de un aviso en la cola (RF-10).
public enum EstadoEnvio {
    PENDIENTE,
    ENTREGADO,
    FALLIDO,
    DESCARTADO
}
