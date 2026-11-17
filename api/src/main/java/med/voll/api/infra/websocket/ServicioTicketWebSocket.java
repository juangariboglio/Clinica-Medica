package med.voll.api.infra.websocket;

import med.voll.api.infra.cache.SeguridadCacheService;
import org.springframework.stereotype.Service;

//EL JWT NO DEBE VIAJAR EN LA URL DEL WEBSOCKET (QUEDA EN LOGS E HISTORIAL).
//ESTE SERVICIO EMITE UN TICKET EFIMERO, DE UN SOLO USO, PARA EL HANDSHAKE.
//DESDE LA SPEC 002 (T4, RF-6) EL ALMACEN DE TICKETS VIVE EN
//SeguridadCacheService (Redis, TTL 60 s, consumo atomico GETDEL; fallback a
//memoria). ESTA CLASE SOLO DELEGA Y YA NO GUARDA ESTADO PROPIO.
@Service
public class ServicioTicketWebSocket {

    private final SeguridadCacheService seguridadCacheService;

    public ServicioTicketWebSocket(SeguridadCacheService seguridadCacheService) {
        this.seguridadCacheService = seguridadCacheService;
    }

    public String generar(String usuario) {
        return seguridadCacheService.generarTicket(usuario);
    }

    //CONSUMIR ELIMINA EL TICKET: NO SE PUEDE REUTILIZAR AUNQUE NO HAYA EXPIRADO.
    public String consumir(String ticket) {
        if (ticket == null || ticket.isBlank()) {
            return null;
        }
        return seguridadCacheService.consumirTicket(ticket);
    }
}
