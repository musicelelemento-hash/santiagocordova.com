# ESTADO DEL PROYECTO — COLABORACIÓN ANTIGRAVITY & CLAUDE CODE
> **Fecha de actualización:** 06-nov-2026  
> **Entorno de trabajo:** Multi-agente (Antigravity IDE + Claude Code en paralelo)  
> **Rama activa en repositorio raíz:** `extension/nueva-luz-control-bucle`  
> **Sub-repositorio web (`santiagocordova-main`):** `main`

---

> 🧭 **Los dos documentos, y para qué sirve cada uno** (anotado por Claude,
> 07-sep-2026). No compiten:
>
> | Archivo | Qué es | Cuándo se escribe |
> | :--- | :--- | :--- |
> | **`.agents/AGENTS.md`** | la **memoria permanente**: reglas, la Matriz de selectores del SRI, las lecciones y por qué se tomaron | cuando algo se aprende para siempre |
> | **`STATE.md`** (éste) | el **parte del día**: qué se resolvió hoy, quién está en qué, el mapa de archivos | cada jornada |
>
> Los `CLAUDE.md` cargan el primero solo (`@.agents/AGENTS.md`); **éste hay que
> abrirlo a mano**. Y si los dos se contradicen, gana el que traiga
> **evidencia** — un log, una respuesta HTTP, una captura — no el más reciente.

---

## 🔧 8-DIC-2026 (noche) · "Solo llenar (no enviar)" nunca extraía, y además se auto-enviaba igual que "completa"

**Lo que pidió el usuario**: *"corrige eso de solo llenar por que no extrae y se supone que llenar bien es tener tambien los datos extaidos"*. Confirmado leyendo el código: el botón **👁 Solo llenar (no enviar)** (tarjeta del aviso de IVA detectado) llamaba directo a `runUnifiedWorkflow('NAVIGATE_AND_FILL', ...)`, que salta derecho al Formulario IVA **sin pasar por la extracción** (`turbo_step1_facturas` y siguientes). Llenaba Compras con lo que hubiera en `GhostMemory` de una sesión anterior — a veces nada.

**Y había un segundo bug, peor, debajo de ése**: `NAVIGATE_AND_FILL` fijaba `autoDeclaration: true` **sin condición alguna**, así que aunque se hubiera extraído algo, al llegar al formulario `suggestWorkflowStartOnForm()` leía esa bandera y disparaba el llenado automático **y el envío**, exactamente igual que el modo "completa" — el rótulo "no enviar" era falso desde antes de este cambio.

**Arreglado, `06_panel_interfaz.js` y `03_ingreso_y_sesion.js`, build `3.7.16+20261208.1056`:**

1. Nuevo workType **`TURBO_FILL_ONLY`**: copia la extracción completa de `TURBO_FULL` (facturas, retenciones, NC) pero con `autoDeclaration: false` y una bandera nueva `soloLlenarSinEnviar: true`.
2. El botón **👁 Solo llenar (no enviar)** ahora dispara `TURBO_FILL_ONLY` en vez de saltarse la extracción.
3. `NAVIGATE_AND_FILL` ya **no pisa** la bandera: si `soloLlenarSinEnviar` venía activada, la respeta (`autoDeclaration: false`) en vez de forzar `true` siempre.
4. El `FIN_TURBO` de `03_ingreso_y_sesion.js` (decide si pasar de extraer a llenar) ahora también mira `soloLlenarSinEnviar` — sin esto, la extracción de "solo llenar" terminaba mostrando sólo un reporte, sin llegar nunca al formulario.
5. `suggestStep3()` y `handleFillForm()` ahora aceptan un modo "llenar sin avanzar": llenan Ventas + Compras + Retenciones + Resumen igual que siempre, pero **nunca** pulsan "Siguiente" ni entran al Cierre Mágico — quedan como borrador para que el contador revise y envíe él mismo (clic manual en el portal, o el botón 🏁/Cierre Mágico del panel).

**Por qué es seguro**: confirmado que el único camino real de envío es `ejecutarCierreMagico()` (el watcher automático de resumen se sacó el 05-sep-2026, según el propio código) y que todos sus disparadores son o bien la cadena que arranca `avanzarSiguienteFormulario()` —que en modo "solo llenar" nunca se llama— o un botón manual del panel/HUD que exige un clic explícito. "Solo llenar" no puede, por diseño, terminar en un envío sin que el contador haga algo él mismo.

**Verificado**: `node --check` limpio en los dos archivos, `npm run build` limpio, y corridos los 28 bancos de `tests/index.html` contra el build nuevo — **992 comprobaciones, todas en verde**. Sin regresiones.

---

## 🚨🔧 8-DIC-2026 (noche) · La causa RAÍZ de "Compras en $0" no era el flujo manual: era un crash silencioso en la extracción misma — MACHUCA ORDOÑEZ CARLOTA ISABEL

**El fix de la tarde (entrada de abajo) no alcanzaba.** Con la extensión ya
recargada y entrando por el camino normal del lote (no manual), el usuario
reportó el mismo síntoma de nuevo: "sigue sin tomar datos de compras". El log
real mostró algo distinto y más grave que el caso de ALEIDA:

```
📋 DEBUG: Filas encontradas en tbody: 27
❌ Error en fila 0 TypeError: l.map is not a function
   at extraerFacturasPaginaActual (content.js:446:16087)
... (se repite en las 27 filas)
✅ DEBUG: Total facturas extraídas: 0
🚨 [AUDITORÍA] El portal informa 27 comprobantes y la extracción leyó 0.
```

El bot SÍ llegó a Comprobantes Recibidos, SÍ encontró las 27 filas — y las
tiró todas a la basura. Causa: en `04_extraccion_datos.js`, la línea que arma
`textosCeldas` para sacar el RUC/fecha/clave de acceso de cada factura (dato
para el ATS) hacía `celdas.map(...)` — pero `celdas` es un **NodeList**
(`fila.querySelectorAll('td')`), y un NodeList **no tiene `.map()`**, sólo los
`Array` lo tienen. Cada fila reventaba con `TypeError`, caía al `catch` que
sólo logueaba el error, y la factura nunca llegaba a `facturas.push(...)`. El
dato estaba perfectamente en pantalla; el bug estaba en cómo se leía.

Mi primer fix de la tarde (el freno `iva_sin_ubicar` en `handleFillForm()`)
**no cubría este caso**: sólo se dispara cuando `GhostMemory` no tiene NINGÚN
objeto de facturas (`!storage.facturas`). Acá sí había un objeto — con todo en
cero, por el crash — así que el freno no se activaba y el lote llegó otra vez
hasta "Confirmando envío en diálogo...".

**Dos arreglos, ambos en `extenciones web/01_Nueva_Luz_3.0/src/`, build
`3.7.16+20261208.1029`** (`node --check` limpio en los dos archivos, `npm run
build` limpio):

1. **El bug real** (`04_extraccion_datos.js`): `celdas.map(...)` →
   `Array.from(celdas).map(...)`. Esto es lo que hace que la extracción vuelva
   a funcionar — sin esto, nada de lo demás importa.
2. **Una red de seguridad nueva** (`03_ingreso_y_sesion.js`, fase
   `turbo_step2_extraer_facturas`): la propia extensión YA sabía que algo
   estaba mal —lo logueaba como "🚨 [AUDITORÍA]"— pero sólo avisaba por
   consola y seguía navegando igual, sin frenar nada. Ahora, si el portal
   informa una cantidad de comprobantes distinta a la que se leyó, se marca
   `iva_sin_ubicar` (el mismo freno que ya usa una factura con tarifa
   ambigua) — así que el Cierre Mágico **no puede** enviar solo, pase lo que
   pase con la causa exacta del desajuste. Esto es deliberadamente **además**
   del fix del punto 1, no en su lugar: cubre cualquier otro desajuste futuro
   que todavía no conocemos, no sólo este bug puntual.

**Verificado**: corridos los 28 bancos de `tests/index.html` contra el build
nuevo — **992 comprobaciones, todas en verde**, incluido `iva5.html` (199,
toca `04_extraccion_datos.js` de lleno) y los que tocan el flujo turbo de
`03_ingreso_y_sesion.js`. Sin regresiones.

**El usuario debe recargar la extensión en `chrome://extensions`** de nuevo
para que este segundo fix tome efecto.

---

## 🚨🔧 8-DIC-2026 (tarde) · Declaración salió con Compras en $0 — RAMIREZ ALVARADO ALEIDA MARLENE, pendiente revisar sustitutiva

**Qué pasó, con el log real del usuario**: entrando por el camino manual (login
rechazado por la extensión como «bloqueada» — falso positivo, el usuario entró
él mismo con el RUC/clave reales), la extensión detectó la sesión abierta y
navegó directo al Formulario IVA **sin pasar antes por Comprobantes
Recibidos**. Sin facturas extraídas en memoria, `handleFillForm()`
(`06_panel_interfaz.js`) rellenaba Compras con **$0 por defecto** — y el modo
"Modo auto activo" seguía igual hasta el **Cierre Mágico**, que la envió al
SRI. Confirmado por el propio usuario: *"✅ IVA presentado · PERÍODO 2026-11"*
para RUC `0702706813001` (ALEIDA MARLENE RAMIREZ ALVARADO).

**PENDIENTE — decisión del usuario, no mía**: revisar las compras reales de
ese período para ALEIDA y decidir si corresponde una **sustitutiva**. No se
tocó nada de esa declaración ya presentada.

**Arreglado el mismo día, en `06_panel_interfaz.js`** (build
`3.7.16+20261208.1014`, `npm run build` limpio, `node --check` limpio):

1. **El fallback de "sin facturas en memoria" ahora frena el envío
   automático.** Sigue llenando con cero (para no trabar la pantalla), pero
   marca `iva_sin_ubicar` — el mismo freno que ya usaba una factura con
   tarifa ambigua — así que el Cierre Mágico ya **no puede** enviar sobre un
   dato inventado. Queda como borrador para revisión y envío manual.
2. **La tarjeta "✅ IVA presentado · FALTA EL ATS"** afirmaba que TODOS los
   clientes presentan ATS — el usuario avisó que sólo uno de su cartera lo
   hace. Cambiada a un aviso condicional ("si este cliente presenta ATS...")
   con un botón "No presenta ATS" para descartarlo sin confundir.

**Falta hacer** (no se pudo en el momento, usuario seguía declarando en
vivo): correr los 22 bancos de `tests/index.html` contra estos dos cambios
antes de darlos por completamente verificados — se verificó sólo sintaxis y
build. El cambio es aditivo y reutiliza `anotarIvaSinUbicar`, que ya está
probado por su cuenta, así que el riesgo es bajo, pero falta la pasada
completa. **Pendiente aparte**: el falso positivo de "cuenta bloqueada" que
hizo que el usuario entrara manual en primer lugar — no se investigó todavía,
quedó anotado para la próxima sesión.

**El usuario debe recargar la extensión en `chrome://extensions`** para que
el fix tome efecto — se le avisó que eso corta la pestaña abierta, que lo
haga en una pausa, no a mitad de un llenado.

---

## 📵 8-DIC-2026 · El WhatsApp nunca notificó una declaración: la cola `notifications` tenía 0 filas y las tres causas eran de base

**Hallazgo verificado contra la base real el 08-dic-2026, no deducido del
código** — el disparador estaba cableado, pero el camino entero estaba
cerrado:

- `notifications` tenía **0 filas**: `encolarNotificacionWhatsAppPendiente()`
  (`01_utilidades_y_pdf.js:3091`) inserta con la llave **anon** y la RLS sólo
  permite `authenticated` → HTTP 401
  `{"code":"42501","message":"permission denied for table notifications"}`.
  Nunca se encoló ni un PDF.
- El CHECK `notifications_estado_check` **no acepta `'por_aprobar'`** (HTTP
  400, código `23514`), y la extensión (`01_utilidades_y_pdf.js:3130`) y
  `WhatsAppScreen.tsx:241-255` lo usan como estado inicial.
- `clients.is_notified_whatsapp` y `notified_whatsapp_at` **no existen**
  (`42703 column does not exist`): el bot las escribe al enviar y falla en
  silencio; la ficha nunca pudo mostrar "avisado por WhatsApp" desde ahí.
- El PDF a veces **sólo está en `declaration_history[].proof_file.content`**
  como data URI base64 (**608** declaraciones) y no en `.url` (**226** con URL
  pública de R2 que sí responde 200): el bot miraba sólo `.url` y mandaba
  texto sin PDF.
- El bot Baileys tenía **5 chats con `silenciadosHasta` a +120 min**
  (`memoria_chats.json`): responder a mano desde el teléfono silenciaba ese
  chat 120 min y el bot ignoraba las respuestas del cliente. Además ignoraba
  a los desconocidos y en el chat propio sólo atendía `menu`/`!buscar`.
- Log del bot: **147 "conectado" / 140 "Conexión cerrada (440)"** (bucle de
  sesión reemplazada) y `dist/index.js` desactualizado respecto de
  `src/index.ts`.

**El arreglo, implementado el 08-dic-2026 (código; pendiente de prueba real):**

- Bot (`whatsapp-bot/src/index.ts`): responde a **todo** entrante (incluye
  desconocidos y chat propio), silencio corto en vez de 120 min, lookup por
  `@lid`/`remoteJidAlt`, pagos también de desconocidos, PDF desde
  `proof_file.content` base64 además de la URL, reconciliador
  `clients.declaration_history` → `notifications` con marca de agua (no
  reenvía historia vieja), despacho de `canal:'email'` con Resend en el mismo
  proceso y guardas de socket único/backoff.
- Web: pantalla nueva `screens/NotificacionesScreen.tsx` + ruta y menú. SQL
  opcional: `santiagocordova-main/database/notifications_estado_por_aprobar.sql`
  agrega `'por_aprobar'` al CHECK si se quiere el flujo de aprobación clásico.
- **Decisión de diseño**: NO se abre `notifications` a `anon` — la llave va en
  el bundle y cualquiera podría encolar envíos desde el número del estudio. El
  encolado lo hace el bot con service key leyendo `clients.declaration_history`,
  así que no hace falta tocar la RLS.

**Pendiente**: reiniciar el bot de verdad (compilando `dist/` desde `src/`) y
hacer la prueba desde el teléfono. Sin esas dos cosas, el diagnóstico y el
código están escritos pero no verificados en producción. Detalle completo en
`.agents/AGENTS.md` §0b.6 y §0c.

---

## ✅🚨 8-DIC-2026 · sri_contacts cerrado, y hallazgo nuevo: hay DOS bots de WhatsApp y el que respondía está caído

**1. sri_contacts: CERRADO**, con el "sí cierralo" del usuario. Se borraron
`sri_contacts_select_anon` y `sri_contacts_update_anon` (RLS de Supabase).
Verificado: sólo quedan `sri_contacts_authenticated` (ALL, requiere login) y
`sri_contacts_insert_anon` (INSERT, se dejó a propósito — probablemente la
usa la importación del CSV de Chrome, no filtra nada existente). La tabla
`clients.sri_password`/`iess_password`/`signature_password` **no se tocó**:
es un riesgo ya documentado (§0b.2 de AGENTS.md) que se resuelve con la
migración a `scBearer`, no con un parche de RLS suelto.

**2. Por qué "0993083943" no contestaba al probar la IA de WhatsApp**:
el usuario probó mandando "hola" + pedido de ayuda con una declaración y no
hubo respuesta. Buscando la causa, **apareció `santiagocordova-main/whatsapp-bot/`**
— un bot que yo no sabía que existía, construido con **`@whiskeysockets/baileys`**
(cliente NO oficial de WhatsApp, prohibido en AGENTS.md raíz §0b.6 y en el
`.agents/AGENTS.md` de la web, regla #4: "banean el número del estudio").
Tiene sesión real ya logueada (`auth_info/creds.json`), IA propia (Gemini/
OpenRouter), lee comprobantes de pago por foto, reenvía PDFs — un asistente
completo, no un experimento.

Su log (`whatsapp-bot/bot.log`) muestra que **SÍ estuvo corriendo y conectado**
la noche del 07-dic ("✅ WhatsApp Business conectado") y que **se cayó poco
después**: una excepción sin capturar de la propia librería Baileys
(`assertSessions`/`sendRetryRequest`, error `bad-request`) mató el proceso
Node entero. Nada lo reinicia solo. Encaja perfecto con la hora del reporte:
el bot que de verdad contestaba (no el Worker nuevo de Meta que revisé y
aseguré hoy mismo) estaba simplemente apagado.

**No se tocó `whatsapp-bot/` ni se reinició.** Queda una decisión del
usuario, anotada como propuesta nueva en `.agents/AGENTS.md` §0c: ¿seguir con
Baileys (gratis, ya funciona, riesgo de baneo sin aviso) o migrar de verdad al
Worker de Meta (ya asegurado con firma hoy) y apagar éste? Corregí además la
nota que yo mismo había dejado hoy en AGENTS.md diciendo que la advertencia
contra Baileys "ya no aplicaba" — era incorrecta, el propio hallazgo la
contradice.

**Decisión del usuario, mismo día**: seguir con Baileys — son 50
contribuyentes mensuales, sin envío masivo, y el envío de PDFs ya pausa 18s
entre uno y otro. Hice dos cosas: agregué una red de seguridad
(`uncaughtException`/`unhandledRejection` en `whatsapp-bot/src/index.ts`) para
que un crash de Baileys como el de anoche ya no tire abajo todo el proceso
sin que nadie se entere, y **reinicié el bot** con su propio lanzador
(`iniciar_oculto.vbs`). Confirmado activo: `http://localhost:3901/health` →
`{"ok":true,"whatsappConnected":true}`. Detalle completo y lo que queda
pendiente (supervisor de proceso, revisar si la cartera crece) en
`.agents/AGENTS.md` §0c.

---

## 🚨 7-DIC-2026 (madrugada del 8) · Hallazgo crítico: contraseñas del SRI legibles sin login

**Mientras revisaba el 🔁 y el WhatsApp recién configurado, encontré esto en
Supabase (proyecto `afssvsxlxiwqgtcgvqxp`) y hay que decidirlo ANTES que
cualquier otra cosa de esta entrada:**

- La tabla `sri_contacts` (2.470 filas, columna `sri_password` en texto
  plano) tiene una política RLS `sri_contacts_select_anon` que deja leer
  **TODA la tabla con la llave pública (anon)**, sin ningún login — lo mismo
  pasa con `sri_contacts_update_anon` (puede escribirse). También hay un
  `GRANT SELECT` de `anon` sobre `clients.sri_password`,
  `clients.iess_password` y `clients.signature_password` (la tabla principal,
  ~140 clientes reales), con la política `clients_anon_sync_select` en
  `qual: true`.
- Lo de `clients` es un riesgo **ya conocido y documentado** (§0b.2 de
  AGENTS.md): así habló Nueva Luz con Supabase desde el principio porque una
  extensión sin backend propio no tiene otra forma de leer la clave del
  cliente. Es precisamente lo que la sesión de estudio nueva (`scBearer`,
  commit `660c884`) está empezando a reemplazar.
- Lo de `sri_contacts` es distinto: **no está mencionado en ningún lugar de
  AGENTS.md**. Por el default `origen:'csv-chrome'` y por el aviso de
  CLAUDE.md sobre `import_passwords.js`, todo indica que es la tabla destino
  de la importación del CSV de contraseñas de Chrome — y nadie la revisó
  nunca para RLS. 2.470 filas es mucho más que la cartera real: probablemente
  arrastra duplicados/basura de importaciones viejas.
- **No toqué nada todavía** (ni RLS ni las filas): es un cambio de seguridad
  en producción y hace falta el OK del usuario — sobre todo porque no sé si
  algo (¿el propio `import_passwords.js`, corrido una sola vez a mano?) sigue
  dependiendo de que `anon` pueda escribir ahí.
- **Recomendación**: quitar `sri_contacts_select_anon` y
  `sri_contacts_update_anon` (dejar sólo `authenticated`, igual que ya existe
  `sri_contacts_authenticated`), y evaluar si esa tabla sigue haciendo falta
  una vez que el CSV ya se importó a `clients`. Si todavía se usa para
  importar, moverla a la sesión del estudio en vez de la llave pública.

---

## 🔁💬 7-DIC-2026 (madrugada del 8) · El 🔁 del popup, y revisión del WhatsApp recién configurado

**1 · El 🔁 "Segunda vuelta" (recuperar PDF de ya declarados) — bug real,
corregido.** `clientesSinComprobante()` en `popup.js` sólo miraba la memoria
local de ESTA extensión (`sc_declaraciones_locales`): un cliente declarado
desde otro navegador, u ANTES de que ese registro existiera, nunca entraba en
la lista — el botón no hacía nada porque, para él, no había nada pendiente.
Ahora también cruza el historial real de la web (`declaration_history` en
`sc_clients_cache`, ya sincronizado): declarado ese período (`completado` /
`enviada` / `pagada` / `realizada`) y sin `proof_file`/`pdfUrl`. A propósito
deja afuera `por_pagar` — ahí no se envió nada todavía, no hay comprobante que
recuperar; para eso está el lanzador 💰 que se armó horas antes. `node --check`
limpio; los 992 bancos existentes siguen en verde (nadie prueba
`clientesSinComprobante()` todavía — queda pendiente un banco nuevo).

**2 · WhatsApp (Meta Cloud API) — revisado, un hueco de seguridad cerrado.**
`cloudflare-r2-worker/src/whatsapp.ts` (nuevo) + el cableado en `index.ts` ya
están bien encaminados: es la **API oficial** de Meta (no `whatsapp-web.js` ni
Baileys, que AGENTS.md §0b.6 prohíbe) — `/whatsapp/webhook` recibe mensajes y
contesta con Gemini (con un contexto del estudio razonable), `/whatsapp/send`
manda texto o un PDF con link firmado de R2 (`AUTH_KEY`, mismo patrón que el
resto del Worker).

**El hueco**: `/whatsapp/webhook` (POST) no validaba que el mensaje viniera
de verdad de Meta. Cualquiera que encontrara esa URL pública podía mandar un
POST fingiendo "llegó un mensaje de tal número" y el bot contestaba —y
enviaba WhatsApp— a cualquier número, a costa del saldo y la reputación del
número del estudio. Corregido: ahora valida `X-Hub-Signature-256` (HMAC con
el App Secret de Meta, reusando `verifyHmacSignature` que ya existía en
`index.ts`) antes de procesar nada. **Falta que el usuario configure el
secreto nuevo**: `npx wrangler secret put WHATSAPP_APP_SECRET` (el "App
secret" de la app de Meta en developers.facebook.com, no el token de acceso)
y volver a desplegar (`npx wrangler deploy`) — mientras no esté puesto, el
Worker deja pasar sin validar (mismo criterio que el resto del archivo con
`AUTH_KEY`), así que el hueco sigue abierto hasta ese paso. `npx tsc --noEmit`
limpio.

**Confirmado (research completada, 08-dic-2026):**

- **Clasificación de contactos: NO EXISTE.** Ni campo, ni tabla, ni menú en
  la web — búsqueda exhaustiva sin resultado. Si se construye, hay que
  crearlo desde cero.
- **`SalaDeEnvio.tsx` sigue siendo 100% manual** (`wa.me` a mano). El
  automático de verdad corre por OTRO lado: la extensión encola sola
  (`encolarNotificacionWhatsAppPendiente()`, `01_utilidades_y_pdf.js:3058`)
  apenas sube el PDF; nace `por_aprobar` salvo que el interruptor
  `autoEnviarDesdeExtension` de `WhatsAppScreen.tsx` esté activado; el bot de
  Telegram (Baku) despacha esa cola cada 60s hacia el Worker nuevo.
- **El correo tiene el motor armado pero nadie lo prende**: el mismo
  despachador de Baku ya sabe mandar `canal:'email'` con el PDF adjunto
  (Resend o Gmail), pero ningún lugar encola esa fila al completar una
  declaración. Es la única pieza de las tres que de verdad falta construir.
- `.agents/AGENTS.md` §0b.6 estaba desactualizado (describía el WhatsApp
  oficial como "sin empezar" cuando ya está hecho) — corregido.

---

## 🔍 7-DIC-2026 (noche, más tarde) · Revisión del usuario: cuentas mezcladas, scroll y login manual

**Lo que reportó el usuario** mirando la cartera en vivo: la pestaña "Otros"
mezclaba mensuales/semestrales con cuentas que ni siquiera declaran (solo
venta de firma electrónica, ej. CEDEÑO LUNA JOSELYN); el scroll del popup
anclado seguía sin alcanzar cierta info; pidió una opción para dejar las
credenciales puestas en el login del SRI y clickear "Ingresar" él mismo.

**1 · "Otros" mezclaba motivos que no son una frecuencia distinta.**
`separarPorRegimen()` en `popup.js` armaba "Otros" con cualquier cliente
no-mensual salvo `motivo==='sin_frecuencia'` — eso dejaba pasar `inactivo`,
`credencial_mala`, `solo_plan` y `aun_no_empieza`, que no son "otra
frecuencia": son razones para no tocar a ese cliente ahora, cada una con su
propio aviso aparte (la franja ⛔ de credencial bloqueada, por ejemplo).
Cambiado a lista blanca (`OTROS_MOTIVOS_FRECUENCIA`: `semestral`,
`no_mensual`, `historial_semestral`, `rimpe_popular`, `rimpe_emprendedor`).
**Confirmado con Supabase** (consulta real, no supuesta): CEDEÑO LUNA BRIGITTE
(0706534088001) tiene `is_active:false` y **0 declaraciones en su historial**
pero su `tax_profile` dice `clientType:'completo'` / `requiresDeclarations:
true` — el dato de la web está mal tageado para ella (debería ser
`solo_plan`), no es un bug del filtro de inclusión del lote real
(`isClientMensual()` en `src/01` ya la excluía bien por `is_active:false`;
esto era puramente un problema de visualización en el popup). **Queda para
el usuario decidir si corrige el tax_profile de esa cuenta en la web.**

**2 · El scroll del popup anclado.** `body{overflow:hidden}` con varios
avisos apilados (sesión, firma pendiente, credencial bloqueada, auditoría)
podía superar los 600px fijos — esa parte quedaba invisible, sin ningún
scroll que la alcance (no era que `.tab-content` no scrolleara: era que NO
HABÍA scroll en absoluto para lo que quedaba por fuera). Cambiado a
`overflow-y:auto` en el body como red de último recurso.

**3 · 🖐️ Login manual** — toggle nuevo en el menú ⋯ (`chkLoginManual` /
`sc_login_manual_click` en `chrome.storage.local`, apagado por defecto). Con
el toggle prendido, `src/03_ingreso_y_sesion.js` deja el RUC y la clave
escritos en el login y **no** clickea "Ingresar" solo — se frena antes del
`btn.click()` automático y avisa con un toast. Motivo: se encontró en
Supabase a dos clientes (CEDEÑO LUNA y RAMIREZ ALVARADO ALEIDA MARLENE,
0702706813001) con `sriCredencial.estado:'bloqueada'` y "Intento fallido 1 de
5" fechados **05-dic-2026 — dos días DESPUÉS** del fix de falsos bloqueos del
03-dic (`REPARAR_FALSOS_BLOQUEOS.md`, nunca ejecutado para Supabase). No está
confirmado si es el mismo bug u otro nuevo; el toggle es la salvaguarda
mientras se investiga, para no seguir gastando intentos reales contra el SRI.
Revisión de seguridad del cambio: pedida al agente `sri-security-reviewer`
(en curso al cerrar esta entrada).

**4 · 🧾 "Recuperar comprobantes" — sin resolver.** El usuario dice que no
funciona pero no especificó cuál: hay DOS botones con ese rol — el 🧾 del
HUD en el portal (`bajarTodosLosComprobantes()`, barre todos los años) y el
🔁 "Segunda vuelta" del popup (`btnSegundaVuelta`/`clientesSinComprobante()`,
solo mira el período actual vía `sc_declaraciones_locales`, un registro local
que **caduca a los 5 días** — §2 de AGENTS.md, "Smart Silence"). Si es este
segundo, el registro simplemente pudo vencerse y el botón desaparece (no se
rompe, no tiene nada que listar). **Falta que el usuario precise cuál y qué
hace/no hace al tocarlo** antes de tocar código acá.

**Verificación**: `node --check` en los 2 archivos tocados + `popup.js`,
`npm run build` (sello `3.7.16+20261207.2158`), los 29 bancos reales:
**992/992 verdes**. Falta la prueba real contra el portal, sobre todo el
toggle de login manual (nunca se probó un login real con el clic suspendido).

**Corrección del mismo login manual, la misma noche**: el agente
`sri-security-reviewer` encontró que el gate de `sc_login_manual_click` sólo
cubría UNA de tres rutas de auto-click. Las otras dos —"declarar este
cliente" desde la web (`SRI_AUTOFILL_DATA` en `02_servicios_y_memoria.js`) y
el WAKE de `chrome.storage.onChanged` con la pestaña ya abierta
(`03_ingreso_y_sesion.js`)— llaman a `executeLogin()`→`loginSRI()` directo,
sin pasar por el bloque que se había tocado. Se movió el gate al único punto
por el que pasan las tres: `loginSRI()` en `01_utilidades_y_pdf.js`, justo
después de escribir RUC y clave y antes del `clickElement`/`b.click()`.
Reconstruido y los 29 bancos otra vez: **992/992 verdes**.

**Y de paso, lo que pidió el usuario sobre los "saldo a pagar"**: el cierre
mágico YA guarda borrador y se frena solo cuando hay saldo a pagar (§4 de
AGENTS.md) — nunca hacía falta tocar esa parte. Lo que faltaba era la
**facilidad para volver a entrar**: antes había que acordarse del RUC y
buscarlo a mano. Ahora el lanzador 🧑 "Entrar a un cliente" (`08_experiencia.js`,
`abrirClientes()`) muestra arriba del buscador una sección "💰 Con saldo a
pagar" leyendo `sc_declaraciones_por_pagar_aviso` (que ya se escribía, pero
nadie lo mostraba), con el período y el monto de cada uno. Un clic reusa
`_arrancarCliente()` —ahora acepta un período forzado, en vez del período
objetivo de siempre— para entrar a ESE período puntual: como el cierre mágico
se va a frenar otra vez por el mismo saldo, el resultado es el formulario
lleno y listo para revisar y enviar a mano, que es justo lo que se pidió. Cada
fila tiene un ✓ para sacarla de la lista una vez revisada a mano.
Reconstruido, 992/992 verdes.

**Pendiente, sin resolver todavía**: el usuario reportó un botón de
"recuperar comprobantes" que no funciona, sin precisar cuál de los dos que
existen (🧾 del HUD en el portal, o 🔁 "Segunda vuelta" del popup) — se le
preguntó y la respuesta no llegó todavía en esta sesión.

---

## ⧉ 7-DIC-2026 (noche) · El popup anclado, saturado — botón "abrir en ventana"

**Lo que pidió el usuario**: el popup anclado a la barra de Chrome (`popup.html`)
se siente saturado y "no baja" con una cartera grande. Pidió una opción para
verlo en ventana aparte, además de mejorar el anclado.

**La causa**: `body` tiene `width:520px; height:600px; overflow:hidden` fijo
— es el techo real de Chrome para un popup de acción, no algo que se pueda
agrandar desde CSS sola. Con avisos (`#syncAviso`, onboarding), herramientas
desplegadas y una cartera grande, el contenido se corta y no hay forma de
llegar al resto: `.tab-content` es el único panel con scroll interno
(`flex:1; overflow-y:auto`), todo lo demás es rígido.

**Qué se hizo**:
- Botón nuevo **⧉** en la cabecera (junto a ⋯), `popup.js: aplicarModoVentana()`.
  Abre `chrome.windows.create({url: 'popup.html?win=1', type:'popup', width:560,
  height:880})` — una ventana de Chrome de verdad, **redimensionable a mano**,
  sin el techo de 600px del popup anclado.
- `body.en-ventana` en `popup.html`: cuando la URL trae `?win=1`, el mismo
  HTML/JS pasa de `width:520px;height:600px` a `width:100%;height:100vh` —
  mismo código, sin duplicar una segunda página. El botón ⧉ se oculta solo
  dentro de la ventana (no tiene sentido abrir otra ventana desde ahí).
- `.tab-content{min-height:0}` agregado por las dudas (defensivo: el spec de
  flexbox ya debería resolverlo a 0 con `overflow-y:auto`, pero no cuesta
  nada fijarlo explícito).
- El popup anclado en sí **no se tocó de fondo** — sigue con el mismo techo
  de 600px porque es un límite de Chrome, no del CSS. La ventana aparte es el
  escape real.

**Verificación**: `node --check popup.js` limpio (`popup.js` no pasa por el
build de Vite — se carga tal cual, solo `src/01-08` se concatenan). Los 29
bancos corridos contra el server real (`localhost:8791/tests/index.html`):
**992/992 verdes**, incluido `bendita.html` que carga el `popup.js` real con
`DOMContentLoaded` simulado — la función nueva no rompió nada ahí. **Falta la
prueba real**: recargar la extensión y abrir ⧉ con Chrome de verdad para ver
la ventana, con sesión y cartera real.

**Actualización, misma noche — el Side Panel ya está, no quedó solo propuesto**:
el usuario pidió aplicar la idea. Se agregó:

- `manifest.json`: permiso `"sidePanel"` + `"side_panel": {"default_path":
  "popup.html?panel=1"}`. Con esto Chrome además lista sola la extensión en
  su selector nativo de paneles (el ícono 📌 junto a marcadores), sin tocar
  nada más.
- Botón nuevo **📌** en la cabecera del popup, al lado de ⧉. Llama a
  `chrome.sidePanel.open({windowId})` — se puede invocar desde un botón
  DENTRO del popup de acción porque cuenta como gesto del usuario (soportado
  desde Chrome 116). El popup se cierra solo al abrir el panel, comportamiento
  normal de Chrome.
- `aplicarModoVentana()` en `popup.js` se generalizó para leer `?win=1` o
  `?panel=1` por igual: mismo `body.en-ventana` fluido para los dos modos, y
  cada botón (⧉/📌) se esconde solo cuando ya estás adentro de ese modo —
  no tiene sentido abrir una ventana desde la ventana, ni anclar desde el
  panel ya anclado.
- El popup anclado de siempre queda intacto: sigue siendo el acceso rápido de
  un clic, con sus mismos 600px, ahora con dos salidas (⧉ ventana, 📌 panel)
  para cuando la cartera no entra ahí.

**Verificación**: `node --check popup.js` limpio, `manifest.json` parsea
(`node -e "JSON.parse(...)"`). Los 29 bancos corridos de nuevo contra el
servidor real: **992/992 verdes** (un corte intermedio fue el servidor de
pruebas apagándose solo entre llamadas, no una regresión — se confirmó
reiniciándolo y corriendo limpio). **Falta la prueba real**: recargar la
extensión en `chrome://extensions` y probar ⧉ y 📌 contra el Chrome de
verdad — el `sidePanel.open()` desde dentro de un popup de acción es un
comportamiento nuevo de Chrome (116+) que ningún banco puede simular.

---

## 🎨 7-DIC-2026 (tarde) · Unificando "Obsidian & Liquid Gold" en toda la suite

**Lo que se vio**: el HUD (`SriLoopHUD`) ya tenía desde antes un rediseño
completo — bordes dorados, íconos SVG línea (Lucide) reemplazando los emoji,
botones circulares, anillo de progreso en ▶, punto que late en verde "vivo"
— pero quedaban piezas sueltas que seguían hablando el idioma celeste viejo:
el token `--sc-activo` (foco/acento, usado en toda la interfaz), el panel
grande (🗔), el sidebar de anticipación del login, y tres botones de la capa
de experiencia (`08_experiencia.js`: 👁‍🗨 modo de vista, 📋 resumen, 🧑
lanzador de clientes) que seguían en emoji sueltos en vez de SVG.

**Qué se hizo** (sólo retinte de color + 3 íconos nuevos, ninguna lógica
tocada):
- `01_utilidades_y_pdf.js` → `instalarEstilosSC()`: `--sc-activo` pasó de
  celeste (`#7dd3fc`) a dorado (`#C9A96E`); token nuevo `--sc-vivo:#4edea3`
  (el verde-menta que ya usaba el HUD para "esto sigue corriendo", distinto
  del verde `--sc-ok` de "éxito"). `.sc-panel` y el sidebar de anticipación
  del login recibieron el mismo filo dorado superior que ya tenía el HUD y
  el toast.
- `06_panel_interfaz.js`: el panel grande (🗔) también con el filo dorado.
- `07_navegacion_sri.js`: 3 íconos SVG nuevos en `SC_ICONOS` (`ojo`,
  `resumen`, `persona`), mismo estilo Lucide 15×15 que los ~25 existentes.
- `08_experiencia.js`: esos 3 botones ahora usan los SVG en vez de emoji
  (`_boton()` recibe `iconoSvg` y hace `innerHTML`, no `textContent`); el
  avatar del cliente y el número del cronómetro pasaron de celeste a verde
  "vivo", coherente con el punto que late.

**Verificado por el agente `hud-design-reviewer`**: aprobado con 2
observaciones menores (un *fallback* de color que quedó celeste y dos
elementos de progreso sin retintar), ambas corregidas en el mismo pase.

**Comprobado**: `node --check` en los 4 archivos + `npm run build` (814 KB,
build `3.7.16+20261207.1534`) + suite completa — **992 comprobaciones,
todas verdes**, tres corridas distintas durante el pase, sin regresiones.
**Falta la corrida real** recargando la extensión en el portal — ningún
cambio de esta tarde se vio contra el SRI real, sólo contra el DOM simulado
de los bancos.

**Nota aparte**: los bancos ya son **29**, no 22 — la tabla de la §9c de
`.agents/AGENTS.md` quedó desactualizada (la escribió quien agregó el banco
22). Y existe un octavo módulo, `src/08_experiencia.js` (committed en
`201f471`, 910 líneas: modo cockpit/limpio, cronómetro del lote, resumen,
lanzador de clientes), que la lista de "Los 7 Módulos Semánticos" de la §1
de AGENTS.md no menciona. Ninguna de las dos cosas se corrigió en esta
sesión — quedan anotadas para la próxima pasada de limpieza de docs.

---

## 🩹 7-DIC-2026 · Reparación de la corrida del 3-dic + HUD: el cajón 🧰 quedaba escondido

**Reparación de Supabase (hecha, vía Claude en vivo)**: de 10 fichas marcadas
`bloqueada`, 8 eran el falso positivo del bug del 3-dic (motivo genérico
"Cuenta bloqueada en el SRI") y se limpiaron. Quedaron 2 sin tocar porque
tienen mensaje específico del portal ("Clave inválida / inactiva. Intento
fallido…"), que parece un bloqueo real: `CEDENO LUNA JOSELYN BRIGITTE`
(0706534088001) y `RAMIREZ ALVARADO ALEIDA MARLENE` (0702706813001). **Falta
el paso 1 de la reparación** (limpiar `chrome.storage.local` del navegador que
corrió el lote — ver `REPARAR_FALSOS_BLOQUEOS.md`), eso lo hace el usuario.

**Auditoría de diseño (agente `hud-design-reviewer`) + arreglo**: encontró que
el HUD, por defecto, solo mostraba `⠿ ▶ ⋯ 🛑` — todo lo demás, **incluido el
propio botón del cajón 🧰**, vivía dentro de `#slh-herramientas`
(`display:none`, solo se mostraba con "⋯"). Era una regresión real: un
contador no veía cómo pausar paso a paso, declarar al logueado, ver omitidos,
cerrar la declaración, ni **abrir el cajón de herramientas**, sin antes
descubrir un botón "⋯" sin rótulo.

Arreglado en `src/07_navegacion_sri.js`: `slh-paso`, el bloque de estado,
`slh-aqui`, `slh-omitidos`, `slh-omitir`, `slh-cerrar` y `slh-cajon-btn` ahora
son hijos directos de la barra, visibles siempre (junto a `slh-play`/`slh-mas`/
`slh-stop`). El `<div id="slh-herramientas">` que queda detrás de "⋯" sólo
guarda ya lo contextual: el anexo ICE (3 botones) y el selector de período —
se le cambió el rótulo para que diga eso. También: `#slh-estado` tenía un
`!important` que lo pisaba a 10.5px por debajo del piso de legibilidad del
proyecto (11px) — corregido; y el panel grande (🗔) se subió de `bottom:25px`
a `bottom:92px` para no taparse con la barra en la misma esquina. Se sacó
también un `</div>` huérfano que quedó de una limpieza a medias anterior.

Verificado: `node --check` en los dos archivos tocados (`07_navegacion_sri.js`,
`06_panel_interfaz.js`) + `npm run build` + suite completa — **992
comprobaciones, todas verdes** (se actualizó la expectativa de
`iva5.html` sección J2, que codificaba el bug viejo). Build
`3.7.16+20261207.1413`. **Falta la corrida real** recargando la extensión en
el portal — no se verificó con capturas contra el SRI real en esta sesión.

---

## 🩹 3-DIC-2026 · Falso positivo masivo: «cuenta bloqueada» en TODOS los clientes

**Síntoma**: al correr un lote, cada cliente salía omitido con *«El SRI reporta
que la cuenta de … está bloqueada/inactiva. Omitida para continuar el lote.»*
No eran 500 cuentas bloqueadas: ese texto lo escribe la extensión.

**Causa**: `isAccountLocked` (`03_ingreso_y_sesion.js`) aplicaba
`/(bloquead|suspendid|inactiv)/` y `/recuperar\s+clave/i` al **contenedor
entero** del login (`#kc-content-wrapper`), donde vive SIEMPRE el enlace
«Generar o recuperar clave» (captura 02 de la Biblia). El bot leía el texto
fijo del portal como si el SRI hubiera avisado un bloqueo; como la
comprobación corre al cargar la página —antes de cualquier intento— fallaba
para todos. Es el **cuarto** caso de «el bot leyéndose a sí mismo» (§0c).

**Arreglo** (build `3.7.16+20261203.2153`):
- `avisoDeBloqueoDelPortal(aviso, texto)` en `01_utilidades_y_pdf.js`: en el
  cartel de error vale la palabra suelta; en el texto libre se exige **frase
  armada** (sujeto + bloquead/suspendid/inactiv/inhabilitad).
- `loQueDiceElFormularioDeAcceso()` y `_sriTextoError()` sacan los enlaces del
  clon antes de leer.
- `manifest.json` 3.7.16; `tests/login.html` secciones F-I (16 comprobaciones
  nuevas). Suite completa: **992 comprobaciones verdes**.

**Pendiente de una pasada del usuario**: las marcas de la corrida mala no se
borran solas. El procedimiento (snippet para la bóveda local + SQL para
Supabase) está en
[`extenciones web/01_Nueva_Luz_3.0/REPARAR_FALSOS_BLOQUEOS.md`](extenciones%20web/01_Nueva_Luz_3.0/REPARAR_FALSOS_BLOQUEOS.md).

---

## 🤝 1. REGLAS DE CONVIVENCIA Y FLUJO MULTI-AGENTE

1. **Arquitectura de la Extensión (Nueva Luz 3.0):**
   - El código fuente vive exclusivamente en `extenciones web/01_Nueva_Luz_3.0/src/` (archivos `01` al `07`).
   - **PROHIBIDO editar directamente `build/content.js`**. Ese archivo es el bundle generado por Vite.
   - **Pipeline obligatorio tras cambios en `src/`**:
     ```bash
     node --check "extenciones web/01_Nueva_Luz_3.0/src/<archivo_modificado>.js"
     cd "extenciones web/01_Nueva_Luz_3.0" && npm run build
     ```
   - No usar `import` / `export` en `src/`: los archivos se concatenan ordenadamente del 01 al 07 en el bundle final.
2. **Separación de Repositorios:**
   - La raíz `c:\Programacion\Paginas Web\SantiagoCordova.com` gestiona la extensión y utilidades generales.
   - La carpeta `santiagocordova-main` es un repositorio git independiente (`.gitignore` en raíz lo ignora). Los commits de la aplicación web deben realizarse dentro de su propio directorio.
3. **Reglas de Negocio Inmutables del SRI:**
   - **NUNCA presentar sustitutivas**: el bot se frena y redirige a *Consulta de declaraciones* para descargar el comprobante oficial existente.
   - **NUNCA purgar cookies de sesión en el formulario de Keycloak**: el `AUTH_SESSION_ID` está ligado al formulario; purgarlo produce `HTTP 400 Bad Request`.
   - **NUNCA inventar un casillero o suponer datos tributarios**: cuando falta un dato contable/legal, el bot reúne la evidencia, la muestra y pide confirmación o marca al cliente en Omitidos.

---

## 🏆 2₉ · HITOS DE HOY (07-NOV-2026) — el bucle ya se pilotea desde la web

> Pedido del usuario, resumido con sus palabras: *«lo más importante el bucle,
> que se pueda ejecutar desde la web… ponle hora de cuánto dura… que sea
> interactivo y sepa si el cliente no declara IVA entonces dormir… y que el
> contador vea las compras separadas por nombres y clasificadas las de crédito
> tributario»*.

### 1. Pantalla nueva: `bucle` (Bucle Mensual) — el piloto del loop vive en la web

- **`screens/LoopDeclaracionesScreen.tsx`** (nueva, lazy): el centro de mando
  del bucle mensual. Dos modos reales, no un tema:
  - **Cockpit**: KPIs, anillo de avance del mes, bitácora de ejecución en vivo,
    histórico de tiempos y el expediente del cliente al costado.
  - **Limpio**: se apaga todo lo flotante; queda el cronómetro, el botón y la
    lista. El expediente se abre en modal. Se recuerda en `sc_loop_modo`.
- **`services/loopEngine.ts`** (nuevo): el estado por cliente, que era lo que
  faltaba para no disparar a ciegas.
  - Buckets: `listo` · `declarado` · `por_pagar` · `no_aplica` · `sin_clave` ·
    `credencial_mala` · `excluido`, cada uno con el **motivo en castellano**
    («RIMPE Negocio Popular: no presenta IVA mensual», «Empieza a declarar en
    2026-09», «Ya pasó la fecha límite»).
  - `no_aplica` es el «dormir» que pidió el usuario: semestrales, populares,
    solo-plan y clientes con `clientStartPeriod` futuro **no entran a la cola**.
  - `por_pagar` = borrador con saldo a pagar: queda para revisión manual y no
    se reenvía.
  - `periodoIvaMensual()` (mes anterior), `esInicioDeMes()` y
    `sugerenciaDelMes()`: la web **sugiere** la corrida cuando arranca el mes o
    cuando hay vencidos; si no hay nada pendiente no muestra nada.
- **Medición de tiempos** (lo que pidió explícitamente): la corrida se cronometra
  con el reloj del navegador y se cierra sola cuando el semáforo pasa a
  `DETENIDO`; el tiempo por cliente se deduce de los cambios de RUC en
  `sc_telemetria_pulso`. Se guardan las últimas 25 corridas en `sc_loop_corridas`
  y la pantalla muestra **cuánto tardó la última, el promedio por cliente y la
  estimación de lo que falta**. Con 2000 clientes eso es la diferencia entre
  saber si entra en la tarde o no.
- **Ejecutar el bucle** usa el camino que ya existía (`armarCola`/cola del
  bridge) vía `sendBatchDeclarationToExtension`, no una cola armada a mano —
  misma lección que el 06-nov con el botón ⚡ del cockpit.

### 2. Control de la corrida desde la web: pausar / reanudar / detener

- `bridge_content.js`: nuevo `SRI_LOOP_CONTROL` con **sólo dos verbos**
  (`pausar`, `detener`); cualquier otra cosa se ignora. `pausar` escribe
  `sc_loop.estado = 'PAUSANDO'` (termina el cliente en curso y no salta al
  siguiente) y `detener` replica el 🛑 del HUD: semáforo apagado, cola vacía y
  `pendingAction` descartada — sin eso la página se recarga sola.
- `sendLoopControlToExtension()` en `extensionBridge.ts`; `reanudar` se manda
  como `SRI_RESUME_BATCH`, que es el camino ya probado.

### 3. Expediente del mes: `components/features/DeclarationDossier.tsx`

- Ventas, compras **proveedor por proveedor** con `Crédito · 500` /
  `Sin crédito · 502` / `5% · 540` / `0% · 507`, barra apilada de composición
  del gasto, y **vista previa del Formulario 104** por casillero
  (401/403/425/499 · 500/502/540/507/509 · 564/601/620) con los números
  reales del archivo `formato formulario de iva.txt` de la extensión.
- Regla: nada se inventa. Sin facturas del mes lo dice y explica de dónde
  saldrían; todo número proyectado va marcado como vista previa porque el 104
  oficial suma saldos anteriores, retenciones y el factor de proporcionalidad.

### 4. Arreglo colateral (build estaba roto en `main`)

- `components/3d/TelemetryOrb3D.tsx` llamaba a `hapticAudio.playTone()`, que no
  existe en `HapticAudioService` → `tsc` fallaba y `npm run build` no
  compilaba desde el commit `5b54796`. Ahora usa `playCrystalResonance()`.

### 5. Verificación

- `node --check bridge_content.js` ✅
- `npm run typecheck` ✅ (0 errores)
- `npm run build` ✅ — chunk nuevo `LoopDeclaracionesScreen.*.js` (~51 kB).

### Pendiente para la próxima

1. **Probar el bucle real de noviembre**: los 3 de la corrida del 3-nov no
   subieron porque faltaba el `anon key` de Supabase. Antes de una corrida de
   47, revisar que la clave anon esté cargada en la extensión.
2. **HUD de la extensión**: el usuario pidió que, cuando el bucle ya está
   corriendo, el flotante deje de estorbar (colapsar a una pastilla mínima) y
   que en la pantalla de declaraciones no aparezca salvo que falte declarar.
3. **Vista para el cliente** (no contador) del expediente, animada y en
   lenguaje simple: hoy el dossier está pensado para el contador.
4. Costos: no se agregó nada de R2/Supabase pago. Todo lo nuevo vive en
   `localStorage` (tiempos, modo, selección), así que no suma egress.

---

## 📌 PEDIDO DEL USUARIO PARA LA PRÓXIMA SESIÓN (06-nov-2026, antes de cerrar)

> El usuario cierra la sesión acá. Dicho con sus propias palabras, sin
> reinterpretar (mismo criterio que `santiagocordova-main/.agents/AGENTS.md`
> §6): *«ya toca declarar estos últimos meses, a trabajado perfecto, ahora
> mejoramos la categorización aún más de las facturas de compras, eso nada
> más ahora, veo mucha incoherencia en lo más de hacer un proceso en bucle,
> eso quería mejorar el flujo, la interacción con los botones, y tal vez
> nuevas y buenas funcionalidades, o sea pulir, y qué decir del diseño, me
> mostraste buenos gráficos pero nada sigue igual que el mes pasado»*.

Tres pedidos concretos, en el orden en que los dijo:

1. **Mejorar la categorización de las facturas de compras** — el laboratorio
   de proveedores / crédito tributario (§7 · §0b.1 de `.agents/AGENTS.md`).
   El cimiento y el 502/512/522 ya están cableados; lo que falta es criterio
   contable (el mapa CIIU × actividad del cliente → crédito), no código. Es
   el punto de partida natural de la próxima sesión.
2. **"Mucha incoherencia en el proceso en bucle"** — ✅ **auditado y
   atacado el mismo 06-nov-2026**, después de dejar escrito este pedido. Se
   encontraron 5 hallazgos reales (fork dedicado, no solo lectura rápida) y
   se arreglaron los 3 de impacto alto/crítico: (1) el contador "cliente
   N/M" avanzaba aunque el usuario hubiera pedido pausar justo en la
   transición entre clientes (`avanzarA()` sin guarda, pisando siempre a
   `avanzarIndice()` que sí la tenía); (2) el botón "⚡ INICIAR BUCLE" del
   cockpit de login armaba su propia cola a mano, distinta a la que arma el
   botón ▶ del HUD — el mismo botón conceptual podía declarar con criterios
   distintos según desde dónde se apretara (ahora los dos usan
   `armarCola()`/`arrancarLote()`); (3) una de las 4 ramas de
   `handleBatchNextClient()` no sincronizaba el índice del semáforo.
   De los otros 2: el `confirm()` del botón ▶ se dejó a propósito (es el
   único gate explícito antes de un lote de decenas de declaraciones
   reales, a diferencia de los `confirm()` ya sacados que bloqueaban pasos
   automáticos); el "botón ▶ con 3 significados" resultó ser un falso
   positivo — ya cambia de ícono/color/tooltip según el estado.
   Commits `3b74d88` y `ab42531`. Todo verificado en vivo (no solo lectura
   de código) y con un segundo revisor independiente.
3. **Diseño: "nada sigue igual que el mes pasado"** — se le mostró un mockup
   (Artifact) del login consolidado y dijo que le encantaba, pero lo que se
   implementó en código real fue más conservador que el mockup (se mantuvo
   toda la lógica existente del panel de anticipación, solo se le cambió la
   posición y se agregó un conector visual — nunca se reconstruyó visualmente
   al estilo del mockup). Ver la sesión completa de hoy más abajo para el
   detalle de qué cambió de verdad y qué quedó solo como propuesta visual.

**Para la próxima sesión**: no asumir que "ya se mejoró la interfaz" porque
se tocó el popup — el usuario la sigue viendo "igual que el mes pasado" en
su uso real. Hay una desconexión entre lo que se verificó con capturas
puntuales (login, popup) y lo que el usuario percibe al usar la herramienta
de punta a punta para declarar. Antes de seguir "puliendo" sin rumbo,
conviene pedirle que muestre en vivo (captura o pantalla compartida) el
flujo del bucle completo, paso a paso, para ver dónde está la incoherencia
que él ve y que esta sesión no encontró por su cuenta.

---

## 🏆 2₈ · HITOS DE HOY (05/06-NOV-2026) — sesión continua, cruzó medianoche

> Todo lo de abajo es la MISMA sesión de trabajo (arrancó el 05-nov
> verificando el período de octubre antes de una corrida real, siguió el
> 06-nov con el popup). 9 commits en `extension/nueva-luz-control-bucle`,
> todos con `node --check` + build + suite completa (891 comprobaciones)
> verificados en verde antes de cada uno. Ningún push — el usuario sube a
> GitHub a mano desde GitHub Desktop.

### Lo que se verificó antes de la corrida real de octubre

- `SriLoop.periodoPorDefecto()` (la función real que usa el lote) calculado
  contra la fecha real del sistema: resuelve a octubre 2026 sin ambigüedad.
- Build sincronizado con `src/`, suite completa en verde.
- Se recomendó una prueba piloto con 2-3 clientes antes de los 47 — no hay
  evidencia en esta sesión de si el usuario la hizo.

### Bug crítico encontrado y corregido: `scLog` pisado por el objeto `log`

La Tanda 0/1 de seguridad (claves R2 fuera del repo, `host_permissions`
acotados, bridge con validación, logging con niveles, tests headless) venía
de una sesión anterior sin commitear. Al compilarla y correrla, **colgaba
los bancos `iva5` y `catastro`**: `window.scLog = log` pisaba la función
`scLog` con el objeto logger bajo el mismo nombre — la misma trampa que ya
documenta el §9d de `.agents/AGENTS.md` (nunca envolver una función
top-level en `window.<mismo nombre>`). Corregido quitando esa línea; ambos
nombres ya son globales por ser top-level en el bundle concatenado.
Commit `5046ab6`.

### Tanda 2: el ruido de la consola, los `catch` mudos y el piso de legibilidad

- **Los 611 `console.log` del bundle pasaron por el logger**: 495 quedaron en
  `log.debug` (sólo con 🐞 Diagnóstico), 99 en `log.info` (hitos), y los
  `console.warn`/`console.error` existentes se enrutaron a `log.warn`/
  `log.error` para que también queden en el buffer de 300 líneas. El único
  `console.log` que queda es el banner de arranque, que corre antes de que
  exista `log` (usarlo ahí sería un `ReferenceError` por TDZ).
- **Los 30 `catch` vacíos de `src/` dejaron de ser mudos sin cambiar de
  comportamiento**: cada uno lleva un comentario que dice por qué se ignora
  (p. ej. «sin parche XHR: se pierde la captura, no el flujo»). No se agregó
  ruido a la consola ni se alteró ningún camino.
- **Piso de legibilidad en `instalarEstilosSC()`**: dentro de la interfaz de la
  extensión (isla, HUD, panel, saludo, pastillas), cualquier texto inline de
  9/9.5px sube a 11px y el de 10/10.5px a 11.5px; `.sc-rotulo` pasa de 9.5 a
  10.5px. Sólo se toca lo que está por debajo del piso y sólo dentro de lo
  propio: el formulario del SRI queda intacto. Se sumaron foco visible con
  teclado (`:focus-visible`), `prefers-reduced-motion` y antialiasing en los
  contenedores propios.
- **Runner más tolerante**: si el estado ya es final pero
  `window.__testResultado` todavía no está, reintenta hasta 5 s en vez de
  declarar falso negativo; con `DEBUG_RUNNER=1` imprime las transiciones de
  estado y, si falla, adjunta navegaciones y excepciones de la página.
- **Verificación**: `npm run check` (sintaxis de los 7 módulos + suite) y
  **891 comprobaciones, todas verdes**. Build **`3.1.0+20261106.1745`**.

### Auditoría de períodos mal archivados — corrida real contra Supabase

`auditarPeriodosSospechosos()` corrida con un script Node que lee Supabase
directo (sin abrir el portal): 139 clientes, 1185 declaraciones, 3
candidatos. **1 confirmado**: CHAVEZ CORDOVA GUIDO ERMEL tiene un registro
fantasma `2023-08` (con PDF real) además del correcto `2026-08` — nunca se
limpió. **2 descartados** a mano: RUC que empieza casualmente con "2026",
coincidencia de dígitos, no el bug. No se tocó la base — queda pendiente que
el usuario decida si borra el fantasma. Commit `217bd63`.

### El login del SRI: de dos superficies compitiendo a una consolidada

Una auditoría de diseño (agente `hud-design-reviewer`) encontró que el login
mostraba DOS superficies flotantes completas haciendo casi lo mismo: el
cockpit "Dynamic Island" (`renderLoginCockpit`, `03_ingreso_y_sesion.js`) y
el panel de anticipación (`renderAnticipationWidget`, `01_utilidades_y_pdf.js`).
Además, el cockpit **ignoraba `extensionDespierta()`** y precargaba RUC y
clave real de un cliente aunque la extensión estuviera dormida — el mismo
riesgo de seguridad que el modo 💤 (§9c) ya había resuelto para la barra y
el panel, reintroducido acá. Y usaba un `confirm()` bloqueante en "omitir
cliente" (prohibido por el proyecto: congela una corrida desatendida).

Se evaluó reconstruir visualmente el panel de anticipación al estilo de un
mockup aprobado por el usuario (isla + panel expandido con conector), pero
se descubrió que ese panel es un centro de gestión real de ~500 líneas (3
pestañas, selector de período, ver/copiar/editar clave por cliente,
declarar 1-clic) — reescribirlo hubiera significado recrear lógica ya
probada sin necesidad. Se optó por un cambio más conservador: el panel ya
no se monta solo (antes se creaba cada ~2.5s con la web sincronizando, sin
que nadie lo pidiera), queda anclado debajo de la isla en vez de en otra
esquina, y se le agregó un conector visual (triángulo) para que se lea como
una sola superficie. **Esto es más modesto que lo que mostraba el mockup**
— ver el pedido del usuario arriba. Commits `5656046`, `0addb14`, `570298c`.

### El popup: la interfaz que el usuario realmente mira

Confusión larga en esta sesión: el usuario pensaba que el "cockpit de
login" y el popup de la barra de Chrome eran la misma interfaz. Son
archivos completamente separados (`popup.html`/`popup.js` vs. lo inyectado
en `srienlinea.sri.gob.ec`). Causa raíz de "recargo y no veo nada distinto":
el pie del popup tenía **"v3.2.0" escrito a mano en el HTML**, congelado
desde hace tiempo, sin ninguna conexión al código real ni al manifest.
Commit `04cf815`.

Auditoría completa del popup (mismo agente), con 2 bugs reales de alto
impacto:
- Un cliente **dado de baja** conservaba el botón "▶ Ingresar" totalmente
  funcional — un clic armaba una sesión real y un lote para alguien que ya
  no es cliente.
- "✏️ Editar/Agregar clave" no hacía nada en las pestañas "Otros" y "Bajas"
  (buscaba el cliente en la lista equivocada), sin aviso ni error.
Commit `d42961f`.

Reducción de sobrecarga de controles (el mismo tratamiento que ya se le
dio al HUD del portal con el cajón 🧰, nunca aplicado al popup): la clave
manual colapsada detrás de un enlace, "Quitar todos"/"Modo clásico" detrás
de un menú "⋮", y el bloque de "Orden de meses" cerrado por defecto. Una
segunda pasada del revisor encontró que ese menú `⋮` se superponía
físicamente a la fila de pestañas — un clic en "Completados" con el menú
abierto podía disparar "Quitar todos" por accidente. Arreglado con un
overlay que absorbe ese clic. Commits `3936951`.

Panel de "Modo Auto" que no se actualizaba al pausar/reanudar un lote ya
corriendo (solo se repintaba en 1 de 4 casos posibles), más limpieza de
2 restos de código muerto. Commit `56e9b77`.

**Todo lo de esta sección se verificó en vivo** (navegador real con mocks
de `chrome.runtime`/`chrome.storage`, no solo lectura de código) antes de
cada commit — screenshots y pruebas programáticas en la conversación.

---

## 🏆 2₇ · HITOS DE HOY (05-NOV-2026)

### 1. El 522 dejó de frenar el envío: el IVA de lo que va sin derecho a crédito

- **El error real** (caso `PEREZ LOPEZ FELIX MANUEL`, RUC `0701694226001`,
  octubre 2026): el bot escribía `502 = 11.73` y `512 = 11.73`, pero dejaba
  `522 = 0.00`. El SRI pinta ese input de rojo y **no deja pasar de pantalla**.
  El IVA correcto era `1.76` — el 15% de la base apartada.
- **Por qué el sugerido no salvaba**: `concepto1276.sugerido` (casillero 565)
  vino en `0.00`; no sirve de rescate cuando la base es distinta de cero. El
  campo que hay que escribir es `concepto1480` (el input rojo del 522).
- **Lo construido**: `ivaDelBloqueSinCredito()` calcula el IVA real de las
  facturas apartadas; `leerSugeridoEnFila()` usa el sugerido **sólo si es
  positivo**; PASO 2.2 escribe 502 → 512 → 522 y registra de dónde salió cada
  número. Si no hay forma honesta de saber el IVA, va a `iva_sin_ubicar` y el
  cierre mágico frena en vez de inventar un impuesto.
- **Verificación**: `credito.html` 45 → 70 comprobaciones (incluye el caso real
  y el sugerido en cero). Build **`3.1.0+20261105.1014`**.

### 2. Cada cliente tiene su perfil de proveedores — y la web lo ve

- **El problema**: `vistoEn` contestaba «¿alguna vez le facturó?», no «cuánto,
  cuándo y a qué tarifa». El perfil del cliente mostraba una lista de nombres,
  y correr la extracción dos veces —tabla y después TXT— **duplicaba** montos.
- **Lo construido**:
  - `registrarLote(lista, clienteRuc, periodo)` guarda una **foto por período**
    en `p.clientes[ruc].periodos[YYYY-MM]` (`facturas` / `notasCredito` con
    base, IVA, total, tarifas y veces). La foto **reemplaza**, no acumula: el
    doble conteo desapareció.
  - `deCliente()`, `perfilDeCliente()` y `sugerencias()`: proveedores del
    cliente con montos y períodos, «nivel de perfil» (0–100: clasificados 50,
    actividad 25, montos 15, período 10) y pistas para clasificar.
  - La **nota de crédito resta** de la base y del IVA (`_recalcularCliente`).
  - HUD 🏷️: todos los proveedores del cliente (histórico incluido), plata del
    período vs. histórica, banda de nivel y una línea `💡` por fila. Tope 80.
  - Puente a la web: `bridge_content.js` responde `SRI_REQUEST_CLIENT_PROVIDERS`
    con `sc_proveedores_cliente_<ruc>` y refresca al cambiar `sc_proveedores`.
    `SupplierCatalogService.getClientProviders()` lo lee y `ProfileTab` lo pinta
    con el nivel y la lista completa («Ver los N proveedores»).
- **Regla que no se tocó**: las pistas **no deciden**. Lo que marcó el contador
  no lo pisa ninguna sugerencia; sin clasificar, la compra va donde iba antes —
  nunca al 502 «por las dudas».
- **Verificación**: `proveedores.html` 88 · `credito.html` 70 · suite completa
  **888 comprobaciones, todas verdes**.

### 3. Tanda 0 y 1: la extensión dejó de llevar secretos encima y los tests dejaron de ser manuales

- **Claves R2 fuera del repositorio**: `shared_config.js` ya no contiene
  `R2_ACCESS_KEY_ID` ni `R2_SECRET_ACCESS_KEY`. Van vacías y se cargan en
  Ajustes → «Access Key ID de R2» / «Clave secreta de R2», que las guarda en
  `chrome.storage.local` (el service worker ya las prefería). La subida por
  Worker sigue igual; la directa a S3 queda deshabilitada hasta cargarlas.
- **`host_permissions` estrechados**: fuera `*.supabase.co`, `*.workers.dev`,
  `*.r2.cloudflarestorage.com` y `*.r2.dev`; quedan el proyecto exacto de
  Supabase, el Worker del proyecto, el host exacto del bucket y el dominio
  público de R2. Un comodín le daba a la extensión permiso sobre la cuenta de
  almacenamiento de cualquiera.
- **Bridge endurecido**: `bridge_content.js` valida forma y topes de lo que
  llega por `postMessage` (RUC de 13 dígitos, claves ≤128 caracteres,
  500 clientes por lote / 2000 por matriz). No autentica —imposible entre
  página y content script— pero un payload roto ya no deja el lote en un
  estado raro ni llena el almacén.
- **Registro con niveles**: `SC_LOG` / `log.debug|info|warn|error` en
  `01_utilidades_y_pdf.js`, con las últimas 300 líneas en memoria
  (`scLogBuffer()`). El detalle ruidoso (latido, guard de visibilidad, ojo de
  halcón, detección por topbar) sólo sale con el interruptor
  **Ajustes → 🐞 Diagnóstico** (`sc_debug`), que se guarda al instante.
- **Tests headless**: `tests/index.html?auto=1` deja el veredicto en
  `window.__testResultado` y `tests/run.mjs` lo corre en el Chrome/Edge ya
  instalado (CDP sobre el WebSocket nativo de Node, sin dependencias nuevas).
  `npm test` sale 0/1 y sirve para CI; `npm test -- --headed` muestra el
  navegador. `npm run check` valida sintaxis de todos los módulos y corre la
  suite. `npm run build:dev` compila sin minificar (el stack queda legible).
- **Verificación**: suite completa **891 comprobaciones, todas verdes** en
  Chrome headless (57 s); `subidas.html` 30 (incluye que los comodines ya no
  estén). Build **`3.1.0+20261105.1100`**.
- **Deuda anotada, no resuelta**: las contraseñas SRI siguen en texto plano en
  `sri_active_credentials`, `sc_clients_history`, `sc_clients_cache`,
  `auto_batch_queue`, `sc_loop.cola` y `pending_sri_autofill`; están
  entrelazadas con la cola del lote y un cambio apurado rompe el login. Y las
  claves R2 viejas hay que **rotarlas en Cloudflare** y purgarlas del historial
  de git: las dos cosas requieren acción del usuario.

---

## 🏆 2₆ · HITOS DE HOY (04-NOV-2026)

### 1. El crédito tributario de las compras dejó de ser decorativo: 500/510 vs 502/512

- **El problema real**: en 🏷️ se podía marcar un proveedor como «sin derecho a
  crédito» desde el 06-sep, y **no pasaba nada**. `llenarCompras()` escribía
  todo el 15% en 500/510 y el 502/512 no se usaba nunca. Un botón que no hace
  nada es peor que no tenerlo: hace creer que el dato ya está declarado.
- **Lo construido** (detalle en `.agents/AGENTS.md` §0b.1):
  - `Proveedores` guarda la decisión **por cliente** (`porCliente`) además del
    criterio general, y la resuelve con tres estados (`true` / `false` /
    **`null`**). Nuevos: `creditoDe`, `mapaCredito`, `todos`,
    `olvidarClasificacion`, `_resolver`.
  - `CreditoCliente` (`sc_credito_cliente`): el flag `soloCero` —«vende sólo al
    0%»: salud, educación, transporte— manda todas sus compras gravadas al 502
    de una sola vez (razón #4 del criterio del contador, AGENTS §12).
  - `calcularResumen()` devuelve `detalle15` / `detalle5`: emisor, base e IVA
    por comprobante. De las mezcladas va **sólo la parte gravada**.
  - `repartirCreditoCompras()` (función pura) y `repartirComprasPorCredito()`:
    deciden cuánto va sin derecho. **Nunca** mueven lo que nadie clasificó.
  - `llenarCompras()`: `500/510 = total − sin derecho`, y `502/512 = lo
    marcado` (el 5% sin derecho también entra al 502). Si el 502 no está en
    pantalla, **no** manda esa plata al 500 —eso inflaría el crédito—: anota
    en `iva_sin_ubicar` y el cierre mágico frena el envío.
  - Panel 🏷️: lista por cliente, lo del período primero, **vista previa en
    dinero** (`$X → 500/510 · $Y → 502/512`), interruptor «vende sólo al 0%» y
    `↺` para deshacer una clasificación.
- **Arreglo colateral**: `sri_ultimo_arqueo_compras` se guardaba **en ceros**
  (leía `resumen.baseTotal`, `iva15.base`, `tarifaCero`, campos que no
  existen). Ahora sale de los tres baldes reales.
- **Verificación**: `node --check` en los 7 módulos · build
  **`3.1.0+20261104.2103`** · bancos: `credito.html` nuevo (45),
  `proveedores.html` 58 → 88, `iva5.html` 194 (se actualizó su expectativa de
  la botonera: el 🗓 `slh-periodo` ya existía en `src` y el bundle viejo no lo
  tenía — el banco pasaba por desactualizado, no por sano).
  **Suite completa: 24 bancos, 863 comprobaciones, todas verdes.**
- **Lo que falta para cerrarlo del todo**: el mapa fino *CIIU del proveedor ×
  actividad del cliente* («¿una ferretería es insumo de esta actividad?»). Hoy
  lo responde el contador marcando proveedor por proveedor; el flag `soloCero`
  cubre el caso masivo.

---
## 🏆 2₅. HITOS DE HOY (14-OCT-2026)

### 1. Blindaje Triple Anti-Bucle en Auto-Login y Cierre Limpio de Sesión
- **Caso Real**: Cliente *Delgado Quito Alejandro Sebastián* (RUC `0706687233001`). El usuario presionó el botón naranja de declarar septiembre en el perfil web; el asistente detectó que la declaración ya existía (Sustitutiva), fue a *Consulta de declaraciones*, descargó el PDF oficial, lo subió a R2 y Supabase (`clients.declaration_history`), pero al cerrar sesión rebotaba a `inicio/NAT` y Keycloak volvía a loguearlo en bucle infinito hacia Comprobantes Recibidos.
- **Causa Raíz Diagnosticada**:
  1. La extensión en el navegador corría un build antiguo (`build 3.1.0+20261006.1734`) sin los cortes de lote aplicados el 13 de octubre.
  2. En [03_ingreso_y_sesion.js](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/src/03_ingreso_y_sesion.js), el filtro de parada en la pantalla de login solo evaluaba `items.pending_sri_autofill?.isBatch`. Las corridas manuales/individuales (`manual: true`) quedaban desprotegidas: al aterrizar en `inicio/NAT`, la extensión hacía clic automático en "Iniciar sesión" aunque el período ya estuviese declarado.
  3. Al salir de `ejecutarRecuperacionComprobante` o `handleBatchNextClient`, `cerrarSesionSRI()` se invocaba sin `force = true`, activando el guard `LOGOUT PROTEGIDO` que no purgaba la sesión ni las credenciales.
- **Blindajes Implementados**:
  - **Blindaje 1 (Ya Declarado)**: Si `SriAuditor.yaFueDeclarado(clientRuc, targetPer)` es `true`, en la pantalla de login se descarta el autofill inmediatamente y se cancela cualquier clic de ingreso.
  - **Blindaje 2 (Semáforo Inactivo)**: Si `!(await SriLoop.puedeAvanzar())` y no es `soloEstarAdentro`, se purgan credenciales y se aborta el auto-login tanto en lote como individual.
  - **Blindaje 3 (Sesión Consumida)**: Si `haEntradoAlPortal: true` y no hay una acción pendiente en curso, no se vuelve a inyectar la credencial.
  - **Cierre Forzado**: `cerrarSesionSRI(true)` se garantiza con `force = true` al completar lote o comprobante individual.
  - **Sincronización en Web**: [ProfileTab.tsx](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/santiagocordova-main/components/features/ClientDetail/tabs/ProfileTab.tsx) ahora consulta tanto `declarations` como `declaration_history` para reflejar al instante el comprobante guardado y cambiar el botón naranja a estado "Al Día / Escritorio SRI".
- **Compilación Validada**: Build `3.1.0+20261014.0945` generado con éxito tras pasar validaciones de sintaxis `node --check`.

---

## 🏆 2₄. HITOS ANTERIORES (13-OCT-2026)

### 1. Extractor de Documentos sin Declarar (Semestral, Anual o Mensual) con Cero Tokens
- **Objetivo**: Extraer totales y desglose de comprobantes recibidos (Facturas, Retenciones, Notas de Crédito) para semestres pasados (ej. 1er Semestre 2021), año completo o mes específico, sin consumir tokens LLM y sin disparar la automatización de declaración.
- **Detección Automática de Cliente**: Reconoce al contribuyente en el portal mediante `identificarClienteActual()` cruzando sesión activa con Supabase y DOM del SRI.
- **Control de Planta y Flotante**:
  - Chip de planta interactivo `#sri-plant-extractor-chip` inyectado en `comprobantesRecibidos.jsf`.
  - Botón `#slh-extractor` (📥) en el cajón 🧰 del HUD flotante.
  - Panel interactivo `#slh-extractor-panel` con selector de año (desde 2026 hasta 2018), alcance (`sem1`, `sem2`, `annual`, `monthly`, `current_table`), mes y checkboxes de documentos.
- **Cero Tokens & Blindaje Anti-Declaración**:
  - Parámetros `onlyExtract: true`, `autoDeclaration: false`, `sri_auto_mode: false`.
  - Intercepción en `FIN_TURBO` y `FIN_TURBO_BULK` en [03_ingreso_y_sesion.js](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/src/03_ingreso_y_sesion.js) para detener cualquier flujo de navegación a formulario IVA, avance de lote o cierre de sesión tras la extracción.
- **Guardado en Perfil del Cliente**:
  - Función `guardarReporteExtraccionEnPerfil(reportData)` en [01_utilidades_y_pdf.js](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/src/01_utilidades_y_pdf.js) que persiste en `sc_declaraciones_locales` y actualiza `clients.declaration_history` en Supabase vía `PATCH` sin sobrescribir datos ajenos.
  - Botón interactivo `💾 GUARDAR EN PERFIL` dentro del modal maestro [showBulkEliteToast](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/src/07_navegacion_sri.js) y en el panel del extractor.

---

## 🏆 2₃. HITOS ANTERIORES (11-OCT-2026)

### 1. Auto-Login Instantáneo en Facturador Zifact (`https://zifact.com/login`)
- **Web App (`santiagocordova-main`)**:
  - Enlaces actualizados en [FacturadoresScreen.tsx](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/santiagocordova-main/screens/FacturadoresScreen.tsx), [FacturadorEditModal.tsx](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/santiagocordova-main/screens/FacturadorEditModal.tsx), [FacturadoresSettingsSection.tsx](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/santiagocordova-main/screens/FacturadoresSettingsSection.tsx) y [SalesComboModal.tsx](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/santiagocordova-main/screens/SalesComboModal.tsx).
  - Botón táctico `⚡ Zifact Auto-Login` en tarjetas de facturación con despacho vía puente a la extensión y fallback por URL codificada.
- **Extensión (`SC TaxPilot PRO`)**:
  - Host permission y content script autónomo [zifact_autologin.js](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/zifact_autologin.js) registrado en `manifest.json`.
  - Inyección reactiva y segura de `#login-username`, `#login-password` y submit automático en `.login100-form-btn`.

### 2. Motor de Auditoría de Progreso (`SriAuditor`) y Blindaje Anti-Bucle
- **Módulo `SriAuditor` ([02_servicios_y_memoria.js](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/src/02_servicios_y_memoria.js))**:
  - Trazabilidad estructurada de hitos persistida en `SafeStorage.sc_auditor_progreso`: `1_INICIADO` → `2_FACTURAS_EXTRAIDAS` → `3_FORMULARIO_LLENADO` → `4_DECLARACION_ENVIADA` → `5_COMPROBANTE_CAPTURADO` → `6_COMPROBANTE_SUBIDO` → `7_COMPLETADO`.
  - Normalizador de período blindado contra cadenas (`'2026-08'`) u objetos (`{ year, monthIndex }`), erradicando claves corruptas `undefined-NaN`.
- **Blindaje del Lag de Perfil del SRI ([03_ingreso_y_sesion.js](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/src/03_ingreso_y_sesion.js))**:
  - El perfil de Angular del SRI tarda 15 a 30 minutos en actualizar la obligación tras presentar una declaración.
  - La extensión consulta `SriAuditor.yaFueDeclarado(ruc, periodo)` antes de aceptar la sugerencia del perfil o relanzar `turbo_step1_facturas`. Si ya fue declarada, bloquea la extracción y si falta comprobante redirige limpiamente a Consulta de Declaraciones (`recuperar_comprobante`).
- **Captura y Respaldo de Comprobante ([06_panel_interfaz.js](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/src/06_panel_interfaz.js) y [01_utilidades_y_pdf.js](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/src/01_utilidades_y_pdf.js))**:
  - `extraerCepDePantalla()`: captura el código CEP oficial en pantalla de confirmación.
  - `asegurarDescargaComprobanteNativo()`: dispara el botón nativo `#frmFlujoDeclaracion:btnDescargarComprobante`.
  - Integración en `syncDeclarationToSupabase` con `credentials: "include"` y marcado de `COMPROBANTE_SUBIDO` y `COMPLETADO` en `SriAuditor`.

### 3. Garantía del Comprobante Oficial del SRI y Optimización de Almacenamiento (Ahorro de Datos y Evitar Pagos)
- **Eliminación Total de Fallback a Comprobante de Prueba ("generateValidPdfBase64")**:
  - En el pasado, si `realPdf` tardaba en capturarse, el bot generaba un PDF sintético con jsPDF y número ficticio (`873083...`), subiéndolo como comprobante.
  - Se eliminó completamente este reemplazo: **NUNCA** se sube un comprobante de prueba/sintético. Solo se aceptan PDFs auténticos emitidos por el SRI (con sello, código de barras y CEP).
  - Si el PDF no se captura en el paso final, se registra sin comprobante (`comprobanteSubido: false`), detonando la recuperación limpia en *Consulta de declaraciones*, donde el SRI dispone del documento genuino presentado.
- **Blindaje Estricto de Contaminación Cruzada**:
  - `setActiveWorkflowClient(ruc, period)` fija el cliente y período activo de forma determinista en `handleBatchNextClient()`, `SriLoop.prepararCliente()`, `bajarTodosLosComprobantes()` y `recuperar_comprobante()`.
  - Almacenamiento de PDF valida `capturedPdfRuc === ruc` y `capturedPdfPeriod === canonicalPeriod`; cualquier discordancia purga inmediatamente la memoria con `clearCapturedPdf()`.
- **Ahorro de Datos en Supabase y Base de Datos PostgreSQL**:
  - En `proof_file`, la propiedad `content` se mantiene siempre en `null` (en vez de Base64 de megabytes) porque el documento ya reside en Cloudflare R2 ($0 egress) o Supabase Storage.
  - Sanitización automática del historial previo (`sanitizedExistingHistory`), removiendo cadenas Base64 antiguas cuando ya existe URL pública.
  - Token Saver: comprobación `HEAD` en Supabase Storage verificando tamaño mayor a 4000 bytes para evitar re-subidas innecesarias sin aceptar archivos de 0 bytes.
- **Protección contra Pagos Sorpresa del SRI**:
  - Blindaje reforzado: si `totalValor > 0` o se detecta saldo por pagar, la extensión **NUNCA** envía la declaración. Guarda el borrador en el portal, notifica al usuario con aviso persistente (`sc_declaraciones_por_pagar_aviso`) y registra en Supabase como `status: "por_pagar"`.

---

## 🏆 2₂. HITOS ANTERIORES (02-OCT-2026)

### 1. Rebranding Ejecutivo Oficial: `⚡ SC TaxPilot PRO`
- **Implementación**:
  - Extensión renombrada a `⚡ SC TaxPilot PRO — Declaración IVA & Robot SRI` en [manifest.json](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/manifest.json), [popup.html](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/popup.html) y [options.html](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/options.html).
  - Títulos del HUD flotante y la minibar en portal SRI actualizados a `SC TAXPILOT PRO` en [03_ingreso_y_sesion.js](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/src/03_ingreso_y_sesion.js) y [01_utilidades_y_pdf.js](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/src/01_utilidades_y_pdf.js).
  - Telemetría en vivo del Dashboard web actualizada a `SC TaxPilot PRO · En Línea` en [AdminDashboardScreen.tsx](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/santiagocordova-main/screens/AdminDashboardScreen.tsx).
  - Verificado: `build/content.js` compilado con éxito (código de salida 0).

### 2. Auditoría Pre-Vuelo y Blindaje de Lote para Septiembre 2026
- **Resultados de la base de datos (Supabase)**:
  - Total clientes régimen IVA Mensual: **58**.
  - **55 clientes con clave operativa listos para declarar** el período `2026-09`.
  - **3 clientes omitidos automáticamente sin riesgo** (por falta de contraseña): `VERA PALADINES MARIUXI EDITH` (RUC `0918013715001`), `Roberto Santiago Córdova Ramirez` y perfil de prueba.
  - Blindaje anti-colisión activo: `SriLoop` secuencial, purga de `GhostMemory` entre contribuyentes y cierre automático de sesión en Keycloak.
### 3. Modal Flotante de Lujo para Notas de Venta & Pulsos de Telemetría Web en Tiempo Real (Costo $0)
- **Implementación**:
  - **Ventana Modal Flotante de Notas de Venta ([07_navegacion_sri.js](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/src/07_navegacion_sri.js))**:
    - Tamaño amplio de 520px centrado con overlay `backdrop-filter: blur(18px)`.
    - Estética Obsidian & Emerald Glow, tipografía monospace grande para montos ($ 508 y # 117).
    - Temporizador inteligente con barra progresiva y congelamiento automático mientras el usuario escribe.
    - Soporte completo de teclado: `Enter` para guardar, `Esc` para «No tuvo», `+` para +1 min adicional.
  - **Pulsos de Telemetría Web ⇄ Robot ([02_servicios_y_memoria.js](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/src/02_servicios_y_memoria.js), [bridge_content.js](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/bridge_content.js), [AdminDashboardScreen.tsx](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/santiagocordova-main/screens/AdminDashboardScreen.tsx))**:
    - Cada avance del robot emite `sc_telemetria_pulso` a costo $0 (0 tokens, 0 egress).
    - `bridge_content.js` retransmite por `window.postMessage`.
    - El Top Stripe del Dashboard web renderiza en vivo a qué cliente está declarando y en qué paso (`⚡ MACHUCA · Facturas 15% (1/55)`).

### 4. Pregunta Crítica del SRI: «¿Requiere informar valores en su declaración de este período?»
- **Problema resuelto**:
  - Cuando un contribuyente no tiene ventas/facturación electrónica en el período, el SRI presenta la pregunta con **NO** marcado por defecto en PrimeFaces (`.ui-state-active` con `.ui-icon-bullet`).
  - Al pulsar "Ver formulario completo" dejando "NO", el SRI renderiza una pantalla reducida/en blanco sin casilleros (`concepto401`, etc.) y la automatización se colgaba esperando 15s.
- **Implementación**:
  - Creada la función `asegurarRequiereInformarValoresSi()` en [07_navegacion_sri.js](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/src/07_navegacion_sri.js).
  - Detecta la pregunta, verifica si "NO" está activo o "SÍ" inactivo, pulsa el radio visual de PrimeFaces, actualiza el input oculto con eventos `change`/`click` y espera la respuesta AJAX antes de abrir el formulario.
  - Conectada como candado de seguridad en el Paso 5 y justo antes del Paso 6 (apertura de formulario completo).

### 5. Resiliencia ante Desconexión o Caídas de Internet (Punto de Recuperación & Reanudación)
- **Implementación**:
  - En [02_servicios_y_memoria.js](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/src/02_servicios_y_memoria.js): `sc_ultimo_punto_recuperacion` persiste cliente actual, índice, total de la cola y último hito alcanzado. Creado `SriLoop.reanudarDesdeCorte()`.
  - En [bridge_content.js](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/bridge_content.js): persiste el pulso en `localStorage` y atiende la acción `SRI_RESUME_BATCH`.
  - En [AdminDashboardScreen.tsx](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/santiagocordova-main/screens/AdminDashboardScreen.tsx): si la conexión se interrumpe durante un lote, el radar cambia a advertencia ámbar interactiva (`⚠️ Interrumpido: Cliente (X/Y) · ▶ Reanudar`) y permite reanudar el lote con un solo clic exactamente donde se quedó.

### 6. Límite de Años a Máximo 2 Años (2025 y 2026) y Rediseño Espacioso del Popup
- **Implementación**:
  - **Límite Temporal Estricto**: Limitados el selector de año, el cálculo de meses pendientes (`mesesPendientesDeCliente`), la detección de meses faltantes (`detectarMesQueFalta`) y el barrido histórico de comprobantes (`barrerTodosLosAnios`) a un piso mínimo absoluto de **2025** (solamente 2025 y 2026; nunca 2024 ni años anteriores).
  - **Diseño sin Solapamientos**:
    - Ancho del popup ampliado de 440px a **520px** en [popup.html](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/popup.html).
    - Tarjeta reestructurada con `.client-card-main` (info y RUC a la izquierda, botón `▶ Ingresar` a la derecha) y bloque `.orden-meses` a ancho completo abajo en [popup.js](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0/popup.js).
    - Erradicado cualquier solapamiento visual entre botones y datos de acceso.

---

## 🏆 2₁. HITOS ANTERIORES (28-SEP-2026)

### 1. Mesa de Despacho Inmediato en Dashboard (`AdminDashboardScreen.tsx`)
- **Implementación**:
  - Activada la pestaña principal `⚡ Despacho Inmediato` (`hubTab = 'despacho'`) como vista por defecto del Centro de Mando Ejecutivo.
  - Conmutador de periodicidad (IVA Mensual vs. IVA Semestral) y 4 filtros tácticos rápidos: `🚨 Vence Hoy / Urgentes`, `📄 Sin Comprobante PDF`, `💰 Por Cobrar`, `📋 Todos los Pendientes`.
  - Acciones tácticas integradas fila por fila:
    - `🚀 Declarar RPA`: envío directo del contribuyente a la extensión [Nueva Luz 3.0](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/extenciones%20web/01_Nueva_Luz_3.0) vía `sendBatchDeclarationToExtension`.
    - `📤 Subir PDF`: carga directa del comprobante oficial, asignación al período, marcado `Enviada` y apertura inmediata del modal de WhatsApp.
    - `💬 WhatsApp`: plantilla automatizada con honorario, período y estado.
    - `✓ Marcar Cobrado`: toggle en 1 clic.
    - `👁️ Expediente`: acceso directo al perfil del cliente.

### 2. Telemetría RPA en Vivo y Despacho Masivo
- **Implementación**:
  - Badge dinámico en el Top Stripe: `🟢 RPA Nueva Luz 3.0 · En Línea` con pulso de sincronización.
  - Botón de acción táctica `⚡ Lote RPA (N)` en la cabecera superior y dentro de la mesa de despacho para inyectar la cola de pendientes del día a la extensión en un solo clic.

### 3. Reorganización de la Navegación en 4 Hubs Funcionales (`Sidebar.tsx`)
- **Problema resuelto**: 22 opciones planas en el menú lateral generaban dispersión y desorden visual.
- **Implementación**:
  - Reestructurado `NAV_GROUPS` en [Sidebar.tsx](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/santiagocordova-main/components/layout/Sidebar.tsx) y propagado automáticamente a [MobileDrawer.tsx](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/santiagocordova-main/components/layout/MobileDrawer.tsx):
    1. **Operaciones Tributarias**: Dashboard (`home`), Declaraciones SRI (`declaraciones`), Directorio Clientes (`clients`), Firmas .P12 (`firmas`).
    2. **Facturación & Cobranza**: Cartera y Cobranza (`cobranza`), Facturación SRI (`sri_facturacion`), Caja Chica TPV (`caja_chica`), Facturadores (`facturadores`), Cotizaciones (`cotizaciones`), Refinanciación (`refinanciacion`), Licencias (`licencias`).
    3. **Taller & Comercial**: CRM Embudo (`crm_pipeline`), Tienda Web (`web_orders`), Tareas (`tasks`), Agenda (`calendar`), 3D Studio (`3d-studio`).
    4. **Sistema & Auditoría**: Reportes IA (`reports`), Auditoría (`audit_log`), Ajustes (`settings`), Servicios (`services`).
- **Verificación**: `npm run build` finalizado con éxito (código de salida 0).

### 4. Despacho de Lotes Inteligente con Auditoría de Credenciales SRI (`AdminDashboardScreen.tsx`)
- **Problema resuelto**: Contribuyentes con contraseñas no válidas, caducadas o rechazadas (caso emblemático **LABANDA ARMIJOS**, con clave caducada en el SRI) o sin contraseña entraban al lote de RPA causando fallos de sesión o riesgo de bloqueo en el portal SRI.
- **Implementación**:
  - **Botón `⚡ Lote RPA` con Telemetría**: Ahora exhibe en tiempo real cuántos clientes están listos vs. cuántos tienen problemas (`X listos · Y no válidos`).
  - **Sub-barra de Filtro de Credenciales**: Chips de acceso inmediato en la Mesa de Despacho: `Todas`, `🟢 Habilitados (X)`, `🔴 Con Problema (Y)`, `⚠️ No Vale Clave (Z)` y `⚪ Faltan (W)`.
  - **Insignia de Clave en Cada Fila**: Distintivo `🟢 Operativa` (verificada), `🔴 Rechazada`, `🟡 Caducada`, `⛔ Bloqueada`, o `⚪ Falta Clave`. Clic directo para abrir el actualizador sin salir de la mesa.
  - **Modal de Pre-Despacho Táctico (`⚡ Despacho Táctico Lote RPA`)**:
    - Tarjetas KPI: Desglose exacto de Habilitados, No Válidas/Caducadas y Faltantes.
    - Advertencia anti-bloqueo destacando a clientes como **LABANDA**.
    - Pre-selección inteligente: sólo los habilitados quedan marcados para envío por defecto.
    - Sub-pestañas en el modal (`Todos`, `🟢 Listos`, `🔴 Revisar`) y botones de corrección inmediata (`[🔑 Corregir Clave]`).
  - **Integración con [SriPasswordChangerModal.tsx](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/santiagocordova-main/components/features/SriPasswordChangerModal.tsx)**:
    - Enfoque automático al cliente seleccionado (`clientToFocus`).
    - Input para ingresar/pegar nueva clave manualmente y guardarla con 1 clic.
    - Actualización automática de `sriCredencial.estado = 'ok'` para limpiar estados de error previos (como el de LABANDA).
  - **Protección individual**: Al pulsar `⚡ Declarar RPA` en una fila con clave no válida, el sistema alerta de inmediato y abre el actualizador de credencial en lugar de lanzar una petición condenada al rechazo.
- **Verificación**: `npm run build` finalizado con éxito (código de salida 0).

---

## 🏆 2₀. HITOS ANTERIORES (22-SEP-2026)

### 1. Clientes con Inicio Posterior: "No Aplica" (`clientStartPeriod`)
- **Problema resuelto**: Clientes recién cambiados de contador (ej. **ANDRADE MALLA ANGEL GEOVANNI**, RUC `0705197481001`, `clientStartPeriod = "2026-09"`) salían como `🚨 Pendiente` en el reporte diario de Telegram y en la matriz para ciclos anteriores (`2026-08`).
- **Implementación**:
  - `isPeriodBeforeClientStart(clientStartPeriod, activeIvaPeriod)` implementada en `telegram-bot/src/database_ops.ts`.
  - `generateDailyOperationalReport()` excluye de pendientes a quienes inicien después y los desglosa en `• No Aplica (Inicio posterior): X clientes`.
  - Purgado el registro huérfano de `2026-08` en Supabase (`sri_declaraciones` y `declaration_history`).

### 2. Telemetría de Auditoría de Claves SRI con Fecha de Último Ingreso
- **Problema resuelto**: Saber con certeza qué claves funcionan y cuándo fue la última verificación real de la extensión Nueva Luz 3.0 en el portal.
- **Implementación**:
  - En `extenciones web/01_Nueva_Luz_3.0/src/01_utilidades_y_pdf.js`: en login exitoso (`ok`), guarda `perfil.sriCredencial = { estado: 'ok', ultimo_ingreso: new Date().toISOString(), marcado_por: 'Nueva Luz' }`. Recompilado `build/content.js`.
  - En `santiagocordova-main/services/sri.ts`: `isSriPasswordUpdated(client)` lee la telemetría y expone `Operativa` con fecha y hora (`dd/MM/yyyy HH:mm`), `Rechazada`, `Bloqueada`, `Caducada` o `Sin Clave`.
  - Badges visuales integrados en `ClientHeader.tsx`, `VirtualClientTable.tsx`, `TaxComplianceMatrix.tsx` y en el bot `/cliente <ruc>`.

### 3. Deudas de Años Anteriores vs. Año Actual en Cobranza y Declaraciones
- **Problema resuelto**: Clientes como **RAMIREZ ALVARADO ALEIDA MARLENE** tenían obligaciones por pagar de años anteriores (ej. `2025-12`) que quedaban ocultas en `CobranzaScreen` por el `slice(0, 6)` o en `TaxComplianceMatrix` porque la vista estaba fijada en `2026`.
- **Implementación**:
  - En `CobranzaScreen.tsx`:
    - Filtro `📅 Años Anteriores` con contador en vivo.
    - Desglose financiero en 4 métricas: Deuda Total, Año Actual, Años Previos (ámbar) y Días Máx Mora.
    - Banner interactivo con botón `⚡ Liquidar Años Anteriores ($XX)` para liquidar en 1 clic y sincronizar Supabase.
    - Scroller ampliado a 12 períodos (`slice(0, 12)`).
  - En `TaxComplianceMatrix.tsx`:
    - Filtro `📅 Años Anteriores` en la barra de herramientas.
    - En modo tarjetas (`cards`): banner ámbar con chips de cada período anterior adeudado, botón individual `✓`, clic para cambiar el año de la matriz a ese ciclo, y botón `⚡ Liquidar (N)`.
    - En modo matriz (`matrix`): tag `⚠️ N prev.` con tooltip de períodos adeudados.
- **Verificación**: `npm run build` en `santiagocordova-main` y `telegram-bot` exitoso con código 0.

### 4. Liquidación Global Masiva: "⚡ Liquidar Años Anteriores ($XX) De Una Sola"
- **Problema resuelto**: Poder liquidar de un solo clic todas las deudas u obligaciones acumuladas de años pasados en toda la cartera de clientes, sin tener que ir uno por uno.
- **Implementación**:
  - En `CobranzaScreen.tsx`:
    - `allPastYearsDebtsSummary` totaliza clientes, períodos adeudados (< 2026) y monto acumulado.
    - `handleLiquidateAllPastYears()` marca masivamente las declaraciones como `Pagada`, sincroniza Zustand y persiste en Supabase con `SupabaseService.upsertClient()`.
    - Botón `⚡ Liquidar Años Anteriores ($XX.XX) De Una Sola` en la barra superior de acciones y banner consolidado en la cabecera de la lista de cartera.
  - En `TaxComplianceMatrix.tsx`:
    - `allPastYearsDebtsTotalAmount` calcula el total consolidado de deudas pasadas de los clientes filtrados.
    - `handleLiquidateAllPastYearsGlobal()` ejecuta la liquidación en lote marcando como pagados los períodos y persistiendo en el store.
    - Botón global `⚡ Liquidar Años Anteriores ($XX.XX) De Una Sola` en la barra de herramientas y banner con botón de acción directa en la cabecera del modo tarjetas (`cards`).
- **Verificación**: `npm run build` en `santiagocordova-main` finalizado con éxito (código de salida 0).

### 5. Rediseño Táctico y Blindaje: "⚡ Sincronizar con Matriz"
- **Diagnóstico original**: El botón recorría la cartera y marcaba como `Pagada` cualquier declaración en estado `Enviada` o con comprobante PDF (`proof_file`), pero:
  1. Se ejecutaba a ciegas sin diálogo de confirmación ni recuento previo de dinero ($).
  2. Podía marcar como cobrados honorarios que el cliente todavía debía.
  3. No persistía atómicamente en Supabase (`SupabaseService.upsertClient`).
  4. No dejaba rastro de auditoría contable (`transactionId`).
- **Implementación mejorada**:
  - En `CobranzaScreen.tsx`:
    - `matrixSyncCandidates` calcula en tiempo real los clientes con declaraciones presentadas con comprobante pendientes de cobro, total de comprobantes y monto en dólares.
    - El botón en el header muestra en vivo: `⚡ Sincronizar con Matriz ($XX.XX · N)` o conmuta a chip esmeralda `⚡ Matriz al Día (0 pend.)`.
    - Modal Táctico `isSyncMatrixModalOpen` con desglose visual de clientes, períodos, insignias de comprobante PDF y honorarios pendientes.
    - Acción Dual:
      - `⚡ Liquidar y Cobrar Todo ($XX.XX)`: marca declaraciones como pagadas con `paymentMethod: 'Sincronización Matriz'`, `transactionId: SYNC-MATRIZ-...`, actualiza Zustand y respalda de inmediato en Supabase vía `SupabaseService.upsertClient()`.
      - `🔄 Solo Refrescar Datos Nube`: recarga datos de Supabase vía `store.loadFromDB()` sin alterar ningún estado de cobro.
- **Verificación**: `npm run build` en `santiagocordova-main` exitoso con código de salida 0.

### 6. Diagnóstico, Purgado en Supabase y Blindaje de Período Fiscal "MAY 2026" en Clientes Semestrales
- **Problema reportado**: Clientes semestrales tenían por error un registro y cobro de "Período Fiscal: MAY 2026".
- **Causa Raíz Identificada**:
  - El 8 de junio de 2026 (02:28 - 02:29 AM), un proceso masivo generó automáticamente declaraciones `2026-05` a 46 clientes.
  - 40 clientes eran legítimos mensuales de Régimen General.
  - Exactamente 6 clientes eran de frecuencia `Semestral` (`PINEDA SOLANO`, `SUMBA QUITO`, `ZHUMI ZHUMI`, `MOSCOSO GALARZA`, `MALLA MAYAGUARI`, `ANDRADE RODRIGUEZ`) + 1 cliente `Ninguno`/Renta (`MOROCHO YUNGA`).
  - En julio de 2026, los semestrales presentaron ante el SRI su `2026-S1` con PDF oficial y pago al día.
  - El registro fantasma `2026-05` (sin PDF) quedó huérfano; en SUMBA QUITO y MOSCOSO GALARZA figuraba como pendiente de pago, detonando deudas de "MAY 2026" en Cobranza y WhatsApp.
- **Acciones Ejecutadas**:
  - **Limpieza en Supabase**: Se purgó el registro `2026-05` huérfano de los 6 clientes semestrales y de MOROCHO YUNGA en `clients.declaration_history`. Los 40 clientes mensuales no sufrieron alteraciones.
  - **Blindaje en `CobranzaScreen.tsx`**: En `financialData`, `consolidatedClients` y `matrixSyncCandidates`, se implementó una regla que descarta períodos mensuales (`YYYY-MM`) sin comprobante oficial (`proof_file`) en clientes configurados como `Semestral` o `Popular`.
- **Verificación**: `npm run build` en `santiagocordova-main` exitoso con código 0.

### 7. Corrección de Error TDZ ('L' en Cobranza) y Rediseño Táctico del Directorio de Clientes
- **Problema 1 (Menú Cobranza)**: Crash en producción al ingresar a `CobranzaScreen`: `ReferenceError: Cannot access 'L' before initialization`.
  - **Causa Raíz**: `const getClientIvaFrequency` estaba declarada dentro del componente funcional pero debajo del hook `useMemo` de `financialData`. En el bundle de producción minificado por Rollup/Vite, las funciones declaradas con `const` dentro de closures sufren la Zona Muerta Temporal (TDZ) y son renombradas a identificadores de una sola letra (como `L`), detonando un error al evaluarse el hook antes de la inicialización de la constante.
  - **Solución**:
    - Hoisting de `getClientIvaFrequency(client: Client)` al alcance del módulo (`export function getClientIvaFrequency...`), blindando la función contra TDZ.
    - Corrección de sintaxis en `defaultBusinessProfile` (cierre `};` restablecido).
    - Desacoplamiento de ciclo de dependencias: se exportó `arePeriodsEqual` desde `services/complianceEngine.ts` y se importó directamente en `CobranzaScreen.tsx` y `TaxComplianceMatrix.tsx`.
- **Problema 2 (Directorio de Clientes)**:
  - **Diagnóstico**:
    - *Trampa del Directorio*: En `ClientsScreen.tsx`, al seleccionar la pestaña "Directorio Clientes" (`activeGroupTab === 'all'`), se forzaba incondicionalmente el renderizado de `ClientsDashboard` (limitado a 60 clientes en tarjetas estáticas), ignorando por completo el conmutador de Tabla / Tarjetas.
    - Falta de interactividad en botones de acción y ausencia de atajos de 1 clic para operaciones fiscales (WhatsApp, Bóveda, Facturar, Declarar, Copia de claves con telemetría, Pausar/Reactivar).
  - **Solución e Innovaciones**:
    - **Conmutador Tripartito de Vistas**: 📋 Tabla Detallada (`VirtualClientTable`), 🗂️ Tarjetas Tácticas (`VirtualClientList` con `ClientCard`), 📊 Panel Analítico (`ClientsDashboard`).
    - **Barra Táctica de 9no Dígito del RUC (Vencimientos SRI)**: Segmentador interactivo del dígito 1 al 0 (Día 10 al 28 del mes) con insignias dinámicas con el conteo exacto de clientes por dígito.
    - **Cinta Ejecutiva de KPIs en Vivo**: Muestra en tiempo real Clientes en vista, Facturación Proyectada ($), Al Día, Pendientes, Claves SRI Operativas y Firmas por Vencer.
    - **Suite de Botones 100% Interactivos por Cliente**:
      - 💬 *WhatsApp Directo*: Apertura inmediata con saludo contextual o estado deshabilitado si carece de teléfono.
      - 🔐 *Bóveda de Credenciales*: Acceso directo al vault del cliente.
      - 🧾 *Facturación SRI*: Enrutamiento a pantalla de facturación con RUC, datos y honorarios precargados.
      - ✏️ *Editar Cliente*: Apertura directa de la pestaña de perfil del expediente.
      - ⏸️ / ▶️ *Pausar / Reactivar*: Conmutación instantánea del estado activo/inactivo con sincronización.
      - ⚡ *Declarar*: Enrutamiento a la Matriz de Cumplimiento con filtro preaplicado del cliente.
      - *Copia de 1 clic*: Para RUC y Clave SRI, acompañados de insignias de telemetría de acceso al portal y días restantes para la caducidad del certificado .P12 de firma electrónica.
- **Verificación**: `npm run build` en `santiagocordova-main` finalizado con éxito (código de salida 0).

### 8. Auditoría del Menú Ajustes y Habilitación de Carga de Contraseñas SRI del Navegador (Chrome/Edge) a Supabase
- **Análisis de Ajustes y Funciones Obsoletas**:
  - **Google Sheets Sync (`backendUrl` y "Recuperación Forzada (Sheets)")**: Identificado como **OBSOLETO (Legacy v1/v2)**. El sistema migró a **Supabase Postgres v5.0** e IndexedDB. Se etiquetó claramente con advertencia de que la recuperación forzada solo debe usarse para rescate de datos antiguos de 2024 o anteriores, evitando sobreescrituras accidentales.
  - **Marketplace de Extensiones (`SriExtensionsStore`)**: Identificado como **SUPERADO**. Ofrecía 3 zips viejos separados, los cuales fueron consolidados y reemplazados en su totalidad por la extensión unificada **Nueva Luz 3.0** (`extenciones web/01_Nueva_Luz_3.0`).
  - **Módulos Activos y Vigentes**: Flujo & Pantalla de Inicio, Arquitectura de Honorarios y Servicios, Herramientas del Estudio (Paz y Salvo / Tarjeta de Datos Bancarios), Combos & Facturadores, y Alertas de Cobranza (WhatsApp).
- **Problema de las Contraseñas del Navegador (¿Por qué no se encontraban?)**:
  - El código de lectura de contraseñas de navegador (`parseCredentialsCSV`, `parseBrowserPasswordsCSV`, `handlePasswordFileChange`, `handleAutoLinkPasswords`) existía en el backend del componente pero **los botones habían quedado omitidos del JSX en la pestaña Bóveda & Backups**.
  - Aunque existía un botón `CLAVES SRI` en el Directorio de Clientes, en el menú Ajustes (donde el usuario naturalmente busca la configuración y bóveda) la funcionalidad estaba ausente.
- **Implementación & Solución en [SettingsScreen.tsx](file:///c:/Programacion/Paginas%20Web/SantiagoCordova.com/santiagocordova-main/screens/SettingsScreen.tsx)**:
  - Se agregó la tarjeta de **Bóveda de Contraseñas SRI (Navegador ➔ Sistema)** con:
    1. Botón **"SUBIR CSV CONTRASEÑAS NAVEGADOR"**: Lee archivos CSV exportados desde `chrome://password-manager/settings` de Google Chrome o Edge, actualiza `sriCredentials` en la bóveda, asigna la clave a cada cliente coincidente, actualiza `sriPasswordUpdatedAt` y persiste en bloque en **Supabase Postgres** vía `db.bulkUpdate('sc_pro_clients')`, sincronizando en tiempo real con la extensión Nueva Luz 3.0.
    2. Botón **"ABRIR GESTOR DE CLAVES SRI"**: Despliega `SriPasswordChangerModal` directamente desde Ajustes para rotación (`* ➔ @`), copiado y verificación.
    3. Botón **"VINCULAR CLAVES CON CLIENTES"**: Auto-link de credenciales de bóveda con la cartera.
    4. Guía visual paso a paso de exportación en Chrome en 3 clics.
    5. Restauración de botones para importar clientes desde CSV y desde PDFs oficiales de RUC.
- **Verificación**: `npm run build` en `santiagocordova-main` finalizado con éxito (código de salida 0, `✓ built in 1m 30s`).

### 9. Estadísticas y Filtros Interactivos en Menú Clientes (Cinta Ejecutiva, 9no Dígito, Dashboard y Banner Explicativo de Filtro Activo)
- **Problema planteado**:
  En el Menú Clientes se mostraban diversas estadísticas y tarjetas numéricas:
  - **Cinta Ejecutiva:** `Clientes (123)`, `Fact. Proyectada ($1027)`, `Al Día (86)`, `Pendientes (16)`, `Claves SRI OK (51 / 123)`, `Firmas Vencen (0)`.
  - **Filtro por 9no Dígito:** `Todos (133)`, `Díg 1 (17)` ... `Díg 0 (14)`.
  - **Dashboard Analítico (`ClientsDashboard`):** `Clientes Activos (123)`, `Al Día (85)`, `Con Deuda (16)`, `Honorarios/Mes ($1027)`, Distribución por Régimen (`Régimen General 105`, `Rimpe Emprendedor 9`, `Rimpe Negocio Popular 9`), e IVA & Estado General (`IVA Mensual 44`, `IVA Semestral 69`, `Exentos 10`, `Vencidos 23`, `En Proceso 1`, `Al Día 85`).
  El usuario solicitó: *"al dar clic me muestre de manera clara lo que insinua"*. Anteriormente eran elementos estáticos (`<div>`) no interactivos.
- **Implementación y Solución**:
  1. **Interactividad Total en Cinta Ejecutiva (`ClientsScreen.tsx`)**:
     - Las 6 tarjetas se transformaron en `<button>` interactivos con hover animado, microinteracción, y estado activo resaltado (`ring-2 ring-primary bg-primary/10` y badge `Activo`).
     - Cálculo de métricas ejecutivas estabilizado sobre el pool activo para que los conteos globales no colapsen al seleccionar una tarjeta.
     - Clickeables para alternar (`toggle`) el filtro. Si se presiona desde la vista analítica, conmuta automáticamente a la tabla de clientes.
  2. **Interactividad Total en Dashboard Analítico (`ClientsDashboard.tsx`)**:
     - Las 4 tarjetas superiores de KPIs (`Clientes Activos`, `Al Día`, `Con Deuda`, `Honorarios/Mes`) ahora son botones interactivos con hover pointer y badge de activación.
     - Las 3 barras de Distribución por Régimen (`Régimen General`, `Rimpe Emprendedor`, `Rimpe Negocio Popular`) ahora son clickeables.
     - Los 6 chips de IVA & Estado General (`IVA Mensual`, `IVA Semestral`, `Exentos`, `Vencidos`, `En Proceso`, `Al Día`) ahora son clickeables.
     - Al hacer clic en cualquiera de ellos, activa el filtro específico y redirige de inmediato a la vista de tabla para ver a los clientes exactos.
  3. **Banner Explicativo de Filtro Activo (`QUICK_FILTER_META`)**:
     - Al activarse cualquier filtro (o 9no dígito), aparece un banner de alto impacto estético (estilo Obsidian/Slate Glass) sobre la lista/tabla.
     - Explica con claridad cristalina el significado del filtro (título, icono, descripción legal/contable detallada, y conteo exacto de clientes resultantes).
     - Incluye conmutador rápido entre `Tabla`, `Tarjetas` y `Dashboard`, y botón destacado `[✕ Quitar Filtro]` para regresar a la vista completa con 1 clic.
  4. **Filtro Rápido por 9no Dígito del RUC**:
     - Integrado de forma cooperativa con los filtros rápidos: permite filtrar por ejemplo *"Clientes con Deuda"* y simultáneamente *"Dígito 1"* sin conflictos.
- **Verificación**: `npm run build` en `santiagocordova-main` finalizado con éxito (código de salida 0, `✓ built in 1m 16s`).

---



## 🏆 2₁. HITOS ANTERIORES (10-SEP-2026)

### El SRI se está cayendo, y el bot no se enteraba (Claude, commit `f6c91fa`)

El usuario preguntó «¿qué será que está así?» y pegó el stack del portal.
**No era la extensión ni su clave:**

```
javax.ejb.ConcurrentAccessTimeoutException: JBAS014373
  could not obtain lock within 5000MILLISECONDS
  ec.gob.sri...ConfigSistemaBean.getAmbienteEjecucion
```

`ConfigSistemaBean` es un EJB **singleton** del SRI. Cada visita a
`comprobantesRecibidos.jsf` le pide algo desde el `init()` de
`ControladorBase`; con carga, todas las peticiones hacen cola por el mismo
lock y a los 5 s se rinden con HTTP 500. **Servidor del SRI saturado.**

Lo nuestro: el bot cargaba la página de error, no encontraba
`frmPrincipal:ano` y se ponía a esperarlo ocho segundos; después recargaba y
volvía a esperar, ocho veces. **Reintentar rápido contra una saturación la
empeora** — cada recarga suma una petición a la cola trabada.

`elPortalSeCayo(zona)` + `manejarPortalCaido()` en
`02_servicios_y_memoria.js`, consultados desde el bucle de espera de
`03_ingreso_y_sesion.js`. Tres decisiones:

1. **Esperar más cada vez**: 30 s · 1 min · 2 min.
2. **No culpar al contribuyente** — motivo nuevo `portal_caido`. Marcarlo
   `clave_incorrecta` sería mentir en el registro y excluirlo de la próxima
   corrida.
3. **Detener el lote**, no pasar al siguiente: con el portal caído el cliente
   2 falla igual que el 1.

Contra el falso positivo (que dejaría al lote sin declarar a nadie): si hay
estructura del portal en el DOM no hay caída — la página de error de JBoss
reemplaza la página entera— y se exigen marcas propias del servidor, no la
palabra «error» suelta.

Banco: `tests/portal.html` (24), con el stack real.
**688 comprobaciones verdes en 21 bancos.**

> ⏱️ **La suite entera tarda unos tres minutos.** `bendita` monta el popup
> real con sus scripts y tarda mucho más que los otros: verlo en «…» no
> quiere decir que esté colgado. Lo confundí por eso y lo dejo anotado.

---

## 🏆 2. HITOS Y BUGS CRÍTICOS RESUELTOS HOY (09-SEP-2026)

### 2.0 · La suite decía «544 en verde» sobre dos bancos que no corrían — 561 reales, 3 bugs destapados

> Verificación con Chrome headless (CDP) sobre los **16 bancos** de
> `tests/index.html`, cargando el `build/content.js` de verdad. Lo que se creía
> «544 comprobaciones, 14-15 bancos» venía de corridas parciales o
> documentación desincronizada. La corrida completa del 09-sep destapó que dos
> bancos estaban **rotos y mudos**, y que debajo había tres fallos reales:

| Qué | Estado antes | Qué pasaba de verdad |
| :--- | :--- | :--- |
| `tests/iva5.html` | «en verde» (104) | Roto desde el 08-sep (commit `523f407` borró `const raro`): moría con `ReferenceError` y no pintaba veredicto. Los fixes anti-falso-5% del 08-sep se commitearon sin que este banco corriera. |
| `tests/recibidos_nodata.html` | «agregado» | Nunca corrió en el runner: escribía `Total: X/Y en verde`, que no matchea el contrato (`✓ N…todas bien` / `✗ N de M fallaron`) → timeout de 90s siempre. |
| `detectarMensajeNoDatosSRI()` | bug real | Un «No existen datos» de una consulta previa volvía a detectarse como nuevo cuando la marca `data-sri-old` estaba en el contenedor `.ui-messages-warn` y no en el span (o al revés). Lo destapó `recibidos_nodata` al poder correr. Corregido: se ignora el elemento marcado, el que cuelga de un contenedor marcado (`closest`), y el texto de un clon sin nodos viejos. |
| `iva5.html` · Heineken con ICE | esperaba 234.80 | El fixture trae total 270.01: la base que cabe es `total − IVA` = 234.79 (234.80+35.22 = 270.02 > 270.01). El código respetaba el total; el test esperaba lo imposible. |
| `iva5.html` · cociente 4,95% | esperaba 5% | La mezclada exacta 33/67 (un tercio al 15%) ya no se confunde con 5% desde el blindaje del 08-sep (Cabrera, Ramón Orellana, Walter Miño): devuelve `null`, no 5. Test desactualizado, no código. |

**Estado final:** 561 comprobaciones, **todas verdes, 16 bancos** (09-sep-2026).
Commits: `4296a7b` (fix detector), `f769ae7` (bancos y expectativas), `7794e80`
(AGENTS.md con cifra real). Detalle en `extenciones web/01_Nueva_Luz_3.0/HANDOFF.md §4.11`.

**Lección anotada para siempre (también en HANDOFF §5):** un banco que no pinta
veredicto no es un banco en verde — es un banco mudo, y todo lo que cuidaba
queda sin vigilar.

### 2.0b · La Lista Bendita + la cura de los clientes viejos (misma jornada, 09-sep)

> Pedido del usuario: que la lista del popup sea "la Lista Bendita" — todo el
> que esté en esa lista corre; el resto no. Y que desaparezcan los clientes
> viejos que aparecían.

**Causa raíz de los clientes viejos — confirmada con HTTP contra Supabase real:**
el popup pedía `clients?is_deleted=eq.false`, columna que el rol `anon` no puede
leer (`HTTP 401 / 42501`). El fetch fallaba **siempre**, en silencio, y la lista
vivía de `sc_clients_cache` (caché local inmortal): los dados de baja nunca se
iban. La web ya había sacado ese filtro; la extensión había quedado pidiendo lo
que no puede leer.

**Qué se hizo (commits `651ccf5`, `0b212bc`, `bed47a4`, `6e6992d`):**

1. **`grant_is_deleted_anon.sql`** — el GRANT de una línea para Supabase
   (`GRANT SELECT (is_deleted) ON public.clients TO anon;`). Es la misma línea
   documentada en `database/fix_sri_declaraciones_anon_rls.sql`. **Acción
   pendiente del usuario**: correrla en el SQL Editor. Sin ella el popup anda en
   "modo degradado" con aviso ámbar.
2. **Fetch honesto + caché que expira**: el popup detecta el 401, avisa con el
   SQL exacto y ya no finge que sincronizó. Con el GRANT, pide además las bajas
   (`sc_clientes_baja`, clave aparte: la caché común alimenta el lote y no debe
   llevar bajas). Marca `sc_clients_cache_ts` para saber cuándo se sincronizó.
3. **La Lista Bendita** (`sc_lista_bendita`): `null` = inactiva (corre todo,
   como siempre); array de RUC = activa (corre SOLO eso). El switch 🙏/🤍 por
   tarjeta, acciones masivas (bendecir pendientes / quitar todos / modo
   clásico), y el Modo Auto solo arranca con benditos. Global entre períodos
   (decisión del usuario). El ▶ manual de un cliente puntual NO se filtra.
4. **Las cuatro bocas del lote pasan por el filtro** (`SriLoop.armarCola`, el
   mensaje `SRI_START_BATCH_DECLARATION`, el botón maestro del cockpit y el
   ferrocarril dinámico que re-agrega clientes en caliente).
5. **Visual**: barra-resumen viva (benditos · correrán · sin clave), aviso de
   sync, clave con revelado temporal de 5 s, pestaña 🚫 Bajas separada de Otros,
   panel del Modo Auto con destino, footer v3.2.0.
6. **Banco nuevo `tests/bendita.html`** (26 comprobaciones) — monta el popup
   real con mocks (patrón de `claves.html`) y cazó un bug real del código
   (`bendecirTodosPendientes` filtraba por bendito sobre una lista vacía y no
   bendecía a nadie).

**Estado final: 587 comprobaciones, todas verdes, 17 bancos** (09-sep-2026).

### 2.0c · Criterio del usuario sobre ND, liquidaciones y excedentes de NC — DOCUMENTADO, no cableado

> El usuario describió el manejo de los tipos de comprobante que faltan
> (notas de débito, liquidaciones de compra, excedentes de notas de crédito).
> **Se anotó en `.agents/AGENTS.md §8a` como criterio pendiente de validar** —
> no se tocó código ni diccionario (decisión del usuario: "solo documentar").

**Lo que dijo (criterio contable):**
- **Liquidaciones de compra**: sustentan crédito tributario solo si se retuvo y
  depositó el 100% del IVA; van a los casilleros de compras locales según
  tarifa; la retención se reporta aparte (103/retenciones); cuentan en el
  casillero **119** (DOM `concepto260`, ya en la Biblia).
- **Notas de crédito recibidas**: reducen base imponible E IVA en el período
  recibido (el bot ya resta NC del 510/517/550). Hay excedentes por compensar
  (543 NC 0% · 544/554 NC 15% en la Biblia) que hoy no se usan.
- **Notas de débito recibidas**: incrementan el bruto del tipo de compra del
  período. Nunca se barrió una ND — es el tipo que falta construir.

**⚠️ Discrepancia de numeración que quedó anotada para resolver con el 📐:**
el usuario describió la sección compras con **501/511/521 corriente 15%**,
**502 como activo fijo** y **553/554 proporcionalidad**; la Biblia del 2011
(armada con capturas y escrituras reales) dice **500/510/520 corriente**,
**501/511/521 activo fijo**, **502/512/522 sin derecho**, **563/564/565
proporcionalidad**. Puede ser el Formulario 104 histórico vs el 2011 del
wizard, o un error de la Biblia. **No se resuelve discutiendo: se resuelve con
el 📐 sobre la fila real** (AGENTS §8a / §9d / §0b.5).

### 2.0d · El Reglamento SRI — fuente única de reglas que no se rompen (09-sep, tarde)

> Pedido del usuario: *"crear algo como reglas en base al SRI, como la Biblia,
> para regirnos mejor en las leyes del SRI perfectamente y reducir errores por
> fallos, pues no se pueden romper"*.

**Qué se construyó (Fase 1, commits `3797b2e` + `6af323f` + `2737cbe`):**

1. **`reglas_sri.js`** (raíz de la extensión) — fuente única ejecutable: 20
   reglas, cada una con `id` inmutable, `severidad` (crítica/aviso), `tipo`
   (ley/portal/bot), el mandato, el `porque` (la historia real), `fuente` y
   `cobertura` (banco que la demuestra). Centraliza lo que estaba disperso
   entre AGENTS y la Biblia.
2. **Reglas de oro ya vigentes**: nunca sustitutiva · nunca pagar · saldo USD
   0.00 estricto · `null`≠0 · ausencia≠limpio · id solo con evidencia (📐) ·
   203 sin decreto inventado · 540 solo con 5% legítimo · claves fuera del DOM
   · no cambiar claves · no leerse a sí mismo · no saltear por aviso · no
   contestar encuestas · `%PDF` real · respetar sugerido 0.00.
3. **Reglas 'ley' quedan `requiere_contador`**: la fuente legal la pone el
   contador (liquidaciones 100% retenido · ND incrementan bruto · 502/512 sin
   derecho · numeración 104 vs 2011). **Ninguna regla se marca vigente sin
   demostración** — es la misma regla del proyecto.
4. **`tests/reglas.html`** (24 comprobaciones): valida ids únicos, estados
   válidos, cobertura real, críticas con acción, presencia de las reglas de
   oro y huecos del contador. **Si alguien borra o cambia una regla, el banco
   falla** — no se rompe en silencio.
5. **`tools/generar_reglamento.js`** → regenera `_EVIDENCIA_SRI/REGLAMENTO_SRI.md`
   (copia legible; no se edita a mano).
6. **Evidencia primaria anclada sin transcribir**: `codigo_fuente_decl_iva_mes.pdf`
   (view-source del portal) y `formulario_iva_mensual_sep_2026.pdf` — sus PDFs
   tienen fuente sin tabla ToUnicode / son imagen, así que **ningún id se tomó
   de ahí**: se transcriben con el 📐 y recién entonces se citan.

**Estado final: 611 comprobaciones, todas verdes, 18 bancos** (09-sep-2026).

### 2.0e · 📐 automático ante el reclamo del 203 — el dato se toma solo (09-sep, noche)

> Corrida real de APOLO PALACIOS (build `3.1.0+20260909.1103`): el flujo
> completo funcionó (43 facturas · 5 retenciones · 4 NC · formulario · 16
> campos) y el SRI **rechazó el avance**: *«Casillero 203. Seleccione el
> decreto…» + «El decreto seleccionado es incorrecto»*. El bot frenó sin enviar
> (contrato de seguridad). El gatillo: Factura 29, `$96.43 al 5%` — que también
> cabe como mezclada ($32.14 al 15% + $64.29 al 0%). Solo el XML distingue; no
> se descargó. Dato nuevo: el mensaje doble sugiere que el 203 trae la opción
> vacía `[0]` elegida, que el SRI rechaza.

**Se implementó la propuesta §0c** (commits `6b0ba1a` + `403779a`): cuando
`loQuePideElFormulario()` detecta un reclamo con número, **`radiografiarReclamo()`
corre el 📐 acotado** y guarda en `SafeStorage.sri_radiografias_reclamo` la fila
con su id real, el rótulo y —si es desplegable, como el 203— las opciones
enteras con su `value` y cuál está elegida. Solo lee, no toca el formulario, no
frena el flujo (el freno sigue igual). Anti-bucle: una vez por casillero por
corrida (marca `accionEnCurso`); re-radiografía al cambiar de cliente. Se lee
con `window.sriAssistant.verRadiografiaReclamo()`.

Banco nuevo `tests/radiografia203.html` (18 comprobaciones).

**Estado final: 629 comprobaciones, todas verdes, 19 bancos** (09-sep-2026).

### 2.0f · «No se puede detener la extensión» — parar de verdad pasa por el semáforo (09-sep, noche)

> Reporte del usuario con un bucle vivo: la barra roja flotante
> «DETENER BUCLE» y el ⏹ del panel se pulsaban, desaparecían, y el bucle
> seguía. Causa raíz: desde el 07-sep `sc_loop` es la ÚNICA autoridad
> (`puedeAvanzar()`), pero **dos** caminos de parada seguían apagando solo
> las banderas viejas (`sri_master_switch_on`, `auto_batch_enabled`, …) sin
> tocar el semáforo: `detenerBucleSRI()` (barra roja) y
> `stopAutomation()` (⏹ del panel). Peor: con las banderas apagadas la
> barra ni reaparecía, así que no quedaba forma visible de frenar.

**Fix** (commit `cdb7992`):
1. `detenerBucleSRI()` ahora delega en `SriLoop.emergencia('la barra roja
   flotante')` — el mismo camino del 🛑 del HUD que sí funcionaba — y barre
   la cola legacy como antes.
2. `stopAutomation()` delega en `SriLoop.emergencia()` cuando el semáforo
   está `CORRIENDO`/`PAUSANDO`/`PAUSADO`; conserva la limpieza legacy para
   flujos de cliente suelto.
3. `renderEmergencyStopBar()` muestra la barra mientras `sc_loop` diga
   `CORRIENDO`, aunque las banderas viejas digan apagado (el estado varado
   que dejaba el bug): nunca más un bucle vivo sin botón visible.

Banco nuevo `tests/parada.html` (19 comprobaciones): la barra apaga el
semáforo de verdad, reaparece en el estado varado, el ⏹ también deja
`DETENIDO`, y después de parar se puede volver a iniciar.

**Estado final: 648 comprobaciones, todas verdes, 20 bancos** (09-sep-2026).

### 2.0g · El 203 otra vez en corrida real — frenar ANTES del Siguiente (09-sep, tarde)

> Corrida real APOLO PALACIOS (build `3.1.0+20260909.1311`, cliente suelto):
> el 🛑 del panel **sí paró el lote** (log: `PARADA DE EMERGENCIA … Arranque
> cancelado por el usuario` — el fix del semáforo anda). Pero el bot llenó
> las compras al 5% (`540`/`550` = $96.43), clickeó «Siguiente» y el SRI
> devolvió los **dos** errores del 203: *«Seleccione el decreto…»* y *«El
> decreto seleccionado es incorrecto»*.
>
> Dos huecos destapados: (1) el bot nunca toca el 203 (`concepto91`, el único
> `<select>` del formulario) — elegir el decreto es del contador (AGENTS §9d),
> así que con 5% neto y el decreto vacío, avanzar era chocar contra la pared;
> (2) el 📐 automático no cubría el camino `Siguiente` del formulario (solo el
> del Cierre Mágico), así que el reclamo no dejaba radiografía.

**Fix** (commit `f6d1e39`):
1. `frenarSiFaltaDecreto203()` en el 05: lee el formulario ya llenado; si
   `550 > 0` y `concepto91` está vacío, **frena ANTES del clic**, deja la
   radiografía con las opciones (`sri_radiografias_reclamo`) y avisa. Si no
   puede afirmar nada (sin 550, sin select, decreto ya elegido), **no frena**
   — que lo diga el SRI.
2. `avanzarSiguienteFormulario()` (06) llama al pre-vuelo antes del clic.
3. La rama de «mensajes no seguros» del post-clic ahora corre
   `loQuePideElFormulario()` + `radiografiarReclamo()`: cualquier reclamo del
   SRI en este camino deja evidencia y aviso, igual que en el Cierre Mágico.

Banco `tests/radiografia203.html`: 18 → **27 comprobaciones** (secciones F–I:
frena con 5% neto y 203 vacío, no frena con decreto elegido, no frena si no se
puede afirmar, cableado verificado contra fuentes + bundle).

**Estado final: 657 comprobaciones, todas verdes, 20 bancos** (09-sep-2026).

### 2.0h · DETENER corta EN SECO el trabajo en curso (09-sep, tarde-noche)

> Reclamo del usuario: *«ya le pongo DETENER y sigue con lo mismo sin fin, a
> veces quiero parar para hacer otras cosas»*. Confirmado en el log real: el
> 🛑 quedó registrado (`PARADA DE EMERGENCIA`) y el bot **siguió igual** —
> terminó los 16 campos, clickeó «Siguiente» y entró al bucle de «desmissear
> advertencias» de 20 s. Causa raíz: los botones marcaban el almacén y el
> semáforo, pero los bucles que **ya estaban corriendo en la página** no lo
> miraban.

**Fix** (commit `35fe578`): compuerta única `sePidioParar()` /
`cortarSiPidieronParar()` (01) que consulta, en orden:
1. la **marca en memoria** de esta página (la ponen DETENER/⏹/`emergencia`;
   expira a los 3 min o la limpia un arranque nuevo),
2. el **semáforo** (un lote vivo que dejó de estar `CORRIENDO`),
3. el **almacén** (`sriAutomationPaused`).

Cortes insertados donde se repetía «lo mismo sin fin»:
- **05**: las 4 fases del llenado maestro + el bucle de campos sugeridos;
- **06**: antes del clic en «Siguiente», dentro de los bucles de advertencias
  de 25 y 15 pasadas, y **antes del Cierre Mágico** (ese camino envía: parado,
  no se envía nada);
- **04**: los `while(true)` de paginación de facturas / retenciones / NC;
- **07**: selección de la obligación, apertura del calendario y ajuste del año.

Un arranque deliberado (`SriLoop.iniciar`/`reanudar`/`handleFillForm`/
`runUnifiedWorkflow`) limpia la marca, para que un stop viejo no cancele un
arranque nuevo. Banco `tests/parada.html`: 19 → **26 comprobaciones** (sección
F: la compuerta responde a memoria / semáforo / pausa y no corta sin pedido).

**Estado final: 664 comprobaciones, todas verdes, 20 bancos** (09-sep-2026).

### 2.0i · El que rearmaba el bucle era el DESPERTADOR, no el llenado (09-sep, noche)

> Log real: el semáforo decía `DETENIDO` y el bot seguía igual — auto-login,
> «Redirigiendo DIRECTO al Paso 1», `autoDeclaration:true` de nuevo,
> Consultar… «nadie lo detiene». La compuerta del 2.0h frenaba los bucles que
> ya corrían en la página, pero el bucle de este log **cruzaba páginas**: se
> paraba, y el `pending_sri_autofill` [manual] de APOLO que quedaba hacía que
> el **despertador del auto-arranque** (03) volviera a prender el master, se
> logueara y re-armara `turbo_step1` en cada carga. Ese era el «sin fin».

**Fix** (commit `4f5e909`, build `3.1.0+20260909.1451`):
1. El despertador consulta la compuerta de parada: **si se pidió parar, NO
   despierta** — descarta `pending_sri_autofill`/acción y queda en reposo.
   (Antes solo se descartaban restos de lote; el autofill suelto revivía solo.)
2. **Un autofill suelto es de un solo uso**: vale lo que dura su orden
   (`actionTimestamp`, 5 min). Vencido tampoco despierta — correr de nuevo es
   ordenar de nuevo (popup/cockpit), no resucitar solo.
3. Candado extra antes de replantar `turbo_step1` en el perfil y antes de
   `ejecutarAccionPendiente`: parado → se descarta, no se ejecuta.

Con esto, un cliente bendito corre **una vez** cuando lo ordenás (detector o
popup) y registra el comprobante si el flujo llega a destino; si algo lo frena
(el 203), se queda como borrador con su radiografía y **no vuelve solo**.

**Estado final: 664 comprobaciones, todas verdes, 20 bancos** (09-sep-2026).

### 2.0j · Corrida real masiva: 5 declaradas con comprobante + el 203 con sus 16 decretos reales (09-sep, madrugada→noche)

> Bitácora de una jornada larga (lotes de 16 y corridas sueltas), build
> `3.1.0+20260909.1451`:

**Lo que funcionó — y es la prueba del objetivo de la §0:**
`CARDENAS PESANTES ROSA HELA`, `RAMON ORELLANA BENITO EFRAIN`,
`ORDOÑEZ SALAZAR BRITANY CAROLINA`, `QUEZADA CEDILLO CERAFIN EMITERIO` y
`ARIAS VALLE NARDA ALEXANDRA` → **DECLARADA 2026-08 · PDF SUBIDO (r2-directo) ·
comprobante guardado (cloudflare_r2)**. `RODRIGUEZ VALVERDE BORIS ANDRE` ya
tenía declarado el mes → el perfil lo detectó (`ya_declarada`) y **recuperó el
comprobante** en vez de volver a declarar. El cierre mágico de ARIAS VALLE
mostró el contrato cumplido (saldo `USD 0.00`, sin inconsistencias, PDF oficial
113.256 bytes).

**El stop y la corrida de un solo uso, verificados en el tramo final:** la
corrida suelta de APOLO `[1/1]` (15:23) extrajo (43 facturas · 5 retenciones ·
4 NC), navegó el wizard, llenó 16 campos y el **pre-vuelo del 203 la frenó en
seco** con el aviso y la 📐 guardada — **sin volver a entrar sola**. El usuario
puso ⏸ y ▶ una vez; el bot quedó quieto en el borrador. (Los bucles de las
horas previas en la misma bitácora son de builds anteriores.)

**La 📐 capturó la lista REAL de decretos del 203 (`concepto91`)**: opción
`[0]` = «Seleccione el decreto que aplique» (la que venía elegida → por eso el
SRI decía «El decreto seleccionado es incorrecto») y **16 decretos ejecutivos,
todos (8%)**: 339, 644, 190, 259, 429, 482, 542, 594, 179, 196, 271, 304, 348,
368, 391 y 465. Elegir cuál corresponde a la compra del 5% ($96.43) es decisión
del contador (AGENTS §9d).

**44 vs 43 explicado:** la fila que faltaba se descartaba **en silencio**
(rama con `console.warn` comentado). Ahora (commit `89d69c8`, build
`3.1.0+20260909.1527`) la fila sin montos legibles se identifica en el log
(emisor, o si parece fila de TOTALES). La factura de $96.43 al 5% sigue
pendiente de confirmación: cabe como mezclada ($32.13 al 15% + $64.30 al 0%)
— solo el XML decide.

**Estado final: 664 comprobaciones, todas verdes, 20 bancos** (09-sep-2026).

### 2.0k · REYES MARQUEZ: el 203 ya no es solo de APOLO — y el bot ahora baja el XML de las candidatas al 5% (09-sep, noche)

> Corrida real REYES MARQUEZ HUGO LUCIANO (`0704368604001`): extracción de 72
> facturas **cuadró** (72 = 72), y **4 facturas leídas al 5% por el cociente**
> (Facturas 7, 13, 31, 39 — base total **$4.507,49**, IVA $225,38) frenaron el
> envío en el casillero 203 con el pre-vuelo, igual que APOLO con la de
> $96,43. Los cocientes exactos 5% también caben como mezcladas 15%+0%
> ($3.438,10 puede ser $1.146,07 al 15% + $2.292,03 al 0%, etc.) — solo el XML
> distingue.

**Fix** (commit `906472d`, build `3.1.0+20260909.1544`): cuando la extracción
de facturas queda en una sola página, el bot **baja el XML de las candidatas
al 5%** con `traerXmlDeComprobantes()` (pausa 700 ms, tope 10, solo lectura) y
guarda en `SafeStorage.sri_revision_5p` — y en el log — el veredicto por
factura: **«5 REAL: necesita el decreto del 203»** vs **«mezclada/otra: NO
lleva decreto»**, con emisor y montos. Es la cableada de la §0b.7 para el caso
5%, con la infraestructura que ya existía.

**Estado final: 664 comprobaciones, todas verdes, 20 bancos** (09-sep-2026).

---

## 🏆 2a. HITOS PREVIOS (08-SEP-2026)

### 2.1. Diagnóstico de «richfaces.js.jsf:746 [Violation] unload is not allowed»
- **Origen:** Advertencia nativa del motor Chromium (Chrome 117+) informando la depreciación del evento `unload` en la Permissions-Policy del navegador, disparada por el script legacy de RichFaces 4.3.7 del portal del SRI.
- **Impacto:** Es ruido informativo del navegador, no un error de JavaScript de la extensión ni una excepción fatal. La causa real que detenía las declaraciones estaba en dos bugs tributarios y de extracción abajo detallados.

### 2.2. Farmaenlace CIA. LTDA. ($3.56) detenía a CABRERA BERONICA MARIA como «ambigua 5%»
- **Causa raíz:** En una sesión previa, una factura ínfima de Farmaenlace se había clasificado erróneamente en `tarifas['5']` en `sc_proveedores`. La función `losQueFacturanAl5()` devolvía a Farmaenlace en `rucsAl5`. Como $3.56 con $0.16 de IVA cabe aritméticamente tanto en $1.07 al 15% + $2.49 al 0% como en $3.20 al 5% + $0.36 al 0%, el bot lo marcó como ambiguo y activó `anotarIvaSinUbicar`, impidiendo el envío.
- **Corrección:**
  1. Las farmacias y cadenas de retail/supermercados (`FARMAENLACE`, `SUPERMAXI`, `TIA`, etc.) nunca comercializan materiales de construcción al 5%. Se filtran explícitamente en `losQueFacturanAl5()` y en `registrarLote()`.
  2. En `calcularResumen()`, las compras menores a $30 o de emisores minoristas nunca se marcan como ambiguas frente al 5% de la construcción. Farmaenlace se reparte limpiamente como $1.07 al 15% y $2.49 al 0%.

### 2.3. Facturas con ICE (Heineken, Arcador/Coca-Cola, Ajecuador) corrompían 27 facturas en CARDENAS PESANTES
- **Causa raíz:** En `extraerFacturasPaginaActual()`, una reconciliación forzaba `iva = importeTotal - valorSinImpuestos` cuando la resta difería de la columna. En Ecuador, para bienes con ICE (cervezas, licores, gaseosas azucaradas), `total - base = IVA + ICE`. Además, bajo el Art. 65 de la LRTI, la base imponible del IVA **incluye el ICE**. La columna «IVA» del SRI ya traía el IVA oficial exacto ($35.22 en Heineken). Al pisarlo con `95.46` ($35.22 IVA + $60.24 ICE), la tarifa calculada saltaba a 54.69%, arrojando 27 facturas sin tarifa reconocible.
- **Corrección:**
  1. En `extraerFacturasPaginaActual()`, la columna oficial «IVA» del SRI se respeta y **nunca** se sobreescribe cuando trae un importe positivo. La diferencia con `total - base` se reconoce y registra como ICE/otros tributos.
  2. `repartirMezclada(base, iva, plena, totalFactura)` ahora recibe el `importeTotal` de la factura, permitiendo que la base imponible del 15% contemple el ICE (e.g. $234.80 de base para los $35.22 de IVA), asignando la compra íntegramente al casillero 500/510 y garantizando el 100% del crédito tributario.

### 2.4. Reconocimiento Rápido de Clientes (Alias) y Cifras de Declaraciones en Bóveda y Perfil (Web)
- **Problema:** Al usar la aplicación web no se disponía de un mecanismo ágil para poner notas/alias de reconocimiento ("Mecánica El Chino", "Don Pepe", etc.), y al recargar la página la consulta a Supabase con rol `anon` sobreescribía con `undefined` los campos locales de IndexedDB. Además, en la Bóveda y Perfil no se reflejaban ni podían copiarse los valores financieros de las declaraciones.
- **Solución implementada:**
  1. **Protección de Estado Local (`useAppStore.ts`):** `loadFromDB` preserva estrictamente notas, alias, tradeName, contraseñas SRI y firmas frente a consultas cloud restringidas por permisos de columna PostgreSQL.
  2. **Alias Inline:** Badge interactivo `🏷️ Alias / Reconocimiento` en `ClientHeader.tsx` con edición instantánea, además de visualización en tarjetas (`ClientCard.tsx`), tablas (`VirtualClientTable.tsx`) y drawer de edición.
  3. **Cifras y Copia en Bóveda (`VaultTab.tsx`)**: Nueva sección Obsidian con desglose completo (Ventas 15/0, Compras 15/5/0, IVA Compras, Retenciones IVA/Renta, Pagar, Saldo a Favor). Botones `[Copiar Cifras]` (WhatsApp), `[Copiar CEP]`, `[Ver PDF]` y `[Editar Cifras]` con modal y auto-cálculo de impuestos.
  4. **Cifras en Perfil (`ExecutiveObligationsTable.tsx`)**: Barra de resumen financiero con botones de copia rápida para declaraciones enviadas.
  5. **Verificación:** `npm run build` en `santiagocordova-main` (`tsc --noEmit && vite build`) completado con código de salida 0.

---

## 🏆 2b. HITOS PREVIOS (07-SEP-2026)

### A. Diagnóstico y Solución Definitiva del "401" de Supabase en `sri_declaraciones`
- **Problema histórico:** Las declaraciones se presentaban y los PDFs se subían a Cloudflare R2 con éxito, pero la sincronización de métricas a la tabla relacional `sri_declaraciones` devolvía `HTTP 401 Unauthorized`.
> ⚠️ **Corrección del 07-sep-2026 (Claude): eran DOS causas, no una.** Lo de
> abajo es correcto para `sri_declaraciones`. Pero el 401 también salía de
> `clients`, por un motivo distinto — un permiso de **columna**: el rol `anon`
> no puede leer `is_deleted`, y la extensión filtraba todas sus consultas por
> `is_deleted=eq.false`. Probado: `select=id` → 200, `select=is_deleted` → 401
> con 42501. Ya se quitó el filtro del código (commit `c6c8de5`) y el `GRANT`
> se agregó al mismo archivo SQL (`46bcbae`), para una sola pasada por el
> editor de Supabase.
>
> Cada uno había encontrado una mitad y la daba por completa. **Cuando dos
> agentes diagnostican el mismo síntoma, comparar antes de cerrar.**

- **Causa raíz descubierta:**
  - En agosto de 2026, la política RLS en `harden_full_rls.sql` solo otorgó `INSERT TO anon WITH CHECK (true)`, eliminando `SELECT` y `UPDATE` para el rol `anon`.
  - La extensión enviaba la petición de guardado con `on_conflict=client_id,type,period` y la cabecera `Prefer: resolution=merge-duplicates` (UPSERT).
  - En PostgreSQL / PostgREST, un `INSERT ... ON CONFLICT DO UPDATE` requiere **permiso y política de `UPDATE`**, incluso si se inserta una fila nueva.
  - Al no existir política de `UPDATE` para `anon`, Postgres arrojaba el error `42501 (new row violates row-level security policy for table "sri_declaraciones")`, que PostgREST traduce en `HTTP 401`.
  - Adicionalmente, al no tener política de `SELECT`, las consultas anidadas `sri_declaraciones(...)` en `fetchClientsDirectly` devolvían siempre `[]`.
- **Soluciones aplicadas:**
  1. **En la extensión (`src/01_utilidades_y_pdf.js`, commit `f6454c1`):** Se implementó fallback inmediato a `INSERT` directo (sin `merge-duplicates`) si el upsert falla con 401 o 42501. Probado en vivo: el `INSERT` directo devuelve `201 Created` y guarda la declaración en `sri_declaraciones`. Si ya existía, responde `409 Conflict (23505 duplicate key)`.
  2. **En la base de datos (`santiagocordova-main/database/fix_sri_declaraciones_anon_rls.sql`, commit `5260014`):** Se creó el script SQL para crear las políticas de `SELECT` y `UPDATE` para `anon`, permitiendo tanto el upsert completo como la lectura de declaraciones históricas.

### A2. El camino de «ya declaró»: el atajo se pisaba y el PDF no llegaba (Claude, commit `a7d7713`)

Los dos fallos están en el camino que **cierra el objetivo de la §0**: traer el
comprobante de quien ya declaró.

1. **El atajo se perdía.** El perfil acertaba (`Veredicto: ya_declarada`) y
   arrancaba `recuperar_comprobante`. Pero el bloque de auto-arranque de
   `03_ingreso_y_sesion.js` corre en cada carga con sesión abierta y terminaba
   siempre plantando `turbo_step1_facturas` sin mirar si ya había algo en
   curso: al cargar `lista-obligaciones.jsf` lo borraba. Extraía 19 facturas,
   retenciones, NC y el wizard entero **para nada**, hasta que el paso 4 decía
   lo que el perfil ya había dicho. **No rompía nada** — el freno de la
   sustitutiva agarraba al final— así que costaba un minuto por cliente sin
   que se notara. Guardia: `YA_DECIDIDAS = ['recuperar_comprobante', 'bajar_todos_comprobantes', 'bajarTodos']`.
   *Nota del 07-sep:* Al cortar la extracción con `return`, se omitía la llamada
   posterior a `ejecutarAccionPendiente()`, dejando al bot congelado en
   `lista-obligaciones.jsf`. Se corrigió despachando `ejecutarAccionPendiente()`
   antes de salir.

2. **El PDF se iba a la carpeta de descargas.** El botón «Comprobante de
   declaración» es un `submit` de JSF; el portal responde con
   `Content-Disposition: attachment` y el navegador se lo lleva al disco, donde
   ni `fetch` ni `createObjectURL` lo ven. El archivo probablemente bajaba
   mientras el log decía «no llegó ningún PDF». Mismo caso que `lnkXml` (§11):
   `traerPdfDelComprobantePresentado()` reproduce el POST — todos los campos
   del form más el `name` del botón— y comprueba que la respuesta empiece con
   `%PDF`, porque con la sesión caída el portal contesta HTML y guardar eso
   como comprobante es peor que no tener ninguno.

Banco: `tests/recuperar.html` (20). **531 comprobaciones verdes, quince bancos.**

### B. Prevención de Rebotes y Errores 400 en Keycloak (Commit `820aa95`)
- Se eliminó la purga de cookies en caliente mientras el navegador está sobre el formulario de Keycloak (`src/03_ingreso_y_sesion.js`).
- Se añadió interceptor para pantallas de error genéricas de Keycloak (`/auth/realms/` sin campos de login): anota al cliente como `sesion_caida` en `Omitidos` y avanza inmediatamente al siguiente cliente sin esperar 6 segundos en bucle.

### C. Detección Temprana y Recuperación Automática de Sustitutivas (Commits `57885ba` y `668002f`)
- El bot detecta si el período ya fue presentado revisando `#frmFlujoDeclaracion:outMarcaDeclaracion` tanto en el Wizard como en el formulario.
- Si detecta `SUSTITUTIVA`, aborta el llenado, redirige a `irARecuperarComprobante()`, baja el comprobante existente desde *Consulta de declaraciones*, lo sube a R2 y Supabase, registra `pdfSubido: true` en el historial local y avanza al siguiente cliente en el lote.

### D. Blindaje contra RUCs con Números de Año (Commit `54b415b`)
- Se eliminó el matching voraz de años sobre la cabecera que capturaba partes de RUCs (ej. `0706482023001` leía erróneamente año `2023` en lugar de `2026`).
- Se prohibió la lectura de períodos sobre `document.body` (evitando que el bot lea su propio HUD).
- Se añadió suite de pruebas dedicada en `tests/periodo.html`.

### E. Incidencia en Vivo: `chrome-error://chromewebdata/` tras Auto-Login (Walter Miño, RUC 0801048844001)
- **Hecho observado en la corrida:**
  - El auto-login de Walter Miño en Keycloak funcionó exitosamente (`[KEYCLOAK] Token expires in 300 s`, perfil detectado y cliente identificado con alta fidelidad).
  - El bot detectó obligación pendiente de IVA Agosto 2026 y disparó la navegación al Paso 1:
    `window.location.href = SRI_PUENTE_RECIBIDOS` (`https://srienlinea.sri.gob.ec/tuportal-internet/accederAplicacion.jspa?redireccion=57&idGrupo=55`).
  - Inmediatamente, la pestaña del navegador cayó en `chrome-error://chromewebdata/` (página de error interna de Chrome).
- **Hipótesis técnicas bajo análisis:**
  1. **Bucle de redirección (`ERR_TOO_MANY_REDIRECTS`):** Si el contribuyente tiene pendiente la pantalla de confirmación de medios de contacto del SRI, `accederAplicacion.jspa` redirige a `tuportal-internet/verificaEmail.jspa` (comprobado vía fetch: HTTP 302). Si no hay cookie de `tuportal-internet`, `verificaEmail` intenta volver a Keycloak provocando bucle.
  2. **Colisión de navegación en el ciclo de vida:** `window.location.href` se asignó inmediatamente mientras Angular aún emitía eventos y verificaciones en segundo plano.
  3. **Proxy / Red:** Intercepción activa de Burp Suite o corte de socket por el WAF del SRI.
- **Acciones y mitigaciones en evaluación:**
  - Añadir un pequeño respiro (`await sleep(500)`) antes del salto de navegación desde el perfil.
  - Soportar el fallback a la URL directa de comprobantes (`SRI_RECIBIDOS_URL`) o detectar `verificaEmail.jspa`.

### F. Recuperación Directa de Comprobante y Captura de PDF en Consulta de Declaraciones
- **Problema detectado en corrida con Guido Chávez (RUC `0706482023001`):**
  1. **Secuestro de flujo y pérdida de tiempo:** El perfil detectaba correctamente `ya_declarada` y redirigía a *Consulta de declaraciones*, pero al cargar `lista-obligaciones.jsf`, la guarda de sesión activa sin filtro sobreescribía `pendingAction = 'turbo_step1_facturas'`, haciendo que el bot perdiera 25 segundos extrayendo 19 facturas, retenciones y navegando el wizard de declaración hasta que el paso 4 volvía a detectar sustitutiva.
  2. **Descarga de PDF no capturada:** Al pulsar «Comprobante de declaración» (`PrimeFaces.onPost()`), el navegador enviaba el archivo a la carpeta de descargas del usuario sin pasar por `fetch` ni `URL.createObjectURL`, por lo que el log arrojaba `Se pulsó la descarga pero no llegó ningún PDF`.
- **Solución implementada:**
  1. **Blindaje de acción decidida (`src/03_ingreso_y_sesion.js`):** Guarda `YA_DECIDIDAS = ['recuperar_comprobante', 'bajar_todos_comprobantes', 'bajarTodos']`. Si ya hay una acción de recuperación o barrido en curso, o ya estamos en Consulta de declaraciones, no se pisa con la extracción. Va directo por el comprobante.
  2. **Reproducción de POST nativo (`src/07_navegacion_sri.js`):** Nueva función `traerPdfDelComprobantePresentado(boton)` que emula el POST JSF vía `fetch` enviando el formulario completo con `javax.faces.ViewState` y el `name` del botón. Valida los magic bytes `%PDF` y convierte a base64 para subirlo directamente a Supabase y Cloudflare R2 sin depender de descargas del navegador.
  3. **Banco de pruebas:** `tests/recuperar.html` (añadido a `tests/index.html`).


### G. Visualización de Declaraciones en santiagocordova.com (`services/supabaseClientService.ts`)
- **Problema detectado:** El comprobante de Guido Chávez (`0706482023001`) se subió exitosamente a Cloudflare R2 y se registró en `sri_declaraciones` y `clients.declaration_history`, pero la interfaz web en `santiagocordova.com` ("Gestión Interna -> Declaraciones") no reflejaba al cliente ni sus comprobantes.
- **Causas raíz descubiertas:**
  1. **Relación inexistente `billing_plans`:** `getClients()` y `getFacturadoresPaginated()` solicitaban `.select('*, sri_declaraciones(*), billing_plans(*)')`. La relación `billing_plans` no existe en la base de datos de Supabase, provocando que PostgREST rechace la consulta con `PGRST200 (Could not find relationship between clients and billing_plans)`.
  2. **Permisos de columnas para rol `anon`:** La consulta `clients` con `is_deleted=eq.false` o `*` arrojaba error `401 / 42501` (permisos insuficientes sobre columnas protegidas como `is_deleted`).
  3. **Consecuencia:** Al fallar `getClients()`, la capa de sincronización en `useAppStore` caía en el caché local obsoleto de IndexedDB/Firestore, sin refrescar nunca los nuevos datos de Supabase.
- **Solución implementada:**
  1. Se eliminó `billing_plans(*)` de `getClients()` y `getFacturadoresPaginated()`.
  2. Se agregó fallback automático en `getClients()`: si la consulta completa falla con error de columnas/RLS, consulta exclusivamente las columnas públicas permitidas (`id, ruc, name, regime, tax_profile, declaration_history, updated_at, sri_declaraciones(*)`).
  3. Se canonizó el estado a `DeclarationStatus.Enviada` (`'Enviada'`) en `src/01_utilidades_y_pdf.js` y se actualizó el registro en Supabase.
  4. Probado en vivo: la consulta responde HTTP 200 con 157 clientes y sus declaraciones completas.

### H. Blindaje de Búsqueda de Facturas Recibidas y Prevención de Falsos Ceros (`src/03_ingreso_y_sesion.js`)
- **Problema detectado (Walter Miño, RUC `0801048844001`):**
  - En el Paso 1 (`turbo_step1_facturas`), el bot configuró año, mes y tipo "Factura", y procedió a pulsar "Consultar".
  - Sin embargo, los eventos `change` en los `<select>` de PrimeFaces activaron peticiones AJAX en curso (`#popStatusPrime`, `.ui-blockui`), lo que ocasionó que el clic en `btnConsultar` fuera ignorado o bloqueado por el portal.
  - El bot esperó 30 segundos en polling; al no detectar la tabla ni un mensaje de "no existen datos", asumió erróneamente `noData: true` (0 facturas), pasando al paso de retenciones y dejando la base imponible de compras en blanco.
- **Solución implementada:**
  1. **Espera activa de AJAX:** Antes de pulsar "Consultar", el bot verifica y espera a que `#popStatusPrime`, `.ui-blockui` y `.ui-widget-overlay` desaparezcan.
  2. **Clic reforzado:** Se aplica `.focus()` y clic directo tanto al elemento `<button>` como al `span.ui-button-text`.
  3. **Reintentos inteligentes:** Si transcurren 3.5s o 7.5s de polling sin tabla, sin overlays y sin mensajes del SRI, se relanza el clic de búsqueda.
  4. **Detección exhaustiva de mensajes vacíos del SRI:** Se incorporaron selectores para `.ui-messages-warn-detail`, `#idMensajeConsulta`, "NO EXISTEN COMPROBANTES", "NO SE ENCONTRARON REGISTROS", etc.
  5. **Fallback nativo a TXT (`descargarTxtRecibidos`):** Si el polling finaliza sin tabla ni mensaje de error, el bot dispara la descarga del listado TXT oficial del SRI (`frmPrincipal:lnkTxtlistado`). Si el TXT contiene facturas, las extrae y procesa inmediatamente sin perder ninguna. Solo si el TXT está vacío concluye `noData: true`. Si el TXT falla, recarga la página para reintentar limpiamente en lugar de asumir 0.

### I. Resolución del Casillero 203 y el Falso 5% en Walter Miño (Commit `dacc26f`)
- **Problema detectado:** Al pulsar "Siguiente" en el formulario de Walter Miño, el SRI bloqueó el avance con:
  `* Casillero 203. Seleccione el decreto que determina la tarifa reducida a aplicar.`
  `* Casillero 203. El decreto seleccionado es incorrecto.`
- **Hallazgos con la radiografía del 📐:**
  1. El casillero 203 es el desplegable `concepto91` con 17 opciones.
  2. **Todas las opciones corresponden a Decretos Ejecutivos del 8%** (turismo en feriados). Ninguna es del 5%.
  3. **¿Por qué se activó el 203?** De las 157 facturas de Walter Miño, una factura minúscula (Fila 6) tenía `Base: $0.10, IVA: $0.02` (cociente 20%). Con holgura de centavos ($0.02), `clasificarTarifaIva()` la clasificaba erróneamente en el 5% por ser la primera del array `TARIFAS_IVA`. Esto escribió $0.10 en el casillero 540, disparando la exigencia del decreto en el casillero 203.
- **Solución implementada (`src/04_extraccion_datos.js`):**
  1. Se ajustó `clasificarTarifaIva()`: al 5% nunca se llega por simple holgura de centavos; se exige cercanía porcentual real (<= 1%). Para importes ínfimos (< $1), se asigna la tarifa más cercana (en este caso 15%).
  2. Al clasificarse al 15%, los $0.10 van al casillero 500/510 y **el casillero 540 queda en 0**, eliminando el reclamo del casillero 203 y permitiendo enviar la declaración de forma transparente.
  3. Matriz de `.agents/AGENTS.md` actualizada con `Casillero 203 = concepto91`.
  4. Suite de pruebas en `tests/iva5.html` ampliada a 544 comprobaciones verdes.

### J. Búsqueda Certera y Detección Verídica de "No existen datos" en Comprobantes Recibidos (Retenciones / NC)
- **Problema reportado:** Durante la extracción en `comprobantesRecibidos.jsf` (paso de retenciones o facturas), el bot no llegaba a disparar la consulta o se quedaba congelado esperando el mensaje oficial:
  `<span class="ui-messages-warn-summary">No existen datos para los parámetros  ingresados </span>`
- **Causas raíz detectadas en `src/03_ingreso_y_sesion.js` y `src/04_extraccion_datos.js`:**
  1. **Selector incompleto:** El bot solo buscaba `.ui-messages-warn-detail` y `.ui-messages-info-detail`. PrimeFaces inyecta el aviso "No existen datos..." dentro de `.ui-messages-warn-summary`, por lo que el mensaje existía en pantalla pero el bot no lo leía.
  2. **Destrucción de elementos en el DOM:** `oldMessages.forEach(m => m.remove())` eliminaba físicamente el contenedor `#formMessages:messages`. En la siguiente respuesta AJAX de JSF, PrimeFaces intentaba inyectar el nuevo mensaje en un elemento destruido, provocando fallos silenciosos.
  3. **Colisión de clics concurrentes:** `dispararClicConsultar()` disparaba `btnConsultar.click()` y una fracción de milisegundo después `span.click()`. En PrimeFaces, dos clics seguidos sobre el mismo botón disparan dos peticiones AJAX encoladas, cancelando la primera y congelando el ciclo.
  4. **Fallback ciego a 0:** En el Paso 3 (retenciones) y Paso 5 (notas de crédito), si el polling terminaba sin tabla ni `noData`, el bot asumía 0 retenciones/NC sin verificar el mensaje oficial de advertencia.
- **Solución implementada (Commit `e31220d`, Build `3.1.0+20260907.2105`):**
  1. **Detector Universal y Canónico (`detectarMensajeNoDatosSRI` en `src/02_servicios_y_memoria.js`):**
     - Inspecciona `.ui-messages-warn-summary`, `.ui-messages-warn-detail`, `.ui-messages-warn`, `.ui-messages-info-summary`, `.ui-datatable-empty-message`, `#formMessages:messages` y tolera los espacios dobles del SRI (`NO EXISTEN DATOS PARA LOS PARÁMETROS  INGRESADOS`).
     - Ignora mensajes obsoletos de consultas previas mediante atributo `data-sri-old="true"` sin alterar la estructura DOM.
  2. **Clic Certero y Reintentos Automáticos:**
     - Secuencia limpia de eventos (`mousedown` -> `mouseup` -> `click`) exclusiva sobre el botón de PrimeFaces (`frmPrincipal:btnConsultarSinRe`).
     - Si tras 3.5s, 7.5s o 13s no hay respuesta, ni spinner activo, ni mensaje oficial, el bot re-dispara el clic automáticamente.
  3. **Seguridad contra falsos ceros:**
     - Si tras 30 segundos no hay tabla de retenciones ni mensaje verídico de "No existen datos", el bot NO asume 0; recarga la página de comprobantes y reintenta limpiamente.
  4. **Banco de pruebas:** Creado `tests/recibidos_nodata.html` (6 comprobaciones automáticas añadidas a `tests/index.html`).

### K. Prevención de Botones Huérfanos y Timing de AJAX en Cambio de Tipo de Comprobante (Commit `78647af`, Build `3.1.0+20260907.2127`)
- **Problema reportado:** Durante la corrida automática (ej. en Notas de Crédito con Cárdenas Pesantes), el bot se detuvo ~40s en la consulta de recibidos con múltiples reintentos y fallback a TXT.
- **Causas raíz:**
  1. **Botón huérfano en reintentos:** `btnConsultar` se capturaba una sola vez por referencia antes de consultar. Si el evento `change` en `<select id="frmPrincipal:cmbTipoComprobante">` refrescaba el formulario vía JSF AJAX, el botón original quedaba desconectado del DOM (`isConnected === false`). Los reintentos (intento 2, 3, 4) hacían clic sobre un nodo muerto.
  2. **Colisión de eventos:** Se enviaba `btnConsultar.click()` a los 600ms de cambiar el combo, cuando la petición AJAX del combo aún estaba en tránsito o re-renderizando.
  3. **Salto prematuro de pendingAction en recarga:** Si la consulta fallaba, el estado en storage conservaba `nextStep` (ej. paso 6 extraer) en vez del paso de búsqueda (paso 5), forzando un timeout de 10s tras la recarga.
- **Solución implementada (`src/03_ingreso_y_sesion.js`):**
  1. `dispararClicConsultar()` ahora consulta `document.getElementById('frmPrincipal:btnConsultarSinRe')` fresco en el DOM en cada intento.
  2. Al cambiar `selTipo`, se espera `waitForPortal(3000)` para que JSF termine su actualización antes de buscar y pulsar "Consultar".
  3. En caso de error o recarga, se restablece explícitamente `pendingAction: 'turbo_stepX'` para reintentar la búsqueda limpia.

### L. Eliminación del Falso 5% en Facturas Mezcladas y Desbloqueo del Casillero 203 (Commit `a3deba6`, Build `3.1.0+20260907.2132`)
- **Problema detectado (Cabrera Berónica María, RUC `1103034052001`):**
  - Al presionar "Siguiente" en el formulario, el SRI bloqueó el avance con:
    `* casillero 203. seleccione el decreto que determina la tarifa reducida a aplicar.`
    `* casillero 203. el decreto seleccionado es incorrecto.`
- **Causa raíz analizada:**
  - De las 12 facturas de Cabrera, una factura de comercio minorista tenía `Base: $3.56, IVA: $0.16` (cociente 4.49%).
  - La holgura previa de `clasificarTarifaIva()` admitía 2 centavos de diferencia ($0.16 vs $0.178), clasificándola erróneamente en el balde del 5% (`resumen.iva5`) antes de evaluar el reparto de tarifas mezcladas.
  - Esto inyectó $3.56 en los casilleros 540 y 550, disparando el reclamo de decreto en el casillero 203.
  - En realidad, dicha factura es 100% una compra mezclada: **$1.07 al 15% ($0.16 de IVA exacto, error residual $0.0005) + $2.49 al 0%**.
- **Solución implementada (`src/04_extraccion_datos.js`):**
  - Se blindó `clasificarTarifaIva()`: para clasificar una factura al 5%, la diferencia debe ser $\le 0.01$ y no debe existir un reparto como factura mezclada (15% + 0%) con menor residuo.
  - Al reclasificarse como mezclada, los $1.07 van al 500/510 y $2.49 al 507/517. **Los casilleros 540 y 550 quedan en 0.00**, eliminando la exigencia del casillero 203 y permitiendo enviar la declaración sin bloqueos.
### M. Desbloqueo de Casillero 203 en Compras Minoristas (<$100) — Caso Ramón Orellana (Build `3.1.0+20260908.1441`)
- **Problema detectado (Ramón Orellana Benito Efraín, RUC `0701672370001`):**
  - Al avanzar al resumen con el botón "Siguiente", el validador JSF del SRI bloqueó el envío con:
    `* casillero 203. seleccione el decreto que determina la tarifa reducida a aplicar.`
    `* casillero 203. el decreto seleccionado es incorrecto.`
- **Causa raíz analizada:**
  - De las 16 facturas del período, la factura 1 tenía `Base: $23.71, IVA: $1.19, Total: $24.90` (cociente 5.0189%).
  - La condición anterior redondeaba los residuos a 2 decimales (`redondear(0.0045) = 0.00` vs `redondear(0.0000) = 0.00`), por lo que `difMezcla < dif5` (`0.00 < 0.00`) evaluaba a falso, cayendo en el casillero 540.
  - Al cargar $23.71 en el 540, el portal SRI exige obligatoriamente un decreto en el 203, donde solo existen decretos de turismo al 8% que el backend del SRI rechaza como incorrectos.
  - En la realidad comercial, un gasto de $24.90 no es compra industrial de materiales de construcción, sino una compra minorista mixta: **$7.93 al 15% ($1.19 de IVA exacto, residuo 0.0000) + $15.78 al 0%**.
- **Solución implementada (`src/04_extraccion_datos.js`):**
  - Se comparan los residuos reales sin redondeo prematuro y se protege toda compra menor a $100 que se explique con alta exactitud como factura mixta (`base0 >= 0.10`, `rawDifMezcla < 0.002`).
  - Los $7.93 van al 500/510 y los $15.78 al 507/517. Los casilleros 540 y 550 permanecen en `0.00`, evitando el bloqueo del 203 y manteniendo idéntico crédito tributario ($1.19).
  - Comprobaciones agregadas en `tests/iva5.html`. Build generado: `3.1.0+20260908.1441`.

---

## 🎯 3. TABLERO DE PENDIENTES Y PRÓXIMAS TAREAS

| Prioridad | Tarea / Asunto | Estado | Responsable / Acción Inmediata |
| :-: | :--- | :--- | :--- |
| **P1** | **Casillero 203 (Decreto del 5%)** | Scanner de `<select>` listo; falta automatizar la selección del decreto | Ver propuesta §4.1 abajo |
| **P1** | **Rotar la clave de R2 (sigue en `shared_config.js`)** | Verificado 09-sep-2026: `R2_SECRET_ACCESS_KEY` sigue en el código (64 chars). El mecanismo de Ajustes está completo y probado (campos Access Key ID + secreto + botón "Probar ahora"; banco `tests/claves.html` 28 verdes). | **El usuario**: rotar el token en Cloudflare (R2 → *Manage R2 API Tokens*, no Mi Perfil → API Tokens), cargar **las dos** partes en Ajustes, correr 🔌 «Probar ahora» hasta que diga "del almacén", y recién ahí vaciar `shared_config.js` (HANDOFF §4.1 — no vaciarlo antes o se rompe la subida). |
| **P1** | **Ejecutar migración RLS en Supabase** | Archivo SQL listo en `database/fix_sri_declaraciones_anon_rls.sql` | Ejecutar en SQL Editor de Supabase |
| **P2** | **Notificaciones Automáticas (WhatsApp / Email)** | `SalaDeEnvio.tsx` construida; falta automatizar envío vía Gmail API o Meta Cloud API | Ver propuesta §4.2 abajo |
| **P2** | **Laboratorio de Proveedores (CIIU → Crédito)** | Módulo base listo; falta mapear compatibilidad actividad cliente vs proveedor | Mantener criterio: el bot sugiere, no fuerza deducibilidad |
| **P3** | **Descarga Selectiva de XML para Facturas al 5% o Ambiguas** | Funciones `parsearXmlComprobante()` y `traerXmlDeComprobantes()` listas | Disparar solo en casos con `resumen.ambiguas` |

---

### E. Despliegue a producción de `santiagocordova-main` y visibilidad de comprobantes (07-sep-2026)
- **Problema reportado:** El PDF de Walter Miño (`0801048844001`, `2026-08`) no aparecía en `santiagocordova.com` en "Gestión Interna -> Menú Declaraciones".
- **Verificación en infra:**
  - En Cloudflare R2: el archivo `Declaracion_IVA_0801048844001_2026-08.pdf` (85,935 bytes) existe y responde `HTTP 200 OK`.
  - En Supabase: Walter Miño tiene registrada la declaración `2026-08` en `declaration_history` con estado `Enviada`, compras 15% ($4,317.46), compras 0% ($79.05), retenciones y la URL pública de R2.
- **Causa raíz en la web:**
  - El sub-repositorio `santiagocordova-main` estaba 5 commits por delante de `origin/main`.
  - La versión vieja en Vercel llamaba en `getClients()` a `billing_plans(*)` (tabla inexistente) y `is_deleted` (columna denegada a `anon`), arrojando `HTTP 401 / 42501 permission denied`.
  - La web en Vercel abortaba el refresco de Supabase y mantenía en memoria el caché previo de IndexedDB.
- **Acción ejecutada:**
  - Se verificó el build (`tsc --noEmit && vite build`) en verde (`✓ built in 1m 16s`).
  - Se hizo `git push origin main` en `santiagocordova-main` (commits `a0ce6d9..9afe3c7`). Vercel re-despliega con el fallback de 7 columnas públicas que recupera a los 157 clientes y todas sus declaraciones.

## 💡 4. PROPUESTAS TÉCNICAS Y DISEÑO DE SOLUCIONES

### 4.1. Propuesta: Automatización del Casillero 203 (Tarifa 5% - Decreto)
- **Contexto:** El SRI exige seleccionar un decreto en el casillero 203 (un `<select>` nativo o widget PrimeFaces) siempre que existan compras en materiales de construcción con tarifa 5% (casillero 540).
- **Diseño propuesto:**
  1. En Ajustes de la extensión (o en la configuración del cliente), permitir definir el decreto predeterminado (por ejemplo, el decreto de materiales de construcción vigente).
  2. Durante el paso de llenado (`05_llenado_formulario.js`), si el formulario reporta que requiere el casillero 203:
     - Leer las opciones disponibles con `sriMapaCasilleros()` / selector de opciones.
     - Si hay un solo decreto activo o coincide con la configuración predeterminada, seleccionarlo automáticamente y disparar el evento `change`.
     - Si hay ambigüedad y no está configurado, marcar en Omitidos como `formulario_incompleto` con la lista de decretos detectados para que el contador elija en 1 clic.

### 4.2. Propuesta: Envío Automático de Comprobantes por Email / WhatsApp
- **Email automático con PDF adjunto (Recomendado como siguiente paso):**
  - La infraestructura en `santiagocordova-main/telegram-bot/src/gmail.ts` ya tiene soporte de la API de Gmail.
  - Con una llamada al finalizar el guardado del comprobante (en `syncDeclarationToSupabase` o webhook), se puede disparar el correo al cliente con el PDF oficial adjunto directamente desde Gmail del estudio (límite de 500 correos/día gratuitos, suficiente para el volumen mensual).
- **WhatsApp Web / Meta Cloud API:**
  - Mantener la `SalaDeEnvio.tsx` para envíos manuales asistidos vía WhatsApp Web sin riesgo de baneo de número.
  - Para envíos 100% desatendidos, utilizar la Cloud API oficial de Meta con plantilla aprobada.

---

## 📁 5. MAPA DE ARCHIVOS CLAVE

```text
├── extenciones web/
│   ├── _EVIDENCIA_SRI/
│   │   ├── BIBLIA_FORMULARIO_IVA_2011.md <- ESPECIFICACIÓN CANÓNICA CASILLEROS IVA 2011
│   │   └── BIBLIA_PANTALLAS_SRI.md       <- CATÁLOGO DE CAPTURAS REALES DEL PORTAL
│   └── 01_Nueva_Luz_3.0/
│       ├── src/
│       │   ├── 01_utilidades_y_pdf.js    <- Sincronización Supabase, subida R2, tokens
│       │   ├── 02_servicios_y_memoria.js  <- SafeStorage, GhostMemory, semáforo SriLoop, Proveedores
│       │   ├── 03_ingreso_y_sesion.js     <- Keycloak SSO, control de cookies, auto-login
│       │   ├── 04_extraccion_datos.js     <- Extracción de facturas, retenciones y NC
│       │   ├── 05_llenado_formulario.js   <- Matemática tributaria, casilleros, mapaCasilleros
│       │   ├── 06_panel_interfaz.js       <- Interfaz HUD, extracción de período, control de lote
│       │   └── 07_navegacion_sri.js       <- Wizard de declaraciones, detección de sustitutiva
│       ├── build/content.js               <- BUNDLE GENERADO POR VITE (NO EDITAR DIRECTAMENTE)
│       ├── shared_config.js               <- Credenciales públicas (Supabase URL, R2 endpoints)
│       └── tests/                         <- Suites de validación HTML (periodo, login, iva5, etc.)
│
├── santiagocordova-main/              <- REPO INDEPENDIENTE (APP WEB)
│   ├── database/
│   │   ├── fix_sri_declaraciones_anon_rls.sql <- MIGRACIÓN SQL CRÍTICA PARA RLS
│   │   └── harden_full_rls.sql
│   ├── components/features/
│   │   └── SalaDeEnvio.tsx            <- Sala de notificación WhatsApp de comprobantes
│   └── services/
│       ├── supabase.ts
│       └── fileService.ts
```

## 2026-11-06 — Supabase en orden

- Se aplicó `PENDIENTE_SUPABASE_RLS.sql` al proyecto principal `afssvsxlxiwqgtcgvqxp`.
  Verificado por REST con la llave anon: `GET/PATCH` en `sri_declaraciones` y
  `clients` responden 200 (antes 401).
- Se aplicó `santiagocordova-main/database/orden_supabase_2026-11.sql`:
  RLS en `sri_padron_el_oro`, `search_path` fijo en `get_next_sri_secuencial`,
  política SELECT duplicada de `clients` eliminada, índice duplicado
  `idx_clients_ruc` eliminado e índice `tasks(client_id)` creado.
- Advisors de seguridad: quedaron solo `pg_trgm` en `public` y la protección
  de contraseñas filtradas de Auth (ambos WARN, sin impacto en el lote).
  La protección HIBP es exclusiva de planes Pro; quedó documentada, no aplicada.
- Auth: `site_url` estaba en `http://localhost:3000`. Se corrigió a
  `https://santiagocordova.com` y se agregaron los redirects de `www`,
  `portal` y `talonarioamigo` en `uri_allow_list`.
- Datos auditados: 139 clientes (131 activos, 3 borrados, 6 sin clave SRI),
  1196 declaraciones, 0 duplicados por `(client_id,type,period)`, 0 huérfanas.
- Se borraron 4 declaraciones de prueba (`2099-12 TestRLS` y `2027-01/02/03`).
- Se eliminó el bucket huérfano «Escudo de particulas…» (3 WebP, 38 MB,
  nunca accedidos; los originales siguen en el workspace).
- Se eliminó el proyecto `uvrpvramkocndrbeugls` («musicelelemento-hash's
  Project»): 1 tabla demo, 9 filas, 0 usuarios y 0 buckets.
- Queda un solo proyecto: `afssvsxlxiwqgtcgvqxp` (SantiagoCordova.com).
