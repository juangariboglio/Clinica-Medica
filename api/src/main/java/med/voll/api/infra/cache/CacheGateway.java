package med.voll.api.infra.cache;

// CONTRATO UNICO DE LA APP CON LA CACHE (RF-1, RF-3, RF-4). Ninguna otra clase
// habla con Redis directamente: siempre a traves de esta interfaz. TODAS las
// operaciones son seguras: si Redis no responde, devuelven "vacio" y NUNCA
// lanzan excepciones al llamador (modo degradado).
//
// Convencion de los valores de retorno:
// - null  = la clave no esta O la cache esta degradada (el llamador debe leer
//           de la base de datos y volver a guardar).
// - -1    = (solo incrementar) cache degradada.
// - Boolean null = (solo guardarSiAusente) cache degradada; TRUE = se creo la
//           clave; FALSE = ya existia.
public interface CacheGateway {

    // RF-1: lee un valor por clave; null si no esta o la cache esta caida
    String obtener(String clave);

    // RF-10: guarda un valor con TTL en segundos (TTL de seguridad por defecto)
    void guardar(String clave, String valor, long ttlSegundos);

    // RF-5: suma 1 al contador de la clave; al primer incremento fija el TTL
    // (ventana desde el primer fallo). Devuelve -1 si la cache esta degradada.
    long incrementar(String clave, long ttlSegundos);

    // RF-6: crea la clave SOLO si no existe (SET NX EX). null = degradada,
    // TRUE = creada, FALSE = ya existia (colision).
    Boolean guardarSiAusente(String clave, String valor, long ttlSegundos);

    // RF-6: lee y borra en una sola operacion atomica (ticket de un solo uso)
    String obtenerYEliminar(String clave);

    void eliminar(String clave);

    // RF-2: borra todas las claves que empiezan por el prefijo (invalidacion)
    void invalidarPrefijo(String prefijo);

    // Estado actual (solo informativo/logs; las operaciones son seguras igual)
    boolean estaDisponible();
}
