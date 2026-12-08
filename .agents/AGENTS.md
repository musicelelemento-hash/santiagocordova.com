# Nueva Luz 3.0 & SantiagoCordova - Agente Maestro

Este archivo define las reglas arquitectónicas, los flujos de estado crítico y las pautas de desarrollo para el ecosistema "SantiagoCordova" (Aplicación Web) y la Extensión "Nueva Luz 3.0" (SRI Automation). 

Cualquier IA operando en este entorno **DEBE** leer y respetar estas instrucciones antes de proponer u ejecutar cambios en el código.

---

## 0. OBJETIVO GENERAL DEL PROYECTO

> **Obtener TODOS los comprobantes de declaraciones a la fecha.**

No es «declarar el mes en curso». Es que cada contribuyente tenga guardado el
comprobante de **cada** declaración presentada. Declarar lo pendiente es una
parte del trabajo; la otra —y la que quedaba sin hacer— es recuperar los
comprobantes de lo que ya se declaró.

De ahí que Consulta de declaraciones sea tan importante como el wizard de
recepción: ahí está el histórico completo, una fila por período, cada una con
su botón «Comprobante de declaración».

`bajarTodosLosComprobantes()` recorre esa tabla entera y baja lo que falte,
salteando lo que el registro local ya da por guardado. El botón 🧾 del HUD lo
dispara a mano; `sriTraerComprobantes()` hace lo mismo desde la consola.

### Y que cada compra vaya donde corresponde

Tener el comprobante no alcanza si la declaración lo mete en el casillero
equivocado. La declaración separa lo deducible de lo no deducible según la
actividad del proveedor, y hoy el bot mete todas las facturas en un solo
bloque. La base de proveedores de la §7 es lo que falta para cerrar eso — y de
paso resuelve el anexo de gastos personales y la devolución de IVA de tercera
edad, que preguntan lo mismo sobre el mismo RUC.

---

## 0a. DOS IAs TRABAJANDO A LA VEZ — leé esto antes de tocar nada

> Anotado el **07-sep-2026**, a pedido del usuario: *«estamos trabajando con
> Gemini en paralelo»*. Puede que quien lea esto no sea la única IA sobre este
> repositorio en este momento.

### Las tres reglas que evitan pisarse

**1 · El disco no es tuyo mientras lo leés.** Entre que leés un archivo y lo
escribís, la otra IA pudo haberlo cambiado. Nunca sobrescribas un archivo
entero a partir de lo que leíste hace rato: buscá el fragmento exacto,
verificá que aparezca **una sola vez**, y reemplazá ése. Todos los parches de
este proyecto se hacen así, y por eso se pueden aplicar sin miedo:

```python
if s.count(viejo) != 1:
    raise SystemExit('esperaba 1, encontro %d' % s.count(viejo))
```

Si el conteo no da 1, **parar y mirar** — significa que el archivo no es el que
creías. No "arreglarlo" ampliando el patrón.

**2 · `npm run build` es de a uno.** `build/content.js` lo generan los siete
`src/*.js` concatenados. Si las dos IAs compilan a la vez, gana la última y la
otra se queda con un bundle que no corresponde a su código — y el síntoma es
un fallo imposible de reproducir. Antes de compilar, `git status`: si hay
cambios en `src/` que no son tuyos, la otra IA está en el medio de algo.

**3 · Un commit, un tema.** Nada de commits que tocan el 5%, la subida y el
panel a la vez. Si hay que revertir, tiene que poder revertirse una cosa sin
llevarse las otras dos por delante.

### Los dos documentos, y para qué sirve cada uno

Hay **dos** archivos de estado, a propósito. No compiten:

| Archivo | Qué es | Cuándo se escribe |
| :--- | :--- | :--- |
| **`.agents/AGENTS.md`** (éste) | la **memoria permanente**: reglas, la Matriz de selectores, las lecciones y por qué se tomaron | cuando algo se aprende para siempre |
| **`STATE.md`** (raíz) | el **parte del día**: qué se resolvió hoy, quién está en qué, el mapa de archivos | cada jornada de trabajo |

Lo carga automáticamente sólo el primero (`@.agents/AGENTS.md` desde los
`CLAUDE.md`). **`STATE.md` hay que abrirlo a mano** — hacelo al empezar, dice
en qué anda la otra IA.

Si los dos se contradicen, gana el que traiga **evidencia** (un log, una
respuesta HTTP, una captura), no el más reciente.

### Cómo dejar una propuesta en vez de hacerla

Cuando veas algo que conviene cambiar pero **no es lo que te pidieron**, no lo
hagas: anotalo. Las propuestas viven en la **§0c**, con este formato:

```
### Propuesta · <título corto>
**Quién la propone**: <IA / fecha>
**Qué se vio**: el hecho concreto, con el log o el archivo.
**Qué se propone**: el cambio.
**Qué cuesta / qué rompe**: honesto, incluido «no sé».
**Estado**: propuesta · aceptada · descartada (con el motivo)
```

Una propuesta descartada **se deja escrita con el motivo**. Si no, la próxima
IA la vuelve a proponer y se vuelve a descartar.

### Lo que NO se toca sin pedirlo

- **La Matriz de la §6.** Un `id` entra sólo con evidencia de que el bot
  escribió en él, nunca por patrón numérico. Lo dice la §5b y ya salvó dos
  veces.
- **El contrato de envío de la §4.** Cinco condiciones, todas obligatorias.
  Agregar está bien; aflojar una, no.
- **Los bancos de `tests/`.** Se agregan comprobaciones; no se borran. Cada una
  cuida un fallo que llegó a pantalla y costó un lote.
- **Las claves.** Ni en `shared_config.js`, ni en el DOM del SRI, ni en un log.

### Antes de decir «listo»

```bash
node --check src/0*.js && npm run build
```

y los **veintidós** bancos en `tests/index.html` (hace falta el servidor:
`bancos-extension` en `.claude/launch.json`, los `file://` no ejecutan
scripts). **777 comprobaciones, verdes el 10-sep-2026** — los dos últimos
bancos agregados ese día: `migrar` (36) y `lote` (39). Si tu cambio baja ese número, algo se rompió; si lo sube,
dejá dicho qué agregaste.

> **La suite entera tarda unos cinco minutos**, y `bendita` roza el tope: el
> 10-sep-2026 terminó en una corrida y en la siguiente dio «no terminó ·
> 135 s». **Sola pasa con 26 verdes**, así que no está roto — monta el popup
> real con todos sus scripts y tarda. Si vuelve a salir en rojo por tiempo,
> el arreglo es subirle el tope al corredor o aligerar ese banco, no buscar un
> fallo que no existe.

---

## 0c. PROPUESTAS ABIERTAS

> Formato en la §0a. Lo que está acá **no está hecho**: es lo que una IA vio y
> dejó anotado para que lo decida el usuario, u otra IA con más contexto.

### Propuesta · El WhatsApp nunca notificó: la cola estaba cerrada para la extensión, el estado 'por_aprobar' no existe y el bot ignoraba a los desconocidos

**Quién la propone**: Claude · 08-dic-2026, cerrando el diagnóstico que dejó
anotado la propuesta siguiente, esta vez probando contra la base real.
**Qué se vio**: `notifications` tenía **0 filas** — nunca se encoló ni un PDF.
No era que faltara el disparador: el camino entero estaba cerrado, y cada
cerradura se probó contra el proyecto real, no se dedujo del código:

- La función `encolarNotificacionWhatsAppPendiente()` de la extensión
  (`extenciones web/01_Nueva_Luz_3.0/src/01_utilidades_y_pdf.js:3091`, llamada
  en `:3061`) inserta con la llave **anon**, y la RLS de `notifications` sólo
  permite `authenticated`: HTTP 401
  `{"code":"42501","message":"permission denied for table notifications"}`.
  Por eso no se encoló nunca nada.
- El CHECK `notifications_estado_check` **no acepta `'por_aprobar'`** (probado:
  HTTP 400, código `23514`). La extensión (`01_utilidades_y_pdf.js:3130`) y
  `screens/WhatsAppScreen.tsx:241-255` lo usan/escriben como estado inicial,
  así que ese estado no puede existir hoy.
- `clients.is_notified_whatsapp` y `notified_whatsapp_at` **no existen**
  (probado: `42703 column does not exist`). El bot las escribe al enviar y
  falla en silencio; la ficha nunca puede mostrar «avisado por WhatsApp» desde
  ahí.
- El PDF de la declaración a veces sólo está en
  `declaration_history[].proof_file.content` como data URI base64 (**608
  declaraciones**); en otros casos hay `.url` pública de R2 (**226**, responde
  200). El bot sólo miraba `.url`, así que mandaba texto sin PDF.
- El bot Baileys tenía en `memoria_chats.json` **5 chats con
  `silenciadosHasta` a +120 min**: cada vez que Santiago contesta a mano desde
  su teléfono, el código silencia ese chat 120 min y el bot ignora las
  respuestas del cliente en ese lapso. Además ignoraba a todo contacto que no
  fuera cliente registrado y cuyo texto no pareciera consulta contable; y en el
  chat propio sólo atendía `menu`/`!buscar`.
- El log del bot acumulaba **147 «conectado» / 140 «Conexión cerrada (440)»**
  (bucle de sesión reemplazada) y `dist/index.js` estaba desactualizado
  respecto de `src/index.ts`, así que el código que corría no era el que se
  leía.

**Qué se propone**: que el encolado deje de depender de la extensión y lo haga
el bot con **service key**, leyendo `clients.declaration_history` con un
reconciliador nuevo y **marca de agua** (no reenvía historia vieja); que el bot
atienda todo lo que entra —desconocidos y chat propio incluidos— con un
silencio corto en vez de 120 min; que saque el PDF de `proof_file.content`
base64 cuando no haya URL; que despache también el `canal:'email'` con Resend
desde el mismo proceso; y que el socket único/backoff evite el bucle de
reconexiones. **No abrir `notifications` a `anon`**: la llave va en el bundle
de la extensión y cualquiera podría encolar envíos desde el número del estudio
— por eso la RLS no se toca. La web suma `screens/NotificacionesScreen.tsx`
con su ruta y menú, y el archivo opcional
`santiagocordova-main/database/notifications_estado_por_aprobar.sql` agrega
`'por_aprobar'` al CHECK **sólo si** se quiere el flujo de aprobación clásico
(no hace falta correrlo para que el envío salga).

**Qué cuesta / qué rompe**: el bot pasa a contestar a desconocidos, que es lo
que el usuario venía pidiendo pero cambia el comportamiento frente a un chat
personal — el criterio de a quién responder queda pendiente (la clasificación
de contactos sigue sin existir, ver §0b.6). El reconciliador necesita la marca
de agua para no disparar meses de declaraciones viejas de una; la tiene. La
pantalla nueva es código sin ver en pantalla. Y nada de esto se puede dar por
bueno hasta reiniciar el bot de verdad (compilando `dist/` desde `src/`) y
probar desde el teléfono: el mensaje de prueba del 08-dic nunca llegó al
protocolo de WhatsApp, así que esa verificación sigue pendiente y no la
resuelve ningún cambio de código.

**La causa real del «no contesta», encontrada al probar el envío (08-dic-2026
10:30): WhatsApp ya migró los chats a LID.** Con el socket real se comprobó que
`sendMessage` a `...@lid` funciona, y a `...@s.whatsapp.net` devuelve
`bad-request` dentro de `assertSessions` (la consulta USync que resuelve el
número hacia LID responde 400). El bot mandaba **todo** a
`...@s.whatsapp.net`: la cola de PDFs y cualquier respuesta a un número — por
eso «el bot está conectado pero no manda nada». Arreglo: `resolverDestino()`
resuelve el LID con `onWhatsApp()` antes de mandar, cachea 12 h y persiste el
mapa teléfono↔LID en `files/whatsapp_lid_map` (así un mensaje entrante que sólo
trae LID también se reconoce como cliente). Probado con el número de prueba
`0993083943`: **dos mensajes entregados y marcados `enviado` en
`notifications`**, uno de texto y uno con PDF adjunto y el saludo de
declaración presentada. Lo único que no se puede simular desde acá es el
mensaje entrante real desde otro teléfono — ésa es la prueba que queda del lado
del usuario.

**Y la causa de fondo del «una sola flechita / a los clientes no les llega»
(08-dic-2026, tarde): la SESIÓN estaba corrupta, no el código.** El log de
Baileys mostraba `Failed to decrypt message with any known session` /
`MessageCounterError: Key used already or never filled` / `Bad MAC`: el estado
de claves del dispositivo estaba desincronizado (por los ciclos 440 de la
sesión duplicada). Consecuencias: los mensajes salían aceptados por el servidor
(una flechita) pero **los teléfonos no podían descifrarlos**, y el bot no podía
leer lo que le escribían. Borrar las claves locales (`session-*.json`) no
alcanzó: `Bad MAC` siguió. **Solución: vincular una sesión nueva.** La
vinculación por *código* con la librería vieja (6.7.24) fallaba («no se puede
vincular»), y el QR se quedaba cargando. Se migró el bot a **Baileys 7.1.1**
(la actual; el `require` desde CommonJS funciona en Node 24 y el `tsc` compila
sin cambios salvo importar `makeWASocket` con nombre) y se agregó
`VINCULAR_CON_QR.bat` + `vincular-qr.js`: una página local
(`http://127.0.0.1:3998`) con **QR grande que se renueva solo**, que respalda
la sesión vieja, prueba la entrega automáticamente y arranca el bot.
**Verificado con recibos reales**: `📬 [RECIBO] entregado a … (status 3)` en
el log y `metadata.entregadoEn` en la fila de `notifications`; la pantalla de
Notificaciones ahora muestra **«Entregada ✓»** cuando llegó la doble flechita
(y «Enviada» cuando sólo la aceptó el servidor). El vinculador por código
(`VINCULAR_WHATSAPP.bat`) quedó como alternativa; el camino recomendado es el
QR.

**Estado**: implementada y probada en envío el 08-dic-2026 (texto + PDF);
pendiente: primer mensaje entrante real desde otro teléfono.

### Propuesta · Hay DOS bots de WhatsApp en el repo, y se pisan entre sí — el Baileys es el que se cayó

**Quién la propone**: Claude · 08-dic-2026, mientras diagnosticaba por qué el
número de prueba `0993083943` no contestaba.
**Qué se vio**: además del Worker de Cloudflare con la Cloud API oficial de
Meta (revisado y asegurado el mismo día, ver más abajo en esta sección),
existe **`santiagocordova-main/whatsapp-bot/`**: un segundo bot, con
`@whiskeysockets/baileys` (`package.json`) como dependencia directa — exactamente
la librería no oficial que esta misma sección prohíbe (más arriba, el bloque
«⚠️ `whatsapp-web.js` / Baileys están DESCARTADOS»). Tiene sesión real ya
logueada (`whatsapp-bot/auth_info/creds.json` y decenas de `pre-key-*.json`),
`render.yaml` con disco persistente para esa sesión, y tres scripts de
arranque automático en Windows (`ACTIVAR_INICIO_AUTOMATICO.bat`,
`iniciar_oculto.vbs`, `INICIAR_WHATSAPP.bat`). No es un experimento abandonado:
tiene IA propia (Gemini/OpenRouter), lee fotos de comprobantes de pago,
reenvía el último PDF declarado y crea tareas — un asistente completo.

`whatsapp-bot/bot.log` (local, en esta máquina) muestra que SÍ estuvo
corriendo: `✅ WhatsApp Business conectado (Menú Admin + Visión Pagos + Gestión
Web).` la noche del 07-dic-2026, y que el proceso **murió** poco después con
una excepción no capturada de la propia librería Baileys
(`assertSessions`/`sendRetryRequest`, `Boom bad-request` al reintentar el
envío de una sesión de cifrado) — Node se cerró solo. Nada lo reinicia
después de ese crash salvo un reinicio de Windows o que alguien lo vuelva a
arrancar a mano. Coincide en el tiempo con el reporte del usuario de que el
número de prueba no contestó el 08-dic-2026: la explicación más simple es que
el bot que de verdad estaba respondiendo (Baileys) estaba muerto, no el
Worker de Meta.

**Por qué importa, más allá del bug puntual**: WhatsApp no deja que el mismo
número sea a la vez una sesión normal (Baileys/WhatsApp Web, lo que este bot
usa) y un número de la Business Platform (Cloud API de Meta, lo que el
Worker usa). Si en algún momento el número del estudio se migró a la Cloud
API, es esperable que la sesión de Baileys quede inestable o se cierre sola
tarde o temprano — y si todavía NO se migró, es la Cloud API la que no está
recibiendo nada real todavía. **No se puede saber desde el código cuál de
los dos es "el de verdad" sin que el usuario lo diga.**
**Qué se propone**: que el usuario decida, con el riesgo a la vista —
(a) seguir con Baileys porque ya funciona y es gratis, sabiendo que un día
puede banear el número del estudio sin aviso, con el proceso bajo un
supervisor que lo reinicie solo (hoy no lo tiene); o (b) migrar de verdad al
Worker de Meta (ya asegurado el 08-dic-2026 con verificación de firma) y
apagar/retirar `whatsapp-bot/`. No tocar nada de los dos sin esa decisión.
**Qué cuesta / qué rompe**: nada todavía — no se tocó `whatsapp-bot/`. Un
reinicio simple (correr `npm start` de nuevo) resolvería el síntoma de hoy
sin resolver el riesgo de fondo.
**Estado**: **DECIDIDA el 08-dic-2026 por el usuario — sigue con Baileys.**
Motivo: *«estamos empezando, no vamos a enviar mensajes masivos... somos 50
contribuyentes mensuales»*, y el envío ya pausa 18s entre uno y otro
(`PAUSA_ENTRE_ENVIOS_MS`, `src/index.ts`). El riesgo de baneo del número del
estudio queda aceptado a ese volumen, no descartado como regla general — si
la cartera crece a los 500 contribuyentes de la meta del proyecto, esta
decisión hay que revisarla, no asumir que sigue vigente.

Se hizo, el mismo día: (1) **red de seguridad contra el crash** —
`process.on('uncaughtException'|'unhandledRejection', ...)` en
`src/index.ts`, justo antes de arrancar el servidor HTTP: si Baileys vuelve a
lanzar una excepción como la del 07-dic (`assertSessions`/`sendRetryRequest`,
`Boom bad-request`), ya no tira abajo todo el proceso — se registra y
reconecta a los 5s, igual que el cierre normal de `connection.update`. No
arregla la causa (es un bug/desincronización de la propia librería), sólo
evita que el bot quede mudo sin que nadie se entere. (2) **reiniciado** con
su propio lanzador (`wscript iniciar_oculto.vbs`, el mismo que usa el inicio
automático de Windows) y confirmado conectado (`/health` → `whatsappConnected:
true`). `npm run build` limpio.

**⚠️ CORRECCIÓN el mismo 08-dic-2026, horas después: la red de seguridad del
punto (1) tenía un bug propio, y causó el síntoma que el usuario reportó.**
Probando con un contacto real ("Imprenta", no cliente) el mensaje no llegó
respuesta — no por las palabras clave ni por `esConsultaContable()`: la
excepción de Baileys volvió a disparar (es un bug de retry-receipt de la
propia librería, dispara fácil con un chat nuevo sin sesión de cifrado
cacheada), el `unhandledRejection` la agarró como se diseñó, **pero el
`setTimeout(() => void iniciarWhatsApp(), 5000)` abría un SEGUNDO socket en
paralelo sobre la MISMA sesión** mientras el primero seguía vivo — y WhatsApp
los echa a los dos en bucle (`conflict` → `DisconnectReason.connectionReplaced`,
código 440). El log quedó con **135 ciclos** de "conectado"/"cerrada (440)"
en pocos minutos: el bot estuvo prácticamente todo ese rato sin una conexión
estable, así que cualquier mensaje de prueba en esa ventana se perdía.

Corregido: `manejarFalloFatal()` ya **NO** llama a `iniciarWhatsApp()` — sólo
registra el error y sigue. El socket vivo (`sockActual`) casi siempre sigue
conectado cuando este bug de Baileys ocurre (es un error de UN mensaje, no de
la conexión); si la conexión de verdad se cae, el `connection.update` close
que ya existía sabe reconectar solo, de a un socket a la vez. Reiniciado
(mismo lanzador) y confirmado estable (`/health` → `whatsappConnected:true`,
sin nuevos ciclos de conflicto en 15s de observación).

**Tercera vuelta, con logging de depuración de Baileys activado
(`BAILEYS_DEBUG=1`, agregado como variable opt-in, no afecta producción):
el mensaje de prueba de `0993083943` a `0978980722` NUNCA llegó al proceso.**
Ni el log propio (`📩 [MSG]`, agregado al tope de `messages.upsert`) ni el
número en ninguna forma aparecieron en la traza completa de Baileys durante
la ventana de prueba. Lo que SÍ se vio fue el crash de `assertSessions`/
`sendRetryRequest` otra vez — pero resultó ser de un **grupo de WhatsApp sin
relación** (`120363279756959890@g.us`, participante `593984525666`, "No
session found to decrypt message"): el crash de la noche del 07-dic y el de
hoy NO los disparó nuestra prueba, los dispara tráfico ambiente de ese grupo
cada vez que llega un mensaje suyo que esta sesión no puede descifrar.

**Conclusión: el mensaje de prueba no llegó al nivel del protocolo de
WhatsApp, no es un bug de nuestro código** (nunca entra a `messages.upsert`,
así que ningún filtro nuestro — cliente, palabra clave, silenciado,
cooldown — participa). Esto hay que verificarlo DESDE EL TELÉFONO, no desde
el código: revisar en WhatsApp Business del celular → ⋮ → Dispositivos
vinculados, que esta sesión de Node figure ahí y sea la única; y confirmar en
el teléfono que mandó la prueba si el mensaje a `0978980722` quedó con un solo
check (no entregado) o dos (entregado). Queda pendiente esa confirmación del
usuario antes de seguir tocando código del bot.

**Lección para la próxima vez que se toque este archivo**: un `catch`/
`process.on` que "arregla" un crash reconectando a ciegas puede ser peor que
el crash — mismo espíritu que la regla de este proyecto contra reintentar
rápido sobre un servidor ya saturado (§2d, el SRI). Verificar siempre con el
proceso real corriendo unos minutos, no sólo con el build limpio.

**Lo que sigue pendiente, anotado para cuando la cartera crezca**: la red de
seguridad nueva evita que una excepción mate el proceso, pero no cubre un
crash del proceso completo por otra vía (ej. memoria, Windows reiniciando
sin el inicio automático activo, el `.vbs` no copiado a Startup en esta
máquina). Sin un supervisor de proceso (pm2, o Task Scheduler con
"reiniciar si falla"), un apagón de Windows o un crash fuera de
`uncaughtException`/`unhandledRejection` sigue dejando el bot mudo hasta que
alguien lo note. Con 50 contribuyentes y envío manual pausado, el costo de
no tenerlo es bajo; si la cartera crece, revisar esto junto con la decisión
de arriba.

### Propuesta · `pintarProveedores()` reimplementa a mano lo que `porQueDecidir()` y `pendientes()` ya resuelven

**Quién la propone**: Claude · 06-nov-2026, en una auditoría del panel 🏷️
(`src/07_navegacion_sri.js`, no `06_panel_interfaz.js` — ver la corrección del
módulo 7 más arriba).
**Qué se vio**: `Proveedores.porQueDecidir(rucProveedor, rucCliente)` está
construido, documentado y probado (`tests/proveedores.html`, líneas 216-252),
pero `pintarProveedores()` nunca lo llama — reimplementa a mano la misma
lógica de avisos (la banda de actividad del cliente, la alerta del 5%, la
alerta de estado SRI). Lo mismo con `Proveedores.pendientes(tope,
clienteRuc)`: no se usa en ningún lugar de la extensión (confirmado con grep
en todo `src/`, `popup.js`, `options.js`, `background.js`) salvo en su propio
banco — el panel arma su lista `faltan` con un filtro/orden inline propio que
hace básicamente lo mismo.
**Qué se propone**: hacer que `pintarProveedores()` llame a esas dos
funciones en vez de reimplementarlas. Dos caminos para la misma regla
pueden desincronizarse con el tiempo — uno se corrige y el otro no.
**Qué cuesta / qué rompe**: no se tocó nada todavía porque es un refactor de
lógica ya en producción, sin forma de probarlo contra el portal real en esta
sesión. Bajo riesgo en teoría (las dos funciones ya están probadas por
separado), pero el panel es justo donde se decide a qué casillero va cada
compra — cualquier cambio acá necesita su propia pasada de pruebas antes de
darlo por bueno.
**Estado**: propuesta.

### Propuesta · Botón «probar claves» — HECHA el 11-sep-2026, sin corrida real todavía

**Quién la propone**: el usuario · 10-sep-2026
**Qué se pidió**: *«un botón solo para probar claves, sería como una vuelta
rápida de uno por uno pero de forma inteligente, sería como un rotar
claves»*. O sea: recorrer toda la cartera, entrar con cada clave guardada,
confirmar que el SRI la acepta, y salir — sin tocar ninguna declaración.

**Cómo quedó implementado**: botón 🔑 «Probar claves» en el cajón 🧰
(`07_navegacion_sri.js`). Arma la cola con `SriLoop.armarColaPruebaClaves()`
— nueva, en `02_servicios_y_memoria.js`, hermana de `armarCola()` pero SIN
filtrar por declarado/PDF: acá no importa si ya declaró, sólo si la clave
sirve. Cada cliente entra con `pendingAction: 'probar_clave'`
(`SriLoop.prepararCliente()` para el primero, la rama espejo en
`handleBatchNextClient()` para el resto). En `03_ingreso_y_sesion.js` un
bloque nuevo intercepta ese `pendingAction` en el punto exacto donde el login
exitoso saltaba al perfil (`selloEsperado`, antes de esta rama) y **corta
ahí**: nunca llega a Comprobantes Recibidos ni a ningún wizard — misma guarda
que ya usan `recuperar_comprobante`/`bajar_todos_comprobantes`.

Los tres resultados —**ok** / **rechazada** / **pide cambiar**— **reutilizan
toda la detección ya probada** (`elSriLoRechazo`, `elSriPideCambiarLaClave`,
`recordFailure`/`recordLocked` de `SriCredentialVault`): no se tocó ni una
línea de esa lógica, sólo se agregó una anotación en el registro nuevo
`PruebaClaves` (`sc_prueba_claves`, con `resultado: 'ok'|'rechazada'|'pide_cambio'`)
en los tres puntos donde el flujo ya decide cada caso. El panel del botón 🔑
lee ese registro y pinta el resumen (cuántos ok/rechazadas/piden cambio, con
nombre de cada uno).

**Lo que el banco NO puede probar**: la corrida real contra el portal —
requiere sesión y sería literalmente 500 intentos de login reales. `node
--check` en los 4 archivos tocados + `npm run build` + los 22 bancos
existentes (777 comprobaciones) siguen en verde: no se rompió nada del flujo
de lote ya probado. **Falta una primera corrida real, mirando la consola**,
antes de confiar en esto para 500 contribuyentes de una — empezar con 2 o 3
clientes de prueba, no con la cartera entera.
**Estado**: implementada · sin corrida real todavía.

### Propuesta · Herramientas de un clic para el día a día (certificado RUC, aviso de clave por vencer)

**Quién la propone**: el usuario · 10-sep-2026
**Qué se pidió**: en vez de una barra que sólo declara, que la extensión sea
una caja de herramientas — con un clic, el **certificado de RUC**; con otro,
**cambiar la clave** o que la extensión **avise apenas vea una clave por
vencer** (ya hay detección — `elSriPideCambiarLaClave`, banco `clavevencida`
— sólo falta la sugerencia proactiva, no bloqueante).
**Qué se sabe ya**:
- El aviso de clave por vencer es casi gratis: la detección existe, falta
  mostrarlo como sugerencia (un botón «Cambiarla ahora») en vez de sólo
  frenar el lote.
- El certificado de RUC es una **descarga nueva** — hace falta encontrar el
  endpoint/pantalla real en el portal (no está mapeado todavía) antes de
  prometer un botón. Es un trabajo de reconocimiento, no de código.
- Cambio de clave por lote ya tiene una traza guardada (§8c) y nunca se
  construyó — mismo principio de siempre: proponer el cambio, mostrar a quién
  le pisa una clave que funcionaba, aplicar sólo lo confirmado.
**Qué se propone**: no agregar un cuarto flotante — consolidar. Con la §9c ya
documentando tres superficies distintas (barra, panel, sidebar de
anticipación) y un bug de duplicación recién encontrado, sumar herramientas
sueltas ahí sería empeorar exactamente lo que el usuario está pidiendo
simplificar. Mejor: un panel «Herramientas del día» dentro del cajón 🧰 ya
existente, con estas acciones agrupadas.
**Estado**: propuesta — falta primero mapear el certificado de RUC en el
portal (📐 no sirve para esto, es una pantalla distinta) antes de prometer
nada.

### Propuesta · Automatizar desde un servidor privado, orquestado por el bot de Telegram

**Quién la propone**: el usuario · 10-sep-2026
**Qué se vio**: el usuario preguntó si conviene mover la automatización a un
servidor privado que el bot de Telegram (`telegram-bot/`, ya existe para
notificaciones) pudiera mandar a correr.
**Opinión de Claude, con los motivos**: **no migrar la declaración en sí
todavía.** Tres razones concretas:
1. **Las 500 claves del SRI en un servidor son un riesgo cualitativamente
   distinto** al de hoy (viven sólo en `chrome.storage.local`, en el
   navegador de cada uno — §10a). Un servidor necesita bóveda de secretos,
   cifrado, control de acceso y un plan si lo comprometen — nada de eso existe
   hoy, y hasta que exista, 500 contraseñas del SRI en un lugar es el peor
   escenario posible si algo sale mal.
2. **El SRI ya es sensible a la carga** (§2d: el `ConcurrentAccessTimeoutException`
   del portal, los HTTP 500). Un servidor pegándole desde una sola IP, de
   forma automática y sin un humano mirando, es más fácil de bloquear —y más
   fácil de tumbar el portal para todo el mundo— que 500 sesiones normales
   desde navegadores distintos a lo largo del día.
3. **Todo este proyecto es reglas aprendidas de que un humano tiene que poder
   frenar a tiempo** — el 203, la sustitutiva, el 502/512, cada «frena y
   avisa» de este documento asume que alguien está mirando cuando el bot no
   sabe qué hacer. Correr esto de noche, sin nadie, es sacarle la red de
   seguridad justo donde más costó construirla.

**Lo que SÍ tiene sentido del servidor**: el bot de Telegram ya sirve para
avisar y — con `SC_PRO_DASHBOARD`/el puente (§9c) — podría **disparar** una
corrida en la extensión (mandar la orden), no **correrla él mismo**. Es la
misma idea que ya existe para la web: un botón allá, la extensión responde
acá, con vos mirando.
**Si más adelante hace falta de verdad correr algo sin supervisión**: empezar
por lo de **sólo lectura** — bajar comprobantes (🧾), nunca llenar ni enviar
nada — que es exactamente lo que menos puede salir mal.
**Qué cuesta / qué rompe**: nada si no se hace. Migrar de verdad sería
prácticamente un proyecto aparte (bóveda de credenciales, un navegador
headless real —no llamadas HTTP sueltas, el SRI no lo permite—, manejo de
IP/rate-limit).
**Estado**: propuesta — desaconsejada para la declaración; el disparo remoto
(web/Telegram → extensión) ya existe y alcanza para lo que el pedido busca.

### Propuesta · Auditar los comprobantes archivados con el período equivocado — HECHA el 11-sep-2026, corrida real el 05-nov-2026

**Quién la propone**: Claude · 07-sep-2026
**Qué se vio**: el bug del período (§2c) archivó la declaración de agosto de
2026 de CHAVEZ CORDOVA como **agosto de 2023**, porque su RUC
(`0706482023001`) lleva `2023` adentro. El bug está arreglado, pero **lo que ya
se archivó mal sigue archivado mal**.
**Cuánta gente**: en el lote de 15 del 07-sep, 1 RUC de 15 contenía un `202X`.
Sobre 500 contribuyentes son del orden de **30 o 40** — no es un caso raro.
La corrida real del 05-nov-2026 (ver más abajo) fue contra una base de
**139** clientes, no 500: la estimación de «30-40» no aplica tal cual a la
cartera actual.

**Cómo quedó implementado**: botón 🕵️ «Períodos» en el cajón 🧰. La función
`auditarPeriodosSospechosos()` (`01_utilidades_y_pdf.js`) trae TODOS los
clientes con `declaration_history` de Supabase (mismo fetch que
`listarComprobantesEmbebidos`) y marca como candidato cada declaración donde
**el año del período archivado aparece dentro del RUC del cliente Y no
coincide con el año de `updated_at`** — las dos señales juntas son la huella
exacta del bug; una sola puede ser legítima (una declaración atrasada real,
o una coincidencia de dígitos). Es **sólo lectura**: no mueve ni borra nada,
sólo lista candidatos con nombre, RUC, período archivado y fecha real de
guardado, para que el usuario decida caso por caso.

*Nota de diseño*: se descartó cruzar contra `filed_<ruc>_2011_<mes>_<año>`
(la memoria local) como proponía originalmente esta entrada — un segundo
agente de exploración confirmó que esa clave caduca a los 5 días («Smart
Silence») y no sirve como registro histórico. `sc_declaraciones_locales`
(vía `SriLoop.verDeclaraciones()`) sí persiste, pero tampoco cubre lo
archivado ANTES de que esa función existiera, así que la auditoría quedó
autocontenida en Supabase (período vs. RUC vs. fecha de guardado) en vez de
depender de un rastro local que no llega tan atrás.

**Qué cuesta / qué rompe**: nada — de sólo lectura, confirmado con
`node --check` + `npm run build` + los 22 bancos existentes (777
comprobaciones, sigue en verde). **Falta correrlo contra la base real** para
ver cuántos candidatos tira de verdad y si la heurística necesita ajuste
(por ejemplo, un contribuyente que genuinamente declaró tarde un período
viejo podría aparecer como falso positivo si además su RUC contiene ese año
por coincidencia — revisar los primeros resultados a mano antes de confiar
en la lista). **Listar sí, mover no**: re-archivar sigue siendo decisión del
usuario, caso por caso.

**Corrida real — 05-nov-2026 (Claude, vía un script Node que reproduce la
función leyendo Supabase directo, sin abrir el portal)**: 139 clientes,
1185 declaraciones con `period`, **3 candidatos** de la heurística.

- **1 confirmado**: CHAVEZ CORDOVA GUIDO ERMEL (`0706482023001`) — es
  justo el caso que destapó el bug. Sigue con el registro fantasma
  `period: 2023-08` (guardado el 07-sep-2026, con PDF real archivado en esa
  ruta) **además** del registro correcto `period: 2026-08` (guardado el
  mismo día, ~2 h después). El fantasma nunca se limpió.
- **2 descartados a mano**: MURILLO FRANCISCO EFRAIN (`2026071315102`) y
  MERCHAN HERAS JACINTO EULOGIO (`2026062921293`) disparan la heurística
  porque su RUC empieza con `2026` — pero es la coincidencia de dígitos que
  esta misma entrada ya advertía como riesgo, no el bug: el RUC es
  estructuralmente válido (provincia 20, tercer dígito válido), no un dato
  corrupto. Sí tienen un registro `2026-S1` con `type` y `updated_at`
  vacíos — un problema de calidad de dato aparte, no del año-en-el-RUC.
  **Ningún cliente de los 139 tiene un RUC con formato inválido.**

**Conclusión**: la heurística funciona como se diseñó — encontró el caso
real y no arrastró falsos positivos a la lista final sin que se notara
(los 2 descartes necesitaron mirar el `declaration_history` completo a
mano, tal como esta entrada ya anticipaba). **No se tocó la base**: el
usuario decidió documentar el hallazgo y decidir después si borra el
registro fantasma de CHAVEZ CORDOVA.
**Estado**: implementada · corrida real 05-nov-2026 (1 confirmado, 2
descartados) · pendiente que el usuario decida si limpia el fantasma.

### Propuesta · Un solo lector de texto del portal, y prohibir `document.body.innerText`

**Quién la propone**: Claude · 07-sep-2026
**Qué se vio**: el bot leyéndose a sí mismo ya rompió **tres** veces, cada una
en un lugar distinto y cada una descubierta en producción:

| Cuándo | Qué pasó |
| :--- | :--- |
| modales | `offsetParent` era null en todo `position:fixed`; `dismissSridialogs()` nunca cerró uno |
| login | `document.body.innerText` incluía el HUD, y el bot creyó que el SRI lo rechazaba |
| período | sin cabecera se raspaba la página entera y salía cualquier mes |
| bloqueo | 03-dic-2026: el contenedor del login trae SIEMPRE el enlace «Generar o recuperar clave»; leerlo como aviso marcó como bloqueados a **todos** los contribuyentes y el lote se saltó entero |

Es el mismo error cuatro veces. No es mala suerte: es que **no hay una sola
manera correcta de leer texto del portal**, así que cada quien improvisa la
suya.

**El cuarto caso ya está corregido** (03-dic-2026): el bloqueo lo decide
`avisoDeBloqueoDelPortal()` (`src/01_utilidades_y_pdf.js`). En el cartel de
error vale la palabra suelta; en el texto libre se exige una **frase armada**
—sujeto (clave / cuenta / usuario / RUC / contribuyente / acceso) junto a
«bloquead», «suspendid», «inactiv» o «inhabilitad»— y
`loQueDiceElFormularioDeAcceso()` saca los enlaces del clon antes de leer.
Banco: `tests/login.html` secciones F-I (16 comprobaciones nuevas). Esta
propuesta de abajo **sigue abierta**: el arreglo la vuelve menos urgente, no la
cierra.

**Qué se propone**: un helper único —`textoDelPortal(zonaOSelector)`— que
clone, saque los nodos de la extensión y devuelva el texto; que **devuelva
`null`** si la zona no existe, en vez de caer al `body`; y una comprobación en
un banco que falle si aparece un `document.body.innerText` nuevo en `src/`.
**Qué cuesta / qué rompe**: hay que revisar cada uso actual, y alguno puede
depender del comportamiento viejo. Es una tarde, no cinco minutos.
**Estado**: propuesta

### Propuesta · Que el 📐 se dispare solo cuando el portal reclama un casillero — HECHA (fecha exacta sin registrar, encontrada implementada el 11-sep-2026)

**Quién la propone**: Claude · 07-sep-2026
**Qué se vio**: cuando el SRI pide el casillero 203 (§9d), lo que hace falta
para resolverlo es justamente lo que el 📐 sabe leer — el `id` del campo y sus
opciones. Hoy el usuario tiene que acordarse de apretarlo, estando en la
pantalla correcta, antes de que el lote siga.
**Qué se propone**: que `loQuePideElFormulario()`, al encontrar un reclamo con
número de casillero, corra el 📐 acotado a ese número y **deje la radiografía
guardada** en `SafeStorage`. Así el dato queda tomado en el momento exacto en
que el portal lo estaba pidiendo, sin depender de que alguien llegue a tiempo.
**Qué cuesta / qué rompe**: poco. El 📐 ya no toca nada del formulario, sólo
lee. Hay que cuidar que no se dispare en bucle si el reclamo persiste.

**Cómo quedó implementado** (verificado el 11-sep-2026, esta entrada estaba
desactualizada como "propuesta" cuando ya estaba hecha): `radiografiarReclamo()`
en `src/05_llenado_formulario.js` corre `sriMapaCasilleros({desde, hasta})`
acotado al número exacto y guarda el resultado (`filas`, `desplegables`,
`markdown`, `diagnostico`) en `SafeStorage.sri_radiografias_reclamo` (una
entrada por número de casillero). La llaman los dos puntos donde
`loQuePideElFormulario()` ya se consultaba —el Cierre Mágico
(`06_panel_interfaz.js:1673`) y el camino de "Siguiente" del formulario
(`06_panel_interfaz.js:3541`)— cuando hay casilleros en el reclamo. El
antibucle: cada radiografía guarda `accion: accionEnCurso`, y si el reclamo
persiste dentro de la MISMA acción no se vuelve a tomar la foto. Se lee con
`sriAssistant.verRadiografiaReclamo()`. Banco: `tests/radiografia203.html`
("📐 automático ante el reclamo del 203").
**Estado**: hecha.

### Propuesta · Crear `notification_count`, o sacarla del upsert

**Quién la propone**: Claude · 07-sep-2026
**Qué se vio**: `notification_count` **no existe** en ninguna de las dos
tablas — comprobado contra el proyecto real:
`{"code":"42703","message":"column ... does not exist"}`. Y
`services/supabaseClientService.ts:75` la manda en el upsert de cada
declaración. PostgREST rechaza el payload **entero** cuando trae una columna
desconocida.
**Por qué importa**: si ese upsert falla, no se guarda **nada** de la
declaración — ni la notificación ni el resto. La sala de envío nunca se
verificó en pantalla con datos reales (§0b.6), así que puede estar fallando
sin que nadie lo haya visto.
**Qué se propone**: o crear la columna
(`ALTER TABLE public.sri_declaraciones ADD COLUMN notification_count int DEFAULT 0;`)
o sacarla del payload. La columna hace falta de verdad — es la etapa del
mensaje, y sin ella todos vuelven a recibir el de bienvenida— así que crearla
parece lo correcto. **Decisión del usuario: toca su base.**
**Qué cuesta / qué rompe**: el `ALTER TABLE` es aditivo y no rompe nada. Falta
confirmar en qué tabla la quiere.
**Estado**: propuesta — **verificar primero si la sala de envío está guardando
algo**

### Propuesta · Preguntar por qué la llave anon funciona desde Node y no desde el content script

**Quién la propone**: Claude · 07-sep-2026
**Qué se vio**: la misma llave devuelve **HTTP 200** probada desde afuera y
**401** desde el content script del portal. Eso no es una llave revocada: es
algo del camino. Candidatos, sin haberlos probado: que el bundle la trunque,
que Supabase esté aplicando alguna restricción por `Origin`, o que el proyecto
tenga un problema (en la misma corrida hubo **500** y **521**).
**Qué se propone**: el aviso ya dice ahora **la forma** de la llave que sale
(cuántos caracteres, si sigue pareciendo un JWT de tres partes) sin decir su
valor. Con eso la próxima corrida distingue «está truncada» de «está entera y
la rechazan», que son dos arreglos completamente distintos. **Antes de rotar
nada, leer ese dato.**
**Qué cuesta / qué rompe**: la parte del diagnóstico ya está hecha. Lo que
falta es una corrida que lo muestre.
**Estado**: **CERRADA el 07-sep-2026 — no era la llave.** Era un permiso sobre
la columna `is_deleted` (`42501`). Ver la §0b.2. Se deja escrita porque la
lección vale más que el caso: **leer lo que la API contesta antes de acusar a
la credencial.**

---

### Propuesta · Barrer TODOS los años de cada cliente antes de declarar — HECHA el 10-sep-2026

**Estado**: implementada, sin corrida real todavía (*«ya hice este mes, no
tengo con quien probar»*). Cada cliente que va a declarar (`barrerAntes` en
la cola) pasa primero por Consulta de declaraciones —
`bajarTodosLosComprobantes()` de TODOS los años, ya probado para el 🧾
manual— y recién cuando eso termina lo manda a `turbo_step1_facturas` con
`bajarTodos.continuarCon`. `SriLoop.prepararCliente()` (cliente #1) y
`handleBatchNextClient()` (los demás) llevan la misma rama; el handler de
`03_ingreso_y_sesion.js` es el que encadena de vuelta y navega a
`SRI_PUENTE_RECIBIDOS`.

**Lo que el banco (`tests/lote.html`, secciones E-G) prueba de verdad**: que
la cola marca a quien va a declarar con `barrerAntes`, que ambos preparadores
de cliente arman el `pendingAction: 'bajar_todos_comprobantes'` con
`continuarCon` correcto, y que el código de vuelta al declare está cableado
en el bundle.

**Lo único que el banco NO puede probar**: la navegación real
(`window.location.href = SRI_PUENTE_RECIBIDOS`) al terminar el barrido —
exige abandonar la página, que es exactamente lo que el bank runner no puede
sobrevivir. Es la única pieza de esta cadena que sigue sin verse contra el
portal real. Dos redes ya la cubren si algo sale mal: el barrido en sí es de
sólo lectura (nunca llena ni envía nada), y si el encadenamiento se traba, el
cortacircuitos de `accionVueltas` (§2) descarta todo a los 8 recargos — el
síntoma sería un cliente que tarda de más o queda marcado para reintentar,
nunca una declaración mal hecha.

**Para la primera corrida real**: mirar la consola en el primer cliente del
lote. Tiene que decir, en este orden: `🧾 [BUCLE] … primero el comprobante,
después declarar` → el barrido de años (los mismos logs que ya deja el 🧾
manual) → `🧾→🚀 [BUCLE] Comprobantes al día. Ahora sí: turbo_step1_facturas.`
→ recién ahí arranca la extracción normal.

#### El barrido es de UNA sola vez, no todos los meses — 10-sep-2026

> El usuario: *«este es un bucle mensual, y no es necesario desconfiar de uno
> mismo en el mes anterior, además eso sería raro»*. Tenía razón: la primera
> versión barría los años de CADA cliente CADA mes, lo cual desperdicia
> tiempo real en Consulta de declaraciones sin encontrar nada nuevo.

`sc_barrido_historico` (`{ruc: timestamp}`) marca a un cliente como «ya
puesto al día» la primera vez que el barrido termina **sin ninguna descarga
fallida**. `armarCola()` sólo agrega `barrerAntes` a quien no está en ese
registro. Si algo falló, no se marca — el mes siguiente se reintenta en vez
de darlo por bueno a medias. El 🧾 manual sigue sirviendo para forzar un
repaso completo cuando haga falta (un cliente nuevo con historia rara, una
sospecha puntual). Banco: `tests/lote.html`, secciones E2-E3.

---

## 0b. TABLERO DE PENDIENTES — empezá por acá

> Actualizado el **07-sep-2026**. Este documento pasa las 1.400 líneas y sus
> secciones **no están en orden** (la §9c vive después de la §10, la §9b
> después de la §9d). Esta sección es el índice de lo que falta, con el
> puntero a dónde está contado en detalle.
>
> **La regla que gobierna todo lo de abajo**: cuando algo depende de criterio
> contable o legal, el bot **junta los datos y los muestra; no decide**. Una
> suposición presentada como dato es lo único que este proyecto no perdona —
> la declaración lleva la firma del contador, no la del software.

### Lo que está mordiendo AHORA

| # | Qué | A quién frena | Detalle |
| :-: | :--- | :--- | :--- |
| 1 | ~~Casillero 203 · el decreto del 5%~~ **RESUELTO 10-sep-2026** — el portal acepta el 5% sin decreto; era el id equivocado del 540 | §9d |
| 2 | ~~Supabase rechaza la llave (401)~~ **RESUELTO** — nunca fue la llave | — | §0b.2 |
| 3 | **jsPDF nunca carga** (CSP `unsafe-eval`) | el PDF de respaldo sale simple, siempre | §0b.3 |
| 4 | **9 declararon sin comprobante guardado** | esos 9 contribuyentes | §0b.4 |
| 5 | **La clave de R2 sigue en el repositorio** | seguridad, ya | §10a |
| 6 | ~~Comprobantes ya archivados con el año del RUC~~ **AUDITADO 05-nov-2026** — 1 caso real (CHAVEZ CORDOVA, fantasma sin limpiar) de 139 clientes, no 30-40 de 500 | §2c · corrida real en §0c |
| 7 | ~~El bot no reconocía una caída del portal~~ **RESUELTO 10-sep-2026** — y el SRI ha estado devolviendo 500 | — | §2d |

### Lo que falta construir, por tamaño

| Qué | Estado | Quién lo cierra | Dónde |
| :--- | :--- | :--- | :--- |
| Laboratorio de proveedores · el mapa CIIU → crédito | cimiento hecho, falta el mapa | **el contador** | §7 · §9b · §0b.1 |
| Casilleros 502 / 512 (sin derecho a crédito) | ✅ cableado 04-nov-2026 — se buscan por NÚMERO de casillero, no por `id` | §9a · §0b.1 |
| Casillero 560 (IVA generado del 540) | `id` sin confirmar | 📐 + Biblia | §6 C |
| Notificar declaraciones por WhatsApp | ✅ Cloud API de Meta construida y cableada (08-dic-2026) — cola automática desde la extensión + despachador de Baku cada 60s | §0b.6 |
| Email automático con el PDF adjunto | motor listo (mismo despachador de WhatsApp), falta encolarlo al declarar | código | §0b.6 |
| Clasificar contactos (nuevo/actual/amistad) | no existe — ni campo, ni menú | web + criterio del usuario | §0b.6 |
| Tipos de comprobante que faltan (ND, liquidación) | códigos sin leer del portal | una consulta al `<select>` | §8a |
| Empresas fantasmas | dataset sin bajar | código | §10 |
| El XML, cableado al flujo automático | 2 de 3 casos hechos (5% y ambiguas); falta activo fijo | código | §11 · §0b.7 |
| Cambio de clave por lote | traza guardada, nada construido | código | §8c |
| Botones de un clic desde la ficha del cliente | ideas anotadas | código | web §6 |

---

### 0b.1 · El laboratorio de proveedores — qué falta exactamente

**Lo que YA funciona** (§7, no hace falta reconstruirlo):

- `Proveedores` en `02_servicios_y_memoria.js`, marca `sc_proveedores`.
- Se aprende **mirando**: cada factura y cada NC deja anotado a su proveedor,
  desde el TXT de recibidos, la tabla del portal y las notas de crédito. Las
  retenciones **no** entran: las emite el cliente que te retuvo.
- `registrarLote()` cuenta **a qué tarifa factura cada proveedor**
  (`tarifas: {'15':n,'5':n,'0':n,'?':n}`). Eso es lo que resuelve la
  ambigüedad de las mezcladas que caben de dos maneras (§9a): un supermercado
  no puede facturar al 5%, y eso no hay que preguntárselo a nadie.
- El catastro de El Oro adentro (`vendor/catastro_eloro.txt`, 283.879 RUC,
  ancho fijo y ordenado, bisección sobre el texto) completa la **actividad**.
- `sugerirDesdeIA()` para los que ni el catastro cubre, por el service worker,
  mandando **sólo nombre y actividad pública** — nunca RUC ni importes.
- La cascada: **decisión del contador ≫ catastro ≫ IA**, y una sugerencia
  nunca pisa un `origen: 'usuario'`.
- El panel **🏷️** (cajón 🧰) muestra la actividad del cliente arriba, los del
  5% primero, chapas con las tarifas vistas, y bandera roja al proveedor
  SUSPENDIDO que sigue emitiendo.
- Bancos: `tests/proveedores.html` (58) y `tests/catastro.html` (31).

**Lo que falta, y NO lo puede poner una IA:**

1. **El mapa (tarifa · actividad del proveedor · actividad del cliente) →
   ¿da crédito tributario?** Son los **tres** datos juntos, dicho por el
   usuario el 06-sep-2026: *«la herramienta tiene que saber de IVA porcentaje
   y la actividad para saber si es crédito tributario, además saber la
   actividad del cliente para que sea compatible»*. Una compra da crédito
   cuando alimenta una actividad que a su vez está gravada: la misma factura
   da distinta respuesta para un constructor que para otro rubro.
   `Proveedores.porQueDecidir(rucProveedor, rucCliente)` ya junta los tres y
   devuelve `credito: null` mientras nadie haya decidido. **`null` no es «no
   da crédito».**
2. **El casillero donde va lo no deducible** (502/512) — ver §0b.5.
3. **El interruptor preguntar / seguir** para los desconocidos. Hoy rige el
   modo «seguir» de hecho: un proveedor sin clasificar va donde va hoy y queda
   en la lista de pendientes. **Nunca al 502 por las dudas** — mandarlo ahí le
   quita al contribuyente un crédito que quizá le corresponde.

**✅ HECHO el 04-nov-2026 — el laboratorio ya mueve plata, y sólo cuando se lo dijeron**

> Pedido del usuario: *«pulir eso de categorizar las facturas de compras por si
> son para crédito tributario según su clasificación de actividad»*. Hasta ese
> día marcar un proveedor como «sin derecho» en 🏷️ **no movía un centavo**: el
> 502/512 no se escribía nunca y todo el 15% caía en el 500. El botón existía y
> no hacía nada, que es peor que no ofrecerlo.

Lo que quedó construido:

| Pieza | Qué hace |
| :--- | :--- |
| `Proveedores.clasificar(ruc, {deducible, origen, clienteRuc})` | La decisión se puede guardar **por contribuyente**. `deducible` a secas sigue siendo el criterio general de todos. |
| `Proveedores.creditoDe(rucProv, rucCli)` / `mapaCredito(rucCli)` | Resuelven en tres estados —`true` / `false` / **`null`**— y dicen el ámbito (`cliente` / `global`). `null` sigue sin ser «no da crédito». |
| `Proveedores._resolver()` | La cascada en un solo lugar: decisión del cliente ≫ criterio general ≫ `null`. Una sugerencia no pisa a un `usuario` en ninguno de los dos ámbitos. |
| `Proveedores.olvidarClasificacion()` | Deshacer. Sin esto, un click equivocado quedaba grabado para siempre. |
| `CreditoCliente` (`sc_credito_cliente`) | El perfil del contribuyente: `soloCero` — la razón **#4** del §12 hecha cable. `null` no es `false`. |
| `calcularResumen()` → `detalle15` / `detalle5` | Cada balde trae el detalle por comprobante (emisor, base, IVA). De las mezcladas va **sólo la parte gravada**. |
| `repartirCreditoCompras()` (05, pura) | Recibe detalle + mapa y dice cuánto va con y sin derecho. Se prueba con números, sin portal. |
| `repartirComprasPorCredito()` (05) | La misma pregunta atada al cliente que se declara: lee `sc_proveedores` y `sc_credito_cliente`. |
| `llenarCompras()` | Escribe **502/512** con lo marcado y calcula **500/510 por resta** (`total − sin derecho`), así el total sigue cuadrando al centavo. Si el 502 no aparece en pantalla, **no** manda esa plata al 500: anota y frena el envío (`iva_sin_ubicar`). |
| Panel 🏷️ | Lista por cliente, lo del período primero, **vista previa en dinero** (`$X → 500/510 · $Y → 502/512`), interruptor «vende sólo al 0%» y `↺` para deshacer. |

**Lo que NO cambió, a propósito**: un proveedor sin clasificar va donde iba
siempre. Nunca al 502 por las dudas. Y el 502 se escribe buscando el casillero
**por su número en la tabla**, no por un `id` supuesto (§0b.5): si el portal no
lo muestra, se frena en vez de inventar.

**Lo que sigue faltando**: el mapa fino de compatibilidad *CIIU del proveedor ×
actividad del cliente* («¿una ferretería es insumo de esta actividad?»). Hoy esa
respuesta la da el contador marcando el proveedor, cliente por cliente, y el
flag `soloCero` cubre el caso masivo. Bancos: `tests/credito.html` (45) y
`tests/proveedores.html` (88).

**Y no se olvide**: esta base es de **tres** proyectos, no de uno (§7). El
mismo dato responde al IVA, al Anexo de Gastos Personales y a la devolución de
IVA de tercera edad. Por eso se guardan `actividad` y `ciiu` **además** de
`deducible`, y por eso `exportar()` los saca en TSV. Cuando se arme el
proyecto de tercera edad, la parte cara ya va a estar hecha.

### 0b.2 · El 401 de Supabase — RESUELTO, y nunca fue la llave

> Cerrado el **07-sep-2026**, después de dos tardes buscando en el lugar
> equivocado. **Vale como lección general del proyecto**, no sólo para esto.

Probado contra el proyecto real, con la llave que venía dando 401:

```
200  select=id                    ok
200  select=tax_profile           ok
401  select=is_deleted            {"code":"42501","message":"permission denied for table clients"}
401  is_deleted=eq.false          idem
```

`42501` es **insufficient_privilege** de PostgreSQL. La llave estaba perfecta:
el rol `anon` podía leer la tabla `clients` pero **no la columna
`is_deleted`** — y todas las consultas de la extensión filtraban por
`is_deleted=eq.false`.

#### Eran DOS causas, no una — y las encontramos por separado

Trabajando en paralelo el mismo día, Gemini llegó a la otra mitad. **Las dos
son ciertas y explican tablas distintas:**

| Tabla | Causa | Quién la encontró |
| :--- | :--- | :--- |
| `clients` | permiso de **columna**: `anon` no puede leer `is_deleted` | Claude |
| `sri_declaraciones` | **RLS**: `harden_full_rls.sql` dejó sólo política de INSERT, y un upsert con `on_conflict` necesita **UPDATE** | Gemini |

La de Gemini tiene una consecuencia que conviene tener presente: sin política
de `SELECT`, la consulta anidada `sri_declaraciones(...)` de
`fetchClientsDirectly` **devolvía siempre `[]`** — o sea que el panel no veía
ninguna declaración histórica, y eso no daba error, daba vacío.

> Lección que vale más que el caso: **un mismo síntoma podía tener dos causas
> a la vez**, y cada uno de los dos había encontrado una y la daba por
> completa. Cuando dos agentes diagnostican lo mismo, comparar antes de
> cerrar.

**Todo el SQL está en un solo archivo**, para una sola pasada por el editor de
Supabase: `santiagocordova-main/database/fix_sri_declaraciones_anon_rls.sql`
— las políticas de `sri_declaraciones`, el `GRANT` de `is_deleted` y el
`ALTER TABLE` de `notification_count`.

**Supabase venía diciendo exactamente esto en el cuerpo de cada 401**, y el
bot lo tiraba a la basura para en su lugar mandar a rotar una credencial sana.
Es la segunda vez que el mismo diagnóstico equivocado cuesta una tarde (la
primera fue la llave de Ajustes que tapaba a la del código).

> **Regla**: cuando una API contesta un error, **lo primero es leer lo que
> contestó**. Un 401 de Supabase casi nunca es la llave. `loQueDijoSupabase()`
> en `01_utilidades_y_pdf.js` traduce el `code` a qué hacer, y el aviso sobre
> la llave quedó como último recurso — para cuando la respuesta no dijo nada.

#### Qué se hizo, y qué podés hacer vos

Las dos consultas dejaron de pedir `is_deleted`. Con eso anda hoy, sin tocar
permisos. El costo: la lista del cockpit puede incluir algún contribuyente
dado de baja en la web.

Para recuperar el filtro, **una línea en el editor SQL de Supabase**:

```sql
GRANT SELECT (is_deleted) ON public.clients TO anon;
```

Es una decisión tuya: le da al rol público acceso de lectura a esa columna.

#### Y una columna que no existe

```
400  select=notification_count    {"code":"42703","message":"column ... does not exist"}
```

`notification_count` **no está ni en `clients` ni en `sri_declaraciones`**, y
`services/supabaseClientService.ts` lo manda en el upsert de cada declaración
(línea 75). PostgREST rechaza el payload entero cuando trae una columna
desconocida: eso puede estar tirando abajo el guardado completo desde la sala
de envío. Ver la propuesta en la §0c.

### 0b.2b · Lo que quedó anotado de aquella búsqueda

La declaración se hace bien y el comprobante se guarda — por eso el fallo pasa
desapercibido. Lo que se pierde son las métricas del panel web.

Lo que ya se sabe, para no volver a empezar de cero:

- La llave del código (`SC_SUPABASE_ANON_KEY` en `01_utilidades_y_pdf.js`)
  **devolvió HTTP 200** al probarla desde Node el 07-sep-2026.
- Una llave guardada en **Ajustes pisa a la del código**. Una llave de repuesto
  rota tapa a la buena en silencio: el arreglo suele ser **borrar la de
  Ajustes**, no salir a buscar una nueva. 🩺 prueba las dos y lo dice.
- `avisoLlaveWeb()` distingue tres casos: no hay ninguna llave cargada (la
  petición sale sin `apikey`), la rechazada es la de Ajustes, o es la del
  código.
- En la corrida del 07-sep también hubo **HTTP 500**, **HTTP 521** (Cloudflare:
  origen caído) y un error de **CORS**. Eso apunta al proyecto de Supabase, no
  a la llave. **Verificar el estado del proyecto antes de tocar credenciales.**

> Vale como regla general, y costó media tarde descubrirla: **una credencial
> de repuesto que no anda es peor que no tener repuesto.**

### 0b.3 · jsPDF no puede cargar, y no es un bug del código

```
⚠️ [jsPDF] No disponible; se usará el PDF de respaldo simple:
Evaluating a string as JavaScript violates … 'unsafe-eval' is not an allowed source
```

La CSP de MV3 prohíbe `unsafe-eval` y jsPDF lo usa. **No afecta al PDF oficial
del SRI**, que se captura por `fetch` y funciona (113.276 bytes medidos el
07-sep-2026). Sólo afecta al respaldo maquetado: `generateValidPdfBase64()`
arma igual un PDF válido a mano, así que nunca es fatal.

Cuidado con una consecuencia que sí importa: cuando la declaración **no se
envía** (queda en borrador), igual se sube un PDF de respaldo a R2 y se
registra. Es un marcador de posición donde va un comprobante. Antes de darlo
por bueno, revisar que el estado en Supabase diga `por_pagar` /
`inconsistencia` y no «declarado».

### 0b.3b · El atajo se perdía, y el PDF no llegaba — corregido el 07-sep-2026

Dos fallos encadenados en el camino que **cierra el objetivo de la §0**: traer
el comprobante de quien **ya declaró**.

#### 1 · La decisión tomada se pisaba sola

El perfil acertó a la primera:

```
📋 [PERFIL] Veredicto: ya_declarada
🧾 [RECUPERAR] Buscando el comprobante ... en Consulta de declaraciones...
```

Y ahí mismo se perdió. El bloque de auto-arranque de `03_ingreso_y_sesion.js`
corre en **cada carga con sesión abierta**, y terminaba siempre plantando
`pendingAction = 'turbo_step1_facturas'` sin mirar si ya había algo en curso.
Al cargar `lista-obligaciones.jsf`, `veredictoDelPerfil()` contestó
`no_concluyo` — correcto, no estamos en el perfil— y el final del bloque
borró la recuperación:

```
📋 [PERFIL] Veredicto: no_concluyo — no estamos en el perfil
🚀 Sesión activa detectada: Redirigiendo DIRECTO al Paso 1...
```

Extrajo 19 facturas, buscó retenciones, buscó notas de crédito y navegó el
wizard entero **para nada**, hasta que el paso 4 le dijo lo que el perfil ya le
había dicho al principio (`DECLARACIÓN PREVIA / SUSTITUTIVA DETECTADA`) y
volvió a arrancar la recuperación.

**No rompía nada** — el freno de la sustitutiva agarraba al final— así que
costaba un minuto largo por cliente sin que se notara. Con los que ya
declararon, eso es la mayor parte del lote.

`YA_DECIDIDAS = ['recuperar_comprobante', 'bajarTodos']`: esas acciones son
**decisiones ya tomadas**, no pasos de una secuencia. Quien las puso sabía más
que este bloque, que llega a esa línea justamente cuando **no supo concluir
nada**.

#### 2 · El PDF se iba a la carpeta de descargas

```
🧾 [RECUPERAR] Se pulsó la descarga pero no llegó ningún PDF.
```

El botón «Comprobante de declaración» es un `submit` de JSF
(`onclick="PrimeFaces.onPost()"`): manda el formulario entero y el portal
responde con el PDF y `Content-Disposition: attachment`. **El navegador se lo
lleva al disco** — ni `fetch` ni `URL.createObjectURL` lo ven, así que el
interceptor del módulo 01 no tenía forma de agarrarlo. Probablemente el
archivo sí bajaba, mientras el log decía que no había llegado.

Es el mismo caso de `lnkXml` (§11) y se resuelve igual:
`traerPdfDelComprobantePresentado()` **reproduce el POST** — todos los campos
del formulario más el `name` del botón, que es lo que le dice a JSF qué se
pulsó— y lee la respuesta.

Dos cuidados que el banco vigila:

- **Se comprueba que sea un PDF** (`%PDF` en los primeros bytes). Con la sesión
  caída el portal contesta HTML, y guardar eso como comprobante es peor que no
  tener ninguno: el panel diría que está y no estaría.
- **El botón queda como respaldo.** Si el POST no sale, se pulsa igual y el
  interceptor tiene su chance.

Banco: `tests/recuperar.html` (20 comprobaciones, verdes el 07-sep-2026).

### 0b.4 · Los 9 que declararon sin comprobante guardado

El propio lote los lista al terminar y dice qué hacer:

```
🧾 [BUCLE] 9 declararon pero su comprobante NO quedó guardado: …
   Se recuperan desde Consulta de declaraciones, sin volver a declarar.
```

Es exactamente el objetivo del §0. Se disparan con el botón **🧾** del cajón
🧰 (`bajarTodosLosComprobantes()`) o `sriTraerComprobantes()` en consola.
**No hay que volver a declarar nada.**

### 0b.5 · Los `id` que faltan — cómo se consiguen, y cómo NO

Faltan: **502 / 512** (sin derecho a crédito) y **203** (el decreto). El
**560** (`concepto1263`) y la **corrección del 540/550** (`concepto1261` /
`concepto1262`) salieron el 10-sep-2026 — ver el bloque ✅ RESUELTO en la §6.

**El único camino legítimo es el botón 📐** del cajón 🧰, con el formulario
abierto: lista todos los casilleros reales con su `id`, rótulo y si son
editables, resalta los del 5% y los del 502/512, y copia una tabla en Markdown
lista para pegar en la Biblia (`_EVIDENCIA_SRI/BIBLIA_PANTALLAS_SRI.md`).
Desde consola es `sriMapaCasilleros({ desde, hasta })`.

> **Y desde el 07-sep-2026 también lee los DESPLEGABLES, con sus opciones.**
> Hasta ese día sólo miraba `input[type=text]` e `input[type=hidden]`. El 203
> es un `<select>`: la única herramienta que teníamos para encontrarlo **no lo
> podía ver**, y contestaba «no hay nada» donde sí había — que es peor que no
> contestar. Cubre el `<select>` nativo y el widget de PrimeFaces, que esconde
> el select real y pinta los items como `<li>` en un panel aparte.
>
> Para el 203, el dato que hace falta son **las opciones**: los decretos que
> el portal ofrece, con su `value`. Salen en la consola, en el panel y en el
> Markdown. **Cuál corresponde lo elige el contador**; cuáles existen lo
> averigua el bot.

Es un botón y no un comando a propósito: **Chrome bloquea el pegado en la
consola** (protección contra self-XSS, que pide escribir `allow pasting`), y un
dato que sólo se saca escribiendo a mano es un dato que no se saca.

> ⛔ **Prohibido suponer un `id` por patrón — y «escribir» no es «confirmar».**
> El 540/550 se cablearon como `concepto1271`/`concepto1281` porque el bot
> escribió ahí sin crashear. El 10-sep-2026 el usuario inspeccionó el DOM: eran
> los casilleros **530**/**533**. Los de verdad son `concepto1261`/`concepto1262`
> (§6, bloque ✅ RESUELTO). Un `id` se confirma **leyendo el rótulo de la
> pantalla**, no escribiendo a ciegas — la §5b pide evidencia, y la evidencia
> es el rótulo, no la ausencia de error.

> **Y desde el 10-sep-2026 el 📐 empareja número ↔ id por altura.** La corrida
> del 10-sep sobre el formulario real dio **162 ids `conceptoNNNN` y CERO
> emparejados** — el 2011 anida una tabla por celda y el número queda sin
> parentesco con su input, así que todo salía como `???`. La estrategia 2.5
> (misma geometría probada de `encontrarInputPorCasillero`) cruza cada celda
> «sólo un número» con el input a su derecha y a su misma altura, y lo marca
> **`via: 'altura'`**: es lectura posicional, hay que ojearla contra la Biblia
> antes de cablear. Con eso la próxima corrida del 📐 sobre el form real debería
> devolver el 502/512/560 con número, no `???`.

### 0b.6 · Notificar las declaraciones — dónde está y qué falta

> **Esta sección estaba desactualizada — corregido el 08-dic-2026 (Claude),
> a partir de una exploración real del código, no de lo que decía acá.** La
> Cloud API de Meta (prohibida como `whatsapp-web.js`/Baileys, permitida
> como API oficial) **ya está construida y cableada**, no es un «falta»
> pendiente. Lo que sigue abajo del todo (hasta el aviso de
> `whatsapp-web.js`) es la versión vieja, dejada para no perder el porqué de
> `SalaDeEnvio.tsx`.

**El estado real, de punta a punta (verificado contra la base real el 08-dic-2026):**

| Pieza | Qué hace | Dónde |
| :--- | :--- | :--- |
| `notifications` (la tabla) | **Tenía 0 filas** el 08-dic-2026: nunca se encoló ni un PDF, aunque la extensión y el despachador estuvieran cableados. Las tres filas de abajo explican por qué. | Supabase, proyecto `afssvsxlxiwqgtcgvqxp` |
| RLS de `notifications` | Sólo permite `authenticated`; la extensión inserta con la llave **anon** → HTTP 401 `{"code":"42501","message":"permission denied for table notifications"}`. Por eso la fila nunca llega. | `01_utilidades_y_pdf.js:3061` (llamada) · `:3091` (`encolarNotificacionWhatsAppPendiente()`) |
| CHECK de `notifications.estado` | **No acepta `'por_aprobar'`** — probado: HTTP 400, código `23514`. La extensión crea la fila en `por_aprobar` por defecto, así que ese estado no puede existir hoy en la base. | `01_utilidades_y_pdf.js:3130` · `screens/WhatsAppScreen.tsx:241-255` |
| `clients.is_notified_whatsapp` / `notified_whatsapp_at` | **No existen** — probado: `42703 column does not exist`. El bot las escribe al enviar y falla en silencio; la ficha nunca puede mostrar «avisado por WhatsApp» desde ahí. | `whatsapp-bot/src/index.ts` |
| El PDF de la declaración | A veces sólo está en `declaration_history[].proof_file.content` como data URI base64 (**608 declaraciones**); en otros casos hay `.url` pública de R2 (**226**, responde 200). El bot sólo miraba `.url` → mandaba texto sin PDF. | `whatsapp-bot/src/index.ts` |
| `components/features/SalaDeEnvio.tsx` | Manual puro: abre `wa.me/<tel>?text=...` (WhatsApp Web), una pestaña por cliente. **No usa** el Worker nuevo. | `SalaDeEnvio.tsx:206` |
| El despachador (Baku) | Un `setInterval` cada 60s en el bot de Telegram recorre `notifications` en `pendiente` y las manda: `whatsapp` → Worker/Meta (`/whatsapp/send`, mismo contrato de `whatsapp.ts`), `email` → Resend o Gmail con el PDF adjunto. **Con 0 filas nunca tuvo qué mandar.** | `telegram-bot/src/dispatcher.ts:98-258`, arrancado en `index.ts:4226-4228` |
| El Worker de WhatsApp | `/whatsapp/send` (manda texto o PDF firmado) y `/whatsapp/webhook` (recibe mensajes, contesta con Gemini) — API oficial de Meta, revisado y con su hueco de firma cerrado el 08-dic-2026 (ver STATE.md) | `cloudflare-r2-worker/src/whatsapp.ts` |
| El bot Baileys (el que quedó elegido) | Implementado el 08-dic-2026: **encola él mismo** con service key leyendo **`sri_declaraciones`** (la tabla relacional que SÍ se actualiza al declarar; `clients.declaration_history` a veces queda atrás) y, como respaldo, `clients.declaration_history`. Con el envío automático apagado deja las filas como `programado` + `metadata.pendienteAprobacion` (aparecen en «Por aprobar» de WhatsApp y de Notificaciones) y con el envío automático encendido las deja `pendiente`. Mira sólo la declaración de **IVA del período más nuevo de cada cliente** (los períodos viejos se mandan a mano desde Notificaciones → Por período) y avisa en el log qué declaraciones quedan sin teléfono. Despacha `canal:'email'` con Resend en el mismo proceso y marca `sri_declaraciones.is_notified_whatsapp` al enviar. El PDF sale de `proof_file.content` base64 o de la URL públicA de R2. No se abrió `notifications` a `anon` a propósito. | `whatsapp-bot/src/index.ts` |
| `services/notifications.ts` | Tiene `enviarNotificacionWhatsAppAhora()`, que llama al Worker directo — **ninguna pantalla la invoca** (0 llamadas confirmadas al 08-dic-2026) | `notifications.ts:220-246` |
| Pantalla de notificaciones | Nueva `screens/NotificacionesScreen.tsx` + ruta y menú — **en curso el 08-dic-2026** | `santiagocordova-main/screens/` |
| Email automático al declarar | El faltante de antes ya está tomado: **no lo encola la extensión**, lo encola el reconciliador del bot, y el despacho de Resend vive en el mismo proceso. Falta verlo salir una vez de verdad. | `whatsapp-bot/src/index.ts` |
| SQL opcional `'por_aprobar'` | `database/notifications_estado_por_aprobar.sql` agrega `'por_aprobar'` al CHECK si el usuario quiere el flujo de aprobación clásico. **No hace falta correrlo** para que el envío salga. | `santiagocordova-main/database/` |

**En una frase**: la extensión nunca pudo encolar una notificación —llave **anon** contra una tabla que sólo acepta `authenticated`, un estado `'por_aprobar'` que el CHECK rechaza (`23514`) y columnas de aviso que no existen (`42703`)—, así que el WhatsApp nunca notificó una declaración y la cola quedó en **0 filas**. El 08-dic-2026 el encolado se mudó al bot (service key leyendo `clients.declaration_history`), el bot aprendió a mandar el PDF que sólo está en `proof_file.content` y a despachar el email con Resend desde el mismo proceso; la extensión **sigue sin** permiso para escribir en `notifications` — a propósito.

**Qué quedó resuelto el 08-dic-2026 (código, todavía no verificado en producción):**

- **La cola se llena sin la extensión**: el reconciliador del bot lee `clients.declaration_history` con service key y crea las filas en `notifications`; la marca de agua evita reenviar historia vieja. No se abrió la RLS a `anon` (la llave va en el bundle del content script: cualquiera podría encolar envíos desde el número del estudio).
- **El PDF que antes no salía**: el bot lo toma de `proof_file.content` base64 cuando no hay `.url` pública de R2.
- **El email**: ya tiene disparador (el reconciliador) y despacho con Resend en el mismo proceso del bot; el endpoint `/email/declaracion` de Baku queda como camino viejo.
- **El bot atiende lo que entra**: desconocidos y el chat propio incluidos, con un silencio corto en vez de los 120 min que tenía en `memoria_chats.json`, y guardas de socket único/backoff para el bucle que había dejado 147 «conectado» / 140 «Conexión cerrada (440)». `dist/index.js` se compila desde `src/index.ts`.

**Pendiente, después del arreglo del 08-dic-2026:**

1. ~~**Conectar el disparador del correo**~~ **RESUELTO el 08-dic-2026** — ya no lo encola la extensión (no tiene permiso): lo crea el reconciliador del bot con service key desde `clients.declaration_history`, y el correo sale con Resend desde el mismo proceso. El viejo patrón de `01_utilidades_y_pdf.js` queda sólo como referencia: abrir la RLS a `anon` para eso fue **descartado a propósito**. Falta verlo salir una vez de verdad, junto con la prueba desde el teléfono.
2. **La clasificación de contactos (nuevo cliente / cliente actual / amistad-familiar) NO EXISTE** — ni campo, ni tabla, ni menú en la web (búsqueda exhaustiva confirmada el 08-dic-2026). Importa sobre todo para `/whatsapp/webhook`: hoy contesta con Gemini a **cualquier** número que escriba, sin distinguir si es un cliente o un familiar — si el número de WhatsApp Business se usa también para algo personal, cualquiera que no sea cliente recibe la respuesta de "asesor contable". Si se construye, debería vivir como un campo nuevo (p.ej. `tax_profile.contactCategory`) y el webhook debería leerlo antes de generar la respuesta automática.
3. **Verificar la sala en pantalla con datos reales** — nunca se hizo, porque llegar a la matriz necesita sesión.

> ⚠️ **`whatsapp-web.js` / Baileys están DESCARTADOS.** Son clientes no
> oficiales que se hacen pasar por WhatsApp Web. Funcionan, son gratis, y son
> lo que contesta cualquier tutorial. Pero violan los términos y el número que
> se banea es **el del estudio**, por donde escriben 500 contribuyentes. No
> construir esto salvo pedido explícito del usuario sabiendo el riesgo.
> **CORRECCIÓN 08-dic-2026: esta advertencia SÍ sigue aplicando — y de hecho
> se materializó.** La entrada de abajo (y la del 08-dic-2026 más arriba en
> esta misma sección) decía que ya no hacía falta porque "lo construido es
> la Cloud API oficial de Meta". Eso describía sólo la mitad del repositorio.
> Existe además `santiagocordova-main/whatsapp-bot/` — un segundo bot,
> **con `@whiskeysockets/baileys` como dependencia directa**, con sesión real
> ya logueada (`auth_info/creds.json`), con disco persistente en Render
> (`render.yaml`) y con scripts de arranque automático en Windows
> (`ACTIVAR_INICIO_AUTOMATICO.bat`, `iniciar_oculto.vbs`). Es justamente el
> «cliente no oficial» que esta advertencia prohíbe. El log local
> (`whatsapp-bot/bot.log`) muestra que SÍ estuvo corriendo y conectado
> («✅ WhatsApp Business conectado») la noche del 07-dic-2026, y que se cayó
> con una excepción no capturada de Baileys (`assertSessions` /
> `sendRetryRequest`, Boom `bad-request`) que mató el proceso Node entero —
> coincide con el reporte del usuario de que el número de prueba no
> contestó el 08-dic-2026. Mientras no se decida cuál de los dos sistemas es
> el que corre de verdad, **no asumir que el camino oficial (Meta Cloud API)
> es el que está respondiendo** — ver la propuesta nueva en la §0c.

### 0b.7 · El XML: cableado para dos de los tres casos — hecho el 12-sep-2026

`parsearXmlComprobante()`, `repartirXmlEnResumen()`, `descargarXmlComprobante(N)`
y `traerXmlDeComprobantes([…])` funcionan y están probados (§11). De los tres
casos que hacía falta dispararlos solos, van **dos**:

- **las que el cociente leyó como 5%** (`resumen.al5`) — ya estaba cableado
  antes de esta entrada: pide el XML de cada una y guarda el veredicto
  (`5 REAL: necesita el decreto del 203` / `mezclada/otra`) en
  `SafeStorage.sri_revision_5p`, para decidir con el emisor y las tarifas a
  la vista. Diagnóstico puro: nunca cambia el resumen, sólo avisa.
- **las que quedaron sin tarifa reconocible** (`resumen.ambiguas`) — cableado
  el 12-sep-2026, `resolverAmbiguasConXml(resumen, facturas)` en
  `src/04_extraccion_datos.js`, llamada al final de `extraerTodasLasFacturas()`.
  A diferencia del punto anterior, ÉSTE SÍ cambia el resumen: una ambigua cae
  hoy por defecto en el balde de tarifa plena (`iva15`) y frena el envío vía
  `iva_sin_ubicar` (§9a) — si el XML resuelve limpio (sin
  `tarifasDesconocidas`), se revierte exactamente lo que se había sumado por
  defecto y se reparte de verdad con `repartirXmlEnResumen()`; si no resuelve
  limpio, el resumen queda intacto y la ambigua sigue frenando, igual que
  antes. Es el cierre real del "agujero gemelo" del §9a (una mezclada que
  cabe como 15%+0% o como 5%+0%, según quién la emitió): antes se anotaban
  las dos cuentas posibles y las miraba el contador; ahora, si el XML está
  disponible, la tarifa **dicha** decide sin que nadie tenga que abrir nada.
  Banco: `tests/iva5.html`, sección J (11 comprobaciones nuevas, 194 en
  total el banco completo).
- **las candidatas a activo fijo**, donde además se quiere ver qué se
  compró — **sigue sin cablear**. Es el único de los tres que queda.

Son unas pocas peticiones por cliente, no 27. `traerXmlDeComprobantes()` ya
pausa 700 ms entre una y otra y corta a las 40, para no despertar al WAF; el
bloque de ambiguas usa el mismo límite (tope 10) y sólo corre cuando la
consulta quedó en una sola página (mismo cuidado que el bloque del 5%: el
índice de fila de otra página ya no mapea a la tabla actual).

**Lo que NO se pudo probar**: contra el portal real — necesita sesión y
facturas ambiguas de verdad en pantalla. `node --check` + `npm run build` +
`tests/iva5.html` (194 comprobaciones, todas verdes) confirman que la lógica
de reparto es correcta contra los casos ya documentados (§9a, el ejemplo real
de $61 con IVA $1,83). Antes de confiar en esto para 500 contribuyentes,
mirar la consola en los primeros clientes con ambiguas reales: debe decir
`🧾 [XML AMBIGUA] Fila N resuelta` o, si no resolvió, por qué sigue ambigua.

### 0b.8 · Cosas chicas anotadas, para que no se pierdan

- **`corsproxy.io` dejó de ser gratuito.** `fetchSRIPublicData()` en
  `services/sri.ts` lo sigue usando y devuelve **HTTP 403**
  (`keyless_legacy_url`). Autocompletar al crear un cliente y validar un RUC
  están fallando en producción.
- **El endpoint `movil-servicios/api/v1.0/contribuyente/{RUC}`** está detrás de
  un WAF. Falló desde curl con cabeceras completas y por proxy. Falta probarlo
  **desde el content script con la sesión del usuario** — el único contexto
  donde tiene chance de pasar.
- **R2**: rotar la clave (§10a: el token nuevo se crea en *R2 Object Storage →
  Manage R2 API Tokens*, **no** en *Mi Perfil → API Tokens*, y la rotación
  **termina al borrar el viejo**, no al crear el nuevo), sacar
  `R2_SECRET_ACCESS_KEY` de `shared_config.js`, y **deshabilitar el dominio
  público `pub-*.r2.dev`** — las rutas nuevas ya no se deducen del RUC, pero
  los comprobantes subidos antes del 07-sep-2026 sí.
- **A vigilar**: en la corrida del 07-sep apareció un `🔑 [VAULT] … para
  1103034052001` seguido en la línea siguiente de `⏭️ [OMITIDO] APOLO PALACIOS`
  (RUC `0704789205001`). Dos contribuyentes pegados. Puede ser coincidencia de
  dos flujos corriendo juntos; si vuelve a verse, es contaminación entre
  clientes y hay que buscarla igual que se buscó la que resolvió
  `accionDeQuien` (§2).

---

## 1. Arquitectura de la Extensión (Nueva Luz 3.0)

La extensión dejó de ser un solo archivo monolítico (`content.js`). Ahora utiliza **Vite** para concatenar ordenadamente múltiples archivos `.js` ubicados en `src/`.

### Reglas Estrictas de Modificación
- **YA NO HAY `content.js` EN LA RAÍZ**: el monolito histórico (433 KB) se archivó en `extenciones web/_ARCHIVADAS_Y_LEGACY/01_Nueva_Luz_3.0_cruft/content.js`. Es solo referencia: no lo edites ni lo devuelvas a la carpeta de la extensión. El único content script real es `build/content.js`, generado por Vite.
- **FLUJO DE TRABAJO**: Para modificar el comportamiento del SRI, debes editar el archivo semántico correspondiente dentro de `src/` (ej. `04_extraccion_datos.js`).
- **COMPILACIÓN REQUERIDA**: Tras modificar cualquier archivo en `src/`, debes obligatoriamente ejecutar el comando `npm run build` (o asegurar que el desarrollador lo haga) dentro de la carpeta de la extensión para que Vite ensamble los cambios en `build/content.js`.
- **jsPDF NO SE CONCATENA**: vive en `vendor/jspdf.umd.min.js` (355 KB), declarado en `web_accessible_resources` del manifest, y se trae bajo demanda con `ensureJsPdfLoaded()` (en `01_utilidades_y_pdf.js`) sólo cuando hay que maquetar un PDF de respaldo. No lo devuelvas al bundle: duplicaría el peso del content script en cada página del SRI. Si su carga falla, `generateValidPdfBase64()` arma igual un PDF válido a mano — nunca es un error fatal.
- **VARIABLE SCOPING (Modo Concatenación)**: Los 7 archivos de `src/` se concatenan en orden estricto (01 al 07). Esto significa que no usamos `import/export`. Las funciones declaradas en el archivo `01` están disponibles de manera global para el archivo `06`. Mantener el orden lógico es imperativo para evitar "Temporal Dead Zones" de variables constantes (`const`).
- **TIPO DE CHEQUEO**: `jsconfig.json` activa `checkJs` para `src/**`, pero **solo aplica dentro del editor**: `typescript` no está instalado y no hay paso de type-check en el build ni en CI (`npm test` falla a propósito). Ningún archivo lleva `// @ts-check`. Antes de dar un cambio por terminado, la verificación real es `node --check` sobre cada archivo de `src/` más `npm run build`.
- **CUIDADO CON LOS MÉTODOS DUPLICADOS**: `SriAssistantPanel` es una clase de ~3.500 líneas. Un método declarado dos veces **no da error**: el segundo pisa silenciosamente al primero y el primero queda muerto. Antes de añadir un método, verificá que el nombre no exista ya:
  ```bash
  grep -n "async nombreDelMetodo(" src/06_panel_interfaz.js
  ```
- **CLAVES FUERA DEL DOM**: nunca escribas contraseñas del SRI en el HTML que se inyecta en `srienlinea.sri.gob.ec` — ni en atributos `data-*`, ni en handlers `onclick` inline. Poné solo el RUC en el elemento y resolvé la credencial en el momento del click contra `sc_clients_cache`. Todo dato de cliente que vaya a `innerHTML` pasa por `escapeHtml()`.
- **`offsetParent` NO SIRVE PARA MODALES**: en Chrome todo elemento
  `position: fixed` tiene `offsetParent === null`, y los modales del SRI
  (PrimeFaces y Angular Material) son fixed. Usar el helper `esVisible(el)` de
  `02_servicios_y_memoria.js`, que combina `getComputedStyle` con
  `getBoundingClientRect`. Por esta trampa `dismissSridialogs()` nunca llegó a
  cerrar un solo modal.
- **NUNCA PULSAR UN BOTÓN DE MODAL POR SU TEXTO** cuando el modal no es un aviso
  conocido del SRI: el portal muestra una encuesta de satisfacción con un botón
  «Quiero responder» que enviaría una opinión en nombre del usuario.
  `cerrarModalesNoPrimeFaces()` solo usa controles de cierre explícitos
  (`aria-label`, `×`, `.mat-dialog-close`) y, si no encuentra ninguno, deja el
  modal quieto y avisa por consola.
- **NADA DE `onclick` INLINE QUE LLAME FUNCIONES DEL CONTENT SCRIPT**: los handlers inline se ejecutan en el *main world* de la página y no ven las funciones del content script (mundo aislado). Usá `addEventListener`.

### Los 7 Módulos Semánticos
1. `01_utilidades_y_pdf.js`: Helpers, conversiones, y lógica de captura (foto) del PDF final.
2. `02_servicios_y_memoria.js`: Estados persistentes (`GhostMemory`, `SafeStorage`).
3. `03_ingreso_y_sesion.js`: Navegación hacia `inicio/NAT` y auto-login (Keycloak).
4. `04_extraccion_datos.js`: Lógica profunda para raspar tablas del SRI (Facturas, Retenciones, Notas de crédito).
5. `05_llenado_formulario.js`: Cálculos matemáticos Elite y escritura del DOM en el formulario del SRI.
6. `06_panel_interfaz.js`: El panel grande/modal (`SriAssistantPanel`, tarjetas de contexto, el modo manual "ELITE").
7. `07_navegacion_sri.js`: Secuenciadores "Wizards", `autoDismissSriWarnings` (saltador de modales), el `SafeStorage.get()` inicial, **y la barra chica siempre visible (`const SriLoopHUD = {...}`, línea ~676)** — el cajón 🧰, el panel 🏷️ de proveedores (`pintarProveedores()`) y todos los paneles que cuelgan de él viven ACÁ, no en `06_panel_interfaz.js`. Confundir los dos cuesta tiempo real: lo verificó una auditoría el 06-nov-2026.

---

## 2. Memoria y Manejo de Estado (Anti-Reloads)

Dado que la plataforma del SRI es una Single Page Application (SPA) híbrida que frecuentemente fuerza recargas completas (Full Page Reloads) al cambiar de sección, la extensión utiliza una memoria fantasma para recordar en qué paso estaba.

- `GhostMemory`: Almacena el progreso lógico temporal.
- `SafeStorage`: Envuelve `chrome.storage.local`. La llave `pendingAction` dicta qué bloque de código debe ejecutarse cuando la página termine de cargar (ej. `pendingAction: 'startIvaNavigation'`).
- `actionTimestamp`: **NO previene bucles infinitos, aunque esta línea lo
  prometió durante mucho tiempo.** Se reescribe con `Date.now()` en 32 lugares,
  y la caducidad se medía contra ese valor renovado: el propio bucle renovaba
  su plazo, así que un bucle rápido no vencía nunca. Sigue sirviendo para saber
  cuándo se pidió algo; no como freno.
- `accionEnCurso` + `accionVueltas`: **el freno de verdad, desde el
  07-sep-2026.** Cuenta RECARGAS, no tiempo — una acción que trabaja dentro de
  una sola página no recarga; un bucle recarga siempre. A las 8 cargas con la
  misma acción pendiente se descarta todo y se avisa. Cambiar de paso reinicia
  la cuenta, así que un lote largo nunca se corta solo.

  > Lo destapó el usuario con una clienta: «se quedaba en bucle al querer
  > marcar declaraciones de IVA, y luego cerré y abrí y **siempre así** esa
  > ejecución con ese cliente». «Siempre así» era la acción pegada en el
  > almacén, sin forma de rendirse. Banco: `tests/bucles.html`.

  > **10-sep-2026 — el modo paso a paso no avanzaba nunca.** `sePidioParar()`
  > (la compuerta que consultan todos los bucles) devolvía `true` para
  > cualquier estado ≠ CORRIENDO, PAUSADO incluido. El modo paso a paso vive
  > en PAUSADO entre fases, así que en cada recarga la «última red» de
  > `03_ingreso_y_sesion.js` borraba el `pendingAction` y el lote arrancaba de
  > cero (DELGADO QUITO: perfil → comprobantes → PAUSADO → borrado → repetir).
  > Ahora sólo **DETENIDO** descarta; PAUSADO/PAUSANDO se preservan y ▶ los
  > reanuda. La pausa suave, además, ya no corta el trabajo a medias — cumple
  > lo que promete («termina el cliente en curso»). Banco: `tests/parada.html`.

**Regla**: Si necesitas crear un flujo que atraviese más de una URL del SRI, **debes** usar `SafeStorage` para guardar el estado siguiente antes de inyectar el redireccionamiento `window.location.href`.

---

## 2c. El período con el que se archiva — y el año que salía del RUC

> Corregido el **07-sep-2026**. Es el fallo más caro que encontró este
> proyecto, porque no perdía nada: **archivaba bien, en el lugar equivocado.**

`getCanonicalPeriodStr()` devuelve `AAAA-MM`, y de ahí salen **la ruta del
comprobante en R2** y **la clave de Supabase** (`on_conflict=client_id,type,period`).

En la corrida del 07-sep-2026, CHAVEZ CORDOVA GUIDO ERMEL declaró **agosto de
2026** y el comprobante quedó guardado así:

```
✅ [R2] .../Declaracion_IVA_0706482023001_2023-08.pdf
⚡ [SUPABASE] ... 0706482023001 2023-08
```

**Agosto de 2023.** `extractFormPeriod()` buscaba el año así:

```js
const yearMatch = headerText.match(/202[0-9]/);   // ← el culpable
```

El primer `202X` del texto de la cabecera. Y la cabecera del portal muestra el
RUC del contribuyente: **`07064820`⁠`2300`⁠`1`** lleva `2023` adentro.

### Por qué costó tanto verlo

**No fallaba siempre.** RODRIGUEZ GUTIERREZ (`1722764808001`) salía perfecto,
porque su RUC no contiene ningún `202X`. Un bug que muerde a unos clientes y a
otros no **parece que funciona**: se ve un caso bueno y se da por cerrado.

En el lote de 15 del 07-sep, 1 de 15 RUC tenía un `202X`. Sobre 500
contribuyentes son del orden de 30 o 40.

### El daño, que no es cosmético

1. El panel sigue diciendo que **ese mes no tiene comprobante** — o sea, la
   §0 sin cumplir para ese contribuyente.
2. Se **pisa la fila del período viejo**, que puede tener un comprobante real.
3. Nadie se entera, porque el log dice «subido exitosamente». Y lo está: al
   lugar equivocado.

### Cómo se lee ahora, en orden

| # | Fuente | Por qué |
| :-: | :--- | :--- |
| 1 | `frmFlujoDeclaracion:calPeriodo` (`mm/yyyy`) | el campo del wizard: el período que el portal aceptó, sin ambigüedad |
| 2 | La cabecera, **mes y año juntos** | `AGOSTO 2026`, `AGOSTO DE 2026`, `AGOSTO - 2026`, `AGOSTO/2026` |
| 3 | `workflowPeriod` del almacén | lo que el bot navegó |

Tres cosas cambiaron, y las tres importan:

- **El año nunca se busca solo.** Va pegado al nombre del mes, y se exige que
  no tenga otro dígito detrás (`(20\d{2})(?!\d)`), que es lo que impedía que
  `2023001` contara como `2023`.
- **Nunca se raspa `document.body`.** Sin cabecera identificable se devuelve
  `null`. Ése era el otro medio del mismo bug: sin cabecera se leía la página
  entera, el HUD de la extensión incluido. **Tercera vez** que este proyecto
  tropieza con el bot leyéndose a sí mismo — ver la propuesta de la §0c.
- **Se desapareció el «mes anterior» silencioso.** Había un tercer camino que
  devolvía el mes pasado con el año sacado del RUC. Inventar un período es
  peor que no saberlo: el comprobante se archiva igual, y en cualquier lado.

### Y si las dos fuentes no coinciden

No se resuelve a ojo. Manda **el período que el bot navegó** —que es el que
efectivamente se declaró— y **queda dicho en el log y en la bitácora**:

```
⚠️ [PERÍODO] La pantalla dice 2024-03 y el lote 2026-08.
   Se archiva como 2026-08, que es el período que se navegó.
```

Si ninguna de las dos sabe, se supone el mes anterior **y se avisa**. Un
período supuesto en silencio es un comprobante archivado donde nadie lo va a
buscar.

Banco: `tests/periodo.html` (22 comprobaciones, verdes el 07-sep-2026). Usa el
RUC real que lo destapó.

> **Lo ya archivado sigue mal.** El arreglo no repara el pasado: ver la
> propuesta de auditoría en la §0c.

---

## 2d. Cuando el que se cae es el SRI — y el bot no se enteraba

> Corregido el **10-sep-2026**. El usuario preguntó *«¿qué será que está
> así?»* y pegó el stack. **No era la extensión ni su clave: era el servidor
> del SRI.**

```
javax.ejb.ConcurrentAccessTimeoutException: JBAS014373
  could not obtain lock within 5000MILLISECONDS
  ec.gob.sri.comprobantes.electronicos.impl.util.ConfigSistemaBean.getAmbienteEjecucion
```

`ConfigSistemaBean` es un EJB **singleton** del SRI con concurrencia
gestionada por el contenedor. Cada visita a `comprobantesRecibidos.jsf`
construye un `ControladorBase` cuyo `init()` le pide `getAmbienteEjecucion()`
a ese singleton. Con carga, **todas las peticiones hacen cola por el mismo
lock** y a los cinco segundos se rinden con un HTTP 500.

Es un problema del portal, no nuestro. Lo que **sí** era nuestro:

### El bot esperaba un formulario que no iba a llegar

```
Failed to load resource: the server responded with a status of 500
🔁 [BUCLE] «turbo_step1_facturas» va por la vuelta 4 de 8
⏳ Esperando a que cargue el formulario de búsqueda...
```

Cargaba la página de error de JBoss, no encontraba `frmPrincipal:ano`, y se
ponía a esperarlo **ocho segundos**. Después recargaba, y volvía a esperar,
hasta gastar las ocho vueltas del cortacircuitos.

**Reintentar rápido contra una saturación la empeora.** Cada recarga es una
petición más peleando por el lock que ya está trabado: el bot estaba
ayudando a tirar abajo el servidor del que dependía.

### Las tres decisiones

`elPortalSeCayo(zona)` en `02_servicios_y_memoria.js` reconoce la pantalla;
`manejarPortalCaido()` decide qué hacer, **en un solo lugar** — porque
`autoLlenarBusqueda()` tiene cuatro llamadores y no puede cada uno tener su
propia idea de qué significa que el SRI esté caído.

1. **Esperar más cada vez**: 30 s · 1 min · 2 min. Contra una cola trabada
   eso no es cortesía, es lo único que funciona.
2. **No culpar al contribuyente.** Su clave está bien y su sesión está bien.
   Marcarlo `clave_incorrecta` o `sin_datos` sería mentir en el registro y
   encima lo excluiría de la próxima corrida. Motivo nuevo: **`portal_caido`**,
   que dice con todas las letras que no es la clave.
3. **Detener el lote, no pasar al siguiente.** Con el portal caído el cliente
   2 falla igual que el 1: avanzar sólo quema los 500 y suma carga.

### Cómo se evita el falso positivo, que sería peor

Un detector demasiado laxo diría «el portal está caído» en cada cliente y el
lote no declararía a nadie. Dos defensas:

- **Si hay estructura del portal, no hay caída.** La página de error de JBoss
  *reemplaza* la página entera: no conserva `frmPrincipal`, ni
  `frmFlujoDeclaracion`, ni una `.ui-datatable`. Si algo de eso está en el
  DOM, lo que se ve es el portal — por más que el texto mencione un error.
- **Marcas propias del servidor, no palabras sueltas.** `JBWEB000065`,
  `JBAS011048`, `JBAS014373`, `ConcurrentAccessTimeoutException`. «Error» a
  secas no alcanza para acusar al portal de estar caído.

Y el HUD se saca antes de leer: **cuarta vez** que este proyecto se cuida del
bot leyéndose a sí mismo (modales, login, período, y ahora esto). Si el propio
panel muestra el texto de un error viejo, eso no es el portal cayéndose.

> El parámetro `zona` existe por el banco: la descripción de `tests/portal.html`
> incluye el stack completo, así que leyendo `document.body` el detector se
> leería a sí mismo. En el portal real la página de error ocupa el body entero
> y no hace falta pasarle nada.

Banco: `tests/portal.html` (24 comprobaciones, verdes el 10-sep-2026), con el
stack real que trajo el usuario.

---

## 2e. Los comprobantes que viven dentro de la base — el botón 📦

> Medido y construido el **10-sep-2026**, a partir del análisis de costos que
> pidió el usuario.

### El número que decide todo

```
207 PDFs válidos · 7,65 MB · 79 contribuyentes · 0 duplicados
473 fragmentos de menos de 200 B que NO son PDF
```

**Cero duplicados.** Ninguno de esos 207 tiene copia en R2: el base64 de la
base es el **único ejemplar** de ese comprobante. De ahí sale la única regla
que importa acá.

### Antes de nada: R2 NO estaba fallando

El análisis inicial dijo «R2 falla en el 97%». **Era falso**, y de la peor
manera: salió de dividir 25 URLs entre 767 declaraciones sin preguntarse
*cuándo* se guardó cada una. Agrupando por fecha:

| | con URL | sólo base64 | éxito |
| :--- | ---: | ---: | ---: |
| Desde el 07-sep-2026 | 23 | 0 | **100,0%** |
| Antes del 07-sep | 3 | 680 | 0,4% |

R2 entró al flujo el 07-sep y desde entonces sube **todo**. Los 680 son
historia de abril a agosto, de cuando el PDF se guardaba entero en la base.

> Es el mismo error que ya está documentado dos veces en este archivo: **tomar
> un reporte por la pantalla**. Pasó con el 540 («no se encontró el casillero»
> → se concluyó que el casillero no existía) y volvió a pasar acá. Antes de
> diagnosticar un fallo sistemático, mirar si el período de los datos incluye
> una época en la que la función ni siquiera existía.

### La regla de oro

**El `content` se borra sólo después de haber leído el archivo de vuelta desde
R2** y comprobado que es el mismo: mismo tamaño exacto y cabecera `%PDF`. Si
falla la subida, la relectura, el tamaño o el `PATCH`, la base queda intacta y
el comprobante sigue donde estaba.

`migrarUnComprobanteEmbebido()` en `01_utilidades_y_pdf.js` hace los cinco
pasos en ese orden, y el banco comprueba los cuatro modos de fallo uno por uno.

> **La relectura va por el service worker, no por `fetch` directo — 10-sep-2026.**
> El paso 4 (`fetch(url)` contra R2 desde el content script) fallaba SIEMPRE
> con *«no pude releerlo desde R2: Failed to fetch»*, y con eso el 📦 no podía
> migrar nada: la regla de oro nunca se cumplía. Es la misma lección que la
> subida —desde Chrome 85 el content script está sujeto a CORS y
> `host_permissions` no lo exime—, sólo que el banco mockea `window.fetch` y
> no la cazó. Ahora el paso 4 le pide al service worker (`SC_VERIFICAR_R2` →
> `verificarR2()` en `background.js`) que lea el objeto en binario y devuelva
> tamaño y cabecera. Hubo que agregar **`https://*.r2.dev/*`** a
> `host_permissions`: la subida por «r2-directo» devuelve una URL
> `pub-*.r2.dev` y sin ese permiso el propio service worker tampoco podía
> leerla. Si el relay `workers.dev/files/` no sirviera GET, el motivo ahora
> trae el HTTP real en vez de «Failed to fetch».

### Por qué esto no puede correr desde afuera

```js
const semilla = await semillaDeRutas();     // chrome.storage.local
const firma = await crypto.subtle.sign('HMAC', llave, enc.encode(`${ruc}|${periodo}`));
return `declaraciones/${ruc}/${tramo}/${archivo}`;
```

La ruta lleva un tramo HMAC derivado de una semilla que vive **sólo en el
navegador del usuario** (§10a). Un script externo no la tiene —y no debería
tenerla—, así que subiría a rutas que ningún otro código sabe reconstruir. Por
eso la migración es un botón de la extensión y no una herramienta de consola.

### Lo que el botón no hace, a propósito

- **No existe «migrar todo».** El listado pinta un botón **por período**. 207
  comprobantes de una es justo la operación que no se puede deshacer.
- **Los períodos raros no se migran solos.** `2025`, `2026-S1`, `2025:IC` — el
  período va en la ruta, y archivar con uno inventado es el bug del 07-sep
  (§2c) otra vez. Se listan aparte.
- **Los fragmentos no se suben.** No son PDFs; no hay nada que guardar.
- **De a uno y con pausa** (600 ms). Si el número quince falla, los catorce
  anteriores ya están a salvo y el próximo listado muestra qué queda.

> **La cabecera manda; el tamaño no descarta.** La primera versión mandaba a
> «fragmentos» todo lo menor a 200 bytes, y eso habría descartado un `%PDF` de
> 300 bytes que sigue siendo el comprobante de alguien. Lo cazó el banco. En
> los datos reales los 473 fragmentos no tienen cabecera de PDF, así que pedir
> sólo la cabecera no deja entrar basura ni deja a nadie afuera.

Banco: `tests/migrar.html` (36 comprobaciones, verdes el 10-sep-2026).

---

## 3. Matemática "Elite" y Flujo de Sugeridos (SRI)

La extensión tiene la responsabilidad fiduciaria de calcular impuestos. No asumas ni adivines cálculos lógicos que puedan alterar la contabilidad del usuario.

### El Protocolo de Casilleros y "Refuerzo Técnico"
El SRI inyecta "Valores Sugeridos" oficiales en ciertos casilleros (ej. **615** y **617**).
- El sistema **prioriza** el sugerido oficial del SRI. 
- Si el SRI explícitamente sugiere `0.00` en el DOM, **DEBE SER RESPETADO Y MANTENIDO EN CERO**, devolviendo `true` en la función manejadora.
- Si no hay ningún sugerido (la caja está vacía o desaparecida), la función `calculateEliteFinancials()` asume el control ("Refuerzo Técnico") e inyecta cálculos basados en periodos previos o acumulados.
- **Regla**: Nunca permitas que el Refuerzo Técnico sobrescriba un `0.00` proporcionado deliberadamente por el sistema del SRI en las clases `.sugerido`.

---

## 3a. El bot NUNCA presenta una sustitutiva

La cabecera del wizard rotula el tipo en
`#frmFlujoDeclaracion:outMarcaDeclaracion`. Si dice **SUSTITUTIVA**, ese
período **ya fue declarado** y el portal está armando un reemplazo.

Una sustitutiva corrige una declaración que el SRI ya aceptó: es una decisión
del contador, no del software. `frenarSiEsSustitutiva()` se llama **antes de
llenar** y **antes de enviar**; al detectarla no se toca nada y se detiene el
lote entero.

Pasó de verdad el 04-sep-2026: el bot llenó el formulario y llegó a
«Confirmando envío en diálogo» sobre una sustitutiva. Solo no se envió porque
no encontró el botón.

---

## 3b. Nunca saltarse un contribuyente por un aviso

El endpoint `alertas/vencimiento` dice si una obligación figura como
presentada. **Esa señal NO alcanza para saltarse a un cliente.**

El aviso cambia alrededor del cierre de mes: la obligación puede dejar de
figurar sin que la declaración esté hecha. Saltar por ahí significa dejar a
alguien sin declarar, y eso termina en multa con la firma del usuario.

**Regla**: si el aviso dice que ya está presentada, el bot **va a comprobarlo**
a Consulta de declaraciones, que es el registro oficial de lo presentado:

- **Figura** → baja el comprobante y lo guarda. El cliente queda cerrado.
- **No figura** → vuelve al flujo normal y la declara.

Nunca se concluye «ya está hecha» sin haberla visto en la lista de
presentadas. Y si el aviso habla de un período distinto al que está declarando
el lote, de ahí no se deduce nada.

---

## 4. El "Cierre Mágico" (Cúspide de la Automatización)

La etapa final del llenado de una declaración automatizada involucra una secuencia delicada:
1. Verificación de Inconsistencias (cero errores permitidos).
2. `tryCaptureRealPdfFromDOM()`: Dibuja o captura un comprobante de que se completó.
3. `syncDeclarationToSupabase()`: Transfiere los metadatos (ventas, compras, retenciones) directamente a la base de datos de `SantiagoCordova.com`.
4. El lote automatizado salta automáticamente al **Siguiente Cliente** si el Auto-Batch está activado.

### Dos cierres distintos — no confundirlos
| Método (`06_panel_interfaz.js`) | Momento | Qué hace |
| :--- | :--- | :--- |
| `ejecutarCierreMagico()` | **PRE-envío** | Pulsa Siguiente, valida advertencias (`validarAdvertenciasSRI`), verifica que el saldo sea `$0.00` y que no haya inconsistencias, recién ahí envía. Si hay saldo a pagar guarda borrador y **se detiene**: nunca se paga automáticamente. |
| `finalizarPostEnvioSRI()` | **POST-envío** | Lo dispara `initDeclarationSuccessWatcher` al detectar la pantalla de confirmación. Solo respalda el comprobante, sincroniza y cierra sesión. No valida saldos porque ya es tarde. |

### Contrato de seguridad del envío (`ejecutarCierreMagico`)
El bot **sólo envía** si puede CONFIRMAR las cuatro cosas a la vez:

1. **`estaEnResumenDeclaracion()`** — estamos de verdad en el resumen de pago,
   no en el formulario.
2. `detectarSaldo()` devuelve un número y ese número es `0`.
3. `analizarMensajesResumen()` devuelve `'limpio'`.
4. `frenarSiEsSustitutiva()` devuelve `false`.
5. **`frenarSiHayIvaSinUbicar()` devuelve `false`** — no quedó plata de
   compras sin casillero (ver §9a).

Cualquier otro resultado guarda borrador y frena.
**Nunca trates la ausencia de mensajes como "todo bien"**: esa era justamente la
regresión que permitía enviar a ciegas si el selector fallaba.

El punto 1 se agregó el 04-sep-2026 por un caso real: el bot anunció «TODO
PERFECTO. Saldo $0.00» leyendo el casillero TOTALES (`concepto2610`) **mientras
seguía en el formulario**. El saldo del formulario no es el saldo a pagar: el
resumen es donde el SRI lo dice, y en una sustitutiva incluye la imputación al
pago. Se reconoce el resumen por `frmFlujoDeclaracion:pagValoresRemision`,
`outTotalPagarSinRemision` o `totalAPagar`.

Ambos selectores ya están calibrados contra tráfico real (04-sep-2026):
- `frmFlujoDeclaracion:totalAPagar` — confirmado, devuelve `USD 0.00`.
- **Inconsistencias: no se detectan por texto.** El portal enciende y apaga
  `#frmFlujoDeclaracion:erroresField` (`display:block` = hay errores,
  `display:none` = no hay) desde su propio `mostrarErrores()`. Ver la Biblia,
  sección «Errores y advertencias del formulario». `advertenciasField` es el
  equivalente para advertencias, que **no** impiden declarar.

Mientras no estén calibrados, `capturarDiagnosticoResumen()` guarda una
radiografía del DOM en `SafeStorage.sri_diagnostico_resumen` cada vez que el
cierre llega al resumen (RUCs enmascarados). Se lee con
`window.sriAssistant.verDiagnosticoResumen()`.

La bandera `declaration_synced_flag` en `SafeStorage` es el candado que evita que ambos corran sobre la misma declaración; `ejecutarCierreMagico()` la levanta antes de sincronizar. Se limpia al iniciar cada navegación y al pasar al siguiente cliente del lote.

`tryCaptureRealPdfFromDOM(shouldClickPrint)` **devuelve un boolean**, no los bytes: deja el base64 en la global `capturedPdfBase64`. Para sincronizar, pasale `null` a `syncDeclarationToSupabase` y dejá que ella corra su propio bucle de captura.

**Regla**: Cualquier alteración al Cierre Mágico debe probarse rigurosamente, ya que un fallo aquí impediría que las métricas visuales del dashboard web de SantiagoCordova reciban la información del mes.

---

## 5. El Repositorio Web (`santiagocordova-main`)

- Es una app moderna usando **Next.js / Vite**, React, TypeScript estricto, y Supabase.
- Asegúrate de exportar interfaces `.ts` (ej. `Client`, `TaxDeclaration`) de manera uniforme si creas nuevos componentes visuales de métricas.
- Todo diseño web debe verse "Premium", moderno y fluido (ver reglas base del prompt).

---

## 5b. Biblia de Pantallas y del Formulario de IVA (evidencia real del portal)

- `extenciones web/_EVIDENCIA_SRI/BIBLIA_PANTALLAS_SRI.md`: catálogo de capturas reales del SRI que respalda la Matriz Tatuada de abajo.
- `extenciones web/_EVIDENCIA_SRI/BIBLIA_FORMULARIO_IVA_2011.md`: **especificación canónica del Formulario 2011** (todas las casillas de Ventas 401-499, Compras 500-565, Resumen 601-699, Retenciones 721-801, Totales 859-902, fórmulas oficiales, IDs DOM `conceptoNNN` y reglas de llenado).

**Regla**: si un selector de la §6 no tiene entrada en la Biblia, es una
suposición, no un hecho — trátalo como frágil y no construyas lógica de envío
sobre él. Cuando llegue evidencia nueva, agregá la entrada antes de tocar código.

Las capturas llevan datos de contribuyentes reales (RUC, nombre, email,
teléfono): están excluidas por `.gitignore`; solo se versiona el índice `.md`.
Los PDFs se convierten con `node _extraer_pdf.js <archivo.pdf> capturas/`.

---

## 6. Matriz Tatuada de Selectores, IDs y Rutas Inmutables del SRI

> **REGLA DE TATUAJE PERMANENTE:** Esta sección está fijada en la memoria permanente del sistema. NINGUNA IA debe borrar, ignorar o alterar estos identificadores y selectores oficiales del SRI.

### A. Rutas Canónicas Directas (URLs y Puentes Oficiales)
* **Puente SSO a Comprobantes Electrónicos Recibidos:**
  ```javascript
  const SRI_PUENTE_RECIBIDOS = 'https://srienlinea.sri.gob.ec/tuportal-internet/accederAplicacion.jspa?redireccion=57&idGrupo=55';
  ```
  *(CONFIRMADO 03-sep-2026: Genera token automáticamente y transfiere la sesión de Angular a JSF).*
* **URL Directa de Comprobantes Recibidos:**
  ```javascript
  const SRI_RECIBIDOS_URL = 'https://srienlinea.sri.gob.ec/comprobantes-electronicos-internet/pages/consultas/recibidos/comprobantesRecibidos.jsf?&contextoMPT=https://srienlinea.sri.gob.ec/tuportal-internet&pathMPT=Facturaci%F3n%20Electr%F3nica&actualMPT=Comprobantes%20electr%F3nicos%20recibidos%20&linkMPT=%2Fcomprobantes-electronicos-internet%2Fpages%2Fconsultas%2Frecibidos%2FcomprobantesRecibidos.jsf%3F&esFavorito=S';
  ```
* **Puente SSO a Wizard de Formulario IVA (2011):**
  ```javascript
  const SRI_PUENTE_FORMULARIO_IVA = 'https://srienlinea.sri.gob.ec/tuportal-internet/accederAplicacion.jspa?redireccion=310&idGrupo=201';
  ```
  *(CONFIRMADO 03-sep-2026: Transfiere la sesión hacia el wizard de recepción de declaraciones).*
* **Menú de declaraciones (índice de tarjetas):**
  `https://srienlinea.sri.gob.ec/sri-en-linea/SriDeclaraciones/Publico/declaraciones`
  *(CONFIRMADO 03-sep-2026 — Biblia entrada 06)*
* **Wizard de recepción (Formulario IVA 2011):**
  ```javascript
  const SRI_FORMULARIO_IVA_URL = 'https://srienlinea.sri.gob.ec/sri-declaraciones-web-internet/pages/recepcion/recibirDeclaracion.jsf?identificadorGrupoObligacion=IVA';
  ```
  *(CONFIRMADO 03-sep-2026 — Biblia entradas 07 a 12).*
  El wizard **no cambia de URL entre sus 4 pasos** (Período Fiscal → Preguntas → Formulario → Pago): no intentes distinguir el paso por la URL.
* **Perfil del Contribuyente (Auditoría de Obligaciones):**
  `https://srienlinea.sri.gob.ec/sri-en-linea/contribuyente/perfil`
* **Cierre de Sesión Limpio:**
  `https://srienlinea.sri.gob.ec/sri-declaraciones-web-internet/pages/salir.jsp`
  `https://srienlinea.sri.gob.ec/sri-en-linea/contribuyente/logout`

### B. IDs de Comprobantes Recibidos (`comprobantesRecibidos.jsf`)
| Campo | ID en el DOM | Selector / Estrategia |
| :--- | :--- | :--- |
| **Año** | `frmPrincipal:ano` | `document.getElementById('frmPrincipal:ano')` |
| **Mes** | `frmPrincipal:mes` | `document.getElementById('frmPrincipal:mes')` |
| **Día** | `frmPrincipal:dia` | `document.getElementById('frmPrincipal:dia')` (Valor '0' = TODOS) |
| **Tipo Comprobante** | `frmPrincipal:cmbTipoComprobante` | `option value="1"` = Factura, `value="6"` = Retención, `value="3"` = NC |
| **Botón Consultar** | `frmPrincipal:btnConsultarSinRe` | `document.getElementById('frmPrincipal:btnConsultarSinRe')` |
| **Tabla de Facturas** | `frmPrincipal:tablaCompRecibidos` | `document.getElementById('frmPrincipal:tablaCompRecibidos')` |
| **Paginador** | `frmPrincipal:tablaCompRecibidos_paginator_bottom` | Paginador PrimeFaces (`.ui-paginator-next`, selector `25, 50, 75`) |

### C. IDs del Wizard, Formulario y Cierre Mágico de IVA (`recibirDeclaracion.jsf`)
| Elemento | ID en el DOM | Selector / Estrategia |
| :--- | :--- | :--- |
| **Obligación IVA (Paso 1)** | `frmFlujoDeclaracion:somObligacion_1` | `data-label="2011 DECLARACION DE IVA"` |
| **Período (calendario Paso 1)** | `frmFlujoDeclaracion:calPeriodo` | `data-p-pattern="mm/yy"` (ej: `08/2026`) |
| **Siguiente (Paso 1 a 2)** | `frmFlujoDeclaracion:btnObligacionSiguiente` | Botón PrimeFaces AJAX |
| **Saltar Preguntas (Paso 2)** | `frmFlujoDeclaracion:clkFormularioCompleto` | `<a class="ui-commandlink">` "Ver formulario completo" |
| **Siguiente Formulario (Paso 3)** | `frmFlujoDeclaracion:btnFormularioSiguiente` | Botón "Siguiente" antes del resumen |
| **Casillero 401 (Ventas 15%)** | `concepto401` | Input casillero 401 |
| **Casillero 411 (Ventas Netas 15%)** | `concepto411` | Input casillero 411 |
| **Casillero 500 (Compras Brutas 15%)** | `concepto500` | Input casillero 500 |
| **Casillero 502 (sin derecho a crédito)** | `concepto1470` — 📐 apretado 10-sep-2026 | Otras adquisiciones tarifa ≠ 0 SIN crédito tributario · ver §9 |
| **Casillero 512 (neto del 502)** | `concepto1550` — 📐 apretado 10-sep-2026 | Neto del 502 (bruto − NC atribuibles) |
| **Casillero 522 (IVA del 502)** | `concepto1480` — **CONFIRMADO 05-nov-2026 por inspección DOM del usuario** | IVA de las compras SIN derecho. El SRI **no lo calcula solo**: si queda en `0.00`, el campo se pinta rojo y el portal no deja avanzar. El bot lo escribe con el sugerido positivo de la fila o con el IVA real de las facturas apartadas. |
| **Casillero 540 (compras 5%)** | `concepto1261` — **CORREGIDO 10-sep-2026** (inspección DOM del usuario + 📐). El viejo `concepto1271` es el casillero 530. | Adquisiciones locales gravadas 5% con crédito · ver §9 |
| **Casillero 508 (notas de venta)** | `concepto1735` — **CONFIRMADO 07-sep-2026** | Valor de las notas de venta recibidas |
| **Casillero 117 (cantidad NV)** | `concepto258` — **CONFIRMADO 07-sep-2026** | Cantidad de notas de venta |
| **Casillero 550 (NC del 540)** | `concepto1262` — **CORREGIDO 10-sep-2026** (inspección DOM). El viejo `concepto1281` es el casillero 533. | Menos notas de crédito del 540 |
| **Casillero 518 (NC de notas de venta)** | `concepto1740` — **CONFIRMADO 07-sep-2026** | Neto de notas de venta (508 menos NC) |
| **Casillero 203 (decreto de tarifa reducida)** | `concepto91` — **CONFIRMADO 07-sep-2026** (📐, único `<select>` del formulario) | 17 opciones, **todas del 8%** · ver §9d |
| **Casillero 560 (IVA generado del 540)** | `concepto1263` — 📐 apretado 10-sep-2026, misma fila que 540/550 (no inspeccionado a mano) | Impuesto generado de las compras al 5% |
| **Casillero 510 (Compras Netas 15%)** | `concepto510` | Input casillero 510 |
| **Casillero 601 (Impuesto Causado)** | `concepto601` | Lectura de impuesto causado |
| **Casillero 609 (Retenciones IVA)** | `concepto609` | Input retenciones IVA del mes |
| **Casilleros Sugeridos** | `615`, `617`, `564`, `565` | Clases `.sugerido` (respetar `0.00` oficial) |
| **Total a pagar (TOTALES)** | `concepto2610` | Input readonly dentro del formulario |
| **Modal Advertencias** | `dlgConfirmacionEnvioFormulario` | Diálogo PrimeFaces "¿Desea continuar?" |
| **Aceptar Advertencias (Diálogo)** | `frmFlujoDeclaracion:j_idt947` | Botón verde "Aceptar" del diálogo |
| **Total a pagar (Resumen Paso 4)** | `frmFlujoDeclaracion:totalAPagar` | `<span>` con texto **`USD 0.00`** — CONFIRMADO 03-sep-2026 |
| **Botón Enviar Declaración (Resumen)** | `frmFlujoDeclaracion:divBotonContinuarConfirmacion` | Botón verde con texto **"Aceptar"** |
| **Contenedor Éxito / Confirmación** | `#panelSinValorAPagar` | Contenedor oficial de declaración procesada |
| **Botón Imprimir Comprobante** | `frmFlujoDeclaracion:btnDescargarComprobante` | Botón verde flat con texto **"Imprimir"** |
| **Botón Nueva Declaración** | `frmFlujoDeclaracion:btnSinValorPagarNuevaDeclaracion` | Botón con texto "Nueva declaración" |

> ⚠️ **El saldo viene como `USD 0.00`, no como `0.00`.** Nunca uses `parseDecimal()`
> para decidir un envío: devuelve `0` tanto para "cero" como para "no pude leer".
> Para eso está `parseImporteEstricto()`, que devuelve `null` cuando no hay número.

> ### ✅ RESUELTO 10-sep-2026 — el 📐 tenía razón, la Matriz estaba mal
>
> La primera corrida del 📐 (geometría floja) leyó `540→concepto1261`,
> `550→concepto1262` — contra la Matriz, que decía `concepto1271`/`concepto1281`
> «confirmados escribiendo». Se apretó la tolerancia vertical del 📐 y **volvió
> a leer lo mismo**. Entonces el usuario **inspeccionó el DOM del formulario
> real** (REYES MARQUEZ): la casilla rotulada **540** es `id="concepto1261"`
> (name `…j_idt627:33:j_idt631`), la **550** es `concepto1262` (`…:35:…`).
>
> **Tres lecturas independientes coinciden.** La Matriz se corrigió:
>
> | Casillero | Ahora (correcto) | Antes (era el casillero de al lado) |
> | :-- | :-- | :-- |
> | 540 | `concepto1261` | ~~`concepto1271`~~ = casillero **530** |
> | 550 | `concepto1262` | ~~`concepto1281`~~ = casillero **533** |
> | 560 | `concepto1263` (📐, misma fila) | ~~`concepto1800`~~ = casillero **529**, solo lectura |
>
> **La lección**: «el bot escribió en `concepto1271` y no crasheó» NO prueba
> que `concepto1271` sea el 540. El bot venía metiendo el 5% en el casillero
> 530 hacía meses; **nunca se envió** porque el 203 lo frenaba siempre, así que
> ninguna declaración salió mal — pero tampoco salió. Una identificación de
> casillero se confirma **leyendo el rótulo de la pantalla**, no escribiendo a
> ciegas. Corregido en `fieldMap`, `frenarSiFaltaDecreto203` (leía
> `concepto1281`), la Biblia y los bancos `iva5` / `radiografia203`.
>
> **✅ RESUELTO 05-nov-2026 — la fila 502/512/522 quedó cableada y probada.**
>
> El usuario inspeccionó el formulario real mientras el bot llenaba
> PEREZ LOPEZ FELIX MANUEL (RUC `0701694226001`, octubre 2026). La fila es:
>
> | Casillero | ID | Qué es |
> | :-- | :-- | :-- |
> | **502** | `concepto1470` | base bruta sin derecho a crédito |
> | **512** | `concepto1550` | base neta (bruto − NC) |
> | **522** | `concepto1480` | IVA de esa misma fila |
>
> El error que frenó el envío fue el **522**: el bot escribía 502/512 y dejaba
> el IVA en `0.00`; el SRI pinta ese input de rojo y no deja pasar. El sugerido
> oficial de la fila (`concepto1276.sugerido`) vino en `0.00`, así que no sirve
> de rescate cuando la base es distinta de cero. Ahora `ivaDelBloqueSinCredito()`
> calcula el IVA real de las facturas apartadas (15% del ejemplo: `$1.76` sobre
> `$11.73`) y, si no puede, anota el caso y el cierre mágico frena en vez de
> inventar un impuesto. Ver `fieldMap` de `05_llenado_formulario.js`.

---

## 7. La base de proveedores — ahora con perfil por cliente

> **Estado (05-nov-2026)**: el cimiento está construido y probado, el 502/512/522
> está cableado (§9a) y el historial por cliente ya se guarda, se ve en el HUD y
> viaja a la web. Lo que sigue siendo criterio contable —no código— es el mapa
> CIIU → deducible: el bot sugiere, el contador decide.

### Lo que ya funciona

`Proveedores` en `02_servicios_y_memoria.js`, con la marca `sc_proveedores`.

**Se aprende mirando, sin preguntarle nada a nadie.** Cada factura y cada nota
de crédito que pasa por el bot deja anotado a su proveedor, desde las tres
bocas por donde entran:

- el TXT de recibidos — la mejor fuente: da RUC y razón social **separados**;
- la tabla del portal — los da pegados en una celda, y se parten;
- las notas de crédito, que las emite el mismo proveedor.

Las **retenciones no entran**: las emite el cliente que te retuvo, no un
proveedor.

| Método | Qué hace |
| :--- | :--- |
| `registrarLote(lista, clienteRuc, periodo)` | anota o actualiza, una sola escritura |
| `saber(ruc)` | lo que se sabe, o `null` |
| `clasificar(ruc, {actividad, deducible, origen, clienteRuc})` | ver la regla de abajo |
| `pendientes(tope)` | los que faltan, **los más frecuentes primero** |
| `deCliente(rucCliente, periodo)` | todos los proveedores de ESE cliente, con montos y períodos |
| `perfilDeCliente(rucCliente, periodo)` | «nivel de perfil»: cuántos hay, cuántos clasificados, cuántos con actividad |
| `sugerencias(p, rucCliente, actividadCliente)` | pistas para clasificar (nombre, tarifa, recurrencia) — **no deciden** |
| `resumen()` · `exportar()` | conteos · TSV para revisar afuera |

### Agregado por cliente (05-nov-2026)

`registrarLote()` ya no sólo suma `veces`: guarda, por proveedor y por cliente,
una **foto del período** en `p.clientes[rucCliente].periodos[YYYY-MM]`, con
base, IVA, total, tarifas y cantidad de comprobantes. La foto se **reemplaza**
en cada corrida, no se acumula. Eso resuelve dos cosas de una vez:

1. El perfil del cliente muestra **cuánto** le compra a cada proveedor, no sólo
   que alguna vez le facturó (`vistoEn`).
2. Correr la extracción dos veces —tabla primero, TXT después— ya **no duplica**
   montos ni «comprobantes». Antes el perfil mostraba el doble de lo real.

`deCliente()` incluye también los proveedores que sólo están en `vistoEn`
(datos anteriores al agregado): se muestran sin montos, marcados `sinMontos`,
para que sigan siendo clasificables. El período se normaliza a `YYYY-MM` con
`periodoDeTrabajo()` / `periodoDeFechaEmision()`; si no se puede saber, queda
`''` — nunca se inventa un mes.

El HUD 🏷️ ahora pinta **todos** los proveedores del cliente (histórico incluido),
con una banda de **nivel de perfil** y una línea `💡` por fila. Las pistas salen
del nombre (ferretería, farmacia, CNEL…), la tarifa (0% / 5%), la recurrencia
(3+ períodos = gasto fijo) y la compatibilidad con la actividad del cliente.
Son sugerencias: no escriben nada ni mandan una compra al 502.

Para que el perfil de la web vea esto, `bridge_content.js` responde a
`SRI_REQUEST_CLIENT_PROVIDERS` (postMessage desde el dashboard) con
`sc_proveedores_cliente_<ruc>` en `localStorage`, y lo refresca cuando cambia
`sc_proveedores`. `SupplierCatalogService.getClientProviders()` lo lee y
`ProfileTab` lo pinta; si falta, pide y espera el mensaje
`SRI_CLIENT_PROVIDERS_SYNC`.

El orden de `pendientes()` no es cosmético: clasificar el proveedor que aparece
en 200 facturas rinde doscientas veces más que el que aparece en una. Con 500
contribuyentes, esa diferencia es la que hace que la base se llene sola en vez
de nunca.

**La regla del `origen`, probada:** una sugerencia —`catastro`, `sugerido`,
`ia`— **nunca pisa** una decisión con `origen: 'usuario'`. Sólo el contador
puede cambiar lo que decidió el contador. Es la misma regla de todo el
proyecto: nunca presentar como dato lo que es una suposición.

El botón **🏷️** del HUD muestra el resumen, los pendientes ordenados, y deja
marcar cada uno como deducible o no. En el DOM del SRI va **sólo el RUC del
proveedor** — ni el nombre del cliente, ni nada más. Los RUC de los clientes del
estudio tampoco salen en la exportación: es con quién opera cada uno.

Banco: `tests/proveedores.html` (31 comprobaciones, verdes el 06-sep-2026).

### La base es de tres proyectos, no de uno

> **Anotado el 06-sep-2026 a pedido del usuario.** La base de proveedores y el
> catastro **se guardan también para un proyecto aparte: la selección de IVA
> por tipo para la devolución de tercera edad.**

Es la misma pregunta hecha tres veces, y el dato es uno solo:

| Quién pregunta | Qué necesita saber del RUC |
| :--- | :--- |
| **Nueva Luz** (IVA) | ¿la compra es deducible o no? → 500/510 vs 502/512 |
| **Anexo de Gastos Personales** | ¿vivienda, salud, educación, alimentación, vestimenta o turismo? |
| **Devolución de IVA · tercera edad** | ¿esta compra califica para la devolución? |

Por eso `Proveedores` guarda `actividad` y `ciiu` **además** de `deducible`, y
por eso `exportar()` los saca en TSV: la base no es de la extensión de IVA, es
del estudio. Cuando se arme el proyecto de tercera edad, la parte cara —saber a
qué se dedica cada RUC— ya va a estar hecha y confirmada por el contador.

### La cascada, construida el 06-sep-2026

```
1. lo que decidió el contador   → MANDA      gratis, instantáneo
2. el catastro del SRI (CIIU)   → sugiere    gratis, en disco
3. la IA                        → sugiere    cuesta y sale de casa
```

`Proveedores.sugerirDesdeIA()` pregunta **sólo por los que llegaron hasta ahí
sin categoría**, los más frecuentes primero. Lo que confirme se guarda: al mes
siguiente ese proveedor no cuesta nada. Con 500 contribuyentes los proveedores
se repiten muchísimo, así que el gasto tiende a cero solo.

**Qué sale de la máquina, y nada más:** el nombre del proveedor y su actividad
pública del catastro. **No** sale el RUC del proveedor, **no** sale el RUC del
cliente, **no** salen importes. Quien responde no puede armar el mapa comercial
del estudio — que es exactamente por lo que se descartó la extensión de
terceros. Probado en `tests/proveedores.html`.

Sale por el **service worker**, no por el content script: la clave no tiene por
qué estar dentro de la página del SRI, y un fetch cross-origin del content
script está sujeto a CORS (la misma lección que la subida a R2).

Categorías: las seis del anexo de gastos personales más `ninguna`. **`ninguna`
es «no sé» y no se guarda** — una respuesta honesta no se convierte en dato.
Una categoría que no esté en la lista se normaliza a `ninguna`: la IA no puede
inventar categorías nuevas.

La IA **nunca dice si algo es deducible**. Igual que el catastro: dice a qué se
dedica el proveedor; si esa compra concreta da crédito tributario depende del
gasto y lo decide el contador.

### Lo que falta

- El **mapa CIIU → deducible**: criterio contable, lo pone el contador. Y no
  es sólo el CIIU del proveedor: son **tres** datos juntos (§9b).
- El **casillero** donde va lo no deducible (502/512) — sin confirmar (§9a).
- El interruptor **preguntar / seguir** para los desconocidos. Hoy rige el modo
  por defecto de hecho: un proveedor sin clasificar va donde va hoy y queda en
  la lista, **nunca al 502 por las dudas**.

> 🧭 Esto está resumido, con el estado de cada pieza, en el tablero de la
> **§0b.1**. Si vas a retomar el laboratorio de proveedores, empezá por ahí.

---

### El diseño original, para no perderlo

### El problema, dicho una vez

Hoy el bot toma **todas** las facturas de compras recibidas y las mete al
formulario como un solo bloque. Pero la declaración no las trata igual: separa
lo deducible de lo no deducible según **la actividad del proveedor**. Esa
distinción hoy no se hace, y el bot no tiene con qué hacerla.

Lo que falta no es lógica: es **saber a qué se dedica cada RUC**.

### La misma pregunta, tres veces

El dato es uno solo y hoy cada extensión lo resuelve por su cuenta:

| Quién pregunta | Qué necesita saber del RUC |
| :--- | :--- |
| **Nueva Luz** (IVA) | ¿la compra es deducible o no? |
| **Anexo de Gastos Personales** | ¿vivienda, salud, educación, alimentación, vestimenta o turismo? |
| **Devolución de IVA · tercera edad** | ¿esta compra califica? |

`03_Anexo_Gastos_Personales/content.js` ya tiene las seis categorías del SRI
(`vivienda`, `salud`, `educacionArteCultura`, `alimentacion`, `vestimenta`,
`turismo`). Lo que no tiene —ni él ni Nueva Luz— es memoria: cada corrida
vuelve a empezar de cero.

### Cómo debería funcionar

**Se aprende una vez y sirve para siempre.** Cada RUC que aparece en una
factura se guarda con su nombre. La primera vez que se lo ve, se pregunta a qué
se dedica. Desde ahí, todas las extensiones lo saben.

    proveedores: {
      "0990123456001": {
        nombre: "COMERCIAL XYZ S.A.",
        actividad: "alimentacion",      // categoría del anexo
        deducible: true,                // para el IVA
        vistoEn: ["0703891838001", …],  // qué clientes le compran
        cuando: 1788646356641,
        origen: "usuario" | "sugerido"  // quién lo decidió
      }
    }

**El `origen` no es decoración.** Es la misma regla que ya rige todo el
proyecto: nunca presentar como dato lo que es una suposición. Una clasificación
`sugerido` —adivinada por el nombre, por ejemplo «FARMACIA» → salud— se muestra
distinta de una que confirmó el contador, y nunca decide sola sobre plata.

**Los que no se conocen**: un interruptor decide qué pasa.

- **Preguntar** — el lote frena y muestra los RUC nuevos para clasificar.
- **Seguir** — se declaran como hasta ahora y quedan en una lista de pendientes
  para revisar después.

Lo segundo es el modo por defecto: un lote de 27 clientes no puede quedarse
esperando a que alguien conteste. Vale la misma lección del `confirm()` que
bloqueaba la automatización.

### Por qué vale la pena

Un proveedor clasificado una vez sirve para **todos** los clientes que le
compren. Un estudio con 27 contribuyentes comparte buena parte de sus
proveedores: la base se llena sola en los primeros meses y después casi no hay
que tocarla.

### Pendiente de tu lado

- El **número de casillero** donde van las compras no deducibles.
- El **casillero de cantidad** de comprobantes de esa categoría.

Sin esos dos, la clasificación se puede guardar pero no se puede declarar.

---

## 8. Pendientes anotados

### 8a. Los tipos de comprobante que faltan

`frmPrincipal:cmbTipoComprobante` solo tiene tres valores confirmados en la
Biblia: `1` (Factura), `3` (Nota de Crédito), `6` (Retención). Faltan **nota de
débito** y **liquidación de compra**, entre otros.

**No inventar los códigos.** Se leen del portal, estando en Comprobantes
Recibidos:

```js
[...document.getElementById('frmPrincipal:cmbTipoComprobante').options]
    .map(o => o.value + ' = ' + o.text).join('\n')
```

Con esa salida se agregan al barrido: el extractor de facturas ya sirve para
todos los tipos, solo hay que decirle cuáles pedir.

#### El criterio contable, dicho por el usuario (09-sep-2026) — pendiente de validar en pantalla

> Anotado como **propuesta**, no como hecho. El usuario describió el manejo de
> los tipos que faltan, pero la numeración que trajo **no coincide** con la
> Biblia del Formulario 2011 (ver la advertencia abajo). Hasta validar con el
> 📐 en el formulario real, esto es criterio anotado, **no** campo a cablear.

**Liquidaciones de compra** (bienes y servicios):
- Las emite el propio comprador para respaldar compras a personas que no pueden
  facturar (rusticidad, no residentes/extranjeros).
- Sustentan **crédito tributario** de IVA (personas obligadas a llevar
  contabilidad y sociedades) **solo si se retuvo y depositó el 100% del IVA**.
- Se registran en los casilleros de compras locales según tarifa e intención.
- La retención ejercida se reporta aparte (Formulario 103 / sección de
  retenciones) — y en el 2011, el contador de liquidaciones es el **casillero
  119** (la Biblia ya tiene su DOM: `concepto260`).

**Notas de crédito recibidas**:
- Reducen base imponible E IVA de compras en el período en que se reciben.
- Neto = Bruto − NC (el bot ya resta NC del 510/517/550).
- Hay casilleros para excedentes de NC por compensar en el mes siguiente
  (la Biblia: 543 NC 0% · 544/554 NC 15% — hoy el bot no los usa).

**Notas de débito recibidas**:
- Incrementan la base imponible y el IVA de las compras (intereses de mora,
  costos/gastos posteriores a la factura).
- Se suman al **valor bruto** del tipo de compra correspondiente del período en
  que se reciben. **Nunca se barrió una ND**: es el tipo que falta construir.

> ⚠️ **Advertencia de numeración (09-sep-2026).** El usuario describió la
> sección compras con **501/511/521 como corriente 15% con derecho**, **502 como
> activo fijo**, y **553/554 como proporcionalidad/crédito**. La Biblia del 2011
> —armada con capturas reales y escrituras exitosas— dice **500/510/520**
> corriente, **501/511/521** activo fijo, **502/512/522** sin derecho, y
> **563/564/565** proporcionalidad/crédito. Puede ser el Formulario 104
> histórico contra el 2011 del wizard, o un error de la Biblia. **No se resuelve
> discutiendo: se resuelve con el 📐 sobre la fila real** (ver §9d / §0b.5).

### 8b. Notas de venta — casilleros 508 y 117

Son comprobantes **físicos**: nunca aparecen en «comprobantes electrónicos
recibidos» y el bot no tiene de dónde sacarlos. El dato solo lo tiene el
contador.

| Casillero | Qué es |
| :--- | :--- |
| **508** | Adquisiciones a contribuyentes RISE (hasta dic-2021) / NEGOCIOS POPULARES (desde ene-2022) |
| **518** | El **neto** del 508: menos las notas de crédito |
| **117** | Total de notas de venta recibidas (cantidad) |

> **El 518 se agregó el 07-sep-2026**, avisado por el usuario: «508 son las
> notas de venta física pero 518 es menos las notas de crédito, y estamos
> poniendo 0». Quedaba **vacío con el 508 lleno** — el mismo error que el 550,
> y el que importa: el crédito tributario sale del neto, no del bruto.
>
> El panel pide las notas de crédito como un tercer campo, **vacío por
> defecto**: la mayoría de las veces no hay, y ahí el 518 vale lo mismo que el
> 508. Si no sale por número, se lo busca como vecino de fila del 508.

**Construido el 06-sep-2026.** `NotasDeVenta` en `02_servicios_y_memoria.js`,
interruptor **📒** en el cajón 🧰 — **encendido por defecto** desde esa misma
fecha, a pedido del usuario.

> Nació apagado por miedo a trabar un lote de 27. Ese miedo ya lo resuelven
> otras dos piezas: la pregunta **se resuelve sola por temporizador** (un
> silencio vale `null` y no escribe nada) y **tres períodos en cero** la apagan
> para ese contribuyente. Apagado, el 508 y el 117 no se declaraban nunca y
> nadie se enteraba. `NotasDeVenta.ARRANCA_ENCENDIDO` es el interruptor de
> fábrica; lo que el usuario elija con 📒 lo pisa.

Cuando está encendido, el **paso 1.2** de `llenarCompras()` —apenas se abre la
sección COMPRAS, no al final del llenado— pide los dos números en un panel del
HUD, con temporizador visible. Si nadie contesta, la promesa se resuelve sola
con `null` y el lote sigue. El paso 3.5 sólo **escribe** lo que se preguntó,
en el orden en que el formulario lista los casilleros.

> **Movido el 06-sep-2026 a pedido del usuario**: «tampoco vi la sugerencia a
> entrar valores y cantidades de doc físicos notas de venta, eso desde que
> formulario sección compras, no al último». Preguntar con todo ya lleno era
> preguntar tarde.
>
> Y cuando **no** se pregunta, ahora se dice por qué —el interruptor 📒 está
> apagado, o el cliente lleva tres períodos en cero—. Una ausencia callada es
> indistinguible de una falla, y fue exactamente lo que pasó.

> **Los campos arrancan vacíos para CADA contribuyente.** Sin
> `autocomplete="off"` el navegador ofrecía lo tecleado para el cliente
> anterior —el `id` es el mismo en todos— y un número de otro aceptado sin
> querer es una declaración mal hecha. Avisado por el usuario el 07-sep-2026:
> «la sugerencia es para cada cliente, si no pone nada por defecto vacío».

> **`null` no es cero.** Un silencio significa «no sé» y **no se escribe nada**
> en el 508 ni en el 117. Un cero inventado ahí es una declaración mal hecha.
> El botón «No tiene» sí es una respuesta: se guarda como 0/0.

Nunca un `confirm()`: un diálogo del navegador congela la página y el lote
entero se queda ahí. Vale la misma lección del cuadro que bloqueaba la
automatización.

**Tres períodos seguidos en cero y se deja de preguntarle a ese cliente**
(`noUsa`). Con 500 contribuyentes, seguir preguntándole al que nunca usa notas
de venta es justo lo que haría inservible el interruptor. Un período con datos
lo despierta solo, y `volverAPreguntar(ruc)` lo despierta a mano.

**Los tres `id` quedaron confirmados el 07-sep-2026** — el bot escribió en
ellos: `508 → concepto1735`, `518 → concepto1740`, `117 → concepto258`. Están
en el `fieldMap` y en la Matriz de la §6.

Igual se conserva la búsqueda por número de casillero como respaldo: si hay
dato y el casillero no aparece, la plata **no** se manda a otro lado — se
anota en `iva_sin_ubicar` y el cierre mágico frena (§9a).

Banco: `tests/notasventa.html` (35 comprobaciones, verdes el 07-sep-2026).

### 8c. Cambio de clave por lote

Hay una traza de Burp (`cambio_de_clave_obligatorio_ID`) y una extensión propia
(`02_Cambio_Claves_SRI`). La regla acordada: **no aplastar por aplastar**. Vale
lo mismo que en el importador de CSV de Chrome — proponer los cambios, mostrar
a quién le pisa una clave que ya funcionaba, y aplicar solo lo confirmado.

---

## 9. Los casilleros de compras que faltan — y un hueco de tarifa

### 9a. Lo que se declara y lo que no

| Casillero | Qué es | ¿Se llena? |
| :--- | :--- | :---: |
| **500 / 510** | Compras 15% con derecho a crédito · menos NC | ✅ |
| **507 / 517** | Compras 0% · menos NC | ✅ |
| **540 / 550** | Adquisiciones locales (excluye activos fijos) gravadas con **tarifa 5%**, con derecho a crédito · menos NC | ✅ desde 05-sep-2026 |
| **502 / 512** | Otras adquisiciones y pagos gravados **tarifa distinta de cero, SIN derecho a crédito tributario** · menos NC | ✅ desde 04-nov-2026 — **sólo** lo que el contador marcó (§0b.1) |

**El 502 es el casillero que faltaba** para separar deducible de no deducible.
Es el destino de las compras que la base de proveedores marque como sin
derecho a crédito.

#### El agujero del 5%, y por qué costaba plata

Hasta el 05-sep-2026 el corte de tarifas era **binario**: «tiene IVA» → 15%,
«no tiene» → 0%. Una compra al 5% caía entera en el 500.

No era solo un casillero mal puesto. El SRI calcula el **520** (impuesto
generado en compras) a partir del **510**, y de ahí sale el crédito
tributario: $1.000 al 5% declarados como 15% le daban al contribuyente $150 de
crédito donde le correspondían $50. **Pagaba de menos, con la firma del
contador.**

#### Cómo se resuelve — y qué NO resuelve

`clasificarTarifaIva(base, iva)` en `04_extraccion_datos.js` deduce la tarifa
por el cociente **IVA / base**. Tarifas reconocidas: `[5, 12, 13, 14, 15]`
(12% hasta marzo de 2024, 13% ese marzo, 15% desde abril).

Devuelve **tres** respuestas, no dos, y la tercera es `null` = «no sé»:

| Cociente | Resultado | Destino |
| :--- | :--- | :--- |
| ≈ 0 | tarifa `0` | 507 / 517 |
| ≈ 5% | tarifa `5` | **540 / 550** |
| ≈ 12/13/14/15% | tarifa plena | 500 / 510 |
| cualquier otro | `null` | 500/510 **y anotada para frenar** |

#### Las mezcladas son la REGLA, no la excepción — corregido el 06-sep-2026

Corrida real: de **42 facturas, 15 eran de tarifas mezcladas**, todas de
Corporación Favorita (Supermaxi) y Farcomed (Fybeca). En un supermercado se
compra comida (0%) y limpieza (15%) en el mismo ticket. **Tratarlas como «no
sé» dejaba al bot sin poder declarar a nadie.**

Y el reparto **no hay que adivinarlo: es aritmética.** Si la factura sólo tiene
ítems al 15% y al 0%, el IVA cobrado sólo pudo salir de la parte gravada:

```
base al 15%  =  IVA / 0.15
base al 0%   =  base total − base al 15%
```

`repartirMezclada(base, iva, plena)` lo calcula y **acepta el reparto sólo si
cabe**: la parte gravada no puede ser negativa ni mayor que el total. Si no
cabe, hay una tercera tarifa de por medio y ahí **sí** se frena.

Ejemplo real: base $61,00 con IVA $1,83 → **$12,20 al 15% + $48,80 al 0%**.
Antes se declaraban los $61 enteros al 15%, inflando el crédito tributario.

`TARIFA_PLENA = 15` (desde abril de 2024). Para períodos anteriores hay que
pasarle 12, 13 o 14: el reparto depende de ella.

**El cociente sigue sin distinguir una factura al 5% de una mezclada.** Una de
$100 con un tercio al 15% da 4,95% y se lee como **5%**. Está medido en el
banco, no supuesto. Eso sólo lo resuelve el XML (§11).

#### El agujero gemelo: una mezclada que cabe de dos maneras

> Cerrado el 06-sep-2026, después de que el usuario avisara que **el 5% es del
> sector construcción**.

`repartirMezclada()` supone que la mezcla es «tarifa plena + 0%». Es cierto en
un supermercado. Pero si quien emitió también factura al 5%, la misma factura
admite dos cuentas, y las dos caben:

| base $61 · IVA $1,83 | gravado | al 0% |
| :--- | ---: | ---: |
| reparto 15% + 0% | **$12,20** | $48,80 |
| reparto 5% + 0% | **$36,60** | $24,40 |

El crédito tributario sale del 520, que se calcula sobre esa base: elegir mal
declara **tres veces más o tres veces menos**.

**El número no distingue los dos casos; quien emitió, sí.** Un supermercado no
puede facturar al 5%, y eso ya se sabe porque `registrarLote()` cuenta a qué
tarifa factura cada proveedor mirando sus comprobantes (§9b).

`calcularResumen(facturas, { rucsAl5 })` recibe el conjunto que da
`Proveedores.losQueFacturanAl5()` —pedido **después** de anotar, así un 5% que
aparezca en esta misma extracción ya cuenta para sus propias mezcladas—. Si el
emisor está en esa lista **y** el reparto al 5% también cabe, la factura queda
**ambigua** y el motivo dice las dos cuentas posibles. Si no está, se reparte
como siempre: el caso Supermaxi no puede volver a frenar un lote.

Banco: `tests/iva5.html`, sección Y.

No es un bug que haya que «arreglar»: rechazar todo lo que caiga en 5% frenaría
cada lote con compras legítimas al 5%. Es el límite del método, y la razón por
la que hace falta el XML (§11).

En plata el daño es chico —el crédito sale $5,00 donde correspondían $4,95—
pero las **bases** quedan mal repartidas, y eso sí se cruza contra el ATS. Por
eso:

- **El 8% de feriados queda AFUERA de la lista a propósito.** Existe, pero cae
  justo en la zona donde una mezclada produce ese cociente. Preferimos que una
  factura al 8% caiga en «no sé» y la mire el contador, antes que una mezclada
  se declare como si fuera de una sola tarifa.
- La holgura es en **plata**, no en puntos porcentuales:
  `max($0.02, base × 0.001)`. En una factura de $5 un centavo son 0,2 puntos.

Las notas de crédito son el caso fácil: el modal trae el `codigoPorcentaje`
del SRI, que es la tarifa **declarada por quien emitió**, no deducida
(`0`=0%, `2`=12%, `3`=14%, `4` y `10`=15%, **`5`=5%**, `6`=no objeto,
`7`=exento). Ahí no se adivina nada. Solo se deduce cuando el modal no abrió.

#### El freno

`anotarIvaSinUbicar()` / `frenarSiHayIvaSinUbicar()` en
`02_servicios_y_memoria.js`, con la marca `iva_sin_ubicar` en `SafeStorage`.
Se levanta cuando:

1. Hay plata al 5% y **no apareció el 540 o el 550** en el DOM, o
2. Alguna factura o NC quedó sin tarifa reconocible.

El cierre mágico no envía con la marca puesta: llena el formulario, lo deja en
pantalla y avisa cuáles son. **Y pasa al siguiente cliente**, anotando a éste
como `compras_sin_casillero`. Frenar el envío es lo correcto; frenar el lote
entero no — un cliente trabado no puede detener a los otros 499. **Repartir una factura mezclada es criterio
contable, no algo que el bot pueda deducir.** La marca se borra en los mismos
seis puntos donde ya se borraba `declaration_synced_flag` (arranque de
declaración, siguiente cliente, reset total) — si quedara pegada, el freno de
un cliente bloquearía al próximo.

> **CORREGIDO el 06-sep-2026: el 540 y el 550 SÍ están en el formulario.**
> Captura del usuario, con la fila resaltada:
>
> > «Adquisiciones y pagos locales (excluye activos fijos) gravados con tarifa
> > **5%** (con derecho a crédito tributario)» → **540** · **550** · **560**
>
> Y en la fila de abajo, también presentes: **502 · 512 · 522** («Otras
> adquisiciones y pagos gravados tarifa diferente de cero, **sin** derecho a
> crédito tributario»).
>
> Lo que decía esta nota antes —«NO aparecen»— salió de que el bot reportó
> `no se encontró el casillero 540` y se tomó ese reporte como si fuera la
> pantalla. **El formulario estaba bien; el buscador estaba mal.**
>
> Las cuatro XPath de `encontrarInputPorCasillero()` exigían que la casilla
> fuera el `<td>` **inmediatamente siguiente** al número, y el SRI mete una
> tabla dentro de cada celda: ahí se corta el parentesco. Desde el 06-sep-2026
> hay una quinta estrategia que **no mira el HTML sino la pantalla**: toma el
> primer input de texto que esté a la derecha del número y a su misma altura,
> abriendo el ámbito de a poco (fila anidada → fila real → tabla → documento).
> Probada contra la estructura anidada real en `tests/iva5.html`, sección Z.
>
> **Los `id` siguen sin confirmarse y no se cablean en el `fieldMap`.** La
> estrategia por altura los encuentra sin necesitarlos; cuando el 📐 devuelva
> los `id` reales, entran acá y al `fieldMap`, que es más rápido y más seguro.
> Si aun así no apareciera, la plata **no** se manda al 500 por las dudas: se
> anota y se frena.

### 9d. El casillero 203 — RESUELTO: es del 8%, no frena al 5%

> ### ✅ RESUELTO 10-sep-2026 — el 5% NO necesita decreto
>
> APOLO PALACIOS, build `3.1.0+20260910.1805`, con el 5% ya en el casillero
> **correcto** (540 = `concepto1261`, $96.43): el bot llenó el formulario, el
> **usuario pulsó «Siguiente»** y el portal **pasó al resumen sin pedir ningún
> decreto**. *«le di siguiente y sí salió.»*
>
> El 203 (`concepto91`) es el decreto de la tarifa reducida del **8%** —
> turismo en feriados—. **Nunca fue del 5%.** Toda la saga de abajo salió de
> que el bot escribía el 5% en `concepto1271`, que es el casillero **530** (la
> fila del decreto 8%): el portal, con razón, exigía el 203 porque había un
> monto en la fila del 8% sin decreto. Corregido el id (§6), el problema
> desapareció solo.
>
> **`frenarSiFaltaDecreto203()` ya no frena** — quedó informativo. Si algún
> día una compra al 8% real necesita el decreto, lo dice el portal en
> `panelMensajes` y lo agarra `loQuePideElFormulario()` tras el clic. Bancos:
> `radiografia203` (secciones A-E siguen; F-I invertidas).

---

#### La saga, para no repetirla — todo salió del id equivocado

Llenar el 5% *en el casillero 530* no alcanzaba. El portal escribía en
`panelMensajes`:

> «Casillero 203. Seleccione el decreto que determina la tarifa reducida a
> aplicar.»
> «Casillero 203. El decreto seleccionado es incorrecto.»

#### ⚠️ CORRECCIÓN del 07-sep-2026: los decretos son del **8%**, no del 5%

Esta sección decía «el decreto que habilita el 5%». **Era una suposición mía, y
la evidencia dice otra cosa.** El 📐 leyó el desplegable real:

```
🔽 concepto91 · 17 opciones
   [0]  Seleccione el decreto que aplique   ← elegida
   [1]  Decreto ejecutivo 339 (8%)
   [2]  Decreto ejecutivo 644 (8%)
   [3]  Decreto ejecutivo 190 (8%)
   … y así las dieciséis, TODAS con (8%)
```

**Ninguna dice 5%.** El 8% es la tarifa reducida de los **feriados** (los
decretos de descuento de IVA por turismo). Así que el 203 no es «el decreto
del 5%»: es el decreto de una tarifa reducida distinta.

Queda **sin resolver** por qué el portal lo exigió al cargar el 540. Dos
hipótesis, ninguna comprobada:

- que el 540 sea «tarifa reducida» en general y el porcentaje lo fije el
  decreto — en cuyo caso el rótulo «5%» de la captura y estos decretos son la
  misma fila y falta entender cómo se relacionan;
- o que el portal valide el 203 apenas hay algo en esa fila, sea lo que sea.

**Hasta saberlo, el bot no elige ningún decreto.** Elegir el equivocado es
declarar mal, y acá ni siquiera está claro cuál correspondería.

#### Los 16 decretos, con su fecha — aportado por el usuario el 10-sep-2026

El 📐 sacó los 16 valores de `concepto91` (opción `0` = «Seleccione»):

```
[1] 339   [2] 644   [3] 190   [4] 259   [5] 429   [6] 482   [7] 542   [8] 594
[9] 179  [10] 196  [11] 271  [12] 304  [13] 348  [14] 368  [15] 391  [16] 465
```

Y el usuario mapeó cuatro a su feriado de 2026 — **todos 8%, turismo**:

| Opción | Decreto | Feriado 2026 | Días |
| :-: | :-: | :--- | :--- |
| 11 | **271** | Año Nuevo | 1 – 4 enero |
| 12 | **304** | Carnaval | 14 – 17 febrero |
| 14 | **368** | Día del Trabajo | 30 abril – 3 mayo |
| 15 | **391** | Batalla de Pichincha | 23 – 25 mayo |

**Consecuencia para el código**: para el 8%, el decreto **NO lo tiene que
elegir el contador** — sale de la fecha de la factura. El XML trae
`fechaEmision`; si cae dentro de un feriado con decreto, es ése. Sólo hay que
mantener la tabla de feriados al día (el SRI publica el número días antes).

#### El 5% y el 203 — la evidencia estaba contaminada

La única vez que vimos al **portal** exigir el 203 fue con MIÑO GOMEZ, y esa
declaración tenía la factura de diez centavos mal clasificada como 5% (ver
abajo). En APOLO PALACIOS el freno `frenarSiFaltaDecreto203()` saltó **antes de
enviar**, así que nunca supimos si el portal iba a quejarse por una compra al
5% legítima.

O sea: **no está probado que una compra al 5% real (construcción) necesite el
203.** El 203 es del 8% (turismo). Puede que nuestro freno esté siendo
demasiado prudente. Para saberlo hace falta **una prueba manual**: un cliente
con una compra al 5% limpia, llenar el 540/550, avanzar hacia el resumen **sin
que el freno lo pare**, y ver qué dice `panelMensajes`. Si el portal acepta →
el freno se saca o se acota. Si el portal exige el 203 → ahí sí hay una
relación real y la captura de esa pantalla la explica.

#### Lo que SÍ quedó resuelto: por qué se disparó

**Por diez centavos.** De las 157 facturas de MIÑO GOMEZ, una decía
base $0.10 · IVA $0.02 — cociente 20%, que no es ninguna tarifa. El
clasificador la mandó al 540 y eso hizo que el portal exigiera el 203. Ver la
corrección de la holgura, abajo.

Sin ese centavo mal clasificado, MIÑO GOMEZ se declaraba normal.

#### El daño no era el campo que faltaba: era el motivo inventado

`ejecutarCierreMagico()` no llegaba al resumen, no encontraba el saldo, y
anotaba a los dos contribuyentes como **`saldo_a_pagar`** — con saldo $0.00.
Un motivo equivocado manda al contador a buscar plata que no existe, y el campo
que falta sigue faltando.

`loQuePideElFormulario()` en `02_servicios_y_memoria.js` lee `panelMensajes`,
descarta los informativos del 625 (que el flujo ya saltea) y devuelve los
reclamos con sus palabras más los números de casillero que nombran. El cierre
lo consulta **antes** que al saldo: si el formulario reclama algo, esa es la
causa y todo lo demás es ruido. El motivo de omisión pasó a ser
**`formulario_incompleto`**, que dice qué abrir y qué elegir.

#### El agujero de la holgura — al 5% no se llega por centavos

`clasificarTarifaIva()` tenía un `for` que devolvía **la primera tarifa dentro
de la holgura**, y `TARIFAS_IVA` empieza por el 5. La holgura es
`max($0.02, base × 0.001)`; con base $0.10 eso es el **20% de la base**, así
que las cinco tarifas caían dentro y ganaba siempre el 5%:

```
 5% -> IVA sería $0.0050  dif $0.0150  ✓ cae dentro
12% -> IVA sería $0.0120  dif $0.0080  ✓ cae dentro
13% -> IVA sería $0.0130  dif $0.0070  ✓ cae dentro
14% -> IVA sería $0.0140  dif $0.0060  ✓ cae dentro
15% -> IVA sería $0.0150  dif $0.0050  ✓ cae dentro
```

Tres reglas nuevas:

1. **La más cercana**, no la primera del array.
2. **Al 5% no se llega por holgura.** Es la tarifa con consecuencias —
   casillero propio, decreto obligatorio, freno del envío— así que se exige
   que el cociente esté a menos de un punto del 5%, no que quepa por centavos.
3. Cuando el monto es tan chico que el redondeo hace ambiguas varias tarifas
   (base < $1), va a la más cercana **y se dice que fue una aproximación**.
   Frenar un lote de 500 por diez centavos es desproporcionado: esa plata no
   mueve ninguna aguja. Con una base grande y un cociente imposible sigue
   siendo `null`, porque ahí sí hay que mirarlo.

Banco: `tests/iva5.html`, sección Q — con la factura real que lo destapó y con
los dos 5% legítimos de REYES MARQUEZ, para que el arreglo no rompa el caso que
hizo falta construir todo esto.

**Pendiente**: entender la relación entre el 540 y el 203. Hace falta ver la
pantalla del formulario con la fila del 540 y la del 203 juntas.

Banco: `tests/iva5.html`, sección Ñ.

#### Cómo se sale de la duda: el botón 📐

En el HUD, entre 📜 y 🗔. **Siempre visible.** Abre un panel con
**todos** los casilleros que el formulario tiene de verdad —número, `id` real,
rótulo y si es editable—, resalta los del 5% y los del 502/512, y tiene un
botón que copia la tabla en Markdown lista para pegar en la Biblia.

Es un botón y no un comando de consola a propósito: **Chrome bloquea el pegado
en la consola** (la protección contra self-XSS, que pide escribir `allow
pasting`), y un dato que sólo se saca escribiendo es un dato que no se saca.

> **No se esconde fuera del formulario.** Nació condicionado a
> `estaEnFormularioIva()` y el día que hizo falta no apareció — la detección es
> justo lo que puede fallar. Un botón que a veces no está es peor que uno que a
> veces abre un panel diciendo que no hay nada que leer. Misma lección que el
> `offsetParent` de los modales: no condicionar lo visible a una detección
> frágil. Si el portapapeles tampoco responde, el panel muestra el
texto ya seleccionado para un Ctrl+C.

Desde la consola sigue estando como `sriMapaCasilleros({ desde, hasta })`.

> ⚠️ **No envolver estas funciones en `window.<mismo nombre>`.** El bundle es
> una concatenación sin IIFE, así que toda función de nivel superior **ya es**
> `window.<nombre>`. Reasignarla con un envoltorio que la llama por su propio
> nombre se llama a sí mismo hasta reventar la pila. Pasó el 06-sep-2026 y lo
> cazó el banco, no la lectura. Un alias sólo vale si el nombre es distinto
> (`sriLeerXml`, `sriBajarXml`).

Con esa salida se cierran de una sola vez el 540/550, el 502/512 y el resto del
`fieldMap`. Es el único camino que no viola la §5b.

Banco de pruebas: `extenciones web/01_Nueva_Luz_3.0/tests/iva5.html`
(30 comprobaciones, todas en verde el 05-sep-2026). Se sirve con la
configuración `bancos-extension` de `.claude/launch.json`, que levanta la
carpeta de la extensión en `localhost:8791`; el banco queda en
`/tests/iva5.html`. Hace falta el servidor: los `file://` no ejecutan
scripts en el panel del navegador.

### 9b. Cómo decide qué va a cada uno

> **CORREGIDO el 06-sep-2026 por el usuario.** Lo que decía acá abajo estaba
> corto: hacía colgar el crédito tributario del proveedor solo, como si fuera
> una propiedad suya.

Sus palabras:

> «hay iva 5% que es de construcción y hay valores sin derecho tributario, o
> sea la herramienta tiene que saber de IVA porcentaje **y la actividad** para
> saber si es crédito tributario, además saber **la actividad del cliente**
> para que sea compatible»

El crédito tributario sale de **tres** cosas juntas, no de una:

| | Dato | De dónde sale |
| :--- | :--- | :--- |
| 1 | **La tarifa** de la compra | del cociente IVA/base, o del XML (§11) |
| 2 | **A qué se dedica el proveedor** | del catastro (§10a) |
| 3 | **A qué se dedica el cliente** | del catastro, por su propio RUC |

El tercero es el que faltaba, y es el que hace que la respuesta cambie: una
compra da crédito cuando **alimenta una actividad que a su vez está gravada**.
La misma factura da distinta respuesta para un constructor que para otro rubro.
Con `deducible` colgando sólo del RUC del proveedor, las dos daban lo mismo.

**El 5% es la tarifa del sector construcción** — dicho por el usuario, no leído
de la ley, y anotado como tal. Por eso una factura al 5% es justo la que hay
que mirar contra las actividades de los dos lados.

#### Lo que está construido (06-sep-2026)

- `Proveedores.registrarLote()` **cuenta a qué tarifa factura cada proveedor**,
  mirando cada comprobante. No hay que preguntárselo a nadie: está en la
  factura. Queda en `tarifas: { '15': n, '5': n, '0': n, '?': n }`.
- `Proveedores.porQueDecidir(rucProveedor, rucCliente)` junta los tres datos y
  devuelve los avisos que valen la pena. **No decide**: `credito` es `null`
  mientras nadie lo haya decidido, y `null` no es «no da crédito».
- El panel **🏷️** muestra arriba **a qué se dedica el cliente**, avisa cuando
  no se sabe, pone **los del 5% primero** y le cuelga a cada proveedor la chapa
  de las tarifas que se le vieron.

Banco: `tests/proveedores.html`, sección Z.

#### Lo que falta, y es criterio contable

El **mapa**: qué combinación de (tarifa · actividad del proveedor · actividad
del cliente) da crédito tributario y cuál no. Eso lo pone el contador; el bot
junta los datos y los muestra.

    factura recibida
        ├─ con derecho a crédito  → 500/510 (15%) · 540/550 (5%) · 507/517 (0%)
        └─ sin derecho a crédito  → 502/512

Y la misma regla de siempre: **si no se sabe, no se inventa.** Un proveedor sin
clasificar va donde va hoy, queda en la lista de pendientes, y no se lo manda
al 502 por las dudas — mandarlo ahí le quita al contribuyente un crédito que
quizá le corresponde.

#### El criterio del contador — las 4 razones que quitan el crédito (10-sep-2026)

> Dicho por el usuario el 10-sep-2026. Las razones #2, #3 y #4 ya están
> resueltas —la #4 es `CreditoCliente.soloCero`— y desde el 04-nov-2026 el bot
> **escribe** el 502/512 con lo que el contador marcó (§0b.1). El casillero se
> busca por su NÚMERO en la tabla, no por un `id` supuesto, así que no depende
> de resolver el choque 503/513/523 vs 502/512/522 de la §8a. La #1 (¿es
> compatible esta compra con la actividad?) sigue siendo criterio del contador:
> marca proveedor por proveedor, y lo no marcado no se mueve.

| # | Razón | Qué dato necesita el bot | Estado |
| :-: | :--- | :--- | :--- |
| 1 | **Gasto personal o del hogar**, no relacionado con la actividad del RUC (víveres de la casa, luz del domicilio, ropa diaria, cenas de ocio). | actividad del proveedor **vs** actividad del cliente | difícil, caso por caso — es la misma pregunta del Anexo de Gastos Personales |
| 2 | **Comprobante inválido o a nombre de un tercero** (recibos informales, notas de remisión, factura a nombre del cónyuge). | que la factura sea electrónica y al RUC del cliente | **ya resuelto de hecho**: el bot sólo baja «comprobantes electrónicos recibidos», que por definición van al RUC del cliente. Los físicos van al 508/518. |
| 3 | **Compra con tarifa 0%** — no hay IVA que acreditar. | la tarifa | **ya resuelto**: van al 507/517 |
| 4 | **El cliente vende EXCLUSIVAMENTE tarifa 0%** (declara semestral). Entonces **ninguna** de sus compras al 15%/5% da crédito: ese IVA es costo. Ej.: un centro médico (salud, 0%) que compra computadoras al 15%. | un flag por cliente: «¿vende sólo 0%?» | **✅ cableado el 04-nov-2026** — `CreditoCliente.soloCero`, interruptor por cliente en el panel 🏷️. Con `true`, todas sus compras gravadas van al 502 de una: no depende del CIIU ni de clasificar proveedor por proveedor. |

**El orden de trabajo que propone Claude (10-sep-2026):** primero la #4 —un
flag por cliente cubre muchísimo con una sola línea de criterio—, después la #1
con reglas por actividad (la Idea B de la cascada), y el casillero destino
recién cuando el 📐 lo confirme. La #2 y la #3 ya están.

---

## 10. Los datasets del SRI — https://www.sri.gob.ec/datasets

Consultada la página el 05-sep-2026. Hay más de lo que el proyecto está usando.

### Lo que sirve, en orden

**1 · Catastro RUC por provincia** — *ya se tiene el de El Oro*
ZIP con CSV, una descarga por provincia. Trae RUC, razón social y actividad
económica. Es la fuente de la base de proveedores de la §7. Viene con un
**Diccionario RUC** que documenta las columnas: leerlo antes de parsear.

**2 · Empresas fantasmas** — *pendiente, y NO está en el archivo que tenemos*

> ⚠️ **Corrección del 06-sep-2026.** Acá decía que el catastro provincial trae
> la clasificación de empresas fantasma. **No la trae.** Las 21 columnas del
> ZIP de El Oro están listadas abajo y ninguna es esa: la lista de fantasmas es
> un dataset aparte en sri.gob.ec. Queda pendiente bajarlo.

Cuando esté: si un cliente recibió una factura de una empresa marcada como
fantasma, esa compra no es deducible y el SRI la va a objetar. Un aviso **antes
de declarar** protege la firma del contador. Encaja con el resto de frenos del
proyecto: no impedir, avisar y dejar decidir.

Mientras tanto, el **estado del contribuyente** sí está y ya se usa: un
proveedor SUSPENDIDO o PASIVO que sigue emitiendo es la misma señal, más
débil pero real. Ver §10a.

**3 · Agentes de retención**
También en el catastro. Dice si un proveedor debía retener, lo que se cruza
con las retenciones que efectivamente aparecen.

**4 · Contribuyentes activos**
Un proveedor dado de baja que sigue emitiendo es una señal de alerta.

**5 · Ventas-compras (F104) por tarifa, provincia y actividad**
Datos agregados, no por RUC. No sirve para clasificar, pero sí para comparar:
un cliente cuyas compras se desvían mucho del promedio de su actividad y
provincia es un caso a revisar antes de presentar.

### 10a. El catastro, adentro de la extensión — hecho el 06-sep-2026

Las **21 columnas** del ZIP de El Oro:

```
NUMERO_RUC · RAZON_SOCIAL · CODIGO_JURISDICCION · ESTADO_CONTRIBUYENTE
CLASE_CONTRIBUYENTE · FECHA_INICIO_ACTIVIDADES · FECHA_ACTUALIZACION
FECHA_SUSPENSION_DEFINITIVA · FECHA_REINICIO_ACTIVIDADES · OBLIGADO
TIPO_CONTRIBUYENTE · NUMERO_ESTABLECIMIENTO · NOMBRE_FANTASIA_COMERCIAL
ESTADO_ESTABLECIMIENTO · DESCRIPCION_PROVINCIA_EST · DESCRIPCION_CANTON_EST
DESCRIPCION_PARROQUIA_EST · CODIGO_CIIU · ACTIVIDAD_ECONOMICA
AGENTE_RETENCION · ESPECIAL
```

`tools/construir_catastro.py` lo reduce a dos archivos en `vendor/`:

| Archivo | Qué es | Peso |
| :--- | :--- | ---: |
| `catastro_eloro.txt` | 283.879 RUC, **ancho fijo y ordenado**: RUC(13) + CIIU(7) + estado(1) + agente(1) | 6,2 MB |
| `ciiu.json` | los 1.302 códigos CIIU presentes → su descripción | 0,23 MB |

**No se guarda la razón social**: ya la da el portal en cada factura, y
duplicaría el archivo sin agregar nada. Una fila por RUC, la de la matriz
(establecimiento `001`).

`Catastro` en `02_servicios_y_memoria.js` lo trae **bajo demanda**, igual que
jsPDF — 166 ms medidos. Y **no arma un Map de 283.000 entradas**: el archivo
viene ordenado y de ancho fijo, así que busca por bisección sobre el texto,
~18 comparaciones por consulta y sin inflar el heap del content script.

`Proveedores.sugerirDesdeCatastro()` completa la **actividad** de cada
proveedor pendiente, con `origen: 'catastro'`.

> **Sólo la actividad.** El catastro dice a qué se dedica un RUC; **no** dice si
> esa compra es deducible — eso depende del gasto y lo decide el contador.
> Poner `deducible` desde acá sería inventar un dato. Y por la regla de la §7,
> nada de esto pisa lo que el contador ya haya decidido.

El **estado** sí se usa como aviso: un proveedor SUSPENDIDO o PASIVO que sigue
emitiendo aparece con bandera roja en el panel 🏷️. No impide nada; avisa.

Estados en El Oro: ACTIVO 161.808 · SUSPENDIDO 148.867 · PASIVO 31.343.

Banco: `tests/catastro.html` (31 comprobaciones, verdes el 06-sep-2026). Usa
RUC reales de los **bordes** de la lista, que es donde una bisección mal
escrita se equivoca.

### Cómo se usa un archivo de un GB

No entero. Para clasificar solo hacen falta **dos columnas**: RUC y actividad.

    catastro provincial      ~1 GB   (todas las columnas)
        ↓ reducir una vez, leyendo en streaming
    RUC + código de actividad  ~7 MB
        ↓ gzip
                              ~1-2 MB

Ese tamaño entra como recurso de la extensión cargado **bajo demanda**, el
mismo patrón que ya usa `jsPDF` (355 KB en `vendor/`, fuera del bundle, traído
por `ensureJsPdfLoaded()` solo cuando hace falta). Nunca dentro de
`build/content.js`, que se inyecta en cada página del SRI.

### Lo que el archivo no cubre

Los contribuyentes **nuevos**, y los de **otras provincias**. Para esos queda
el interruptor de la §7: preguntar, o seguir y dejarlos pendientes.

El endpoint `movil-servicios/api/v1.0/contribuyente/{RUC}` podría cubrirlos,
pero está detrás de un WAF: probado el 05-sep-2026 desde curl con cabeceras
completas de Chrome y por `corsproxy.io`, las dos veces rechazado. Falta
probarlo desde un content script en el portal, con la sesión del usuario —
que es el único contexto donde tiene chance de pasar.

> ⚠️ **`corsproxy.io` dejó de ser gratuito.** `fetchSRIPublicData()` en
> `services/sri.ts` lo sigue usando y hoy devuelve HTTP 403
> (`keyless_legacy_url`). Todo lo que dependa de esa función —autocompletar al
> crear un cliente, validar un RUC— está fallando en producción.

### Sobre extensiones de terceros

Se evaluó una extensión de terceros que ofrece consultas gratis. Consulta
contra el servidor de su autor, o sea que ese tercero vería los RUC de los
proveedores de todos los clientes del estudio — con quién opera cada
contribuyente. Teniendo el catastro en disco propio, no hay motivo para mandar
eso afuera. Descartada.

---

## 9c. La barra flotante: qué se ve y qué no

### 💤 Dormida por defecto en el portal — 10-sep-2026

> Elegido por el usuario: *«uso el portal para otras cosas y es muy invasiva»*.

En `srienlinea.sri.gob.ec` la extensión **no monta nada** —ni barra, ni panel,
ni escáner de obligaciones— a menos que esté **despierta**. `extensionDespierta()`
(`02_servicios_y_memoria.js`) devuelve `true` sólo si:

- `sri_master_switch_on === true` — lo pone **tu web** (`bridge_content.js`:
  «declarar este cliente» / «correr el lote») o el **popup** (▶ de un cliente);
- hay un **lote vivo** (`sc_loop` en CORRIENDO/PAUSANDO/PAUSADO) — para no
  cortar algo a mitad;
- hay un **autofill manual** pendiente.

Ante un error de lectura del storage devuelve `true`: nunca dejar a alguien sin
barra en una corrida real. Tres puertas gateadas: `new SriAssistantPanel()`
(§6 panel), `SriLoopHUD.montar()` (barra), `initDeclarationSuccessWatcher()`
(vigía del post-envío) y el bloque de auto-flujo de `03` (`!== true`, antes
`=== false`). Banco: `tests/parada.html` sección G.

Si declarás **a mano** sin despertarla, el comprobante no se captura solo —
para eso está el 🧾 después. Es el precio de que no moleste.

### 🪟 La barra flotante se duplicaba al recargar la extensión — 10-sep-2026

> El usuario: *«a veces son 2 [barras]… lo peor es que a veces corría solo,
> no se paraba»*.

Hay **tres superficies flotantes distintas** en el portal, cada una con su
propio elemento raíz: `#sri-loop-hud` (`SriLoopHUD`, la barrita chica siempre
visible), `#sri-assistant-panel-root` (`SriAssistantPanel`, el panel grande y
el cajón 🧰), y `#sri-anticipacion-sidebar` (el panel de anticipación en el
login). Las dos últimas ya se cuidaban de no duplicarse mirando el DOM
(`if (document.getElementById(...)) return;`) — a `SriLoopHUD.montar()` le
faltaba esa guarda: sólo miraba `this._el` (memoria de ESA instancia).

**Por qué eso alcanza para duplicarla**: recargar la extensión con una
pestaña del SRI ya abierta no mata el content script viejo — Chrome inyecta
el nuevo AL LADO del que ya estaba corriendo. Dos `SriLoopHUD` separados, cada
uno con su propio `_el` en `null`, montaban dos `#sri-loop-hud` superpuestos.
Corregido: ahora `montar()` primero busca el elemento por `id` en el DOM: si
ya existe (lo puso el script viejo), lo adopta en vez de crear otro. Banco:
`tests/parada.html`, sección H.

> **Sobre «a veces corría solo, no se paraba»**: con dos content scripts
> vivos a la vez, cada uno escuchando sus propios eventos y leyendo el mismo
> `sc_loop`, es exactamente el terreno donde un ▶ o un 🛑 en la barra de
> *uno* no se refleja en el estado que *el otro* cree tener. No hay evidencia
> todavía de que sea la causa completa —falta confirmarlo en una corrida con
> el fix puesto—, pero encaja con el síntoma y con la fecha (antes del
> 10-sep-2026 no existía ni el modo dormido ni esta guarda). **A vigilar**: si
> vuelve a pasar después de este commit, no es esto.

---

### 🌐 La lista sale sólo de tu web — 10-sep-2026

> Elegido por el usuario: *«mis clientes mensuales son los que están en la web
> en menú Declaraciones… de la nada aparecieron clientes que no había visto
> en mucho tiempo, hasta de prueba»*.

`fetchClientsDirectly()` **ya no consulta Supabase por su cuenta**. Antes lo
hacía, y `isClientMensual()` decía «sí, incluir» a cualquier cliente **sin la
frecuencia marcada** — así se colaban los viejos y los de prueba. Peor: esa
misma regla estaba **duplicada en tres lugares** (acá, en
`bridge_content.js`, y una tercera copia inline en `renderAnticipationWidget`)
con defaults que no coincidían entre sí.

Ahora: una sola `isClientMensual()`, sin frecuencia marcada → **no entra**
(antes sí). Y `fetchClientsDirectly()` sólo lee `sc_clients_cache` — la
llena `bridge_content.js` sincronizando lo que ves en el menú Declaraciones
de tu web (cada 2,5 s con esa pestaña abierta), o lo que importás a mano por
CSV. Si la caché está vacía, el mensaje ahora dice lo que hay que hacer:
abrir la web para sincronizar, no salir a buscar clientes por otro lado.
Banco: `tests/lote.html`, sección A-B.

### 🧾 El lote recupera el comprobante antes de re-declarar — 10-sep-2026

> Pedido del usuario: *«el orden sea por pdf, si ya tiene el pdf original,
> perfecto»*.

La cola YA marcaba `soloRecuperar: true` a quien declaró pero le falta el
PDF, para que se recupere en vez de declararse de nuevo (§0b.4). Revisando el
código para cumplir el pedido salieron **tres bugs reales, nunca vistos en
producción porque el síntoma es silencioso**:

1. **`arrancarLote()` preparaba las credenciales del cliente equivocado.**
   Armaba la cola completa (`colaFinal`, con los `soloRecuperar` primero) pero
   preparaba `cola[0]` — el primero **a declarar**, no el primero de verdad.
2. **`handleBatchNextClient()` ignoraba `soloRecuperar` en todo cliente que
   no fuera el #1.** Sólo `SriLoop.prepararCliente()` miraba ese flag, y a
   ése lo llama `arrancarLote()` una única vez, para el primer cliente. Del
   #2 en adelante, alguien marcado «sólo recuperar» pasaba igual por
   `turbo_step1_facturas`: extraía todo, navegaba el wizard entero, y recién
   en el paso 4 el freno de la sustitutiva lo paraba. No declaraba mal —pero
   quemaba varios minutos por cliente sin que nadie se enterara.
3. **Peor: `isClientDoneOrError()` los saltaba en silencio.** Trataba
   *cualquier* registro local como «ya está», tuviera o no `pdfSubido`. Un
   cliente `soloRecuperar` **siempre** tiene un registro local sin PDF —es
   justo por qué está marcado así— así que el `while` de salto lo sacaba de
   la cola antes de que la corrección del punto 2 llegara a mirarlo. Ni se
   recuperaba ni se declaraba: desaparecía.

Los tres corregidos y probados juntos en `tests/lote.html`, sección C-D (con
espía sobre `cerrarSesionSRI` para no navegar de verdad).

**Lo que NO se hizo, y por qué:** el pedido completo era barrer los PDF
faltantes de **todos los años** para cada cliente del lote (`bajarTodosLosComprobantes`
completo) antes de declarar, no sólo recuperar al que la cola ya sabía que le
faltaba. Eso exige encadenar `pendingAction` a través de dos sub-apps del SRI
distintas (Consulta de declaraciones → Comprobantes Recibidos) **dentro de
`handleBatchNextClient()`**, la función que ya gobierna el avance de todo el
lote (bendita, cola dinámica, rescate de credenciales, índice). Sin una
sesión real contra el portal para ver la transición entre pantallas, es
exactamente el tipo de cambio que el §4 pide "probar rigurosamente" — un
error ahí no rompe una declaración, rompe el lote entero. Queda anotado en la
§0c para hacerlo con el usuario mirando la primera corrida.

---

Llegó a **diecisiete controles**. Diecisiete íconos sueltos encima del portal
no se leen: se tropiezan, y el que hay que apretar cuando algo va mal queda
perdido entre los demás.

**A la vista quedan los del lote** — arrancar/pausar (▶), paso a paso (🏃), el
estado, declarar al que está logueado (🎯), omitidos (⚠️), saltar (⏭️), cerrar
(🏁), el cajón (🧰) y **🛑 Detener**, que es el único rotulado con palabras.

**El resto vive en el cajón 🧰**, en su propia línea y **con el rótulo escrito
debajo** de cada ícono: Comprobantes · Registro · La cola · Bitácora ·
Proveedores · Notas de venta · Casilleros · Ir a… · **Chequeo** · Probar
subida · **Migrar a la nube** (📦) · Panel.

### Los bancos de prueba, en una sola página

`tests/index.html` corre **los veintidós** en iframes y da un veredicto solo:
**788 comprobaciones, verdes el 12-sep-2026**, en unos cinco minutos.

Se sirven con la configuración `bancos-extension` de `.claude/launch.json`, que
levanta la carpeta de la extensión en `localhost:8791`; el índice queda en
`/tests/index.html`. **Hace falta el servidor**: los `file://` no ejecutan
scripts.

De a uno, no en paralelo: veintidós bancos a la vez se pisan el almacenamiento
simulado y el resultado dejaría de significar nada. Lee el `<pre id="out">` de
cada uno, así que un banco nuevo no necesita saber que esta página existe —
alcanza con agregarlo a la lista `BANCOS`.

| Banco | Qué cuida | ✓ |
| :--- | :--- | --: |
| `iva5` | el 5%, el XML (incl. ambiguas resueltas de verdad), el 203, los desplegables, la holgura de centavos | 194 |
| `proveedores` | que una sugerencia no pise al contador | 58 |
| `chequeo` | que avise de lo que va a morder, y que lea lo que Supabase contesta | 56 |
| `notasventa` | que un silencio no se convierta en un cero | 35 |
| `catastro` | la bisección, sobre todo en los bordes | 31 |
| `claves` | que la pantalla nunca muestre el valor guardado | 28 |
| `subidas` | que «Failed to fetch» diga algo accionable | 27 |
| `radiografia203` | que el 📐 salga solo, y que el 203 (8%) ya NO frene al 5% | 26 |
| `bendita` | que el lote corra sólo a los benditos cuando la lista existe | 26 |
| `parada` | DETENER corta el trabajo · PAUSA no descarta · dormida por defecto · **la barra no se duplica** | 39 |
| `migrar` | **que el PDF sólo se borre de la base tras releerlo desde R2** | 36 |
| `lote` | **la lista sale sólo de tu web; barre TODOS los años, pero UNA sola vez** | 39 |
| `portal` | **que un 500 del SRI no se confunda con una clave mala** | 24 |
| `reglas` | que las reglas de negocio tengan id único y severidad válida | 24 |
| `periodo` | que agosto de 2026 no se archive como agosto de 2023 | 22 |
| `recuperar` | que el comprobante de lo ya declarado llegue a la mano | 22 |
| `esperas` | que se siga apenas el portal contesta | 20 |
| `clavevencida` | que se detecte antes de navegar, sin cambiar la clave | 19 |
| `bucles` | que una acción que da vueltas se corte, y un lote sano no | 15 |
| `resumen` | que «Pendiente por cubrir» le gane al total en cero | 15 |
| `rutas` | que con una cédula ajena no se baje la declaración de nadie | 14 |
| `login` | que el bot no se lea a sí mismo y crea que lo rechazaron | 11 |
| `recibidos_nodata` | que «sin datos» sea el mensaje oficial del SRI, no una suposición | 7 |

> **Un banco nuevo por cada cosa que se rompió de verdad.** Ninguno de estos
> veintidós se escribió por completitud: cada uno cuida un fallo que ya llegó a
> pantalla y costó un lote. Si arreglás algo que salió de un log real, dejale
> su comprobación antes de cerrar.

### 🩺 El chequeo

`Chequeo.correr()` en `02_servicios_y_memoria.js`. Contesta «¿está todo listo
para correr el lote?» **antes** de arrancar, en vez de descubrirlo en el cliente
número doce.

Mira, todo de fuentes que ya existían: la versión · el portal · la cola · **la
marca `iva_sin_ubicar`** · los omitidos · si hay claves guardadas (sin
mostrarlas) · el catastro · los proveedores sin clasificar · el interruptor de
notas de venta · la subida, contra la red · y **la llave anon de Supabase,
también contra la red**.

> Esa última se agregó el 06-sep-2026 por un caso real: la llave estaba puesta
> y **revocada del lado de Supabase** —no vencida, vence en 2036—, así que toda
> la corrida perdió las métricas del panel. El bot declaró bien y guardó los
> comprobantes, que es justo lo que hace que el fallo pase desapercibido: nadie
> se enteró hasta leer el log, catorce contribuyentes después. Que una llave
> esté puesta no quiere decir que sirva; hay que preguntarle a Supabase.
>
> Un **401/403 es `problema`**; un 5xx o no llegar es `aviso`, porque puede ser
> pasajero y la declaración igual se hace. Y el informe **nunca** trae el valor
> de la llave: sólo si funciona y de dónde salió.
>
> **Y prueba LAS DOS.** El 07-sep-2026 la llave del código estaba sana —HTTP
> 200 comprobado— y la que el usuario había pegado en Ajustes daba 401. Como
> lo guardado pisa a lo del código, una llave de repuesto rota **tapó a la
> buena en silencio** y la corrida entera perdió las métricas.
>
> El consejo obvio —«buscá una llave nueva en Supabase»— era el que hacía
> perder media hora. La solución eran treinta segundos: **borrar la de
> Ajustes**. Por eso el chequeo prueba también la del código y, si esa
> funciona, lo dice y manda a borrar la otra.
>
> Vale como regla general: **una credencial de repuesto que no anda es peor
> que no tener repuesto.**

Tres estados y ninguno más — `ok`, `aviso`, `problema` — y **cada uno dice qué
hacer**: un diagnóstico que no dice qué hacer no sirve de nada. En el panel, lo
que muerde va arriba: nadie lee veinte líneas buscando la roja.

El que más veces va a salvar una tarde es `iva_sin_ubicar`: si quedó pegada de
una corrida anterior, el cierre mágico **no envía nada** y no es obvio por qué.

Banco: `tests/chequeo.html` (26 comprobaciones, verdes el 06-sep-2026).

Los botones **no se recrean: se mueven** con `appendChild` después de armar el
`innerHTML`. Así los handlers, que se enganchan buscando por id, siguen
funcionando sin tocarlos — y no hay dos copias del mismo botón dando vueltas.

`pintar()` esconde la **celda** entera cuando una herramienta no corresponde
(🧾 sin nadie logueado), no sólo el botón: si no, quedaba el rótulo huérfano
flotando debajo de nada.

---

## 10a. Dónde viven las claves

**Nunca en `shared_config.js`.** Ese archivo viaja dentro de la extensión y
está en el repositorio: una clave ahí es una clave publicada, y el historial de
git no se deshace. La de R2 se coló así y hay que rotarla igual.

Van en `chrome.storage.local`, que no se versiona ni se distribuye. Se cargan
desde la **página de Ajustes** (`options.html`, declarada como `options_ui` en
el manifest): clic derecho en el ícono → *Opciones*, desde `chrome://extensions`
→ *Detalles*, o con el botón **⚙️ Ajustes y claves** del popup.

No están en el popup a propósito: el popup es chico y se cierra solo al perder
el foco. Pegar una clave ahí es incómodo y fácil de perder.

La página tiene además un botón **🔌 Probar ahora** que corre el diagnóstico de
subida y muestra por qué falla cada camino, sin subir ningún comprobante real.

Llaves:

| Llave | Qué guarda | Quién la lee |
| :--- | :--- | :--- |
| `sc_r2_credenciales` | `R2_SECRET_ACCESS_KEY` | `credencialesR2()` en `background.js`, por encima de `shared_config.js` |
| `sc_ia_credenciales` | `apiKey` | la clasificación de proveedores (§7), cuando exista |

Reglas de la ventana, probadas en `tests/claves.html`:

- Los campos son `type="password"` y `autocomplete="off"`.
- **Nunca se muestra el valor guardado**: solo si hay uno, cuántos caracteres
  tiene y sus últimos seis. Alcanza para saber cuál está puesta y no alcanza
  para nada más.
- Un campo vacío significa «no la toques», no «borrala». Para borrar hay un
  botón que lo dice.
- Al guardar, el campo se vacía: la clave no queda en el DOM.

> Una clave pegada en un chat, un correo o un ticket ya está comprometida:
> hay que anularla y generar otra, aunque nunca se haya escrito en un archivo.

### La marca de la clave del SRI — corregido el 07-sep-2026

`SriCredentialVault.getSignature()` sirve para una sola cosa: saber si la clave
guardada cambió desde el último rechazo. La armaba como
`largo_primeras2_últimas2` **y la imprimía en la consola**:

    🔑 [VAULT] Nueva clave detectada para … (firma anterior: NN_xx_yy, …)

Eso es el largo exacto, el principio y el final de una contraseña del SRI, en
el log que uno copia y pega en un chat cuando algo falla. Ahora la marca es un
resumen que no se puede desandar (FNV-1a de 32 bits) y **no se imprime nunca**:
el log dice que la clave cambió, y nada más.

Las marcas viejas no coinciden con las nuevas, así que la primera vez cada
contribuyente cuenta como «clave cambiada» y se le concede un intento. Es
exactamente lo que corresponde con una clave que no se sabe si sirve.

### Rotar la de R2 — el camino, que no es el obvio

Los tokens de R2 **no** se crean desde *Mi Perfil → API Tokens*. Esa pantalla
genera un **Bearer token** de la API de Cloudflare, y la subida usa **firma
S3**, que necesita otra cosa: un par *Access Key ID + Secret Access Key*.

El único lugar que devuelve credenciales S3 es
**R2 Object Storage → Manage R2 API Tokens → Create API Token**, con permiso
*Object Read & Write* y alcance limitado al bucket.

**Al rotar cambian los DOS.** Guardar sólo el secreto deja el Access Key ID
viejo en `shared_config.js` y la firma falla igual — por eso Ajustes tiene los
dos campos y el 🩺 avisa cuando quedó a medias.

Y la rotación **no termina al crear el token nuevo**: termina al **borrar el
viejo**. Mientras siga vivo, la clave del historial de git sigue sirviendo.

> **Pendiente**: cuando la subida funcione con la clave del almacén, sacar el
> valor de `R2_SECRET_ACCESS_KEY` de `shared_config.js`. Hoy sigue ahí porque
> es el único respaldo mientras la rotación no esté hecha.

---

## 10b. Esperar al portal, no contar hasta tres

Un `sleep(2500)` es una apuesta a dos puntas: **sobra** cuando el SRI responde
en 300 ms —y eso, multiplicado por 500 contribuyentes, son horas— y **falta** el
día que el portal está cargado, y entonces el paso falla por impaciencia y el
cliente queda sin declarar.

`esperarAjaxSri(condicion, label, tope)` en `02_servicios_y_memoria.js` hace las
dos cosas bien: sigue apenas la respuesta llega, y aguanta más que antes si
tarda. Tres tramos:

1. Se le da un momento (400 ms) al velo de PrimeFaces para aparecer. Que **no**
   aparezca es normal — se sondea a mano, no con `waitFor()`, que dejaría un
   aviso de timeout falso en cada llamada.
2. Se espera a que el velo se vaya.
3. Se espera a que esté en el DOM lo que se estaba esperando. Sin esto, «el velo
   se fue» no quiere decir que lo nuevo ya se haya pintado.

Hereda la pausa de `waitFor()`: si el contador aprieta ⏸, esperar se queda
quieto. Probado.

### Cuánto cuesta de verdad la espera fija

Medido el 06-sep-2026, y no es lo que parecía a simple vista:

| | sleeps | tiempo |
| :--- | ---: | ---: |
| Totales en `src/` | 135 | 128,2 s |
| **Tras `location.href`** | 5 | 19,5 s — **no cuestan**: la página se va y el script muere |
| **Cuestan de verdad** | 130 | **108,8 s** |

Ya convertidos: las cinco de Consulta de declaraciones (el bucle que más
vueltas da: una por período, por cliente) y las tres de paginación de tablas.

Las tres de paginación eran tiempo muerto puro: `irSiguientePagina()` **ya
espera** de forma reactiva a que la página cambie —número del paginador o
contenido de la primera celda—, hasta 8 s. El `sleep` de después no agregaba
ninguna garantía.

> **Las del Cierre Mágico (`06_panel_interfaz.js` 1398, 1421, 1433, 1502) NO se
> tocaron.** Son la secuencia de envío y la §4 pide probarlas rigurosamente.
> Cambiarlas sin el portal delante es exactamente donde no hay que ahorrar.

---

## 11. El XML del comprobante — la tarifa dicha, no deducida

> **Estado**: parser y descarga construidos y probados (05-sep-2026).

### Por qué

El cociente IVA/base deduce la tarifa cuando la factura es de una sola tarifa.
Cuando trae líneas mezcladas no puede: $100 con un tercio al 15% da 4,95% y se
lee como 5% (§9a). El XML no deduce nada — trae la base y el IVA **separados
por tarifa**, tal como los declaró quien emitió.

### Lo que ya está

`parsearXmlComprobante(xmlTexto)` en `04_extraccion_datos.js`. Acepta el
comprobante suelto (`<factura>`, `<notaCredito>`) y también la respuesta de
autorización, que lo trae envuelto en un CDATA. Devuelve:

```js
{ claveAcceso, rucEmisor, razonSocial, codDoc, esNotaCredito, fechaEmision,
  porTarifa: { '15': {base, iva}, '0': {base, iva}, '5': {…} },
  totalSinImpuestos, importeTotal, tarifasDesconocidas: [] }
```

`repartirXmlEnResumen(resumen, xml)` lo vuelca en los baldes 0 / 5 / plena y
devuelve `false` si el XML traía un `codigoPorcentaje` que no se reconoce —
que **no se reparte a ojo**, se anota.

Desde la consola: `sriLeerXml(texto)`.

**Códigos de `<codigoPorcentaje>`** (esquema de comprobantes electrónicos):

| Código | Tarifa | | Código | Tarifa |
| :---: | :--- | :--- | :---: | :--- |
| `0` | 0% | | `5` | **5%** |
| `2` | 12% | | `6` | no objeto de IVA |
| `3` | 14% | | `7` | exento |
| `4` | 15% | | `10` | 15% |

El `6` y el `7` **no son «tarifa cero»**: son transferencias que no gravan. Van
al 507/517 igual que el 0% porque el formulario no los separa, pero se cuentan
aparte por si hace falta. `<codigo>` `2` es IVA; `3` es ICE y no debe tocar
las bases de IVA (probado).

`<codDoc>`: `01` factura · `04` nota de crédito · `05` nota de débito ·
`03` liquidación de compra · `07` comprobante de retención.

### De dónde se baja — resuelto, y estaba a mano

El endpoint ya estaba en una traza que teníamos desde el 04-sep-2026 («flujo de
reportes de documentos electrónicos recibidos»). **No hizo falta traza nueva.**

Cada fila de `tablaCompRecibidos` trae dos enlaces, `lnkXml` y `lnkPdf`, y no
son AJAX: `mojarra.jsfcljs` manda el formulario entero con el id del enlace
como parámetro — el mismo mecanismo de `lnkTxtlistado`, que ya reproducíamos.
Ver la Biblia, «El XML de cada comprobante — `lnkXml`».

```js
descargarXmlComprobante(N)                 // una fila
traerXmlDeComprobantes([2, 7, 11])         // varias, de a una y con pausa
sriBajarXml(3)  ·  sriBajarXml([2, 7])     // desde la consola
```

Se reproduce el POST en vez de pulsar el enlace, así el archivo no baja al
disco del usuario. Si la sesión caducó el portal devuelve HTML en vez del
comprobante, y eso se detecta antes de parsear.

**No hay un enlace de «bajar todos»**: es una petición por comprobante. Por eso
`traerXmlDeComprobantes()` pausa 700 ms entre una y otra y corta a las 40. Una
ráfaga de 27 XML × 27 contribuyentes es la clase de cosa que termina en un
bloqueo del WAF.

> El servicio público de autorización (`AutorizacionComprobantesOffline`, SOAP
> sobre `cel.sri.gob.ec`) queda descartado: es otro origen, necesitaría
> `host_permissions` y salir por el service worker, y no aporta nada que el
> enlace de la propia página no dé con la sesión ya abierta.

### Cuándo conviene bajarlo — y cuándo no

No hace falta un XML por factura. El cociente resuelve la gran mayoría solo.
El XML se pide para las pocas que lo necesitan:

- las que quedaron **sin tarifa reconocible** (`resumen.ambiguas`),
- las que el cociente leyó como **5%**, para confirmar que no son mezcladas,
- y las candidatas a **activo fijo**, donde además se quiere ver *qué* se compró.

Con eso son unas pocas peticiones por cliente, no 27.

---

## 12. Sobre el informe técnico del 05-sep-2026

Llegó un documento externo («Especificación Técnica de Automatización:
Formulario 104 de IVA»). **Tiene partes correctas y partes equivocadas, y se
contradice a sí mismo.** Queda anotado para que nadie lo tome como fuente.

### Lo que sí sirve

- La estructura del XML: `totalConImpuestos/totalImpuesto` con `codigo`,
  `codigoPorcentaje`, `baseImponible` y `valor`. Coincide con lo que ya lee el
  modal de notas de crédito.
- `codDoc` `01` factura / `04` nota de crédito.
- La idea de tomar `<baseImponible>` y `<valor>` en vez de recalcular el
  impuesto, para no arrastrar redondeos.

### Lo que NO hay que copiar

| Dice el informe | Qué pasa |
| :--- | :--- |
| `411` = «Ventas Locales Tarifa 0%» (en el código Python) | **Se contradice con su propia tabla**, que pone 411 = ventas netas 15%. Lo confirmado en el DOM es `411 → concepto460`, ventas tarifa ≠ 0% neto. |
| `503 / 513 / 523` para compras sin derecho a crédito | Se contradice con su propia tabla, que dice `502 / 512 / 522`. |
| `553` factor de proporcionalidad · `554` crédito aplicable | Lo confirmado en el DOM es **`564`** (`concepto2130`, crédito según factor) y **`565`** (`concepto1276`, IVA no considerado como crédito). |
| `607` = arrastre de retenciones | Lo confirmado es **`606`** (`concepto2170`). El `605` sí coincide. |
| `429` = IVA de ventas 15% | Lo confirmado son `421` (`concepto470`), `422` activo fijo y `425` otros. |
| factor = `(411+412+415+416+417+418)/419` | Mete el `415`, que su propia tabla define como ventas 0% **sin** derecho a crédito. Por definición no va en el numerador. |
| «multa de USD 31.25» | Cifra suelta, sin respaldo. |

**Regla**: ese documento describe una versión del formulario que no es la que
tenemos delante. Ningún casillero de ahí entra al `fieldMap` sin pasar antes
por `sriMapaCasilleros()` y por la Biblia.

---

## 13. ESTÁNDAR MAESTRO DE COMUNICACIÓN BAKU: Cero Relleno, Máxima Acción y Teclados Interactivos 1-Clic

> **Anotado el 30-sep-2026**, a pedido explícito del usuario: *«en menu bot podrias crear un tipo auditoria para ver como responde el bot y con una ia mejorar para ser mas directos eficientes, claros y dinamicos y agradable e interactivo y lo mejor y profecional guarda esta regla para tener claro y crea ese auditoria y si se puede personalizar o agregar funciones o botones me encataria»*.

Cualquier IA, módulo o desarrollo que interactúe con o configure a **Baku** (el Bot de Telegram de Soluciones Contables Pro) **DEBE** respetar estrictamente estos 5 mandamientos de comunicación de élite:

### 1. Cero Relleno ni Saludos Vacíos (Directo al Grano)
- **Prohibido** empezar con fórmulas de cortesía prolongadas o protocolares como *"Hola Santiago, espero que estés teniendo un excelente día..."* o *"Con mucho gusto te informo que..."*.
- El bot debe comenzar inmediatamente con el **dato clave**, el **resultado de la acción** o la **cifra solicitada**.
- La brevedad ejecutiva es la máxima muestra de respeto hacia el tiempo del Ing. Santiago Córdova.

### 2. Formato Visual Impecable de Alta Densidad (Telegram Friendly)
- Toda respuesta técnica debe aprovechar el formato enriquecido de Telegram (negritas, cursivas, listas con viñetas claras).
- **RUCs, claves y números de comprobante** deben ir **siempre** en monoespaciado (`código` o `<code>`) para que Santiago pueda copiarlos con un solo tap en su móvil.
- Empleo de emojis tácticos y funcionales (no decorativos):
  - 🔑 para credenciales y accesos SRI
  - 💰 para cobro de honorarios y recaudación
  - 📊 para balances y estados financieros
  - ⚠️ para alertas, inconsistencias y vencimientos
  - ✅ para operaciones ejecutadas exitosamente

### 3. Teclados Interactivos Inline (1-Toque) en Toda Respuesta
- Salvo confirmaciones atómicas, **toda respuesta del bot debe rematar con opciones de teclado interactivo (Inline Keyboard)** que anticipen los siguientes 2 o 3 pasos lógicos.
- Si se informa una deuda o trámite pendiente, adjuntar botones como:
  `[📱 WhatsApp Cobro]` `[💰 Registrar Pago]` `[📁 Ver Expediente]`
- Si se detecta un problema de credencial o clave SRI:
  `[🔑 Resolver Clave]` `[📋 Copiar RUC]` `[🧰 Gestión Web]`
- Si se consulta un balance financiero:
  `[📥 Detalle Deudores]` `[📅 Próximos Vencimientos]` `[⚡ Actualizar]`

### 4. Distinción Inmutable: Honorarios vs. Obligación SRI
- `status`: Estado de la obligación tributaria ante el SRI (`Pendiente` o `Enviada`).
- `is_paid`: Pago de honorarios del cliente al Ing. Santiago Córdova.
- Jamás mezclar o dar por sentado que una declaración enviada implica honorarios cobrados o viceversa.

### 5. Auditoría Continua y Personalización de Botones
- La plataforma web en `screens/TelegramBotScreen.tsx` (Pestaña *🔬 Auditoría & Simulador IA*) constituye el banco oficial de pruebas de respuesta de Baku.
- Permite simular consultas en tiempo real con datos vivos de Supabase, auditar la brevedad y claridad con Gemini AI, y configurar botones y atajos rápidos personalizados para expandir las capacidades del bot.



