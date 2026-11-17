# Spec 002 — Caché con Redis en la versión portable

## Contexto y objetivo
La aplicación portable ejecuta hoy todas las lecturas contra su base de datos local y mantiene
el estado de seguridad (límite de inicios de sesión fallidos por IP, tickets WebSocket de un
solo uso) solo en memoria del proceso. Se incorpora un servicio de caché Redis incluido dentro
del ZIP portable para acelerar las lecturas repetidas (catálogo de médicos y disponibilidad) y
gestionar ese estado de seguridad en un almacén dedicado. Es una decisión de práctica técnica
(didáctica): no existe hoy un problema de rendimiento, pero se quiere introducir el patrón real
de caché. La app debe seguir tan portable como ahora (nada instalado a mano) y tan simple de
empezar de cero.

## Usuarios / actores
- Recepción / administración (`recepcion.e2e` y roles futuros): sin cambios en sus pantallas.
- Quien instala el ZIP: no debe configurar nada a mano.

## Historias de usuario
- H1: Como recepcionista quiero que el listado de médicos y su disponibilidad aparezcan al
  instante para no esperar lecturas repetidas a la base de datos.
- H2: Como administrador quiero que, tras dar de alta, editar o dar de baja un médico, la
  siguiente consulta muestre los datos actualizados para no trabajar con listas viejas.
  (Matiz: si la invalidación de caché fallara, la copia vieja puede servirse hasta su
  caducidad — 10 minutos, RF-10; la fuente de verdad siempre es la base de datos.)
- H3: Como usuario quiero que, si la caché falla, la aplicación siga funcionando con el
  comportamiento de seguridad actual para no quedarme sin la clínica por una avería técnica.

## Requisitos funcionales (criterios de aceptación en EARS)
- Definición (RF-1/RF-10): una copia en caché es **vigente** si no fue invalidada por una
  escritura posterior y no caducó su TTL de seguridad (10 minutos). La frescura principal es
  la **invalidación activa** al escribir; el TTL es solo respaldo.
- RF-1: CUANDO un usuario consulta el listado de médicos, el detalle de un médico o la
  disponibilidad (elegibilidad de médico libre por especialidad y fecha), EL SISTEMA sirve esa
  lectura desde la caché si existe copia vigente, y solo consulta la base de datos cuando no
  hay copia (la primera lectura la rellena; la segunda y siguientes no tocan la base de datos
  para ESA lectura, comprobable en logs). El flujo completo de reserva de consultas sigue
  tocando la base de datos para sus validaciones y guardado: lo cacheado es solo la query de
  disponibilidad dentro de ese flujo (decisión B1).
- RF-2: SI se registra, modifica o elimina un médico (o su disponibilidad), ENTONCES EL SISTEMA
  invalida POR PREFIJO las entradas de caché afectadas (`medicos:*` y `disponibilidad:*`)
  antes de responder a quien escribió, y si la invalidación falla responde la escritura con
  normalidad y lo registra en el log (la copia vieja caduca sola a los 10 minutos, RF-10).
- RF-3: MIENTRAS el servicio de caché no esté disponible (no arranca o se cae a mitad de
  sesión), EL SISTEMA funciona en modo degradado: lecturas directas a la base de datos y
  seguridad en memoria (comportamiento actual), con una advertencia clara en el log, sin
  errores visibles en la interfaz; si la caché se recupera, EL SISTEMA vuelve a usarla en las
  nuevas lecturas sin reiniciar la aplicación.
- RF-4: CUANDO la caché se reinicia y queda vacía, EL SISTEMA recarga los datos desde la base
  de datos (cold start) sin errores y vuelve a cachear.
- RF-5: CUANDO llegan credenciales fallidas desde una IP y la caché está disponible, EL SISTEMA
  contabiliza los fallos en la caché aplicando el límite existente (10 fallos / 15 minutos por
  IP) y bloquea nuevos intentos de login desde esa IP durante la ventana establecida al
  alcanzar el límite; SI la caché no está disponible, ENTONCES EL SISTEMA conserva el
  comportamiento actual en memoria (nunca debe quedar sin protección de login).
- RF-6: CUANDO un ticket WebSocket se consume y la caché está disponible, EL SISTEMA valida en
  la caché que no se haya usado antes (un solo uso); SI la caché no está disponible, ENTONCES
  EL SISTEMA aplica el mecanismo en memoria actual.
- RF-7: CUANDO el usuario abre la aplicación portable, EL SISTEMA arranca el servicio de caché
  junto a los servicios existentes con credenciales y configuración en `data/` (en
  `config.json`, generado solo si no existe), sin instalación ni configuración manual.
- RF-8: CUANDO el usuario cierra la aplicación, EL SISTEMA detiene el servicio de caché de
  forma ordenada junto al resto de servicios y no deja procesos huérfanos.
- RF-9: CUANDO se borra `data/` para empezar de cero, EL SISTEMA reconstruye la caché sin
  restos de datos previos.
- RF-10: CUANDO transcurren 10 minutos sin que una entrada vigente se reescriba, EL SISTEMA la
  deja caducar (TTL de seguridad, respaldo por si una invalidación falla; no es el mecanismo
  principal de frescura).

## Requisitos no funcionales
- Rendimiento: el arranque en frío con inicialización de la caché no supera +5 s sobre el
  actual (~14 s); memoria del servicio de caché ≤ ~200 MB en reposo.
- Portabilidad: todo dentro del ZIP; nada instalado globalmente; ningún dato fuera de `data/`.
- Seguridad: las contraseñas del servicio de caché nacen aleatorias en `config.json` y su
  escucha queda en `127.0.0.1`; la disponibilidad de la caché nunca debilita la protección de
  login.
- Log: los fallos de caché y los cambios a modo degradado se registran en `data/logs/` con
  detalle suficiente para diagnosticarlos sin leer código.
- Idioma: mensajes nuevos (logs, errores) en español.
- Plataformas: solo Windows x64, igual que el resto del paquete portable.

## Casos límite
- La caché se cae durante una escritura de médico: la escritura a la base de datos no se
  pierde ni queda a medias; se confirma y se registra el error. La copia vieja en caché (si
  quedó) caduca a los 10 minutos; la invalidación fallida se registra en el log (RF-2/RF-10).
- Lectura concurrente con escritura: el lector ve la versión anterior o la nueva, nunca datos
  mezclados ni "fantasmas" entre sesiones.
- La caché se reinicia con una IP bloqueada: el bloqueo se pierde y el conteo vuelve a cero
  (decisión aceptada, documentada en el README).
- Catálogo vacío (sin médicos): la respuesta vacía también se cachea.
- Segunda instancia de la app: la existente no debe arrancar un servicio de caché duplicado.
- Actualización a una versión nueva: la caché se recrea, no hereda formato de datos anterior.
- `config.json` corrupto o con clave de caché faltante: regenerarlo como primer arranque
  (comportamiento ya existente para las demás credenciales).

## Fuera de alcance
- Cachear pacientes, consultas/agenda u otros datos: solo médicos y disponibilidad.
- TTL por tiempo como mecanismo principal de frescura (solo existe el TTL de seguridad).
- Clúster/réplicas de caché, persistencia en disco de datos de caché, varias instancias de API,
  balanceo de carga.
- Cambios de interfaz, textos o flujos de usuario; nuevas pantallas o indicadores de estado.
- Nuevas funciones de seguridad (token blacklist de logout, OAuth, MFA).
- Migrar la base de datos ni tocar el MySQL del sistema (3306).

## Criterios de finalización
- Todos los RF verificados: arranque, lectura cacheada (segunda lectura sin consultas a la BD
  en log), invalidación tras alta/edición/baja de médico, bloqueo de login por IP en la caché,
  ticket de un solo uso, modo degradado forzando la caída, recuperación sin reinicio, cierre
  limpio (0 procesos) y arranque desde `data/` borrada.
- QA del ZIP portable en carpeta limpia: primer arranque dentro del límite de RNF, antivirus
  sin bloqueos extraordinarios.
- Release publicada en GitHub como `v0.1.1` con el ZIP generado por el workflow.

## Dudas abiertas
- [RESUELTA 2026-11-12] Producto de caché concreto: binario comunitario
  `zkteco-home/redis-windows`, tag inmutable `8.10.3`, descarga por URL del tag con
  SHA-256 propia verificada en `prepare.js`. Decidido en `plan.md` §5.5 (excepción a
  «stack mínimo» justificada en §0 del plan).

## Apéndice — decisiones tomadas durante la implementación (registradas aquí para el
punto 2 de la constitución: «exactamente lo especificado, ni más ni menos»)
- Caché también del **detalle** de médico (`medicos:detalle:<id>`): lectura idéntica en
  naturaleza al listado (RF-1); se registra para que quede dentro del texto.
- Descarga de `redis-cli.exe` y `redis.conf` junto a `redis-server.exe` (RF-8 necesita
  el CLI para la parada ordenada; el conf documenta la configuración base del binario).
- `maxmemory 128mb` con política `allkeys-lru`: límite interno de la app, más holgado
  que el RNF de ~200 MB de proceso (RNF Rendimiento).
- Cuarto puerto dinámico para Redis, mismo mecanismo que los otros tres (RF-7).
- Smoke-test de Redis en `prepare.js`: arranque con los argumentos reales de la app y
  shutdown antes de empaquetar (QA del paso RF-7, mismo espíritu que la prueba del jar).
