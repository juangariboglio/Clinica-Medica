package med.voll.api.infra.email;

// Resultado de un intento de envío, tal como lo devuelve EmailGateway (T2).
public enum ResultadoEnvio {
    ENTREGADO,
    RECHAZO_DEFINITIVO,
    ERROR_TEMPORAL
}
