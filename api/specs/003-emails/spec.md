# Spec 003 — Notificaciones por email de las consultas

## Contexto y objetivo
Hoy, cuando recepción agenda una consulta, el paciente y el médico se enteran solo de viva
voz o por teléfono, y no queda constancia escrita de la cita: eso provoca olvidos, llamadas
para reconfirmar y ausencias. Esta iteración añade el envío automático de emails con los
datos de la consulta (fecha, hora, participantes y contacto) en tres momentos —al agendar,
al cancelar y como recordatorio el día anterior— para que ambas partes tengan la
información por escrito sin trabajo adicional de recepción.

Los correos salen por **SMTP**, contra un servidor de correo que configura la clínica (el
suyo propio o uno de su red): no hay proveedor en la nube ni clave de API de terceros. Aun
así, un email viaja por red, así que la funcionalidad depende del servidor de correo y de la
conectividad: la aplicación sigue siendo operable sin conexión (agendar y cancelar funcionan
igual) y los avisos quedan en cola hasta que el servidor esté disponible. La única
dependencia nueva es la librería de correo del propio stack Java, registrada como excepción
en el plan (apéndice B).

## Usuarios / actores
- Recepción / administración: agenda y cancela consultas; no ve pantallas nuevas.
- Paciente: recibe el email de su cita.
- Médico: recibe el email de la consulta que le toca atender.
- Quien instala o mantiene la aplicación: configura el servidor SMTP, el remitente y los
  datos de la clínica en el archivo de configuración (sin interfaz gráfica).

## Definiciones
- **Consulta vigente**: consulta que existe, no tiene cancelación registrada y cuya fecha y
  hora todavía no han llegado. La cita se considera pasada a partir del instante exacto de
  su fecha y hora (incluido): a las 10:00, la consulta de las 10:00 ya no es vigente.
- **Hora local**: zona horaria configurada en el sistema operativo del equipo donde corre
  la aplicación. No se guarda ninguna zona horaria por consulta: la fecha y hora se guardan
  como hora de pared y se muestran tal cual, aunque después cambie la zona del equipo.
- **Hora del recordatorio**: un único valor global por instalación, en formato `HH:mm` de
  24 horas (00:00 a 23:59), con 18:00 por defecto. Si el valor configurado no tiene ese
  formato, la aplicación no arranca y lo indica en el log. Si esa hora no existe en el día
  por un cambio de horario, se usa la primera hora válida inmediatamente posterior; si está
  repetida, se usa la primera ocurrencia.
- **Fecha y hora de los asuntos y del cuerpo**: `dd/mm/aaaa` con ceros a la izquierda y
  `HH:mm` en reloj de 24 horas (por ejemplo, `Cita confirmada: 09/02/2027 a las 08:05`).
- **Datos de contacto**: teléfono y dirección de email del participante. No incluyen
  dirección postal ni ningún otro dato.
- **Entregado**: el servidor SMTP ha aceptado el mensaje para su entrega (respuesta de
  aceptación). No implica que el buzón lo haya recibido: los rebotes y acuses quedan fuera
  de alcance.
- **Rechazo definitivo (del servidor)**: respuesta 5xx del servidor SMTP ligada a la
  dirección del destinatario (por ejemplo, en el comando `RCPT TO`: buzón inexistente o
  entrega denegada para esa dirección). Reintentar no lo arregla. Una respuesta 5xx global
  (relay denegado, cuota de la cuenta, mensaje demasiado grande) **no** es un rechazo
  definitivo: se trata como fallo temporal.
- **Fallo temporal**: cualquier otro fallo (servidor inaccesible, autenticación rechazada,
  conexión TLS fallida o certificado inválido, rechazo temporal del servidor, respuesta 5xx
  global, respuesta 3xx inesperada, cierre de la conexión sin respuesta, límite de envío
  alcanzado o tiempo de espera agotado). Reintentar puede arreglarlo.
- **Correo configurado**: hay servidor SMTP y remitente válido. Las credenciales son
  opcionales y van juntas: si se ponen, usuario y contraseña deben estar ambos; si el
  servidor las exige y no se han puesto (o se puso solo una), el intento falla como
  temporal y el aviso queda pendiente.
- **Dirección válida**: se recortan los espacios de los extremos; debe tener exactamente una
  `@`, un dominio con al menos un punto, ningún espacio interior y 254 caracteres como
  máximo (254 es válido; 255 no). El dominio no empieza ni termina en punto y no contiene
  dos puntos seguidos (ninguna etiqueta vacía). No se admiten comas, puntos y coma, comillas
  ni caracteres de control, para que la cadena no pueda interpretarse como varios
  destinatarios ni inyectar cabeceras. Se aceptan mayúsculas y alias con `+`; no se hace
  ninguna otra normalización.
- **Aviso perdido**: envío pendiente que ya no tiene sentido: el agendamiento o el
  recordatorio de una consulta que ya pasó o que fue cancelada, o una cancelación que
  supera los 7 días naturales.

## Historias de usuario
- H1: Como paciente quiero recibir por email la fecha, la hora y los datos de mi consulta
  para no olvidarla ni tener que llamar a la clínica.
- H2: Como médico quiero recibir por email los datos de la consulta que me toca (paciente,
  fecha, hora y contacto) para organizar mi agenda y avisar si hay cambios.
- H3: Como recepcionista quiero que los avisos salgan solos al agendar y cancelar para no
  tener que llamar a cada paciente a mano.
- H4: Como paciente quiero un recordatorio el día anterior para acordarme de la cita.
- H5: Como recepcionista quiero que la consulta quede registrada aunque el email no salga,
  para no perder la cita por un problema del servidor de correo.
- H6: Como responsable de la instalación quiero configurar el servidor de correo, el
  remitente y los datos de la clínica sin tocar el código.

## Requisitos funcionales (criterios de aceptación en EARS)
- RF-1: CUANDO recepción agenda una consulta, EL SISTEMA envía un email al paciente y otro
  al médico, con asunto fijo por tipo —«Cita confirmada: dd/mm/aaaa a las hh:mm»— y cuerpo
  en texto plano y en HTML con el mismo contenido, en español y UTF-8, con **todos los
  valores insertados** escapados para HTML. El del paciente incluye fecha y hora de la
  consulta, nombre y especialidad del médico (la vigente en el momento del envío) y los
  datos de contacto del médico; el del médico incluye lo mismo de la consulta más nombre y
  datos de contacto del paciente; ambos incluyen el nombre y la dirección de la clínica
  configurados. Los datos de contacto son solo teléfono y email (definición). Ningún
  destinatario recibe sus propios datos de contacto como si fueran del otro. Si falta el
  teléfono o el email de la otra parte, se omite esa línea y se registra un aviso en el log.
- RF-2: CUANDO recepción cancela una consulta, EL SISTEMA envía al paciente y al médico un
  email con asunto «Cita cancelada: dd/mm/aaaa a las hh:mm» y los mismos datos que el aviso
  de agendamiento (fecha y hora, datos y contacto del otro participante —nunca los propios,
  como en RF-1— y la clínica). El motivo de la cancelación no se incluye en el email.
- RF-3: CUANDO llega la hora del recordatorio de una consulta vigente, EL SISTEMA envía al
  paciente y al médico un recordatorio con asunto «Recordatorio: tu cita del dd/mm/aaaa a
  las hh:mm» y los mismos datos que el aviso de agendamiento.
- RF-4: SI la consulta se agenda en la hora del recordatorio del día anterior o después,
  ENTONCES EL SISTEMA no envía recordatorio para esa consulta, ni siquiera si la aplicación
  se reinicia después (el aviso de agendamiento ya lleva la fecha y hora).
- RF-5: SI la consulta se cancela después de enviado el recordatorio, ENTONCES EL SISTEMA
  no envía un correo adicional de «recordatorio anulado»; solo el aviso de cancelación.
- RF-6: SI un email no se puede enviar por un fallo temporal, ENTONCES EL SISTEMA completa
  la operación de recepción con normalidad y deja ese envío pendiente en una cola local,
  registrando el motivo.
- RF-7: MIENTRAS haya envíos pendientes que sigan teniendo sentido, EL SISTEMA los
  reintenta sin límite de intentos con la aplicación abierta, al volver a arrancar y al
  reanudar el equipo tras una suspensión. Un envío que el sistema ya registró como
  entregado no se vuelve a enviar; si el proceso muere entre la aceptación del servidor y
  el registro, el reenvío es posible y se acepta como límite conocido.
- RF-8: SI un envío pendiente es un aviso perdido (el aviso de agendamiento o el
  recordatorio de una consulta que ya pasó o que fue cancelada), ENTONCES EL SISTEMA no lo
  envía y lo registra como descartado, indicando el motivo.
- RF-9: MIENTRAS el correo no esté configurado (faltan servidor, remitente o unas
  credenciales puestas a medias) o el servidor no responda (tiempo de espera agotado o
  conexión rechazada), EL SISTEMA sigue funcionando con normalidad, avisa en el log y trata
  cada intento como un fallo temporal (RF-6): el aviso queda pendiente, nunca se marca como
  perdido por esta causa.
- RF-10: EL SISTEMA mantiene cada envío en uno de cuatro estados —pendiente, entregado,
  fallido (rechazo definitivo del destinatario, dirección inválida o error local de
  composición) o descartado (aviso perdido)— y lo registra en el log con los campos de
  RF-17, que incluyen el estado y el motivo. Un envío pendiente es un estado legítimo y dura
  hasta que se entrega o se vuelve un aviso perdido.
- RF-11: EL SISTEMA no incluye motivo de consulta, notas ni diagnósticos en ningún email:
  solo los datos de la cita y de contacto.
- RF-12: SI la aplicación no estaba en funcionamiento a la hora del recordatorio (cerrada,
  suspendida o apagada) y vuelve a estarlo con la consulta todavía no ocurrida, ENTONCES
  EL SISTEMA envía ese recordatorio en el primer ciclo de procesamiento posterior (como
  máximo 60 segundos después de arrancar o reanudar), sin antelación mínima: puede llegar
  minutos antes de la cita. Esta recuperación no aplica si la consulta se agendó en esa hora
  o después (RF-4).
- RF-13: SI el servidor de correo rechaza un envío de forma definitiva para la dirección del
  destinatario (respuesta 5xx en `RCPT TO`), ENTONCES EL SISTEMA lo deja como fallido, no lo
  reintenta y lo registra en el log con el motivo. Una respuesta 5xx global no es un rechazo
  definitivo: se reintenta como fallo temporal (definición).
- RF-14: SI recepción cancela una consulta cuyos avisos de agendamiento o recordatorio
  todavía están **pendientes** (no entregados ni fallidos), ENTONCES EL SISTEMA los descarta
  y solo envía el aviso de cancelación. Un envío que el servidor ya aceptó no se puede
  retirar.
- RF-15: EL SISTEMA usa un servidor SMTP configurable (host, puerto, cifrado y credenciales
  opcionales) y un remitente configurable (nombre visible y dirección), más unos datos de
  clínica configurables (nombre y dirección). Las credenciales van juntas o no van: usuario
  sin contraseña (o al revés) es una configuración a medias y no permite enviar. Si falta el
  servidor o el remitente, el correo se considera no configurado (RF-9). La falta de datos
  de clínica no impide el envío, solo omite esas líneas.
- RF-16: SI un destinatario no tiene dirección de correo o no cumple la definición de
  dirección válida, ENTONCES EL SISTEMA marca ese envío como fallido antes de conectar con
  el servidor, cuenta ese intento en el registro (RF-17) y no impide el envío al otro
  destinatario. La validación tiene prioridad sobre cualquier estado del correo (RF-9): con
  el correo sin configurar, una dirección inválida queda fallida, no pendiente.
- RF-17: EL SISTEMA registra cada intento de envío, no solo el resultado final, en **una
  sola línea** por intento o cambio de estado, con la fecha y hora del registro, el tipo de
  aviso, la consulta, el rol y la dirección del destinatario, el número de intento y el
  resultado o motivo del fallo. El contador empieza en 0 y suma 1 en cada intento (incluido
  el que entrega y los fallos locales de RF-16); descartar un aviso no es un intento y no lo
  incrementa. El contador es propio de cada envío y no se reinicia al cambiar la
  configuración.
- RF-18: SI un aviso de cancelación sigue pendiente **más de** 7 días naturales (contados en
  hora local desde el instante de la cancelación), ENTONCES EL SISTEMA lo descarta y lo
  registra como descartado. En el instante exacto de los 7 días todavía se intenta; deja de
  intentarse a partir de ese instante (exclusivo). El plazo es fijo, no configurable.

## Requisitos no funcionales
- La operación de recepción (agendar/cancelar) no espera al envío del email: se responde al
  instante y el envío ocurre después. La decisión de encolar pertenece a la capa de
  negocio, no a la interfaz. La cita y sus avisos se guardan en la misma operación de base
  de datos: un fallo de envío no afecta a la cita, y un fallo de base de datos afecta a
  ambos por igual (si no se puede guardar, la operación completa falla; no hay cita sin sus
  avisos ni avisos sin cita).
- La cola es **persistente en la base de datos** (tabla `envios_email`), transaccional con la
  consulta: sobrevive a cierres, cortes de luz y reinicios del equipo. No es una lista en
  memoria.
- La app sigue siendo operable sin conexión: agendar y cancelar funcionan siempre; los
  avisos se encolan y salen cuando el servidor de correo vuelve.
- Seguridad y datos personales: las credenciales SMTP nunca se muestran en la interfaz, ni
  se escriben en el log, ni viajan en ningún email; el servidor de correo recibe solo los
  datos de la cita y los contactos de las dos partes (nunca datos clínicos); la cola no
  guarda el cuerpo del email, solo la referencia a la consulta y el estado. La contraseña
  SMTP se guarda en la configuración local del equipo (`config.json`, permisos restringidos)
  y se pasa al proceso por entorno: no se cifra en reposo porque el proceso debe leerla sin
  intervención; es una excepción consciente al punto 5 de la constitución. Las filas
  terminadas (entregadas, fallidas o descartadas) se conservan como máximo 30 días desde
  `terminado_en` y se purgan en el primer ciclo que cumpla el plazo; las pendientes se
  conservan mientras el aviso siga teniendo sentido. La clínica es la responsable del
  tratamiento de los datos que se envían.
- Cifrado: la conexión con el servidor usa TLS (STARTTLS o SSL). Nunca se envían
  credenciales ni contenido sin cifrar; si el servidor no ofrece cifrado, el envío queda
  pendiente como fallo temporal y se registra, sin degradar a texto plano.
- Idioma y codificación: textos en español, correos en UTF-8 (acentos y ñ correctos en
  asunto y cuerpo).
- Log: cada intento y cada cambio de estado queda en `data/logs/` en **una sola línea** con
  los campos de RF-17; nunca se registra el cuerpo del email ni la contraseña SMTP. El log
  es auxiliar: si no se puede escribir, el envío y la operación de recepción continúan. La
  aplicación no rota el log; su tamaño lo gestiona el paquete/equipo (fuera de alcance).
- Ritmo: como máximo 10 correos por ciclo (un ciclo cada 60 segundos), para no saturar el
  servidor de correo. El tamaño de la cola está acotado por las consultas pendientes: como
  máximo **dos** avisos de agendamiento y **dos** de recordatorio por consulta (uno por
  destinatario), más dos de cancelación (paciente y médico), y los avisos perdidos se
  descartan. Las filas de una misma consulta no se agrupan aunque el buzón coincida.
- Una sola instalación: la aplicación portable se ejecuta una vez por equipo y una sola
  instalación usa la cuenta de correo; no se coordina entre equipos ni se contempla más de
  un proceso enviando a la vez.
- Plataformas: solo Windows x64, igual que el resto del paquete portable.

## Casos límite
- Consulta agendada y cancelada antes de que salga ningún email: se descartan los avisos
  pendientes de esa cita y solo se envía el de cancelación (RF-14).
- Recordatorio cuya hora cayó con la app cerrada o el equipo suspendido: se envía en el
  primer ciclo al reanudar si la consulta aún no ha ocurrido; si ya pasó, se descarta y se
  registra (RF-8, RF-12). No hay antelación mínima.
- Reapertura tras varios días sin conexión: los avisos perdidos se descartan; los que
  siguen teniendo sentido salen, como máximo 10 por ciclo.
- Paciente con varias consultas (en días distintos): recibe un email por consulta; no se
  agrupan.
- Paciente y médico con el mismo buzón: reciben dos correos (no se deduplica por buzón).
- Email rechazado por buzón inexistente (respuesta permanente del servidor): no se
  reintenta; queda fallido en el log (RF-13).
- Rechazo temporal del servidor (buzón ocupado, límite de envío, error 4xx): se reintenta
  con la espera normal; el aviso no se pierde mientras la cita siga futura.
- Destinatario sin email o con formato inválido: fallido sin conectar con el servidor, sin
  afectar al otro destinatario (RF-16). Si los dos son inválidos, quedan dos filas fallidas
  registradas y la operación de recepción se considera completada.
- Servidor SMTP caído, autenticación rechazada o certificado inválido: fallo temporal, la
  cola espera; los avisos de agendamiento y recordatorio no se pierden.
- Servidor que no ofrece TLS: no se envía nada (no se degrada a texto plano); queda
  pendiente y se registra como fallo temporal.
- Servidor que acepta el mensaje y luego lo rebota: el sistema no se entera; fuera de
  alcance.
- Reintento de un envío que el servidor ya había aceptado: el sistema no lo reenvía si ya
  lo registró; si el proceso murió entre la aceptación y el registro, puede repetirse
  (RF-7, límite conocido). Si el servidor lo aceptó antes de una cancelación, el aviso puede
  llegar después del de cancelación (RF-14).
- El médico es dado de baja después de agendar: el recordatorio y la cancelación se envían
  igual, con los datos del médico que siguen en la base de datos al enviar (la baja es
  lógica y no borra sus datos). No se guarda una copia del agendamiento.
- El paciente o el médico se desactivan tras agendar: los avisos siguen saliendo; la baja
  no cancela la cita.
- Los datos de contacto del médico o del paciente cambian tras agendar: el email muestra
  los vigentes en el momento del envío, no una copia del momento del agendamiento. La
  **dirección a la que se envía** es la que quedó guardada al encolar (es la que se validó
  en RF-16); un cambio de email posterior se aplica a los avisos que se encolen después.
- Cita agendada para hoy con el recordatorio ya vencido: no hay recordatorio, pero el aviso
  de agendamiento sale igual, aunque falte menos de una hora (RF-4).
- Aviso de agendamiento que sigue pendiente cuando la cita ya pasó: se descarta (RF-8).
- Consulta cancelada cuando su fecha ya había pasado: la cancelación se registra en la
  consulta, pero no se crea ningún aviso de cancelación (no queda ninguna fila pendiente que
  descartar). La cancelación de una cita futura que siga pendiente se envía dentro de los 7
  días naturales aunque la cita llegue a pasar; después se descarta (RF-18).
- Consulta agendada con más de 30 días de antelación: sus avisos pendientes se conservan
  hasta que se envían o pierden sentido; la retención de 30 días solo afecta a las filas
  terminadas.
- Consultas creadas antes de activar esta funcionalidad: no reciben recordatorio (no hay
  aviso encolado ni forma de saber cuándo se agendaron); sí reciben cancelación si se
  cancelan.
- Cola con muchos pendientes (sin conexión durante días): no bloquea la app y no crece sin
  límite, porque cada consulta genera un número acotado de avisos y los perdidos se
  descartan; los pendientes no se descartan por antigüedad mientras la cita siga futura.
- Cambio de hora del sistema (horario de verano, ajuste manual) o cambio de zona horaria:
  se respeta la hora local vigente para calcular el recordatorio; la fecha y hora de la
  cita se muestran tal como se guardaron, sin recalcular. Un recordatorio ya entregado no
  se reenvía aunque el reloj retroceda; uno ya encolado conserva el instante con el que
  nació (no se recalcula).
- Hora del recordatorio inexistente por el salto de horario (p. ej. 02:30): se usa la
  primera hora válida posterior de ese día. Si la hora está repetida (el reloj vuelve
  atrás), se usa la primera ocurrencia y no se envía dos veces.
- Cambio de la hora del recordatorio con avisos ya encolados: los recordatorios ya creados
  conservan el instante con el que nacieron; el valor nuevo solo se aplica a los avisos que
  se encolen después.
- Respuesta 5xx global del servidor (relay denegado, cuota de la cuenta, mensaje demasiado
  grande): fallo temporal, se reintenta. Solo el 5xx ligado a la dirección del destinatario
  es definitivo. Una respuesta 3xx inesperada o un cierre de conexión sin respuesta también
  se tratan como fallo temporal.
- Certificado TLS inválido o caducado: fallo temporal; el aviso queda pendiente y se
  registra, sin enviar nada en claro.
- El servidor acepta el mensaje y la conexión se corta antes de responder: el cliente no
  puede saber si se entregó, lo trata como fallo temporal y puede duplicarlo. Es el mismo
  límite conocido de RF-7.
- Dirección con comas, punto y coma, comillas o caracteres de control: no es una dirección
  válida (definición), queda fallida sin conectar y no se interpreta como varios
  destinatarios.
- Reapertura tras más de 30 días: las filas terminadas se purgan y las pendientes siguen su
  curso (se envían o se descartan por vigencia). La purga no crea filas nuevas.
- Base de datos llena o caída al encolar: la operación completa falla y no queda una cita
  sin sus avisos; se reintenta desde la interfaz como cualquier error de base de datos.
- Credenciales SMTP con caracteres especiales o cambiadas a mitad de la cola: se usan tal
  cual (UTF-8) en el siguiente intento; el contador de intentos de cada aviso no se
  reinicia por el cambio.
- Cambio de configuración entre intentos (otro servidor, otra cuenta u otro remitente):
  cada intento usa la configuración vigente en ese momento y se registra en el log; un
  mismo aviso puede salir con remitentes distintos.
- Reloj del equipo muy desviado: los avisos se calculan con ese reloj; el caso se detecta
  en el log (fechas absurdas) y se resuelve corrigiendo el equipo, no la aplicación.
- Corte de luz o cierre forzado durante un envío: el envío puede quedar pendiente y
  reintentarse (RF-7).
- Base de datos no disponible al procesar la cola: el ciclo falla, se registra y se
  reintenta en el siguiente; no se pierden filas ya guardadas.
- Disco lleno o log sin permisos: el envío y la recepción continúan; se pierde la traza.
- Doble clic al agendar: cada petición **aceptada** crea una consulta distinta y, por tanto,
  sus propios avisos. Si la segunda petición la rechaza una regla de negocio (por ejemplo,
  el paciente ya tiene consulta ese día), no se crea consulta ni aviso alguno. Doble clic al
  cancelar: la segunda petición no duplica los avisos ya encolados (el índice único
  `(consulta_id, tipo, destinatario)` lo impide); un reintento de un mismo envío tampoco se
  duplica (RF-7).
- Dos equipos con la misma cuenta de correo: fuera de alcance; no hay coordinación entre
  instalaciones.
- Purga de filas terminadas: no recrea avisos; una consulta futura ya notificada no recibe
  un segundo aviso por la purga.

## Fuera de alcance
- Reprogramar consultas (hoy no existe esa operación).
- Reenvío manual desde la interfaz, panel o historial de envíos visible para recepción.
- Rebotes, acuses de entrega y cualquier notificación posterior del servidor de correo.
- Deduplicación por buzón: si dos destinatarios comparten correo, reciben dos emails.
- Coordinación entre varias instalaciones de la aplicación.
- Instalar, administrar o configurar el servidor SMTP: la clínica aporta uno ya operativo.
- Plantillas editables por el usuario, adjuntos o invitaciones de calendario (.ics).
- SMS, notificaciones push o cualquier otro canal que no sea email.
- Rotación del log de la aplicación: la gestiona el paquete/equipo, no la app.
- Recordatorios múltiples por consulta o configurados por el paciente.
- Emails de marketing y comunicación masiva.
- Cuentas o portal de pacientes; sin nuevas pantallas ni cambios de flujo.
- Multi-idioma: los emails salen solo en español.

## Criterios de finalización
- Cada RF verificado con test automatizado o demo manual documentada; el resto de la suite
  del proyecto en verde. La simulación del envío (pasarela de correo simulada en los tests)
  cuenta como test automatizado. La evidencia de las demos se guarda en la carpeta de la
  spec (capturas o fragmentos de log) al cerrar la tarea de QA.
- Demo del flujo completo con un servidor SMTP real: agendar → paciente y médico reciben el
  email; cancelar → ambos reciben la cancelación, sin motivo.
- Demo del recordatorio de día anterior, adelantando la hora del recordatorio en la
  configuración en lugar de tocar el reloj del equipo.
- Demo del recordatorio recuperado: app cerrada a la hora del recordatorio, se abre a la
  mañana siguiente con la consulta aún futura → el recordatorio sale; con la consulta ya
  pasada → se descarta. Repetir con el equipo suspendido en lugar de cerrado.
- Demo de cita agendada en la hora del recordatorio o después: no recibe recordatorio ni
  tras reiniciar.
- Servidor SMTP caído: la consulta se agenda igual, el envío queda pendiente y sale al
  recuperar; el log muestra cada intento.
- Rechazo definitivo simulado (buzón inexistente): el envío no se reintenta y queda fallido
  en el log.
- Cierre y reapertura de la app con pendientes: los reintentos continúan sin duplicados.
- Cancelación inmediata tras agendar: solo sale el email de cancelación.
- Servidor sin TLS o credenciales incorrectas: los avisos de agendamiento y recordatorio
  quedan en cola y salen al corregir la configuración; las cancelaciones caducan a los 7
  días (RF-18) y se registran como descartadas si no se corrige antes.
- QA del ZIP portable en carpeta limpia y release publicada.

## Dudas abiertas
Ninguna. Las dudas de las revisiones anteriores se resolvieron con el propietario
(apéndice A); las ambigüedades, contradicciones y casos límite detectados por el QA del
2026-11-23 se cerraron en T7-bis con las decisiones del apéndice A y quedan reflejados en
las definiciones, los RF y los casos límite de esta spec.

## Apéndice A — decisiones cerradas
- **Proveedor** → descartado. Decisión del propietario: **stack estrictamente local**, con
  SMTP contra un servidor configurado por la clínica. Se retira Resend (y con él la clave
  de API, el límite de 100/día y el remitente de pruebas). Consecuencia asumida: si la
  clínica no tiene servidor de correo, no hay avisos; quedan en cola.
- **Idioma** → ratificado por el propietario: dominio con nombres en español
  (`NotificacionConsultaService`, `ReglasDeEnvio`, `EnvioEmail`) e infraestructura en inglés
  (`EmailGateway`, `EmailQueueProcessor`, `EmailProperties`); comentarios y textos en
  español. `AGENTS.md` ya recoge esta convención.
- **Recordatorio perdido con la app cerrada** → RF-12: se envía en el primer ciclo tras
  reanudar si la consulta aún no ha ocurrido; si ya pasó, se descarta. Es el caso normal (la
  clínica cierra a las 17:00 y la hora del recordatorio es 18:00), no una excepción.
- **Tope de reintentos** → RF-7: no hay tope; un envío se reintenta mientras siga teniendo
  sentido. La excepción es el rechazo definitivo (RF-13).
- **Remitente** → RF-15: configurable y obligatorio para enviar. Al no haber proveedor, no
  existe remitente de pruebas: sin remitente, el correo está «no configurado» (RF-9).
- **Cancelación antes de que salgan los emails** → RF-14: los pendientes de esa cita se
  descartan y solo se envía el aviso de cancelación.
- **Revisiones QA del 2026-11-19** → cerradas las ambigüedades y contradicciones de las dos
  pasadas: asuntos y contenido por tipo, «vigente» con dimensión temporal, «no configurado»
  definido, formato de dirección, prioridad de RF-16, clasificación 4xx/5xx del servidor,
  entrega = aceptación del servidor, retención solo de filas terminadas, plazo fijo de 7
  días, consultas antiguas sin recordatorio, hora inexistente por cambio de horario,
  escapado HTML, log auxiliar, purga sin recrear avisos y duplicados por doble clic.
- **Cierre del QA del 2026-11-23 (T7-bis)** → se fijan: instante exacto de cita pasada
  (inclusive), hora del recordatorio global en `HH:mm` de 24 h, credenciales opcionales pero
  completas, dirección de 254 caracteres máximo sin separadores ni inyección de cabeceras,
  contacto = teléfono + email, una línea de log por intento o cambio de estado y contador
  que empieza en 0, cola persistente en base de datos, ciclo de 60 s para RF-12, formato de
  fecha/hora de los correos, retención desde `terminado_en`, límite de 7 días exclusivo,
  tope de cola por destinatario, doble clic al agendar sujeto a la regla de negocio,
  rechazo definitivo solo si el 5xx está ligado al destinatario (un 5xx global es temporal),
  y snapshot/vigencia: la dirección de envío es la guardada, los datos mostrados son los
  vigentes. La contraseña SMTP en `config.json` con permisos restringidos se registra como
  excepción consciente al punto 5 de la constitución.

## Apéndice B — relación con la constitución

- **Punto 1 (stack mínimo)**: se añade `spring-boot-starter-mail` (Jakarta Mail), la
  librería de correo del propio stack Java, **por mandato de esta spec**. Es una excepción
  registrada, igual que el starter de Redis de la 002; la constitución ya admite las
  excepciones registradas en la spec activa. No hay SDK de terceros ni servicio en la nube.
- **Punto 2 («ni más ni menos»)**: definiciones, asuntos, contenido, estados, límites,
  clasificación y decisiones de los casos límite quedan cerrados. El plan concreta el
  **cómo** (estructura del cuerpo, orden de las líneas y formato interno del log) sin añadir
  comportamiento; el cumplimiento se comprueba con la spec y sus tests, no con una
  interpretación libre.
- **Punto 3 (negocio separado de la interfaz)**: encolar y procesar son capa de negocio; la
  interfaz de recepción no cambia.
- **Punto 4 (tests con dependencias del proyecto)**: los tests automatizados usan mocks de
  la propia librería y `node --test`; no se instalan paquetes de test. La demo manual de T6
  usó un servidor SMTP de pruebas y un truststore externos, que **no** forman parte de la
  suite ni del producto; su uso está documentado en la evidencia y la constitución contempla
  las demos manuales con herramientas del sistema.
- **Punto 5 (protección de datos)**: además de lo que exige la constitución, la spec añade
  minimización, prohibición de datos clínicos, no registrar cuerpos y retención de 30 días
  para filas terminadas. La contraseña SMTP se guarda en `config.json` con permisos
  restringidos y viaja por entorno, nunca por log, interfaz ni email; no se cifra en reposo
  porque el proceso local debe leerla sin intervención. Queda registrado como excepción
  consciente y la constitución la recoge. La base legal y la relación con el servidor de
  correo corresponden a la clínica.
- **Punto 6 (nombres)**: se aplica la regla híbrida ratificada: dominio en español,
  infraestructura en inglés. `AGENTS.md` y la constitución la recogen para que la convención
  no quede solo en la memoria.
- **Punto 7 (si falta una decisión, parar)**: las decisiones operativas (SMTP local, hora del
  recordatorio, límites, plazos, clasificación, casos límite) están en la spec y en el
  apéndice A, no solo en el plan.
- **Deriva documental (corregida en T7)**: la constitución ya fija Spring Boot 4.1.2 y
  `AGENTS.md` ya dice 4.1.2 y migraciones V1–V10 sin V5. No queda deriva pendiente.
