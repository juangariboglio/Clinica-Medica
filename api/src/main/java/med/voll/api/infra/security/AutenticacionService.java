package med.voll.api.infra.security;

import med.voll.api.infra.cache.SeguridadCacheService;
import med.voll.api.usuario.UsuarioRepository;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Service;

// AUTENTICACION (UserDetailsService) + limite de inicios de sesion fallidos
// por IP. DESDE LA SPEC 002 (T4, RF-5) EL LIMITE VIVE EN SeguridadCacheService
// (Redis con fallback a memoria, mismos limites: 10 fallos / 15 min, bloqueo
// 15 min); esta clase SOLO DELEGA y ya no guarda estado propio.
@Service
public class AutenticacionService implements UserDetailsService {

    private final UsuarioRepository usuarioRepository;
    private final SeguridadCacheService seguridadCacheService;

    // Inyeccion por constructor para que sea testeable sin Spring
    public AutenticacionService(UsuarioRepository usuarioRepository,
                                SeguridadCacheService seguridadCacheService) {
        this.usuarioRepository = usuarioRepository;
        this.seguridadCacheService = seguridadCacheService;
    }

    @Override
    public UserDetails loadUserByUsername(String username) throws UsernameNotFoundException {
        return usuarioRepository.findByLogin(username);
    }

    // ---- Delegacion del limite por IP (RF-5) ----

    public boolean estaBloqueado(String ip) {
        return seguridadCacheService.estaBloqueado(ip);
    }

    public void registrarIntentoFallido(String ip) {
        seguridadCacheService.registrarIntentoFallido(ip);
    }

    public void registrarInicioSesionExitoso(String ip) {
        seguridadCacheService.registrarInicioSesionExitoso(ip);
    }

    public long segundosDeBloqueo() {
        return seguridadCacheService.segundosDeBloqueo();
    }
}
