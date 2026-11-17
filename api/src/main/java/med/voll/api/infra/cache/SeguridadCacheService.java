package med.voll.api.infra.cache;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

// SEGURIDAD SOBRE LA CACHE (RF-5, RF-6): limite de inicios de sesion fallidos
// por IP y tickets de un solo uso del WebSocket, guardados en Redis a traves
// del CacheGateway. Si la cache esta degradada, el fallback es la MISMA logica
// en memoria que hoy (AutenticacionService/ServicioTicketWebSocket): la app
// nunca queda mas expuesta que en la v0.1.0.
//
// Nota (caso limite de la spec): un bloqueo guardado en Redis se pierde si
// Redis se reinicia; es aceptable porque es un estado de seguridad transitorio.
@Service
public class SeguridadCacheService {

    private static final Logger log = LoggerFactory.getLogger(SeguridadCacheService.class);

    private static final long TTL_TICKET_SEGUNDOS = 60;   // RF-6: como hoy
    private static final String VALOR_BLOQUEO = "1";
    private static final int LIMITE_LIMPIEZA = 1000;

    private final CacheGateway cache;

    // Mismos limites de hoy (application.properties: seguridad.login.*)
    @Value("${seguridad.login.max-intentos:10}")
    private int maxIntentosFallidos = 10;
    @Value("${seguridad.login.minutos-ventana:15}")
    private long minutosVentana = 15;
    @Value("${seguridad.login.minutos-bloqueo:15}")
    private long minutosBloqueo = 15;

    // ---- Fallback en memoria (cuando la cache esta degradada) ----
    private final Map<String, RegistroIntentos> registrosMemoria = new ConcurrentHashMap<>();
    private final Map<String, TicketMemoria> ticketsMemoria = new ConcurrentHashMap<>();

    public SeguridadCacheService(CacheGateway cache) {
        this.cache = cache;
    }

    // ---- RF-5: limite de inicios de sesion fallidos por IP ----

    public boolean estaBloqueado(String ip) {
        if (cache.estaDisponible()) {
            try {
                return cache.obtener(ClavesCache.loginBloqueo(ip)) != null;
            } catch (Exception e) {
                log.warn("estaBloqueado falla sobre la cache; se usa la memoria. Motivo: {}", e.getMessage());
            }
        }
        return estaBloqueadoMemoria(ip);
    }

    public void registrarIntentoFallido(String ip) {
        if (cache.estaDisponible()) {
            long fallos = cache.incrementar(ClavesCache.loginFallos(ip), ventanaSegundos());
            if (fallos >= 0) {   // -1 = cache degradada a mitad de operacion
                if (fallos >= maxIntentosFallidos) {
                    cache.guardar(ClavesCache.loginBloqueo(ip), VALOR_BLOQUEO, bloqueoSegundos());
                    // el contador se limpia: tras el bloqueo, el conteo empieza de cero
                    cache.eliminar(ClavesCache.loginFallos(ip));
                }
                return;
            }
        }
        registrarIntentoFallidoMemoria(ip);
    }

    public void registrarInicioSesionExitoso(String ip) {
        if (cache.estaDisponible()) {
            cache.eliminar(ClavesCache.loginFallos(ip));
            cache.eliminar(ClavesCache.loginBloqueo(ip));
        }
        registrosMemoria.remove(ip);
    }

    // Cabecera Retry-After del controller de login (mismo valor que hoy)
    public long segundosDeBloqueo() {
        return bloqueoSegundos();
    }

    // ---- RF-6: tickets de un solo uso del WebSocket ----

    public String generarTicket(String usuario) {
        if (cache.estaDisponible()) {
            var ticket = UUID.randomUUID().toString();
            var creado = cache.guardarSiAusente(ClavesCache.ticketWebSocket(ticket), usuario, TTL_TICKET_SEGUNDOS);
            if (Boolean.TRUE.equals(creado)) {
                return ticket;
            }
            // null = degradada a mitad de operacion; FALSE = colision de UUID
            // (practicamente imposible). En ambos casos se usa la memoria.
        }
        return generarTicketMemoria(usuario);
    }

    public String consumirTicket(String ticket) {
        if (ticket == null || ticket.isBlank()) {
            return null;
        }
        if (cache.estaDisponible()) {
            var usuario = cache.obtenerYEliminar(ClavesCache.ticketWebSocket(ticket));
            if (usuario != null) {
                return usuario;
            }
            // null = expirado/ya usado... o degradado entre llamada y llamada.
            // Comprobar tambien la memoria no puede dar falsos positivos: un
            // ticket existe en un solo sitio (se genero en uno de los dos).
        }
        return consumirTicketMemoria(ticket);
    }

    // ================== FALLBACK EN MEMORIA (misma logica de hoy) ==================

    private boolean estaBloqueadoMemoria(String ip) {
        var registro = registrosMemoria.get(ip);
        if (registro == null) {
            return false;
        }
        synchronized (registro) {
            var ahora = Instant.now();
            if (registro.bloqueadoHasta != null) {
                if (ahora.isBefore(registro.bloqueadoHasta)) {
                    return true;
                }
                registrosMemoria.remove(ip, registro);
                return false;
            }
            if (registro.primerIntento == null
                    || Duration.between(registro.primerIntento, ahora).compareTo(ventana()) >= 0) {
                registrosMemoria.remove(ip, registro);
            }
            return false;
        }
    }

    private void registrarIntentoFallidoMemoria(String ip) {
        limpiarRegistrosVencidos();
        var registro = registrosMemoria.computeIfAbsent(ip, clave -> new RegistroIntentos());
        synchronized (registro) {
            var ahora = Instant.now();
            if (registro.primerIntento == null
                    || Duration.between(registro.primerIntento, ahora).compareTo(ventana()) >= 0) {
                registro.primerIntento = ahora;
                registro.cantidad = 0;
            }
            registro.cantidad++;
            if (registro.cantidad >= maxIntentosFallidos) {
                registro.bloqueadoHasta = ahora.plus(ventanaBloqueo());
            }
        }
    }

    private String generarTicketMemoria(String usuario) {
        limpiarTicketsVencidos();
        var ticket = UUID.randomUUID().toString();
        ticketsMemoria.put(ticket, new TicketMemoria(usuario, Instant.now().plusSeconds(TTL_TICKET_SEGUNDOS)));
        return ticket;
    }

    private String consumirTicketMemoria(String ticket) {
        var registro = ticketsMemoria.remove(ticket);
        if (registro == null || Instant.now().isAfter(registro.expira())) {
            return null;
        }
        return registro.usuario();
    }

    // EVITA QUE LOS MAPAS CREZCAN SIN LIMITE (mismos umbrales que hoy)
    private void limpiarRegistrosVencidos() {
        if (registrosMemoria.size() < LIMITE_LIMPIEZA) {
            return;
        }
        var ahora = Instant.now();
        registrosMemoria.entrySet().removeIf(entrada -> {
            var registro = entrada.getValue();
            synchronized (registro) {
                if (registro.bloqueadoHasta != null) {
                    return registro.bloqueadoHasta.isBefore(ahora);
                }
                return registro.primerIntento == null
                        || Duration.between(registro.primerIntento, ahora).compareTo(ventana()) >= 0;
            }
        });
    }

    private void limpiarTicketsVencidos() {
        if (ticketsMemoria.size() < LIMITE_LIMPIEZA) {
            return;
        }
        var ahora = Instant.now();
        ticketsMemoria.entrySet().removeIf(entrada -> ahora.isAfter(entrada.getValue().expira()));
    }

    private Duration ventana() {
        return Duration.ofMinutes(minutosVentana);
    }

    private long ventanaSegundos() {
        return Duration.ofMinutes(minutosVentana).toSeconds();
    }

    private long bloqueoSegundos() {
        return Duration.ofMinutes(minutosBloqueo).toSeconds();
    }

    private Duration ventanaBloqueo() {
        return Duration.ofMinutes(minutosBloqueo);
    }

    private static final class RegistroIntentos {
        private Instant primerIntento;
        private int cantidad;
        private Instant bloqueadoHasta;
    }

    private record TicketMemoria(String usuario, Instant expira) {
    }
}
