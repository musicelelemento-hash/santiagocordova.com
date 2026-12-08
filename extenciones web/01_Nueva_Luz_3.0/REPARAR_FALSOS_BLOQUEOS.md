# Reparar las marcas de «cuenta bloqueada» del 03-dic-2026

## Qué pasó

Al correr un lote, **todos** los clientes salían omitidos con:

> El SRI reporta que la cuenta de … está bloqueada/inactiva. Omitida para
> continuar el lote.

Ese mensaje **no lo dice el SRI**: lo escribe la extensión. El detector de
bloqueo leía el contenedor entero del login (`#kc-content-wrapper`), donde vive
siempre el enlace «Generar o recuperar clave» (captura 02 de la Biblia), y
tomaba ese texto fijo como si el portal hubiera avisado un bloqueo. Como la
comprobación corre al cargar la página —antes de cualquier intento de login—
fallaba para todos los contribuyentes, no para uno.

El código está corregido desde el build **3.7.16+20261203.2153**
(`avisoDeBloqueoDelPortal()` en `src/01_utilidades_y_pdf.js`). Esta nota es para
borrar las marcas que dejó la corrida mala: sin esto, la extensión sigue
saltándose a los clientes aunque el detector ya no los marque.

## Qué marcas dejó (y qué borra la reparación)

| Dónde | Qué | Se borra |
| :--- | :--- | :--- |
| `chrome.storage` → `sri_tried_credentials[ruc]` | `status: 'locked'` | sí — es lo que bloquea el login en `canAttemptLogin()` |
| `chrome.storage` → `flagged_errors[ruc]` | `'cuenta_bloqueada'` | sí |
| `chrome.storage` → `sc_omitidos[ruc]` | `motivo: 'cuenta_bloqueada'` | sí |
| Supabase → `clients.tax_profile.sriCredencial.estado` | `'bloqueada'` | sí — es lo que excluye al cliente del lote en la web y el popup |

**Un bloqueo real no se toca**: el camino bueno guarda el mensaje del portal en
`motivo` / `detalle` / `reason` («Clave bloqueada, acceda a recuperar clave…»).
La reparación sólo borra las marcas **sin mensaje**, que son las de este fallo.

## Paso 1 · Bóveda local (una vez, en el navegador que corrió el lote)

Abrí la consola **del popup de la extensión**: clic derecho sobre el icono de
la extensión → *Inspeccionar popup*. Si Chrome pide `allow pasting`, escribilo.

Pegá esto y mirá el número que devuelve:

```js
chrome.storage.local.get(['sri_tried_credentials','flagged_errors','sc_omitidos'], (r) => {
  const GEN = 'Cuenta bloqueada o intentos superados en el SRI';
  const pareceBloqueo = (t) => /bloque|suspend|inactiv|inhabilit|intentos/i.test(String(t || ''));
  const tried = r.sri_tried_credentials || {};
  const errs  = r.flagged_errors || {};
  const omit  = r.sc_omitidos || {};
  const rucs = Object.keys(tried).filter((k) => {
    const e = tried[k] || {};
    if (e.status !== 'locked' && e.status !== 'blocked') return false;
    const razon = String(e.reason || '');
    return razon === GEN || !pareceBloqueo(razon);   // sin mensaje del portal = falso positivo
  });
  rucs.forEach((k) => {
    delete tried[k];
    if (errs[k] === 'cuenta_bloqueada') delete errs[k];
    if (omit[k] && omit[k].motivo === 'cuenta_bloqueada' && !pareceBloqueo(omit[k].detalle)) delete omit[k];
  });
  chrome.storage.local.set({ sri_tried_credentials: tried, flagged_errors: errs, sc_omitidos: omit },
    () => console.log('Marcas borradas:', rucs.length, rucs));
});
```

`Marcas borradas: N` tiene que ser el total de clientes del lote (o muy cerca).
Si sale `0`, no había nada que borrar: revisá que sea el navegador correcto.

## Paso 2 · Ficha web (Supabase → SQL Editor)

Consulta primero el tipo de la columna (Supabase la crea `jsonb`):

```sql
select data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'clients' and column_name = 'tax_profile';
```

Si dice `jsonb`, corré:

```sql
update public.clients
set tax_profile = jsonb_set(
      jsonb_set(
        jsonb_set(coalesce(tax_profile, '{}'::jsonb),
                  '{sriCredencial,estado}', to_jsonb('ok'::text)),
        '{sriCredencial,motivo}',
        to_jsonb('Marca borrada: falso positivo del detector (03-dic-2026)'::text)
      ),
      '{sriCredencial,cuando}', to_jsonb(now())
    ),
    updated_at = now()
where tax_profile->'sriCredencial'->>'estado' = 'bloqueada'
  and (
        tax_profile->'sriCredencial'->>'motivo' = 'Cuenta bloqueada en el SRI'
     or coalesce(tax_profile->'sriCredencial'->>'motivo', '') !~* 'bloque|suspend|inactiv|inhabilit|intentos'
  );
```

Si la columna fuera `json` (no debería), hay que castear: mismo `update` con
`(jsonb_set(...))::json` y `tax_profile::jsonb` adentro. **No borres la fila ni
el `tax_profile` entero**: se pisan `historial`, `hashClave`, `ultimo_ingreso`
y el resto del perfil tributario.

Para ver qué quedó:

```sql
select ruc, name, tax_profile->'sriCredencial'->>'estado' as estado,
       tax_profile->'sriCredencial'->>'motivo' as motivo
  from public.clients
 where tax_profile->'sriCredencial'->>'estado' <> 'ok' and tax_profile ? 'sriCredencial'
 order by name;
```

## Paso 3 · Refrescar y volver a correr

1. `chrome://extensions` → ↻ en la extensión (cargó `build/content.js` nuevo).
2. En el popup: **Sincronizar claves** (trae de Supabase el `sriCredencial` ya
   limpio a la caché local; sin esto el popup sigue excluyendo al cliente).
3. Recargá la pestaña del SRI (F12 → refrescar) para que corra el content
   script nuevo: en consola tiene que aparecer el sello
   `build: 3.7.16+20261203.2153`.
4. Corré el lote con **2 o 3 clientes** primero. En la consola del portal, el
   primer cliente ya no debe decir `🔎 [LOGIN] El portal rechaza la credencial`.

## Si un cliente vuelve a salir bloqueado

Ahora sí es el portal. La línea `🔎 [LOGIN] El portal rechaza la credencial. Lo
que dice el formulario: «…»` imprime el texto exacto que se leyó, y la ficha
del cliente en la web muestra ese mismo texto como motivo de la alerta roja.
Si es «Clave bloqueada, acceda a recuperar clave» → recuperar clave en el SRI
y actualizarla; si dice «inactiva» y no habla de la clave → el RUC está
suspendido, hay que reactivarlo.
