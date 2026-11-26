package med.voll.api.infra.email;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.time.LocalTime;

// CONFIGURACIÓN DEL CORREO (spec 003, RF-9 y RF-15).
// Los valores llegan de application.properties / application-desktop.properties
// (el shell los pasa como variables VOLLMED_EMAIL_*). Sin servidor, remitente o
// credenciales se considera "no configurado": los avisos quedan en cola.
@Component
@ConfigurationProperties(prefix = "app.email")
@Getter
@Setter
public class EmailProperties {

    public enum Cifrado {
        STARTTLS,
        SSL
    }

    private boolean enabled = false;
    private String host;
    private int puerto = 587;
    private String usuario;
    private String password;
    private Cifrado cifrado = Cifrado.STARTTLS;
    private Remitente remitente = new Remitente();
    private Clinica clinica = new Clinica();
    private LocalTime horaRecordatorio = LocalTime.of(18, 0);

    // Hay servidor, remitente válido y, si se han puesto credenciales, están
    // completas. Las credenciales son opcionales: hay servidores sin autenticación.
    public boolean configurado() {
        return motivoNoConfigurado() == null;
    }

    // Devuelve el primer dato que falta, o null si el correo está configurado.
    public String motivoNoConfigurado() {
        if (host == null || host.isBlank()) {
            return "falta el servidor SMTP";
        }
        String direccion = remitente == null ? null : remitente.getDireccion();
        if (direccion == null || direccion.isBlank()) {
            return "falta el remitente";
        }
        if (!ReglasDeEnvio.direccionValida(direccion)) {
            return "la dirección del remitente no es válida";
        }
        if (!credencialesCompletas()) {
            return "faltan el usuario o la contraseña del correo";
        }
        return null;
    }

    // Usuario y contraseña van juntos: uno solo es una configuración a medias.
    public boolean credencialesCompletas() {
        boolean hayUsuario = usuario != null && !usuario.isBlank();
        boolean hayPassword = password != null && !password.isBlank();
        return hayUsuario == hayPassword;
    }

    @Getter
    @Setter
    public static class Remitente {
        private String nombre;
        private String direccion;
    }

    @Getter
    @Setter
    public static class Clinica {
        private String nombre;
        private String direccion;
    }
}
