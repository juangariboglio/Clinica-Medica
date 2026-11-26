package med.voll.api.infra.email;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.zone.ZoneOffsetTransition;

// REGLAS PURAS DE LOS AVISOS (spec 003, RF-3, RF-4, RF-7, RF-8, RF-13, RF-16, RF-18).
// Todas reciben "ahora" (o la zona horaria) como parámetro y nunca leen el reloj,
// para que sean deterministas y testeables sin esperas.
public final class ReglasDeEnvio {

    public static final int LIMITE_POR_CICLO = 10;
    public static final int DIAS_CADUCIDAD_CANCELACION = 7;

    private static final int MAXIMO_CARACTERES_DIRECCION = 254;

    private ReglasDeEnvio() {
    }

    // ---------- Hora del recordatorio (RF-3) ----------

    public static LocalDateTime horaRecordatorio(LocalDate fechaConsulta, LocalTime horaConfigurada) {
        return horaRecordatorio(fechaConsulta, horaConfigurada, ZoneId.systemDefault());
    }

    public static LocalDateTime horaRecordatorio(LocalDate fechaConsulta, LocalTime horaConfigurada,
                                                 ZoneId zona) {
        LocalDateTime candidato = fechaConsulta.minusDays(1).atTime(horaConfigurada);
        // Si la hora local no existe por el salto de verano, se usa la primera
        // hora válida posterior (p. ej. 02:30 se convierte en 03:00).
        ZoneOffsetTransition transicion = zona.getRules().getTransition(candidato);
        if (transicion != null && transicion.isGap()) {
            return transicion.getDateTimeAfter();
        }
        return candidato;
    }

    // ---------- ¿Toca encolar el recordatorio? (RF-4) ----------

    public static boolean tocaRecordatorio(LocalDate fechaConsulta, LocalTime horaConfigurada,
                                           LocalDateTime agendadaEn) {
        return tocaRecordatorio(fechaConsulta, horaConfigurada, agendadaEn, ZoneId.systemDefault());
    }

    public static boolean tocaRecordatorio(LocalDate fechaConsulta, LocalTime horaConfigurada,
                                           LocalDateTime agendadaEn, ZoneId zona) {
        // En la hora exacta ya no se encola: el aviso de agendamiento acaba de salir.
        return agendadaEn.isBefore(horaRecordatorio(fechaConsulta, horaConfigurada, zona));
    }

    // ---------- Vigencia de un envío pendiente (RF-8, RF-18) ----------

    public static boolean envioVigente(TipoEnvio tipo, LocalDateTime fechaConsulta, boolean cancelada,
                                       LocalDateTime fechaCancelacion, LocalDateTime ahora) {
        if (tipo == TipoEnvio.CANCELACION) {
            if (!cancelada || fechaCancelacion == null) {
                return false;
            }
            // Al cumplirse los 7 días naturales completos deja de tener sentido.
            return !ahora.isAfter(fechaCancelacion.plusDays(DIAS_CADUCIDAD_CANCELACION));
        }
        if (cancelada) {
            return false;
        }
        // Agendamiento y recordatorio solo valen mientras la cita esté por ocurrir.
        return fechaConsulta.isAfter(ahora);
    }

    // ---------- Espera entre reintentos (RF-7) ----------

    public static LocalDateTime proximoIntento(int intentos, LocalDateTime ahora) {
        if (intentos <= 1) {
            return ahora.plusMinutes(1);
        }
        if (intentos == 2) {
            return ahora.plusMinutes(5);
        }
        if (intentos == 3) {
            return ahora.plusMinutes(15);
        }
        if (intentos == 4) {
            return ahora.plusHours(1);
        }
        return ahora.plusHours(6);
    }

    // ---------- Resultado del intento → estado de la cola (RF-13) ----------

    public static EstadoEnvio clasificar(ResultadoEnvio resultado) {
        return switch (resultado) {
            case ENTREGADO -> EstadoEnvio.ENTREGADO;
            case RECHAZO_DEFINITIVO -> EstadoEnvio.FALLIDO;
            case ERROR_TEMPORAL -> EstadoEnvio.PENDIENTE;
        };
    }

    // ---------- Validación local de la dirección (RF-16) ----------

    public static boolean direccionValida(String direccion) {
        if (direccion == null) {
            return false;
        }
        String recortada = direccion.trim();
        if (recortada.isEmpty() || recortada.length() > MAXIMO_CARACTERES_DIRECCION) {
            return false;
        }
        if (recortada.chars().anyMatch(Character::isWhitespace)
                || recortada.chars().anyMatch(Character::isISOControl)) {
            return false;
        }
        // Separadores y comillas permitirían interpretar la cadena como varios
        // destinatarios o inyectar cabeceras en el mensaje.
        for (char prohibido : ",;:\"'<>()[]\\".toCharArray()) {
            if (recortada.indexOf(prohibido) >= 0) {
                return false;
            }
        }
        int arroba = recortada.indexOf('@');
        if (arroba <= 0 || arroba != recortada.lastIndexOf('@')) {
            return false;
        }
        String dominio = recortada.substring(arroba + 1);
        if (dominio.isEmpty() || !dominio.contains(".")
                || dominio.startsWith(".") || dominio.endsWith(".")
                || dominio.contains("..")) {
            return false;
        }
        return true;
    }

    // ---------- Texto seguro para el HTML del correo (RF-1) ----------

    public static String escaparHtml(String texto) {
        if (texto == null) {
            return "";
        }
        return texto
                .replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&#39;");
    }

    // ---------- Ritmo del procesador (RNF) ----------

    public static boolean puedeEnviarCiclo(int enviadosEnCiclo) {
        return puedeEnviarCiclo(enviadosEnCiclo, LIMITE_POR_CICLO);
    }

    public static boolean puedeEnviarCiclo(int enviadosEnCiclo, int limiteCiclo) {
        return enviadosEnCiclo < limiteCiclo;
    }
}
