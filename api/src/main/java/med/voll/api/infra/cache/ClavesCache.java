package med.voll.api.infra.cache;

// CONTRATO DE CLAVES DE CACHE (spec 002). Debe coincidir EXACTAMENTE con
// desktop/lib/cache-logica.js: el backend y el shell/QA observan las mismas
// claves en Redis. La fecha de disponibilidad llega como "AAAA-MM-DD" LOCAL,
// calculada por el llamador (nunca UTC, misma regla de fechas del proyecto).
public final class ClavesCache {

    private ClavesCache() {
    }

    // RF-1: listado completo de medicos (clave unica)
    public static String listadoMedicos() {
        return "medicos:listado";
    }

    // RF-1: detalle de un medico
    public static String detalleMedico(long id) {
        return "medicos:detalle:" + id;
    }

    // RF-1: clave de disponibilidad. Decidido en T3 (opcion B1): la unica lectura
    // real de disponibilidad es elegir medico libre para una fecha, por
    // ESPECIALIDAD + fecha local AAAA-MM-DD (nunca UTC).
    public static String disponibilidad(String especialidad, String fecha) {
        if (especialidad == null || especialidad.isBlank()) {
            throw new IllegalArgumentException("Especialidad invalida para la clave de disponibilidad");
        }
        if (fecha == null || !fecha.matches("\\d{4}-\\d{2}-\\d{2}")) {
            throw new IllegalArgumentException(
                    "Fecha invalida para la clave de disponibilidad: se espera AAAA-MM-DD local");
        }
        return "disponibilidad:" + especialidad + ":" + fecha;
    }

    // RF-5: contador de fallos de login por IP ( ventana de 15 min )
    public static String loginFallos(String ip) {
        return "login:fail:" + ip;
    }

    // RF-5: bloqueo de una IP ( dura minutos-bloqueo )
    public static String loginBloqueo(String ip) {
        return "login:block:" + ip;
    }

    // RF-6: ticket efimero de un solo uso del WebSocket ( TTL 60 s )
    public static String ticketWebSocket(String ticket) {
        return "ws:ticket:" + ticket;
    }
}
