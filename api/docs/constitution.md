# Constitución del Proyecto Vollmed

1. Stack mínimo: Java 17, Spring Boot 4.1.2 y Maven; sin dependencias extra salvo las
   excepciones registradas en la spec activa (starter de Redis en la 002, starter de correo
   en la 003, starter de Actuator en la 004).
2. Código fiel a la spec: comportamiento exactamente lo especificado, ni más ni menos. La
   spec puede delegar en el plan el **cómo** (estructura de un mensaje, orden de campos,
   formato del log) sin añadir comportamiento; los tests verifican ese contrato.
3. Lógica de negocio separada de la interfaz (services/repositorios vs controllers).
4. Tests automatizados solo con dependencias del proyecto; no se instalan paquetes externos.
   Las demos manuales pueden usar herramientas del sistema (por ejemplo, un servidor SMTP de
   pruebas), documentadas en la evidencia de la spec. Los servicios de infraestructura de CI
   (MySQL oficial, Docker y Compose) son reproducibles y no cuentan como paquetes de test.
5. Protección de datos: contraseñas de usuarios con bcrypt, nunca en texto plano. Las
   credenciales de servicios locales que el proceso necesita para operar (por ejemplo, SMTP)
   se guardan en la configuración local con permisos restringidos y nunca en el repositorio,
   el log ni la interfaz; si no se cifran en reposo, la spec lo registra como excepción.
6. Nombres de código: dominio en español, infraestructura en inglés (regla híbrida
   ratificada); comentarios y textos de la aplicación en español.
7. **La spec manda**: nada se implementa si no está en la spec activa. Si falta una
   decisión, se para y se pregunta.
