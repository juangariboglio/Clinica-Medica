package med.voll.api.infra.security;

// T4 (RF-5): AutenticacionService DELEGA el limite de inicios de sesion
// fallidos por IP en SeguridadCacheService (Redis con fallback a memoria).
// Aqui solo se comprueba la delegacion y el UserDetailsService; la logica de
// limites ya esta testeada en SeguridadCacheServiceTest.
import med.voll.api.usuario.UsuarioRepository;
import med.voll.api.infra.cache.SeguridadCacheService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.security.core.userdetails.UserDetails;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AutenticacionServiceTest {

    private final UsuarioRepository usuarioRepository = mock(UsuarioRepository.class);
    private final SeguridadCacheService seguridad = mock(SeguridadCacheService.class);
    private final AutenticacionService servicio = new AutenticacionService(usuarioRepository, seguridad);

    @Test
    @DisplayName("estaBloqueado delega en SeguridadCacheService (RF-5)")
    void estaBloqueado() {
        when(seguridad.estaBloqueado("1.2.3.4")).thenReturn(true);

        assertTrue(servicio.estaBloqueado("1.2.3.4"));
        verify(seguridad).estaBloqueado("1.2.3.4");
    }

    @Test
    @DisplayName("registrarIntentoFallido delega en SeguridadCacheService (RF-5)")
    void registrarIntentoFallido() {
        servicio.registrarIntentoFallido("1.2.3.4");
        verify(seguridad).registrarIntentoFallido("1.2.3.4");
    }

    @Test
    @DisplayName("registrarInicioSesionExitoso delega en SeguridadCacheService (RF-5)")
    void registrarInicioSesionExitoso() {
        servicio.registrarInicioSesionExitoso("1.2.3.4");
        verify(seguridad).registrarInicioSesionExitoso("1.2.3.4");
    }

    @Test
    @DisplayName("segundosDeBloqueo delega en SeguridadCacheService (cabecera Retry-After)")
    void segundosDeBloqueo() {
        when(seguridad.segundosDeBloqueo()).thenReturn(900L);
        assertEquals(900L, servicio.segundosDeBloqueo());
    }

    @Test
    @DisplayName("loadUserByUsername sigue leyendo el usuario de la BD")
    void loadUserByUsername() {
        var usuario = mock(UserDetails.class);
        when(usuarioRepository.findByLogin("recepcion.e2e")).thenReturn(usuario);

        assertEquals(usuario, servicio.loadUserByUsername("recepcion.e2e"));
    }
}
