// ── Navegación a Comprobantes Recibidos (Regla Inmutable) ──────────────
async function navegarAComprobantes() {
    const url = window.location.href.toLowerCase();
    // Si estamos en login, ni lo intentamos
    if (url.includes('/auth/realms/') || url.includes('login')) {
        log.warn('🔒 Navegación abortada: Estamos en la página de login.');
        return false;
    }

    // Si ya estamos en la página de comprobantes recibidos
    if (url.includes('comprobantesrecibidos.jsf')) {
        log.info('✅ Ya estamos en Comprobantes Recibidos.');
        return true;
    }
    log.debug('🚀 [REGLA INMUTABLE] Navegando a Comprobantes Electrónicos Recibidos vía Puente SSO...');
    if (typeof safeStatus === 'function') safeStatus('🚀 Abriendo Comprobantes Recibidos...');
    window.location.href = SRI_PUENTE_RECIBIDOS;
    return true;
}

async function autoLlenarPeriodoFiscal(data) {
    log.debug('📅 Auto-llenando Periodo Fiscal...');

    let anio, mesIndex;
    if (data && data.year) {
        anio = data.year;
        mesIndex = data.monthIndex;
    } else {
        const fechaActual = new Date();
        const mesAnterior = new Date(fechaActual.getFullYear(), fechaActual.getMonth() - 1, 1);
        anio = mesAnterior.getFullYear();
        mesIndex = mesAnterior.getMonth();
    }

    const valorPeriodo = `${(mesIndex + 1).toString().padStart(2, '0')}/${anio}`;
    log.debug(`   🎯 Periodo objetivo: ${valorPeriodo}`);

    let camposLlenados = 0;

    // 2. Llenar Selección (Obligación)
    let obligacionSeleccionada = false;

    // Buscar select de Obligación
    const selects = document.querySelectorAll('select');
    for (const s of selects) {
        for (const opt of s.options) {
            if (opt.text.toUpperCase().includes('DECLARACION DE IVA') || opt.value.includes('2011')) {
                if (s.value !== opt.value) {
                    s.value = opt.value;
                    s.dispatchEvent(new Event('change', { bubbles: true }));
                    log.info('   ✅ Obligación seleccionada');
                    obligacionSeleccionada = true;
                } else {
                    log.debug('   ℹ️ Obligación ya estaba seleccionada');
                    obligacionSeleccionada = true;
                }
                break;
            }
        }
        if (obligacionSeleccionada) break;
    }

    if (obligacionSeleccionada) {
        // Elegir la obligación repinta el paso 1 entero. Lo que hay que esperar
        // NO es un número de segundos: es que aparezca el campo de período, que
        // es lo próximo que se va a tocar. `calPeriodo` está en la Matriz
        // Tatuada (§6C), así que la condición no es una suposición.
        await esperarAjaxSri(
            () => document.getElementById('frmFlujoDeclaracion:calPeriodo') ||
                  document.querySelector('[id$="calPeriodo"]'),
            'el campo de período del paso 1');
    }

    // 3. Llenar Periodo
    log.debug('   🔍 Buscando campo Periodo...');
    let inputPeriodo = null;

    // Estrategia 1: XPath exacto (Label -> Input)
    const xpaths = [
        "//label[contains(text(), 'Período')]/following::input[1]",
        "//label[contains(text(), 'Periodo')]/following::input[1]",
        "//span[contains(text(), 'Período')]/following::input[1]"
    ];

    for (const xpath of xpaths) {
        try {
            const result = document.evaluate(xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
            if (result.singleNodeValue) {
                inputPeriodo = result.singleNodeValue;
                log.info(`   ✅ Encontrado por XPath: ${xpath}`);
                break;
            }
        } catch (e) { /* XPath inválido: se prueba el siguiente */ }
    }

    // Estrategia 2: Selectores de ID comunes en PrimeFaces (calendar inputs)
    if (!inputPeriodo) {
        const inputs = document.querySelectorAll('input[type="text"]');
        for (const inp of inputs) {
            const id = inp.id.toLowerCase();
            const placeholder = inp.placeholder ? inp.placeholder.toLowerCase() : '';

            // "fecha", "periodo", "fiscal", o placeholder tipo fecha
            if ((id.includes('periodo') || id.includes('fecha') || id.includes('fiscal')) &&
                (placeholder.includes('/') || inp.classList.contains('hasDatepicker') || inp.className.includes('calendar'))) {
                inputPeriodo = inp;
                log.info(`   ✅ Encontrado por ID/Class: ${inp.id}`);
                break;
            }
        }
    }

    if (inputPeriodo) {
        // HACK PRIMEFACES: Simular interacción real
        inputPeriodo.focus();
        inputPeriodo.click();
        await sleep(100);

        // Intento 1: Escribir directo
        inputPeriodo.value = valorPeriodo;
        if (inputPeriodo.value !== valorPeriodo) {
            log.warn('   ⚠️ Input tiene máscara/bloqueo, intentando forzar...');
        }

        // PrimeFaces no lee el .value asignado por script hasta que se notifica.
        inputPeriodo.dispatchEvent(new Event('input', { bubbles: true }));
        inputPeriodo.dispatchEvent(new Event('change', { bubbles: true }));
        inputPeriodo.blur();
        log.info(`   ✅ Periodo fiscal establecido: ${valorPeriodo}`);
    }
}

/**
 * Publica el resumen de compras por proveedor en `clients.tax_profile`.
 * Merge: no pisa otras claves del perfil ni otros períodos. Si la nube no
 * está configurada o falla, no rompe la extracción.
 */
async function publicarComprasEnLaNube(ruc, periodo, proveedores) {
    try {
        const cfg = (typeof window !== 'undefined' && window.SC_CONFIG) || {};
        const url = String(cfg.SUPABASE_URL || '').trim();
        const key = String(cfg.SUPABASE_ANON_KEY || '').trim();
        if (!url || !key || !ruc || !periodo) return;

        const cab = { apikey: key, Authorization: `Bearer ${await scBearer(key)}`, "Content-Type": "application/json" };
        const res = await fetch(`${url}/rest/v1/clients?ruc=eq.${encodeURIComponent(ruc)}&select=id,tax_profile`, { headers: cab });
        if (!res.ok) return;
        const filas = await res.json();
        const cli = Array.isArray(filas) ? filas[0] : null;
        if (!cli || !cli.id) return;

        const tp = (cli.tax_profile && typeof cli.tax_profile === 'object') ? cli.tax_profile : {};
        const purchaseSummary = {
            ...(tp.purchase_summary && typeof tp.purchase_summary === 'object' ? tp.purchase_summary : {}),
            [periodo]: proveedores,
        };

        const patch = await fetch(`${url}/rest/v1/clients?id=eq.${encodeURIComponent(cli.id)}`, {
            method: 'PATCH',
            headers: { ...cab, Prefer: "return=minimal" },
            body: JSON.stringify({ tax_profile: { ...tp, purchase_summary: purchaseSummary } }),
        });
        if (patch.ok) {
            log.debug(`[COMPRAS] ${proveedores.length} proveedor(es) publicados para ${ruc} (${periodo}).`);
        }
    } catch (e) {
        log.warn('[COMPRAS] No se pudo publicar en la nube:', e && e.message);
    }
}

async function extraerTodasLasFacturas() {
    log.debug('Iniciando extracción de facturas...');

    const todasLasFacturas = [];
    let paginaActual = 1;

    while (true) {
        log.debug('Procesando página ' + paginaActual);
        if (await cortarSiPidieronParar('extracción de facturas')) break;
        await esperarTabla();

        // ELITE v13.1: Feedback de progreso en tiempo real
        if (window.sriAssistant) {
            window.sriAssistant.log(`📄 Procesando página ${paginaActual}...`);
        }

        const facturasPagina = extraerFacturasPaginaActual();
        log.debug('Extraídas ' + facturasPagina.length + ' facturas');

        if (facturasPagina.length === 0) break;

        todasLasFacturas.push(...facturasPagina);

        const hayMasPaginas = await irSiguientePagina();
        if (!hayMasPaginas) break;

        paginaActual++;
        // irSiguientePagina() ya esperó a que la página cambiara de verdad.
        // Lo único que queda por vigilar es un segundo AJAX en curso.
        await esperarAjaxSri(null, `página ${paginaActual} de facturas`);
    }

    log.debug('Total: ' + todasLasFacturas.length + ' facturas');

    // §7 · Cada proveedor que aparece queda anotado. No se le pregunta nada a
    // nadie: se aprende mirando, y lo aprendido sirve para todos los clientes
    // que le compren. Anotar nunca puede romper una extracción.
    let rucsAl5 = new Set();
    if (typeof Proveedores !== 'undefined') {
        try {
            await Proveedores.registrarLote(todasLasFacturas, await rucDelClienteActual());
            // Se pide DESPUÉS de anotar, así el 5% que aparezca en esta misma
            // extracción ya cuenta para las mezcladas de esta misma extracción.
            rucsAl5 = await Proveedores.losQueFacturanAl5();
        } catch (e) { log.warn('🏷️ [PROVEEDORES] No se pudieron anotar:', e.message); }
    }

    const resumen = calcularResumen(todasLasFacturas, { rucsAl5 });

    // 🧾 XML DE LAS CANDIDATAS AL 5% — el dato dicho, no deducido
    // (AGENTS §0b.7). APOLO y REYES (09-sep-2026) se frenaron en el 203 con
    // compras leídas al 5% por el cociente (96.43, 3.438,10, …) que TAMBIÉN
    // caben como mezcladas 15%+0%. El cociente no distingue; el XML sí: dice
    // cuánto va en cada tarifa, línea por línea. Se baja SOLO cuando la
    // consulta quedó en una sola página (si hay paginación, el índice de fila
    // de otra página ya no mapea acá) y el resultado se guarda en
    // `sri_revision_5p` para decidir con el emisor y las tarifas a la vista.
    if ((resumen.al5 || []).length > 0 && paginaActual === 1 &&
        todasLasFacturas.length <= 75 && typeof traerXmlDeComprobantes === 'function') {
        try {
            const indices = resumen.al5.map((f) => f.numero - 1);
            const xmls = await traerXmlDeComprobantes(indices, { pausaMs: 700, tope: 10 });
            const revisadas = resumen.al5.map((f) => {
                const xml = xmls.get(f.numero - 1) || null;
                const tarifas = xml && xml.porTarifa ? Object.keys(xml.porTarifa) : [];
                let veredicto;
                if (!xml) veredicto = 'no se pudo leer';
                else if (tarifas.some((t) => Number(t) === 5 && (xml.porTarifa[t].base || 0) > 0.005)) {
                    veredicto = '5 REAL: necesita el decreto del 203';
                } else if (tarifas.length > 0) {
                    veredicto = 'mezclada/otra: NO lleva decreto del 203 (' +
                                tarifas.map((t) => `${t}%`).join('+') + ')';
                } else veredicto = 'revisar: sin tarifas en el XML';
                return { numero: f.numero, rucRazon: f.rucRazon, base: f.base, iva: f.iva,
                         fila: f.numero - 1, veredicto, xml };
            });
            revisadas.forEach((f) => {
                log.warn(`   🧾 [XML 5%] Fila ${f.numero}: ${f.rucRazon} · base $${f.base} · IVA $${f.iva} → ${f.veredicto}`);
            });
            const clienteRuc = (typeof rucDelClienteActual === 'function') ? await rucDelClienteActual() : '';
            await SafeStorage.set({
                sri_revision_5p: {
                    at: Date.now(),
                    ruc: clienteRuc,
                    lista: revisadas.map((f) => ({ ...f, xml: f.xml ? { porTarifa: f.xml.porTarifa, numAutorizacion: f.xml.numAutorizacion || '' } : null }))
                }
            });
            if (revisadas.some((f) => f.veredicto.includes('5 REAL'))) {
                log.warn('   🧾 [XML 5%] Al menos una es 5% REAL → el 203 la va a frenar (decisión del contador).');
            }
        } catch (e) {
            // El XML es diagnóstico: jamás tumba la extracción.
            log.warn('🧾 [XML 5%] No se pudo bajar el XML de las candidatas:', e.message);
        }
    }

    // 🧾 XML DE LAS AMBIGUAS — resolverlas de verdad, no solo avisarlas
    // (AGENTS §0b.7 / §11). Se baja SOLO cuando la consulta quedó en una
    // sola página, misma condición que el bloque del 5% de arriba.
    if (paginaActual === 1 && todasLasFacturas.length <= 75) {
        await resolverAmbiguasConXml(resumen, todasLasFacturas);
    }

    try {
        const clienteRuc = (typeof rucDelClienteActual === 'function') ? await rucDelClienteActual() : '';
        if (clienteRuc && typeof SafeStorage !== 'undefined') {
            const provMap = new Map();
            todasLasFacturas.forEach(f => {
                const nombre = String(f.razonSocial || f.nombre || f.rucRazon || 'Proveedor').trim();
                const base = Number(f.valorSinImpuestos || f.base || 0);
                const prev = provMap.get(nombre) || { nombre, total: 0, facturas: 0 };
                prev.total += base;
                prev.facturas += 1;
                provMap.set(nombre, prev);
            });
            // Lista completa por proveedor (con RUC) para la Bóveda de la web.
            const provRuc = new Map();
            // Decisiones del contador: proveedor sin derecho a crédito.
            let mapaCredito = new Map();
            try {
                if (typeof Proveedores !== 'undefined' && Proveedores.mapaCredito) {
                    mapaCredito = await Proveedores.mapaCredito(clienteRuc);
                }
            } catch (e) { /* sin mapa: todo entra como crédito */ }
            todasLasFacturas.forEach((f) => {
                const m = String(f.rucRazon || '').match(/(\d{13})/);
                const ruc = m ? m[1] : '';
                const nombre = String(f.razonSocial || f.rucRazon || 'Proveedor').trim();
                const clave = ruc || nombre;
                const base = Number(f.valorSinImpuestos || f.base || 0);
                const iva = Number(f.valorIva || f.iva || 0);
                const prev = provRuc.get(clave) || { ruc, razonSocial: nombre, base: 0, iva: 0, facturas: 0, sinCredito: false };
                if (ruc) {
                    const dec = mapaCredito.get(ruc);
                    if (dec && dec.deducible === false) prev.sinCredito = true;
                }
                prev.base = Number((prev.base + base).toFixed(2));
                prev.iva = Number((prev.iva + iva).toFixed(2));
                prev.facturas += 1;
                provRuc.set(clave, prev);
            });
            const proveedores = Array.from(provRuc.values())
                .filter((p) => p.base > 0 || p.iva > 0)
                .sort((a, b) => b.base - a.base);

            let periodoObjetivo = '';
            try {
                const st = await SafeStorage.get(['sri_target_period']);
                const tp = st.sri_target_period;
                if (tp && tp.year && typeof tp.monthIndex === 'number') {
                    periodoObjetivo = `${tp.year}-${String(tp.monthIndex + 1).padStart(2, '0')}`;
                }
            } catch (e) { /* sin período: se publica sin clave */ }

            const topProveedores = Array.from(provMap.values())
                .sort((a, b) => b.total - a.total)
                .slice(0, 3)
                .map(p => ({
                    nombre: p.nombre,
                    total: Number(p.total.toFixed(2)),
                    facturas: p.facturas
                }));

            await SafeStorage.set({
                sri_ultimo_arqueo_compras: {
                    ruc: clienteRuc,
                    timestamp: Date.now(),
                    totalFacturas: todasLasFacturas.length,
                    // Estos campos se leían de `resumen.baseTotal`, `iva15.base`,
                    // `tarifaCero`… que NO EXISTEN: el arqueo se guardaba en
                    // ceros y un diagnóstico que miente es peor que ninguno.
                    // Ahora salen de los tres baldes que sí se calculan.
                    totalBase: redondear((resumen.iva0?.baseImponible || 0) +
                                         (resumen.iva5?.baseImponible || 0) +
                                         (resumen.iva15?.baseImponible || 0)),
                    totalIva: redondear((resumen.iva0?.montoIva || 0) +
                                        (resumen.iva5?.montoIva || 0) +
                                        (resumen.iva15?.montoIva || 0)),
                    base15: redondear(resumen.iva15?.baseImponible || 0),
                    iva15: redondear(resumen.iva15?.montoIva || 0),
                    base5: redondear(resumen.iva5?.baseImponible || 0),
                    iva5: redondear(resumen.iva5?.montoIva || 0),
                    base0: redondear(resumen.iva0?.baseImponible || 0),
                    // 🧾 Facturas completas: las usa la web para generar el ATS.
                    // ANTES: cada factura salía SIEMPRE como tarifaIva=15 y
                    // tieneCreditoTributario=true, sin mirar lo que el resto de
                    // esta misma extracción ya sabía. Una compra al 0% o al 5%
                    // salía en el ATS como si fuera tarifa plena, y una que el
                    // contador marcó SIN derecho en 🏷️ (502/512 del formulario)
                    // salía igual con crédito (codSustento '01' en vez de '02' —
                    // ver utils/atsXml.ts). El 104 declaraba una cosa y el ATS
                    // otra: el SRI cruza los dos, y esa es la clase de diferencia
                    // que termina en una notificación. Se usa la tarifa real de
                    // CADA comprobante (la misma que ya decide a qué balde va en
                    // calcularResumen) y la decisión real del contador por RUC de
                    // proveedor (el mismo mapaCredito que arma `proveedores` arriba).
                    // Una mezclada/ambigua (tarifa === null) se queda en 15: el ATS
                    // de hoy no sabe partir UN comprobante en dos líneas de tarifa
                    // distinta — eso sigue siendo revisión manual antes de presentar.
                    invoices: todasLasFacturas.map((f, i) => {
                        const tarifaReal = (typeof clasificarTarifaIva === 'function')
                            ? clasificarTarifaIva(f.valorSinImpuestos, f.iva).tarifa : null;
                        const rucProv = (typeof rucDeFactura === 'function') ? rucDeFactura(f) : '';
                        const decisionCredito = rucProv ? mapaCredito.get(rucProv) : null;
                        const sinCredito = !!(decisionCredito && decisionCredito.deducible === false);
                        return {
                            id: 'ext-' + clienteRuc + '-' + (f.numero || i),
                            numero: f.numero,
                            secuencial: f.secuencial || '',
                            fechaEmision: f.fechaEmision || '',
                            rucEmisor: f.rucEmisor || '',
                            razonSocial: f.rucRazon || '',
                            valorSinImpuestos: f.valorSinImpuestos || 0,
                            iva: f.iva || 0,
                            importeTotal: f.importeTotal || 0,
                            tieneCreditoTributario: !sinCredito,
                            tarifaIva: (tarifaReal === 0 || tarifaReal === 5) ? tarifaReal : 15,
                            tipoComprobante: f.tipoComprobante || 'factura',
                            claveAcceso: f.claveAcceso || '',
                            establecimiento: f.establecimiento || '',
                            puntoEmision: f.puntoEmision || ''
                        };
                    }),

        topProveedores,
                    proveedores,
                    periodo: periodoObjetivo
                }
            });
            log.debug(`📊 [ARQUEO COMPRAS] Resumen guardado para ${clienteRuc}: ${todasLasFacturas.length} facturas.`);

            // A la nube: la Bóveda de la web muestra estas compras por proveedor.
            if (proveedores.length && periodoObjetivo) {
                publicarComprasEnLaNube(clienteRuc, periodoObjetivo, proveedores).catch(() => {});
            }
        }
    } catch (e) {
        log.warn('📊 [ARQUEO COMPRAS] No se pudo guardar el arqueo:', e.message);
    }

    return resumen;
}

/**
 * Intenta resolver `resumen.ambiguas` con el XML de cada comprobante — la
 * tarifa DICHA por quien emitió, línea por línea, en vez del cociente
 * adivinado (AGENTS §0b.7 / §11). Hoy una ambigua cae por defecto en
 * `iva15` (ver `calcularResumen()`, más arriba en este archivo) y frena el
 * envío vía `iva_sin_ubicar` (§9a) — el contador tiene que abrirla a mano.
 *
 * Si el XML de una fila resuelve limpio (sin `tarifasDesconocidas`), se
 * revierte EXACTAMENTE lo que se había sumado por defecto a `iva15` y se
 * reparte de verdad con `repartirXmlEnResumen()`. Si no resuelve limpio —o
 * no se puede leer— esa fila queda intacta: sigue ambigua, sigue frenando,
 * la mira el contador. Nunca deja el resumen peor que sin el XML.
 *
 * Muta `resumen` in-place (mismo contrato que `repartirXmlEnResumen`) y
 * también lo devuelve, para poder testearla llamándola directo.
 *
 * @param {Object} resumen Lo que devuelve calcularResumen().
 * @param {Array<Object>} facturas El mismo array que se le pasó a
 *   calcularResumen() — hace falta para el `valorSinImpuestos`/`iva`/
 *   `importeTotal` SIN redondear de cada ambigua (`resumen.ambiguas` sólo
 *   trae los valores ya redondeados con `redondear()`).
 * @returns {Promise<Object>} el mismo `resumen`, mutado.
 */
async function resolverAmbiguasConXml(resumen, facturas) {
    if (!resumen || !(resumen.ambiguas || []).length) return resumen;
    if (typeof traerXmlDeComprobantes !== 'function') return resumen;

    try {
        const indices = resumen.ambiguas.map((f) => f.numero - 1);
        const xmls = await traerXmlDeComprobantes(indices, { pausaMs: 700, tope: 10 });
        const resueltas = new Set();

        resumen.ambiguas.forEach((amb) => {
            const xml = xmls.get(amb.numero - 1) || null;
            if (!xml || !xml.porTarifa) {
                log.warn(`   ⚠️ [XML AMBIGUA] Fila ${amb.numero}: no se pudo leer el XML. Sigue ambigua.`);
                return;
            }
            if ((xml.tarifasDesconocidas || []).length > 0) {
                log.warn(`   ⚠️ [XML AMBIGUA] Fila ${amb.numero}: el XML trae una tarifa que no se ` +
                             `reconoce (${xml.tarifasDesconocidas.join(', ')}). Sigue ambigua, la mira el contador.`);
                return;
            }

            const original = (facturas || [])[amb.numero - 1];
            const baseOriginal = original ? original.valorSinImpuestos : amb.base;
            const ivaOriginal = original ? original.iva : amb.iva;
            const totalOriginal = original ? original.importeTotal : (amb.base + amb.iva);
            resumen.iva15.cantidad--;
            resumen.iva15.baseImponible -= baseOriginal;
            resumen.iva15.montoIva -= ivaOriginal;
            resumen.iva15.total -= totalOriginal;

            repartirXmlEnResumen(resumen, xml);

            // El detalle tiene que seguir al resumen. Esta fila ya no está
            // entera en el 15%: sale su entrada vieja y entran las porciones
            // que dice el XML, con el mismo emisor.
            resumen.detalle15 = (resumen.detalle15 || []).filter((d) => d.numero !== amb.numero);
            resumen.detalle5 = (resumen.detalle5 || []).filter((d) => d.numero !== amb.numero);
            const emisorXml = original ? rucDeFactura(original) : '';
            Object.keys(xml.porTarifa).forEach((k) => {
                const t = Number(k);
                const p = xml.porTarifa[k];
                if (!p) return;
                const fila = {
                    numero: amb.numero,
                    ruc: emisorXml,
                    rucRazon: amb.rucRazon,
                    base: redondear(p.base),
                    iva: redondear(p.iva)
                };
                if (t === 5) resumen.detalle5.push(fila);
                else if (t !== 0) resumen.detalle15.push(fila);
            });

            resueltas.add(amb.numero);
            log.debug(`   🧾 [XML AMBIGUA] Fila ${amb.numero} resuelta: ${amb.rucRazon} → ` +
                        `${Object.keys(xml.porTarifa).map((t) => `${t}%`).join('+')}.`);
        });

        if (resueltas.size) {
            resumen.ambiguas = resumen.ambiguas.filter((a) => !resueltas.has(a.numero));
            log.debug(`🧾 [XML AMBIGUA] ${resueltas.size} de ${indices.length} ambigua(s) resuelta(s) con el XML.`);
        }
    } catch (e) {
        // Si falla, el resumen queda exactamente como estaba antes de
        // esta función: nunca peor que sin el XML.
        log.warn('🧾 [XML AMBIGUA] No se pudo bajar el XML de las ambiguas:', e.message);
    }

    return resumen;
}

function extraerFacturasPaginaActual() {
    log.debug('🔍 DEBUG: Iniciando extraerFacturasPaginaActual');
    const facturas = [];

    // NUEVA ESTRATEGIA: Buscar tabla por encabezados de columna
    let tabla = null;
    const todasLasTablas = document.querySelectorAll('table');
    log.debug(`🔍 DEBUG: Analizando ${todasLasTablas.length} tablas en la página...`);

    for (const t of todasLasTablas) {
        const encabezados = t.querySelectorAll('thead th, thead td');
        const textoEncabezados = Array.from(encabezados).map(th => th.textContent.toLowerCase().trim()).join(' ');

        // Buscar tabla que contenga los encabezados característicos de comprobantes
        if (textoEncabezados.includes('valor sin impuestos') &&
            textoEncabezados.includes('iva') &&
            textoEncabezados.includes('importe total')) {
            tabla = t;
            log.info(`✅ DEBUG: Encontrada tabla de comprobantes por encabezados: id="${t.id}", class="${t.className}"`);
            log.debug(`   Encabezados: ${textoEncabezados.substring(0, 100)}...`);
            break;
        }
    }

    // Fallback: Intentar selectores tradicionales si no se encontró por encabezados
    if (!tabla) {
        log.debug('🔍 DEBUG: No se encontró por encabezados, intentando selectores tradicionales...');
        tabla = document.querySelector('table[id*="dtComprobantes"]');
    }

    if (!tabla) {
        tabla = document.querySelector('table[id*="Comprobantes"]');
    }

    if (!tabla) {
        tabla = document.querySelector('.ui-datatable-tablewrapper table');
    }

    // Buscar tabla RichFaces con clase rf-dt que tenga datos de comprobantes
    if (!tabla) {
        const tablasRF = document.querySelectorAll('table.rf-dt');
        log.debug(`🔍 DEBUG: Buscando entre ${tablasRF.length} tablas RichFaces...`);

        for (const t of tablasRF) {
            const primeraFila = t.querySelector('tbody tr');
            if (primeraFila) {
                const texto = primeraFila.textContent;
                // Verificar si contiene datos que parecen de comprobantes (números largos, RUC, etc)
                if (texto.match(/\d{13}/) || texto.toLowerCase().includes('factura') || texto.includes('$')) {
                    tabla = t;
                    log.info(`✅ DEBUG: Encontrada tabla RichFaces con datos de comprobantes: id="${t.id}"`);
                    break;
                }
            }
        }
    }

    log.debug('🔍 DEBUG: Tabla encontrada:', tabla ? 'SÍ' : 'NO');

    if (!tabla) {
        log.error('❌ DEBUG: No se encontró tabla con ningún selector');
        log.error('⚠️ POSIBLES CAUSAS:');
        log.error('   1. No has hecho clic en el botón "Consultar" después de configurar la búsqueda');
        log.error('   2. El CAPTCHA no se resolvió correctamente');
        log.error('   3. No hay resultados para el período seleccionado');

        log.debug('📊 DEBUG: Tablas encontradas en la página:');
        todasLasTablas.forEach((t, i) => {
            const headers = t.querySelectorAll('thead th, thead td');
            const headerText = Array.from(headers).map(h => h.textContent.trim()).join(', ');
            log.debug(`   Tabla ${i}: id="${t.id}", class="${t.className}"`);
            if (headerText) {
                log.debug(`      Headers: ${headerText.substring(0, 80)}`);
            }
        });
        return facturas;
    }

    // DETECCIÓN DINÁMICA DE COLUMNAS
    let idxValorSinImpuestos = -1;
    let idxIva = -1;
    let idxImporteTotal = -1;

    const thead = tabla.querySelector('thead');
    if (thead) {
        const headers = thead.querySelectorAll('th, td');
        headers.forEach((th, index) => {
            const texto = th.textContent.toLowerCase().trim();
            if (texto.includes('valor sin impuestos') || texto.includes('base imponible') || texto.includes('subtotal')) {
                idxValorSinImpuestos = index;
            } else if (texto.includes('iva') && !texto.includes('ret')) {
                idxIva = index;
            } else if (texto.includes('importe total') || texto.includes('total')) {
                idxImporteTotal = index;
            }
        });
        log.debug(`   🎯 Columnas detectadas: SinImpuestos=${idxValorSinImpuestos}, IVA=${idxIva}, Total=${idxImporteTotal}`);
    }

    const filas = tabla.querySelectorAll('tbody tr');
    log.debug('📋 DEBUG: Filas encontradas en tbody:', filas.length);

    filas.forEach((fila, idx) => {
        try {
            const celdas = fila.querySelectorAll('td');
            log.debug(`   Fila ${idx}: ${celdas.length} columnas`);

            // Verificar que no sea mensaje de "no encontrado"
            const textoCompleto = fila.textContent.trim();
            if (textoCompleto.includes('No se encontraron')) {
                log.warn(`   ⚠️ Fila ${idx} descartada: mensaje "No se encontraron"`);
                return;
            }

            // Necesitamos al menos 7 columnas para extraer datos básicos
            if (celdas.length < 7) {
                log.warn(`   ⚠️ Fila ${idx} descartada: solo tiene ${celdas.length} columnas (se requieren al menos 7)`);
                return;
            }

            // console.log(`   ✅ Fila ${idx} válida - Extrayendo datos...`);

            // Intentar detectar las columnas correctas
            let valorSinImpuestos, iva, importeTotal;

            // ESTRATEGIA 0: USAR INDICES DETECTADOS (Prioridad)
            if (idxValorSinImpuestos !== -1 && idxIva !== -1 && idxImporteTotal !== -1 &&
                celdas[idxValorSinImpuestos] && celdas[idxIva] && celdas[idxImporteTotal]) {

                valorSinImpuestos = parseDecimal(celdas[idxValorSinImpuestos].textContent);
                iva = parseDecimal(celdas[idxIva].textContent);
                importeTotal = parseDecimal(celdas[idxImporteTotal].textContent);

                // console.log(`      Usando índices dinámicos: SinImp=${valorSinImpuestos}, IVA=${iva}, Total=${importeTotal}`);
            }
            // Estrategia 1: Asumir estructura de 9+ columnas (fallback anterior)
            else if (celdas.length >= 9) {
                // console.log(`      Usando índices fijos (6,7,8)`);
                valorSinImpuestos = parseDecimal(celdas[6].textContent);
                iva = parseDecimal(celdas[7].textContent);
                importeTotal = parseDecimal(celdas[8].textContent);
            }
            // Estrategia 2: Buscar columnas con valores numéricos al final
            else {
                // console.log(`      Usando estrategia alternativa (últimas 3)`);
                // Las últimas 3 columnas suelen ser: Subtotal, IVA, Total
                const ultimas3 = [
                    celdas[celdas.length - 3],
                    celdas[celdas.length - 2],
                    celdas[celdas.length - 1]
                ];

                valorSinImpuestos = parseDecimal(ultimas3[0].textContent);
                iva = parseDecimal(ultimas3[1].textContent);
                importeTotal = parseDecimal(ultimas3[2].textContent);
            }

            // Validar que los valores sean razonables
            if ((!importeTotal && !valorSinImpuestos) || (importeTotal === 0 && valorSinImpuestos === 0)) {
                // APOLO 09-sep-2026: la auditoría decía «portal=44 · leídos=43» y
                // no había forma de saber QUÉ fila faltaba: esta rama descartaba
                // en silencio. Ahora se identifica la fila — puede ser una fila
                // de totales del propio tbody, un comprobante anulado sin montos
                // o una estructura distinta — para que la auditoría sea útil.
                const quien = celdas[1] ? celdas[1].textContent.trim().slice(0, 90)
                             : (celdas[0] ? celdas[0].textContent.trim().slice(0, 90) : '');
                const pareceTotal = /total|subtotal|suma/i.test(textoCompleto.slice(0, 200));
                log.warn(`   ⚠️ [AUDITORÍA] Fila ${idx} sin montos leíbles ` +
                             `(SinImp=${valorSinImpuestos}, Total=${importeTotal})` +
                             (pareceTotal ? ' — parece fila de TOTALES' : '') +
                             ` — ${quien || 'sin identificación'}. Cuenta en el total del portal, no en lo declarado.`);
                return;
            }

            // ── Reconciliación / Detección de ICE y otros tributos ──────────
            // En Ecuador, Importe Total = Base + IVA + ICE + propinas/otros.
            // Para productos gravados con ICE (cervezas Heineken, gaseosas
            // Arcador / Coca-Cola, Big Cola / Ajecuador, etc.), la diferencia
            // `total - base` incluye el ICE (Art. 65 LRTI).
            // La columna «IVA» del portal SRI contiene el IVA oficial y NUNCA
            // debe ser pisada por `total - base` si ya traía un valor positivo.
            if (importeTotal > 0 && valorSinImpuestos > 0) {
                const ivaSegunResta = redondear(importeTotal - valorSinImpuestos);
                if (iva > 0.005) {
                    if (Math.abs(ivaSegunResta - iva) > 0.02) {
                        const otrosTrib = redondear(ivaSegunResta - iva);
                        if (otrosTrib > 0) {
                            log.debug(`   🍺 [Factura ${idx + 1}] Detectado ICE/otros tributos ($${otrosTrib}). Se conserva el IVA oficial del SRI: $${iva}.`);
                        }
                    }
                } else if (ivaSegunResta > 0.005 && ivaSegunResta <= redondear(valorSinImpuestos * 0.16)) {
                    // Solo si la columna no traía IVA legible y la resta cabe en una tarifa de IVA válida (<= 16%)
                    log.warn(`   ⚠️ [Factura ${idx + 1}] Columna IVA en 0 pero total - base da $${ivaSegunResta} (<= 16%). Se adopta la resta como fallback.`);
                    iva = ivaSegunResta;
                }
            }

            // 🧾 Identidad del comprobante (para el ATS): RUC del proveedor,
            // fecha de emisión, clave de acceso (49 dígitos), serie y tipo.
            const textosCeldas = celdas.map((c) => (c.textContent || "").trim());
            const textoFila = textosCeldas.join(" ");
            const rucEmisorFila = (textoFila.match(/\b(\d{13})\b/) || [])[1] || "";
            const fechaEmisionFila = (textoFila.match(/\b(\d{2}\/\d{2}\/\d{4})\b/) || [])[1] || "";
            const claveAccesoFila = (textoFila.match(/\b(\d{49})\b/) || [])[1] || "";
            const serieFila = textoFila.match(/\b(\d{3})-(\d{3})-(\d{9})\b/) || [];
            const tipoComprobanteFila = /nota de cr[eé]dito/i.test(textoFila)
                ? "nota_credito"
                : /liquidaci[oó]n/i.test(textoFila) ? "liquidacion" : "factura";
            facturas.push({
                numero: idx + 1,
                rucRazon: celdas[1] ? celdas[1].textContent.trim() : 'S/N',
                valorSinImpuestos: valorSinImpuestos,
                iva: iva,
                importeTotal: importeTotal,
                tieneIva: iva > 0,
                rucEmisor: rucEmisorFila,
                fechaEmision: fechaEmisionFila,
                claveAcceso: claveAccesoFila,
                establecimiento: serieFila[1] || "",
                puntoEmision: serieFila[2] || "",
                secuencial: serieFila[3] || "",
                tipoComprobante: tipoComprobanteFila,
            });

            log.debug(`      Factura agregada: SinImp=${valorSinImpuestos}, IVA=${iva}, Total=${importeTotal}`);
        } catch (error) {
            log.error('❌ Error en fila ' + idx, error);
        }
    });

    log.info(`✅ DEBUG: Total facturas extraídas: ${facturas.length}`);
    return facturas;
}

async function extraerTodasLasRetenciones() {
    log.debug("🚀 SRI Bot Content Script v4.0 - RETENCIONES FIX LOADED");
    log.debug('🚀 Iniciando extracción de retenciones...');
    log.warn('⚠️ MODO DEBUG ACTIVADO - Revisa la consola para detalles');

    // Usar la misma estrategia de detección por encabezados
    let tabla = null;
    const todasLasTablas = document.querySelectorAll('table');
    log.debug(`🔍 DEBUG: Analizando ${todasLasTablas.length} tablas en la página...`);

    for (const t of todasLasTablas) {
        const encabezados = t.querySelectorAll('thead th, thead td');
        const textoEncabezados = Array.from(encabezados).map(th => th.textContent.toLowerCase().trim()).join(' ');

        // Buscar tabla de retenciones (tiene "clave de acceso" y "comprobante")
        if ((textoEncabezados.includes('clave de acceso') || textoEncabezados.includes('clave acceso')) &&
            (textoEncabezados.includes('comprobante') || textoEncabezados.includes('retención'))) {
            tabla = t;
            log.info(`✅ DEBUG: Encontrada tabla de retenciones por encabezados: id="${t.id}"`);
            break;
        }
    }

    // Fallback: selector tradicional
    if (!tabla) {
        log.debug('🔍 DEBUG: Intentando selector tradicional...');
        tabla = document.querySelector('table[id*="dtComprobantes"]');
    }

    // FAST-FAIL: Verificar si hay mensaje fehaciente de "No existen datos" del SRI
    const noDataWarn = typeof detectarMensajeNoDatosSRI === 'function'
        ? detectarMensajeNoDatosSRI()
        : { encontrado: false };

    if (noDataWarn.encontrado) {
        log.warn(`⚡ [Fast-Fail Verídico] Confirmado por SRI: ${noDataWarn.texto}`);
        return { totalRetenciones: 0, ivaRetenido: { cantidad: 0, total: 0 }, rentaRetenida: { cantidad: 0, total: 0 } };
    }

    if (!tabla) {
        log.error('❌ No se encontró tabla de retenciones');
        log.error('⚠️ Asegúrate de:');
        log.error('   1. Haber seleccionado "Comprobante de Retención" en el tipo');
        log.error('   2. Haber hecho clic en "Consultar"');
        log.error('   3. Que existan retenciones para el período');
        return { totalRetenciones: 0, ivaRetenido: { cantidad: 0, total: 0 }, rentaRetenida: { cantidad: 0, total: 0 } };
    }

    const filas = tabla.querySelectorAll('tbody tr');
    log.debug('📋 Filas encontradas:', filas.length);

    if (filas.length > 0) {
        const primeraFila = filas[0];
        const celdas = primeraFila.querySelectorAll('td');
        log.debug('📊 Columnas en primera fila:', celdas.length);

        if (celdas.length >= 4) {
            const celdaClaveAcceso = celdas[3];
            log.debug('🔍 Contenido celda [3]:', celdaClaveAcceso.textContent.substring(0, 50));
            log.debug('🔍 HTML celda [3]:', celdaClaveAcceso.innerHTML.substring(0, 200));

            const enlace = celdaClaveAcceso.querySelector('a');
            log.debug('🔗 Enlace encontrado:', enlace ? 'SÍ' : 'NO');

            if (enlace) {
                log.info('✅ Href:', enlace.href);
                log.info('✅ Texto:', enlace.textContent.substring(0, 30));
            } else {
                log.warn('⚠️ NO HAY ENLACE - Buscando alternativas...');
                // Intentar buscar cualquier elemento clickeable
                const clickeable = celdaClaveAcceso.querySelector('span, div, button');
                log.debug('🔍 Elemento clickeable alternativo:', clickeable ? clickeable.tagName : 'NINGUNO');
            }
        }
    }

    const todasLasRetenciones = [];
    let paginaActual = 1;

    while (true) {
        log.debug(`📄 Procesando página ${paginaActual} de retenciones`);
        if (await cortarSiPidieronParar('extracción de retenciones')) break;
        await esperarTabla();

        // ELITE v13.1: Feedback de progreso en tiempo real
        if (window.sriAssistant) {
            window.sriAssistant.log(`📄 Procesando página ${paginaActual} de retenciones...`);
        }

        const retencionesPagina = await extraerRetencionesPaginaActual();
        log.debug(`   Extraídas ${retencionesPagina.length} retenciones`);

        if (retencionesPagina.length === 0) break;

        todasLasRetenciones.push(...retencionesPagina);

        const hayMasPaginas = await irSiguientePagina();
        if (!hayMasPaginas) break;

        paginaActual++;
        await esperarAjaxSri(null, `página ${paginaActual} de retenciones`);
    }

    log.info(`✅ Total: ${todasLasRetenciones.length} retenciones`);

    const resumen = calcularResumenRetenciones(todasLasRetenciones);
    log.debug('📊 Resumen final:', resumen);

    // GUARDAR RESPALDO: Por si el mensaje falla
    try {
        await SafeStorage.set({ retenciones: resumen });
        log.debug('💾 Backup de retenciones guardado en storage');
    } catch (e) {
        log.warn('No se pudo guardar backup', e);
    }

    return resumen;
}

async function extraerRetencionesPaginaActual() {
    const retenciones = [];

    // Usar detección por encabezados (igual que en extraerTodasLasRetenciones)
    let tabla = null;
    const todasLasTablas = document.querySelectorAll('table');

    for (const t of todasLasTablas) {
        const encabezados = t.querySelectorAll('thead th, thead td');
        const textoEncabezados = Array.from(encabezados).map(th => th.textContent.toLowerCase().trim()).join(' ');

        if ((textoEncabezados.includes('clave de acceso') || textoEncabezados.includes('clave acceso')) &&
            (textoEncabezados.includes('comprobante') || textoEncabezados.includes('retención'))) {
            tabla = t;
            break;
        }
    }

    if (!tabla) {
        log.warn('⚠️ No se encontró tabla en extraerRetencionesPaginaActual');
        return retenciones;
    }

    const filas = tabla.querySelectorAll('tbody tr');
    log.debug(`   🔍 Procesando ${filas.length} filas...`);

    for (let idx = 0; idx < filas.length; idx++) {
        const fila = filas[idx];

        try {
            const celdas = fila.querySelectorAll('td');
            if (celdas.length < 9) {
                log.warn(`   ⚠️ Fila ${idx} descartada: solo ${celdas.length} columnas`);
                continue;
            }

            const textoCompleto = fila.textContent.trim();
            if (textoCompleto.includes('No se encontraron')) continue;

            log.debug(`   📋 Procesando retención ${idx + 1}`);

            const celdaClaveAcceso = celdas[3];
            const enlace = celdaClaveAcceso.querySelector('a');

            if (!enlace) {
                log.warn(`   ❌ No se encontró enlace en fila ${idx + 1}`);
                continue;
            }

            log.debug(`   🔗 Abriendo modal de retención fila ${idx + 1}...`);
            
            // 1. Asegurar que no haya overlay o modal previo bloqueando el click (Fix Burp Item 109)
            await waitFor(() => {
                const shade = document.querySelector('.ui-widget-overlay, .rf-pp-sh, #disablingDiv');
                return !shade || !esVisible(shade);
            }, 2000, 'Espera de Overlay Libre');

            // 2. Click en enlace de detalle
            enlace.scrollIntoView({ behavior: 'auto', block: 'center' });
            enlace.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
            enlace.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
            enlace.click();

            // 3. Espera reactiva del panel de retenciones (SRI responde en ~250-350ms)
            const tablaDetalle = await waitFor(() => {
                // Selector directo confirmado en Burp Suite (form-detalle-comprobante-retencion:tabla-impuestos-comprobante-retencion)
                const direct = document.getElementById('form-detalle-comprobante-retencion:tabla-impuestos-comprobante-retencion');
                if (direct && (typeof esVisible === 'function' ? esVisible(direct) : true)) {
                    const rows = direct.querySelectorAll('tbody tr');
                    if (rows.length > 0) return direct;
                }
                // Fallback: Diálogos visibles en DOM
                const dialogs = Array.from(document.querySelectorAll('.ui-dialog, .rf-pp-cntr')).filter(d => (typeof esVisible === 'function' ? esVisible(d) : true));
                for (const d of dialogs) {
                    const tables = d.querySelectorAll('table');
                    for (const t of tables) {
                        const h = (t.textContent || '').toLowerCase();
                        if (h.includes('base imponible') && h.includes('valor retenido')) {
                            const rows = t.querySelectorAll('tbody tr');
                            if (rows.length > 0) return t;
                        }
                    }
                }
                return null;
            }, 3500, `Modal Retención ${idx + 1}`);

            if (tablaDetalle) {
                const datosRetencion = procesarTablaRetencion(tablaDetalle);
                if (datosRetencion) {
                    retenciones.push({
                        idx: idx + 1,
                        comprobanteNo: celdas[2]?.textContent.trim() || '',
                        rucRazon: celdas[1]?.textContent.trim() || '',
                        ivaRetenido: datosRetencion.ivaRetenido,
                        rentaRetenida: datosRetencion.rentaRetenida,
                        baseImponibleIva: datosRetencion.baseImponibleIva,
                        baseImponibleRenta: datosRetencion.baseImponibleRenta
                    });

                    log.debug(`   ⚡ Retención ${idx + 1} extraída en tiempo récord: IVA $${datosRetencion.ivaRetenido} (Base $${datosRetencion.baseImponibleIva}), Renta $${datosRetencion.rentaRetenida} (Base $${datosRetencion.baseImponibleRenta})`);
                }
            } else {
                log.warn(`   ⚠️ Timeout esperando modal de retención fila ${idx + 1}`);
            }

            // 4. Cerrar modal inmediatamente y esperar a que el DOM y el overlay queden libres
            await cerrarModal();
            await waitFor(() => {
                const panel = document.getElementById('form-detalle-comprobante-retencion:panel-detalle-comprobante-retencion');
                const shade = document.querySelector('.ui-widget-overlay, .rf-pp-sh, #disablingDiv');
                const panelHidden = !panel || !esVisible(panel);
                const shadeHidden = !shade || !esVisible(shade);
                return panelHidden && shadeHidden;
            }, 2000, 'Cierre Modal Retención');
            await sleep(80);

        } catch (error) {
            log.error(`   ❌ Error en fila ${idx}:`, error);
            await cerrarModal();
        }
    }

    // POR SI ACASO: Asegurar que cualquier modal residual quede cerrado
    log.debug('   🧹 Limpieza final: Asegurando cierre de modales...');
    await cerrarModal();

    return retenciones;
}

function procesarTablaRetencion(tabla) {
    log.debug(`      📊 Procesando tabla específica...`);

    let ivaRetenido = 0;
    let rentaRetenida = 0;
    let baseImponibleRenta = 0;
    let baseImponibleIva = 0;

    // INTENTO DE MAPEO DE COLUMNAS POR HEADER
    let indiceValorRetenido = -1;
    let indiceBaseImponible = -1;

    // Buscar en thead o en la primera fila de la tabla si no hay thead
    const headerSource = tabla.querySelector('thead') || tabla.querySelector('tbody tr');

    if (headerSource) {
        const potentialHeaders = headerSource.querySelectorAll('th, td');
        potentialHeaders.forEach((th, index) => {
            const texto = th.textContent.toLowerCase().trim();
            if (texto.includes('valor retenido') || texto.includes('valor ret')) {
                indiceValorRetenido = index;
                log.debug(`      🎯 Columna 'Valor Retenido' detectada en índice: ${index}`);
            }
            if (texto.includes('base imponible') || texto.includes('base imp')) {
                indiceBaseImponible = index;
                log.debug(`      🎯 Columna 'Base Imponible' detectada en índice: ${index}`);
            }
        });
    }

    // Si no encontramos header (o no detectó columnas clave), usamos heurística
    if (indiceValorRetenido === -1) {
        const filas = tabla.querySelectorAll('tbody tr');
        if (filas.length > 0) {
            const celdas = filas[0].querySelectorAll('td');
            if (celdas.length >= 5) {
                indiceValorRetenido = 4; // Estándar SRI
                indiceBaseImponible = 2; // Estándar SRI
                log.warn(`      ⚠️ Headers no detectados mediante texto. Usando índices estándar: Ret=${indiceValorRetenido}, Base=${indiceBaseImponible}`);
            }
        }
    }

    const filas = tabla.querySelectorAll('tbody tr');
    filas.forEach(fila => {
        // Con separador entre celdas: textContent las pega sin nada en medio
        // ("…a la renta" + "303" = "renta303") y entonces un límite de palabra
        // nunca cierra. De eso depende distinguir «renta» de «RIVADENEIRA».
        const textoFila = Array.from(fila.querySelectorAll('td, th'))
            .map((c) => c.textContent).join(' ').toLowerCase() ||
            fila.textContent.toLowerCase();

        // ELITE FIX: Si esta fila fue usada como header, saltarla para no procesarla como datos
        if (headerSource && fila === headerSource && indiceValorRetenido !== -1) return;
        const celdas = fila.querySelectorAll('td, th');

        // Si tenemos índices confirmados
        if (indiceValorRetenido !== -1 && celdas[indiceValorRetenido]) {
            const textoCelda = celdas[indiceValorRetenido].textContent;
            const val = parseDecimal(textoCelda);

            let valBase = 0;
            if (indiceBaseImponible !== -1 && celdas[indiceBaseImponible]) {
                valBase = parseDecimal(celdas[indiceBaseImponible].textContent);
            }

            // ¿Renta o IVA? Con límite de palabra, no por subcadena: "iva"
            // está dentro de RIVADENEIRA, BOLIVAR, OLIVARES, OLIVA, VIVANCO…
            // y el texto de la fila incluye el nombre del proveedor. Antes,
            // con cualquiera de esos apellidos, una retención de RENTA se
            // sumaba TAMBIÉN al IVA retenido —casillero 609, que es crédito—,
            // y eso baja el impuesto a pagar.
            const esRenta = /\brenta\b/.test(textoFila);
            const esIva = /\biva\b/.test(textoFila);
            const esFecha = textoCelda.includes('-') || textoCelda.includes('/');

            if (esRenta && esIva) {
                // Las dos a la vez no puede ser, y adivinar mueve plata.
                log.warn(`      ⚠️ Fila de retención que dice renta E IVA a la vez ($${val}). ` +
                             'No la sumo a ninguna: revisala a mano. ' +
                             `"${textoFila.replace(/\s+/g, ' ').trim().slice(0, 100)}"`);
            } else if (esRenta && !esFecha) {
                rentaRetenida += val;
                baseImponibleRenta += valBase;
                log.info(`      ✅ RENTA (idx ${indiceValorRetenido}): Val=${val}, Base=${valBase}`);
            } else if (esIva && !esFecha) {
                ivaRetenido += val;
                baseImponibleIva += valBase;
                log.info(`      ✅ IVA (idx ${indiceValorRetenido}): Val=${val}, Base=${valBase}`);
            }
        }
        // FALLBACK ANTIGUO (Solo si falló detección de índice)
        else if (celdas.length >= 5) {
            // Buscar en últimas columnas descartando fechas
            for (let i = celdas.length - 1; i >= 2; i--) {
                const texto = celdas[i].textContent.trim();
                // Ignorar fechas largas o años
                if (texto.includes('-') || texto.includes('/') || (texto.length === 4 && parseInt(texto) > 1990)) continue;

                const val = parseDecimal(texto);
                if (val > 0) {
                    if (texto.includes('%')) continue;

                    if (/\brenta\b/.test(textoFila)) {
                        rentaRetenida += val;
                        // En el fallback antiguo no tenemos el índice de base imponible fácilmente
                        // pero podríamos asumir que es i - 2 (si i es 4, base es 2)
                        if (celdas[i - 2]) baseImponibleRenta += parseDecimal(celdas[i - 2].textContent);

                        log.info(`      ✅ RENTA (Fallback col ${i}): ${val}`);
                        break;
                    } else if (/\biva\b/.test(textoFila)) {
                        ivaRetenido += val;
                        if (celdas[i - 2]) baseImponibleIva += parseDecimal(celdas[i - 2].textContent);
                        log.info(`      ✅ IVA (Fallback col ${i}): ${val}`);
                        break;
                    }
                }
            }
        }
    });

    return { ivaRetenido, rentaRetenida, baseImponibleRenta, baseImponibleIva };
}

async function cerrarModal() {
    try {
        // Prioridad 1: Buscar botón cerrar en el diálogo específico de retenciones
        const formRet = document.getElementById('form-detalle-comprobante-retencion') ||
                        document.getElementById('form-detalle-comprobante-retencion:panel-detalle-comprobante-retencion');
        const dialogPadre = formRet?.closest('.ui-dialog, .rf-pp-cntr');
        if (dialogPadre) {
            const btnClosePadre = dialogPadre.querySelector('.ui-dialog-titlebar-close, .ui-icon-closethick, [id*="close"], a[href="#"]');
            if (btnClosePadre && (typeof esVisible === 'function' ? esVisible(btnClosePadre) : true)) {
                btnClosePadre.click();
                await sleep(80);
                return;
            }
        }

        // Prioridad 2: Buscar cualquier botón cerrar visible
        // `aria-label*="Cerrar"` es amplísimo y se llevaba puesto nuestro
        // botón «Cerrar la declaración», que abre un confirm(): de ahí salía
        // el cuadro repetido que bloqueaba el lote entero.
        const botonesCerrar = soloDelPortal(document.querySelectorAll('.ui-dialog-titlebar-close, .ui-dialog-close, [id*="close"], .ui-icon-closethick, button[aria-label*="Close" i], button[aria-label*="Cerrar" i]'));
        const botonVisible = botonesCerrar.find(btn => (typeof esVisible === 'function' ? esVisible(btn) : true));
        if (botonVisible) {
            if (typeof clickElement === 'function') clickElement(botonVisible, 'Cerrar Modal Retención');
            else botonVisible.click();
            await sleep(80);
        } else if (botonesCerrar.length > 0) {
            botonesCerrar[0].click();
            await sleep(80);
        } else {
            // Click fuera o Escape
            document.body.click();
            await sleep(80);
        }
    } catch (error) {
        log.warn('Error cerrando modal:', error);
    }
}

async function irSiguientePagina() {
    const btnSiguiente = document.querySelector('.ui-paginator-next');
    if (!btnSiguiente) return false;

    const clases = btnSiguiente.className || '';
    if (clases.includes('ui-state-disabled') || btnSiguiente.getAttribute('aria-disabled') === 'true') return false;

    // Guardar referencia al contenido previo para detectar la mutación real de página
    const primeraCeldaAntes = (document.querySelector('tbody tr td')?.textContent || '').trim();
    const paginadorActivoAntes = (document.querySelector('.ui-paginator-page.ui-state-active')?.textContent || '').trim();

    // Scroll al botón para asegurar visibilidad
    btnSiguiente.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await sleep(200);

    btnSiguiente.click();

    // Esperar reactivamente a que la tabla cambie de página o se procese el AJAX
    const startWait = Date.now();
    while (Date.now() - startWait < 8000) {
        await sleep(250);

        // Si aparece el spinner, esperar a que se oculte
        const spinner = document.querySelector('.ui-blockui') || document.querySelector('.ui-widget-overlay');
        if (spinner && getComputedStyle(spinner).display !== 'none') {
            await esperarTabla();
            break;
        }

        // Si el número de página activa cambió
        const paginadorActivoDespues = (document.querySelector('.ui-paginator-page.ui-state-active')?.textContent || '').trim();
        if (paginadorActivoDespues && paginadorActivoDespues !== paginadorActivoAntes) {
            break;
        }

        // Si los datos de la primera celda cambiaron
        const primeraCeldaDespues = (document.querySelector('tbody tr td')?.textContent || '').trim();
        if (primeraCeldaDespues && primeraCeldaDespues !== primeraCeldaAntes) {
            break;
        }
    }

    // Margen de estabilidad para renderizado completo de PrimeFaces
    await sleep(350);
    return true;
}

/**
 * ELITE v13.0: Maximiza el número de registros por página para acelerar la extracción.
 * Intenta configurar el dropdown de PrimeFaces a "100" o el valor más alto disponible.
 */
async function optimizarTamanoPagina() {
    try {
        const dropdownRPP = document.querySelector('.ui-paginator-rpp-options, select[name*="rpp"]');
        if (!dropdownRPP) return false;

        const options = Array.from(dropdownRPP.options);
        // Buscar la opción más alta o específicamente "100"
        let targetOption = options.find(opt => opt.value === "100" || opt.text.includes("100"));
        if (!targetOption && options.length > 0) {
            targetOption = options[options.length - 1]; // La última suele ser la mas grande
        }

        if (targetOption && dropdownRPP.value !== targetOption.value) {
            log.debug(`🚀 Optimizando tamaño de página a: ${targetOption.text}`);
            dropdownRPP.value = targetOption.value;
            dropdownRPP.dispatchEvent(new Event('change', { bubbles: true }));

            // Esperar a que la tabla se recargue con los nuevos datos
            await sleep(1500);
            await esperarTabla();
            return true;
        }
    } catch (e) {
        log.warn('⚠️ No se pudo optimizar el tamaño de la página:', e);
    }
    return false;
}

async function esperarTabla() {
    await sleep(200);
    if (typeof waitForPortal === 'function') {
        await waitForPortal(8000);
    } else {
        let intentos = 0;
        while (intentos < 35) {
            const spinner = document.querySelector('.ui-blockui') || document.querySelector('.ui-widget-overlay');
            if (!spinner || spinner.style.display === 'none' || (typeof esVisible === 'function' && !esVisible(spinner))) break;
            await sleep(200);
            intentos++;
        }
    }
    await sleep(300);
}


const TIPO_COMPROBANTE = { factura: '1', notaCredito: '3', retencion: '6' };

/**
 * Baja el XML autorizado de UNA fila de la tabla de comprobantes recibidos.
 *
 * Cada fila trae dos enlaces, `lnkXml` y `lnkPdf`. No son AJAX: `mojarra.jsfcljs`
 * manda el formulario entero con el id del enlace como parámetro, exactamente
 * igual que `lnkTxtlistado`. Confirmado el 05-sep-2026 en la traza «flujo de
 * reportes de documentos electrónicos recibidos» (Biblia).
 *
 * Se reproduce el POST en vez de pulsar el enlace para que el archivo no baje
 * al disco del usuario: se lee y se descarta.
 *
 * @param {number} indiceFila Índice de la fila tal como lo numera PrimeFaces
 *                            (el N de `tablaCompRecibidos:N:lnkXml`).
 * @returns {Promise<Object|null>} salida de parsearXmlComprobante(), o null.
 */
async function descargarXmlComprobante(indiceFila) {
    const val = (id) => {
        const el = document.getElementById(id);
        return el ? (el.value || '') : '';
    };
    const viewState = document.querySelector('input[name="javax.faces.ViewState"]');
    if (!viewState) {
        log.warn('📄 [XML] No hay ViewState en la página: no se puede pedir el comprobante.');
        return null;
    }

    const enlace = `frmPrincipal:tablaCompRecibidos:${indiceFila}:lnkXml`;
    if (!document.getElementById(enlace)) {
        log.warn(`📄 [XML] La fila ${indiceFila} no tiene enlace de XML en pantalla.`);
        return null;
    }

    const cuerpo = new URLSearchParams({
        'frmPrincipal': 'frmPrincipal',
        'frmPrincipal:opciones': 'ruc',
        'frmPrincipal:ano': val('frmPrincipal:ano'),
        'frmPrincipal:mes': val('frmPrincipal:mes'),
        'frmPrincipal:dia': val('frmPrincipal:dia') || '0',
        'frmPrincipal:cmbTipoComprobante': val('frmPrincipal:cmbTipoComprobante') || TIPO_COMPROBANTE.factura,
        'javax.faces.ViewState': viewState.value,
        [enlace]: enlace
    });

    try {
        const r = await fetch(window.location.href.split('#')[0], {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
            body: cuerpo.toString()
        });
        if (!r.ok) { log.warn(`📄 [XML] El portal devolvió HTTP ${r.status} en la fila ${indiceFila}.`); return null; }

        const texto = await r.text();
        // Si la sesión caducó el portal devuelve HTML, no el comprobante.
        if (!texto.trimStart().startsWith('<?xml') && !texto.includes('<infoTributaria')) {
            log.warn(`📄 [XML] La respuesta de la fila ${indiceFila} no es un comprobante (¿sesión caducada?).`);
            return null;
        }
        return parsearXmlComprobante(texto);
    } catch (err) {
        log.warn(`📄 [XML] Falló la descarga de la fila ${indiceFila}:`, err.message);
        return null;
    }
}

/**
 * Baja el XML de varias filas, de a una y con pausa.
 *
 * A propósito NO baja todo: el XML se pide sólo para las pocas facturas que lo
 * necesitan —las que quedaron sin tarifa reconocible, las que el cociente leyó
 * como 5%, las candidatas a activo fijo—. Bajar 27 XML por cliente y por mes,
 * en serie y por 27 contribuyentes, es la clase de ráfaga que termina en un
 * bloqueo del WAF.
 *
 * @param {number[]} indices Filas a pedir.
 * @param {{pausaMs?: number, tope?: number}} opciones
 * @returns {Promise<Map<number, Object>>} índice → comprobante parseado.
 */
async function traerXmlDeComprobantes(indices, opciones = {}) {
    const { pausaMs = 700, tope = 40 } = opciones;
    const pedidos = (indices || []).slice(0, tope);
    const salida = new Map();

    if ((indices || []).length > tope) {
        log.warn(`📄 [XML] Se pidieron ${indices.length} comprobantes; se bajan los primeros ${tope}.`);
    }

    for (let i = 0; i < pedidos.length; i++) {
        const idx = pedidos[i];
        const xml = await descargarXmlComprobante(idx);
        if (xml) {
            salida.set(idx, xml);
            const tarifas = Object.keys(xml.porTarifa).map((k) => `${k}%: $${xml.porTarifa[k].base}`).join(' · ');
            log.debug(`   📄 [XML ${i + 1}/${pedidos.length}] fila ${idx} → ${tarifas || 'sin IVA'}`);
        }
        if (i < pedidos.length - 1) await sleep(pausaMs);
    }

    log.debug(`📄 [XML] ${salida.size} de ${pedidos.length} comprobantes leídos.`);
    return salida;
}

// ── El XML autorizado: la tarifa dicha, no deducida ───────────────────────
// `codigoPorcentaje` del esquema de comprobantes electrónicos. Es lo que
// declaró quien emitió, así que acá no se adivina nada.
//   0 = 0%   ·  2 = 12%  ·  3 = 14%  ·  4 = 15%  ·  5 = 5%
//   6 = no objeto de IVA ·  7 = exento ·  8 = IVA diferenciado ·  10 = 15%
//
// El 6 y el 7 NO son «tarifa cero»: son transferencias que no gravan. Van al
// 507/517 igual que el 0% porque el formulario no los separa, pero se cuentan
// aparte por si algún día hace falta.
const CODIGO_PORCENTAJE_IVA = {
    '0': 0, '2': 12, '3': 14, '4': 15, '5': 5, '6': 0, '7': 0, '10': 15
};

/**
 * Lee un comprobante electrónico del SRI y devuelve la base y el IVA
 * SEPARADOS POR TARIFA.
 *
 * Esto es lo que el cociente IVA/base no puede hacer. Una factura de $100 con
 * un tercio al 15% y el resto al 0% da un cociente de 4,95%, idéntico al de
 * una del 5%: desde la tabla de recibidos las dos se ven igual. El XML dice
 * cuánto va en cada tarifa, línea por línea, y ahí se termina la duda.
 *
 * Acepta tanto el comprobante suelto (`<factura>`, `<notaCredito>`) como la
 * respuesta de autorización que lo trae envuelto en un CDATA.
 *
 * @param {string} xmlTexto Contenido del XML.
 * @returns {{claveAcceso: string, rucEmisor: string, razonSocial: string,
 *            codDoc: string, esNotaCredito: boolean, fechaEmision: string,
 *            porTarifa: Object<string, {base: number, iva: number}>,
 *            totalSinImpuestos: number, importeTotal: number,
 *            tarifasDesconocidas: string[]}|null}
 */
function parsearXmlComprobante(xmlTexto) {
    if (!xmlTexto || typeof xmlTexto !== 'string') return null;

    let texto = xmlTexto;

    // La respuesta de autorización envuelve el comprobante en un CDATA. Si
    // está, el comprobante de verdad es lo de adentro.
    const cdata = texto.match(/<comprobante>\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*<\/comprobante>/);
    if (cdata) texto = cdata[1];

    let doc;
    try {
        doc = new DOMParser().parseFromString(texto, 'text/xml');
    } catch (e) {
        log.error('❌ [XML] No se pudo parsear el comprobante:', e);
        return null;
    }
    if (!doc || doc.querySelector('parsererror')) {
        log.error('❌ [XML] El contenido no es un XML válido.');
        return null;
    }

    const txt = (sel) => {
        const el = doc.querySelector(sel);
        return el ? (el.textContent || '').trim() : '';
    };
    const num = (sel) => parseDecimal(txt(sel));

    const codDoc = txt('infoTributaria > codDoc');
    const porTarifa = {};
    const tarifasDesconocidas = [];

    // El bloque de totales es el que hay que declarar: ya viene agrupado por
    // tarifa y es el que el SRI autorizó. El detalle por línea sirve para ver
    // QUÉ se compró (activo fijo), no para sumar.
    const impuestos = doc.querySelectorAll('totalConImpuestos > totalImpuesto');
    impuestos.forEach((imp) => {
        const codigo = (imp.querySelector('codigo')?.textContent || '').trim();
        if (codigo !== '2') return;   // 2 = IVA; 3 = ICE; 5 = IRBPNR

        const cp = (imp.querySelector('codigoPorcentaje')?.textContent || '').trim();
        const base = parseDecimal(imp.querySelector('baseImponible')?.textContent);
        const valor = parseDecimal(imp.querySelector('valor')?.textContent);

        const tarifa = CODIGO_PORCENTAJE_IVA[cp];
        if (tarifa === undefined) {
            // Un código nuevo no se reparte a ojo: se anota y lo mira el contador.
            tarifasDesconocidas.push(cp);
            log.warn(`   ⚠️ [XML] codigoPorcentaje "${cp}" desconocido: base $${base}, IVA $${valor}.`);
            return;
        }

        const k = String(tarifa);
        if (!porTarifa[k]) porTarifa[k] = { base: 0, iva: 0 };
        porTarifa[k].base += base;
        porTarifa[k].iva += valor;
    });

    Object.keys(porTarifa).forEach((k) => {
        porTarifa[k].base = redondear(porTarifa[k].base);
        porTarifa[k].iva = redondear(porTarifa[k].iva);
    });

    return {
        claveAcceso: txt('infoTributaria > claveAcceso') || txt('claveAcceso'),
        rucEmisor: txt('infoTributaria > ruc'),
        razonSocial: txt('infoTributaria > razonSocial'),
        codDoc,
        esNotaCredito: codDoc === '04',
        fechaEmision: txt('fechaEmision'),
        porTarifa,
        totalSinImpuestos: num('totalSinImpuestos'),
        importeTotal: num('importeTotal') || num('valorModificacion'),
        tarifasDesconocidas
    };
}

/**
 * Reparte lo que dice un XML en los baldes del resumen (0 / 5 / plena).
 *
 * Se usa igual para facturas y para notas de crédito: los dos resúmenes tienen
 * los mismos tres baldes. Al venir del XML, ninguna cae en «ambiguas»: la
 * tarifa está dicha.
 *
 * @param {Object} resumen Resumen con baldes iva0 / iva5 / iva15.
 * @param {Object} xml Salida de parsearXmlComprobante().
 * @returns {boolean} false si el XML traía tarifas que no se reconocen.
 */
function repartirXmlEnResumen(resumen, xml) {
    if (!resumen || !xml || !xml.porTarifa) return false;

    Object.keys(xml.porTarifa).forEach((k) => {
        const { base, iva } = xml.porTarifa[k];
        const tarifa = Number(k);
        const balde = tarifa === 0 ? resumen.iva0
                    : tarifa === 5 ? resumen.iva5
                    : resumen.iva15;
        if (!balde) return;
        balde.baseImponible += base;
        if (typeof balde.montoIva === 'number') balde.montoIva += iva;
        balde.total += base + iva;
        if (typeof balde.cantidad === 'number') balde.cantidad++;
    });

    return (xml.tarifasDesconocidas || []).length === 0;
}

/**
 * Descarga el listado TXT del período que esté cargado en pantalla.
 * Reproduce el POST del enlace en vez de pulsarlo, así el archivo no baja al
 * disco del usuario: se lee y se descarta.
 *
 * @returns {Promise<Array<Object>|null>} filas ya parseadas, o null si falló.
 */
async function descargarTxtRecibidos(tipo = TIPO_COMPROBANTE.factura) {
    const val = (id) => {
        const el = document.getElementById(id);
        return el ? (el.value || '') : '';
    };
    const viewState = document.querySelector('input[name="javax.faces.ViewState"]');
    if (!viewState) {
        log.warn('📄 [TXT] No hay ViewState en la página: no se puede pedir el listado.');
        return null;
    }

    const cuerpo = new URLSearchParams({
        'frmPrincipal': 'frmPrincipal',
        'frmPrincipal:opciones': 'ruc',
        'frmPrincipal:ano': val('frmPrincipal:ano'),
        'frmPrincipal:mes': val('frmPrincipal:mes'),
        'frmPrincipal:dia': val('frmPrincipal:dia') || '0',
        'frmPrincipal:cmbTipoComprobante': tipo,
        'javax.faces.ViewState': viewState.value,
        'frmPrincipal:lnkTxtlistado': 'frmPrincipal:lnkTxtlistado'
    });

    try {
        const r = await fetch(window.location.href.split('#')[0], {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
            body: cuerpo.toString()
        });
        if (!r.ok) { log.warn(`📄 [TXT] El portal devolvió HTTP ${r.status}.`); return null; }

        const texto = await r.text();
        // Si la sesión caducó, el portal devuelve HTML en vez del archivo.
        if (!texto.startsWith('RUC_EMISOR')) {
            log.warn('📄 [TXT] La respuesta no es el listado (¿sesión caducada?).');
            return null;
        }
        const filas = parsearTxtRecibidos(texto);

        // El TXT es la mejor fuente: trae el RUC y la razón social SEPARADOS,
        // no pegados como en la tabla. Las retenciones NO entran: las emite el
        // cliente que te retuvo, no un proveedor.
        if (typeof Proveedores !== 'undefined' && tipo !== TIPO_COMPROBANTE.retencion) {
            try {
                await Proveedores.registrarLote(filas, await rucDelClienteActual());
            } catch (e) { log.warn('🏷️ [PROVEEDORES] No se pudieron anotar:', e.message); }
        }

        return filas;
    } catch (err) {
        log.warn('📄 [TXT] Falló la descarga:', err.message);
        return null;
    }
}

/** Convierte el TXT separado por tabuladores en objetos. */
function parsearTxtRecibidos(texto) {
    const lineas = texto.split(/\r?\n/).filter((l) => l.trim());
    if (lineas.length < 1) return [];
    const cols = lineas[0].split('\t').map((c) => c.trim());

    // Los importes vienen con punto decimal y a veces sin el cero de la
    // izquierda (".3"). parseFloat lo resuelve; el vacío queda en null para
    // poder distinguir "cero" de "el portal no lo informa".
    const num = (v) => {
        const t = String(v || '').trim();
        if (!t) return null;
        const n = parseFloat(t.replace(',', '.'));
        return isNaN(n) ? null : n;
    };

    return lineas.slice(1).map((l) => {
        const f = l.split('\t');
        const o = {};
        cols.forEach((c, i) => { o[c] = (f[i] || '').trim(); });
        return {
            rucEmisor: o.RUC_EMISOR || '',
            razonSocial: o.RAZON_SOCIAL_EMISOR || '',
            tipo: o.TIPO_COMPROBANTE || '',
            serie: o.SERIE_COMPROBANTE || '',
            claveAcceso: o.CLAVE_ACCESO || '',
            fechaEmision: o.FECHA_EMISION || '',
            sinImpuestos: num(o.VALOR_SIN_IMPUESTOS),
            iva: num(o.IVA),
            total: num(o.IMPORTE_TOTAL)
        };
    });
}

/**
 * Compara lo que dice el portal con lo que leyó la extracción.
 * Un desajuste normalmente significa que se perdió una página del paginador,
 * que es el fallo más peligroso porque no da ningún error.
 */
async function auditarExtraccionConTxt(tipo, cantidadLeida, totalLeido = null) {
    const filas = await descargarTxtRecibidos(tipo);
    if (!filas) return null;

    const suma = (k) => filas.reduce((a, f) => a + (f[k] || 0), 0);
    const informe = {
        segunPortal: filas.length,
        segunExtraccion: cantidadLeida,
        cuadra: filas.length === cantidadLeida,
        baseTxt: Number(suma('sinImpuestos').toFixed(2)),
        ivaTxt: Number(suma('iva').toFixed(2)),
        totalTxt: Number(suma('total').toFixed(2)),
        proveedores: [...new Map(filas.filter((f) => f.rucEmisor)
            .map((f) => [f.rucEmisor, f.razonSocial])).entries()]
            .map(([ruc, nombre]) => ({ ruc, nombre }))
    };

    if (informe.cuadra) {
        log.info(`✅ [AUDITORÍA] ${filas.length} comprobantes según el portal y según la extracción. Cuadra.`);
    } else {
        log.error(`🚨 [AUDITORÍA] El portal informa ${filas.length} comprobantes y la extracción leyó ${cantidadLeida}. ` +
                      'Falta o sobra algo: revisá la paginación antes de declarar.');
        if (typeof anotarBitacora === 'function') {
            await anotarBitacora('⚠️ auditoría no cuadra', `portal=${filas.length} · leídos=${cantidadLeida}`);
        }
    }

    if (totalLeido !== null && informe.totalTxt) {
        const dif = Math.abs(informe.totalTxt - totalLeido);
        if (dif > 0.02) {
            log.warn(`⚠️ [AUDITORÍA] Importe total: portal $${informe.totalTxt} vs extracción $${totalLeido} (difieren $${dif.toFixed(2)}).`);
        }
    }

    return informe;
}

if (typeof window !== 'undefined') {
    /** Uso a mano, estando en Comprobantes Recibidos con una consulta hecha. */
    window.sriTxt = async (tipo) => {
        const filas = await descargarTxtRecibidos(tipo || TIPO_COMPROBANTE.factura);
        if (!filas) return null;
        log.debug(`📄 ${filas.length} comprobantes en el listado del portal.`);
        console.table(filas.slice(0, 40).map((f) => ({
            emisor: f.razonSocial.slice(0, 34), tipo: f.tipo, serie: f.serie,
            base: f.sinImpuestos, iva: f.iva, total: f.total
        })));
        return filas;
    };
    window.sriAuditar = (tipo, n) => auditarExtraccionConTxt(tipo || TIPO_COMPROBANTE.factura, n);
    // sriMapaCasilleros() NO se envuelve. El bundle es una concatenacion sin
    // IIFE, asi que toda funcion de nivel superior YA es window.<nombre>:
    // reasignarla con un envoltorio que la llama por su propio nombre se
    // llamaba a si mismo hasta reventar la pila. Lo cazo el banco de pruebas.
    // Pegale el texto de un XML autorizado y devuelve la base y el IVA por tarifa.
    window.sriLeerXml = (texto) => parsearXmlComprobante(texto);
    // Parado en Comprobantes Recibidos: baja el XML de una fila, o de varias.
    window.sriBajarXml = (n) => (Array.isArray(n) ? traerXmlDeComprobantes(n) : descargarXmlComprobante(n));
}

// ── Tarifas de IVA y el corte por cociente ────────────────────────────────
// Tarifas realmente vigentes en algún período declarable: 12% hasta marzo de
// 2024, 13% ese marzo, 15% desde abril, y el 5% de las adquisiciones locales
// que va a sus propios casilleros (540 / 550).
//
// El 8% de feriados queda AFUERA a propósito. No es que no exista: es que cae
// justo en la zona donde una factura mezclada (parte al 15%, parte al 0%)
// produce ese mismo cociente. Prefiero que una factura al 8% caiga en «no sé»
// y la mire el contador, antes que una mezclada se declare como si fuera de
// una sola tarifa.
const TARIFAS_IVA = [5, 12, 13, 14, 15];

// La tarifa plena del período que se declara. 15% desde abril de 2024.
// Para períodos anteriores hay que pasarle 12 (hasta marzo de 2024), 13 (ese
// marzo) o 14 (2016-2017): el reparto de una factura mezclada depende de ella.
const TARIFA_PLENA = 15;

/**
 * Deduce la tarifa de una factura por el cociente IVA / base.
 *
 * Funciona cuando la factura es de una sola tarifa, que es la mayoría. Cuando
 * trae líneas mezcladas el cociente no dice nada útil: $100 con un tercio al
 * 15% da 4,95% y se parece a una del 5%. Por eso hay tres respuestas y la
 * tercera es «no sé» — nunca se adivina.
 *
 * @param {number} base Valor sin impuestos.
 * @param {number} iva Monto de IVA (ya reconciliado contra total − base).
 * @returns {{tarifa: number|null, motivo: string}}
 */
/**
 * Reparte una factura de tarifas mezcladas entre la tarifa plena y el 0%.
 *
 * **Esto no es una estimación: es aritmética.** Si una factura sólo tiene ítems
 * al 15% y al 0% —que es el caso normal en un supermercado o una farmacia—,
 * entonces el IVA cobrado sólo pudo salir de la parte gravada:
 *
 *     base al 15%  =  IVA / 0.15
 *     base al 0%   =  base total − base al 15%
 *
 * El reparto se acepta sólo si **cabe** en la factura: la parte gravada no
 * puede ser negativa ni mayor que el total. Si no cabe, hay una tercera tarifa
 * en el medio y eso sí hay que mirarlo.
 *
 * Medido contra una corrida real: de 42 facturas de Corporación Favorita y
 * Farcomed, 15 eran mezcladas. **No es la excepción, es la regla** en el
 * comercio minorista — y tratarlas como «no sé» dejaba al bot sin poder
 * declarar a nadie.
 *
 * @param {number} base Valor sin impuestos de toda la factura.
 * @param {number} iva IVA cobrado en toda la factura.
 * @param {number} plena Tarifa plena del período (15 desde abril de 2024).
 * @returns {{basePlena: number, base0: number}|null} null si no cabe.
 */
function repartirMezclada(base, iva, plena = TARIFA_PLENA, totalFactura = null) {
    if (!(base > 0) || !(iva > 0) || !(plena > 0)) return null;

    let basePlena = redondear(iva / (plena / 100));

    // Si la factura tiene ICE / otros tributos (Art. 65 LRTI: la base del IVA incluye el ICE),
    // la base gravada del IVA puede superar el `valorSinImpuestos` neto que muestra el portal,
    // pero nunca el `totalFactura - iva`.
    const tieneIceOTributos = totalFactura && totalFactura > base;
    const baseTotalDisponible = tieneIceOTributos
        ? redondear(totalFactura - iva)
        : base;

    let base0 = redondear(baseTotalDisponible - basePlena);

    // En facturas con ICE o múltiples ítems (ej. bebidas, gaseosas, licores), el redondeo
    // acumulado de centavos por línea puede diferir hasta 4-5 centavos del producto global.
    // Si la diferencia es de unos centavos por debajo de 0, significa que la factura es 100% gravada
    // (sin parte 0%) y que el total disponible absorbe la base plena.
    const holguraMinima = tieneIceOTributos ? -0.06 : -0.02;
    if (basePlena < 0 || base0 < holguraMinima) return null;

    if (base0 < 0) {
        base0 = 0;
        if (tieneIceOTributos) {
            basePlena = Math.min(basePlena, baseTotalDisponible);
        }
    }

    return { basePlena, base0: Math.max(0, base0) };
}

function clasificarTarifaIva(base, iva) {
    if (!(base > 0.005)) return { tarifa: null, motivo: 'sin base imponible legible' };
    // Umbral en centavos, no === 0: la resta de la reconciliación puede dejar
    // una cola binaria minúscula que no es IVA de verdad.
    if (!(iva > 0.005)) return { tarifa: 0, motivo: 'sin IVA' };

    // El portal redondea por línea, así que una factura de muchas líneas se
    // aparta unos centavos del producto exacto. La holgura es en plata, no en
    // puntos porcentuales: en una factura de $5 un centavo son 0,2 puntos.
    const holgura = Math.max(0.02, base * 0.001);

    // ── La MÁS CERCANA, no la primera que entre ─────────────────────────────
    // Acá había un `for` que devolvía la primera tarifa dentro de la holgura, y
    // `TARIFAS_IVA` empieza por el 5. En facturas de centavos eso es fatal: con
    // base $0.10 la holgura ($0.02) es el 20% de la base y **todas** las
    // tarifas caen dentro, así que ganaba siempre el 5% — el que manda plata a
    // un casillero aparte y obliga a elegir un decreto.
    //
    // El 07-sep-2026 una factura de $0.10 (cociente real: 20%) se declaró al
    // 5% y dejó a MIÑO GOMEZ sin poder enviar, con 157 facturas correctas
    // detrás. Diez centavos.
    const candidatas = TARIFAS_IVA
        .map((t) => ({ t, dif: Math.abs(iva - base * t / 100) }))
        .filter((c) => c.dif <= holgura)
        .sort((a, b) => a.dif - b.dif);

    const pct = (iva / base) * 100;

    if (candidatas.length) {
        let elegida = candidatas[0];

        // **Al 5% no se llega por holgura.** Es la tarifa con consecuencias:
        // casillero propio (540/550), decreto obligatorio (203) y freno del envío.
        // En una factura al 5% pura, el IVA es exactamente base * 0.05.
        // Si una compra corriente (< $100) se explica con alta precisión como factura
        // mezclada de supermercado/farmacia (15% + 0%) con base0 >= 0.10 y residuo <= a 1 centavo
        // (ej. Cabrera $3.56 con IVA $0.16 -> $1.07 al 15% + $2.49 al 0%,
        //  o Ramon Orellana $23.71 con IVA $1.19 -> $7.93 al 15% + $15.78 al 0%),
        // es una factura de comercio minorista y NO una compra de construcción al 5%.
        if (elegida.t === 5) {
            const rawDif5 = Math.abs(iva - base * 0.05);
            const dif5 = redondear(rawDif5);
            const mezcla = typeof repartirMezclada === 'function' ? repartirMezclada(base, iva, 15) : null;
            const rawDifMezcla = mezcla ? Math.abs(iva - redondear(mezcla.basePlena * 0.15)) : 999;
            const difMezcla = redondear(rawDifMezcla);

            const esMezcla = mezcla && mezcla.base0 >= 0.10 && (
                rawDif5 > 0.01 ||
                (rawDifMezcla < 0.002 && rawDif5 >= 0.004 && base < 100)
            );

            if (dif5 > 0.01 || esMezcla || Math.abs(pct - 5) > 1) {
                const otra = candidatas.find((c) => c.t !== 5);
                if (!otra) {
                    return {
                        tarifa: null,
                        motivo: esMezcla
                            ? `el IVA ($${iva}) y base ($${base}) corresponden a una factura mezclada: ` +
                              `$${mezcla.basePlena} al 15% + $${mezcla.base0} al 0% (evita falso 5% que bloquea casillero 203)`
                            : `el IVA es el ${pct.toFixed(1)}% de la base: cabe en el 5% sólo por holgura, ` +
                              `pero no es 5% exacto (dif $${dif5.toFixed(2)})`
                    };
                }
                elegida = otra;
            }
        }

        // Cuando el monto es tan chico que el redondeo a dos decimales hace
        // ambiguas varias tarifas, la respuesta honesta es «no se puede saber».
        // Pero frenar un lote de 500 contribuyentes por diez centavos es
        // desproporcionado: la plata no alcanza para mover ninguna aguja. Va a
        // la tarifa más cercana y **queda dicho** que fue una aproximación.
        if (candidatas.length > 1 && base < 1) {
            return { tarifa: elegida.t,
                     motivo: `monto ínfimo ($${base.toFixed(2)}): el redondeo hace ` +
                             `indistinguibles ${candidatas.length} tarifas. Se toma la más ` +
                             `cercana (${elegida.t}%), que en esta plata no cambia nada` };
        }
        return { tarifa: elegida.t, motivo: 'cociente' };
    }

    return { tarifa: null, motivo: `el IVA es el ${pct.toFixed(2)}% de la base y no coincide con ninguna tarifa (¿factura de tarifas mezcladas?)` };
}

/**
 * El RUC de quien emitió una factura, venga como venga.
 *
 * El TXT los da separados; la tabla del portal los da pegados en una celda.
 * Es la misma lectura que hace `Proveedores.registrarLote()`.
 *
 * @param {object} f Una factura de `extraerFacturasPaginaActual`.
 * @returns {string} El RUC de 13 dígitos, o cadena vacía.
 */
function rucDeFactura(f) {
    let ruc = String((f && (f.rucEmisor || f.ruc)) || '').replace(/\D/g, '');
    if (ruc.length !== 13 && f && f.rucRazon) {
        const m = String(f.rucRazon).match(/\b(\d{13})\b/);
        if (m) ruc = m[1];
    }
    return ruc.length === 13 ? ruc : '';
}

/**
 * @param {Array<object>} facturas
 * @param {{rucsAl5?: Set<string>}} opciones `rucsAl5` son los proveedores a los
 *   que YA se les vio un comprobante al 5%. Con ellos, una factura mezclada no
 *   se reparte a ojo: ver el bloque de mezcladas más abajo.
 */
function calcularResumen(facturas, opciones = {}) {
    const rucsAl5 = opciones.rucsAl5 instanceof Set ? opciones.rucsAl5 : new Set();
    let periodo = "Desconocido";
    if (facturas.length > 0) {
        // Asumimos formato fecha dd/mm/yyyy o yyyy-mm-dd en propiedad algun lado?
        // En extraerFacturasPaginaActual no grabamos fecha explicita, agreguemosla si es posible o usemos la fecha actual - 1 mes
        // PERO: El usuario quiere el mes de los datos.
        // Simulamos obteniendo de la busqueda actual
        const fechaActual = new Date();
        const mesAnterior = new Date(fechaActual.getFullYear(), fechaActual.getMonth() - 1, 1);
        const meses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
        periodo = `${meses[mesAnterior.getMonth()]} ${mesAnterior.getFullYear()}`;
    }

    // `iva15` junta todas las tarifas plenas (12, 13, 14, 15): todas van a los
    // mismos casilleros 500 / 510. El 5% tiene los suyos (540 / 550), y por eso
    // necesita balde propio.
    const balde = () => ({ cantidad: 0, total: 0, baseImponible: 0, montoIva: 0 });
    const resumen = {
        totalFacturas: facturas.length,
        iva0: balde(),
        iva5: balde(),
        iva15: balde(),
        ambiguas: [],   // ni una tarifa sola ni un reparto posible: las mira el contador
        mezcladas: [],  // repartidas por aritmética entre tarifa plena y 0%
        al5: [],        // leídas al 5% por el cociente: su XML decide si son 5 real o mezcladas
        // El detalle por comprobante. Los baldes dicen CUÁNTO va al 15%; esto
        // dice QUIÉN lo emitió, que es lo único que permite separar después lo
        // que da crédito tributario de lo que no (500/510 vs 502/512).
        detalle15: [],
        detalle5: [],
        periodo: periodo
    };

    facturas.forEach((factura, i) => {
        const { tarifa, motivo } = clasificarTarifaIva(factura.valorSinImpuestos, factura.iva);

        let destino;
        if (tarifa === 0) {
            destino = resumen.iva0;
        } else if (tarifa === 5) {
            destino = resumen.iva5;
            resumen.al5.push({
                numero: factura.numero || i + 1,
                rucRazon: factura.rucRazon || 'S/N',
                base: redondear(factura.valorSinImpuestos),
                iva: redondear(factura.iva)
            });
            log.debug(`   🟡 [Factura ${factura.numero || i + 1}] Leída al 5%: base $${factura.valorSinImpuestos}, IVA $${factura.iva}. Va al 540/550, no al 500.`);
        } else if (tarifa !== null) {
            destino = resumen.iva15;
        } else {
            // No coincide con una tarifa sola: casi siempre es una factura de
            // supermercado, con parte al 15% y parte al 0%, o una compra con ICE
            // (cervezas, gaseosas) cuya base imponible de IVA incluye el ICE (Art. 65 LRTI).
            // Eso NO se adivina, se calcula — y si el reparto cabe en la factura, se declara bien.
            const partes = repartirMezclada(factura.valorSinImpuestos, factura.iva, TARIFA_PLENA, factura.importeTotal);

            // …salvo que quien la emitió también facture al 5%.
            //
            // Con base $61 e IVA $1,83, el reparto «15% + 0%» da $12,20
            // gravados y el reparto «5% + 0%» da $36,60. Los dos caben en la
            // factura, y el crédito tributario sale de esa base: elegir mal es
            // declarar tres veces más o tres veces menos.
            //
            // Un comercio minorista o farmacia NO factura al 5% de la construcción.
            // Tampoco hay ambigüedad en compras corrientes (< $30) o donde el cociente
            // ya fue identificado como mezcla minorista para evitar falso 5%.
            const emisor = rucDeFactura(factura);
            const rucRazon = String(factura.rucRazon || '');
            const esMinorista = /farma|farmacia|medicity|economica|supermaxi|favorita|tia\b|coral\b|megamaxi|supermercado|comisariato|botica|minimarket|tienda/i.test(rucRazon);
            const tambienCabeAl5 = !esMinorista && factura.valorSinImpuestos >= 30 &&
                emisor && rucsAl5.has(emisor) &&
                repartirMezclada(factura.valorSinImpuestos, factura.iva, 5, factura.importeTotal) !== null;

            if (partes && !tambienCabeAl5) {
                resumen.iva15.cantidad++;
                resumen.iva15.baseImponible += partes.basePlena;
                resumen.iva15.montoIva += factura.iva;
                resumen.iva15.total += partes.basePlena + factura.iva;

                // Al detalle va SÓLO la parte gravada: la del 0% no da ni quita
                // crédito, y sumarla acá mandaría al 502 plata que no es.
                resumen.detalle15.push({
                    numero: factura.numero || i + 1,
                    ruc: rucDeFactura(factura),
                    rucRazon: factura.rucRazon || 'S/N',
                    base: redondear(partes.basePlena),
                    iva: redondear(factura.iva)
                });

                if (partes.base0 > 0.005) {
                    resumen.iva0.cantidad++;
                    resumen.iva0.baseImponible += partes.base0;
                    resumen.iva0.total += partes.base0;
                }
                resumen.mezcladas.push({
                    numero: factura.numero || i + 1,
                    rucRazon: factura.rucRazon || 'S/N',
                    base: redondear(factura.valorSinImpuestos),
                    iva: redondear(factura.iva),
                    basePlena: partes.basePlena,
                    base0: partes.base0
                });
                log.debug(`   🧾 [Factura ${factura.numero || i + 1}] Mezclada: ` +
                            `$${partes.basePlena} al ${TARIFA_PLENA}% + $${partes.base0} al 0%.`);
                return;   // ya quedó repartida; no cae en ningún balde único
            }

            // El proveedor manda: quien factura al 5% no emite al 15%.
            //
            // Cuando el cociente cabe en las dos lecturas (15%+0% y 5%+0%),
            // el IVA acreditable es EL MISMO en ambos casos —lo único que
            // cambia es a qué casillero va la base—. Frenar el lote entero
            // por una factura así deja al cliente sin declarar: se resuelve
            // al 5% (la tarifa conocida del emisor) y queda anotada para
            // revisión en el arqueo, sin bloquear el envío.
            if (tambienCabeAl5) {
                const partes5 = repartirMezclada(factura.valorSinImpuestos, factura.iva, 5, factura.importeTotal);
                if (partes5) {
                    resumen.iva5.cantidad++;
                    resumen.iva5.baseImponible += partes5.basePlena;
                    resumen.iva5.montoIva += factura.iva;
                    resumen.iva5.total += partes5.basePlena + factura.iva;
                    resumen.detalle5.push({
                        numero: factura.numero || i + 1,
                        ruc: rucDeFactura(factura),
                        rucRazon: factura.rucRazon || 'S/N',
                        base: redondear(partes5.basePlena),
                        iva: redondear(factura.iva)
                    });
                    resumen.al5.push({
                        numero: factura.numero || i + 1,
                        rucRazon: factura.rucRazon || 'S/N',
                        base: redondear(factura.valorSinImpuestos),
                        iva: redondear(factura.iva),
                        resueltaPorProveedor: true
                    });
                    if (partes5.base0 > 0.005) {
                        resumen.iva0.cantidad++;
                        resumen.iva0.baseImponible += partes5.base0;
                        resumen.iva0.total += partes5.base0;
                    }
                    log.warn(`   ⚖️ [Factura ${factura.numero || i + 1}] Resuelta al 5% por el proveedor ` +
                                `(revisar): $${redondear(partes5.basePlena)} al 5% + $${redondear(partes5.base0)} al 0%. El IVA acreditable es el mismo con cualquiera de las dos lecturas.`);
                    return;
                }
            }

            // O el reparto no cabe —hay una tercera tarifa de por medio— o cabe
            // de dos maneras distintas. Las dos cosas las mira el contador.
            destino = resumen.iva15;
            resumen.ambiguas.push({
                numero: factura.numero || i + 1,
                rucRazon: factura.rucRazon || 'S/N',
                base: redondear(factura.valorSinImpuestos),
                iva: redondear(factura.iva),
                motivo: motivo + (tambienCabeAl5
                    ? ` — y este proveedor factura al 5%, así que el reparto cabe de dos maneras: ` +
                      `$${repartirMezclada(factura.valorSinImpuestos, factura.iva, TARIFA_PLENA, factura.importeTotal).basePlena} al ${TARIFA_PLENA}% ` +
                      `o $${repartirMezclada(factura.valorSinImpuestos, factura.iva, 5, factura.importeTotal).basePlena} al 5%`
                    : ' — y el reparto entre tarifa plena y 0% no cierra')
            });
            log.warn(`   ⚠️ [Factura ${factura.numero || i + 1}] ${motivo}`);
        }

        destino.cantidad++;
        destino.total += factura.importeTotal;
        destino.baseImponible += factura.valorSinImpuestos;
        destino.montoIva += factura.iva;

        // Y queda anotado QUIÉN la emitió, para el reparto por crédito
        // tributario del llenado. Las del 0% no entran: no mueven crédito.
        const fila = {
            numero: factura.numero || i + 1,
            ruc: rucDeFactura(factura),
            rucRazon: factura.rucRazon || 'S/N',
            base: redondear(factura.valorSinImpuestos),
            iva: redondear(factura.iva)
        };
        if (destino === resumen.iva15) resumen.detalle15.push(fila);
        else if (destino === resumen.iva5) resumen.detalle5.push(fila);
    });

    [resumen.iva0, resumen.iva5, resumen.iva15].forEach((b) => {
        b.total = redondear(b.total);
        b.baseImponible = redondear(b.baseImponible);
        b.montoIva = redondear(b.montoIva);
    });

    if (resumen.iva5.cantidad > 0) {
        log.debug(`   🟡 ${resumen.iva5.cantidad} factura(s) al 5%: base $${resumen.iva5.baseImponible}. Casilleros 540 / 550.`);
    }
    if (resumen.mezcladas.length > 0) {
        const alPleno = redondear(resumen.mezcladas.reduce((a, m) => a + m.basePlena, 0));
        const alCero = redondear(resumen.mezcladas.reduce((a, m) => a + m.base0, 0));
        log.debug(`   🧾 ${resumen.mezcladas.length} factura(s) de tarifas mezcladas, repartidas: ` +
                    `$${alPleno} al ${TARIFA_PLENA}% y $${alCero} al 0%.`);
    }
    if (resumen.ambiguas.length > 0) {
        log.warn(`   ⚠️ ${resumen.ambiguas.length} factura(s) sin tarifa reconocible y sin reparto posible. ` +
                     'No se envía hasta que las mires.');
    }

    return resumen;
}

function calcularResumenRetenciones(retenciones) {
    let periodo = "Desconocido";
    if (retenciones.length > 0) {
        // Igual, usamos la logica de mes anterior por defecto ya que es lo que busca el bot
        const fechaActual = new Date();
        const mesAnterior = new Date(fechaActual.getFullYear(), fechaActual.getMonth() - 1, 1);
        const meses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
        periodo = `${meses[mesAnterior.getMonth()]} ${mesAnterior.getFullYear()}`;
    }

    const resumen = {
        totalRetenciones: retenciones.length,
        ivaRetenido: { cantidad: 0, total: 0, baseTotal: 0, valores: [] },
        rentaRetenida: { cantidad: 0, total: 0, baseTotal: 0, valores: [] },
        listaNumeros: [],
        periodo: periodo
    };

    retenciones.forEach(retencion => {
        if (retencion.comprobanteNo) {
            resumen.listaNumeros.push(retencion.comprobanteNo);
        }

        // Procesar IVA (si tiene valor o base)
        if (retencion.ivaRetenido > 0 || (retencion.baseImponibleIva && retencion.baseImponibleIva > 0)) {
            resumen.ivaRetenido.cantidad++;
            resumen.ivaRetenido.total += (retencion.ivaRetenido || 0);
            resumen.ivaRetenido.baseTotal += (retencion.baseImponibleIva || 0);
            resumen.ivaRetenido.valores.push((retencion.ivaRetenido || 0).toFixed(2));
        }

        // Procesar Renta (si tiene valor o base)
        if (retencion.rentaRetenida > 0 || (retencion.baseImponibleRenta && retencion.baseImponibleRenta > 0)) {
            resumen.rentaRetenida.cantidad++;
            resumen.rentaRetenida.total += (retencion.rentaRetenida || 0);
            resumen.rentaRetenida.baseTotal += (retencion.baseImponibleRenta || 0);
            resumen.rentaRetenida.valores.push((retencion.rentaRetenida || 0).toFixed(2));
        }
    });

    resumen.ivaRetenido.total = redondear(resumen.ivaRetenido.total);
    resumen.rentaRetenida.total = redondear(resumen.rentaRetenida.total);
    resumen.ivaRetenido.baseTotal = redondear(resumen.ivaRetenido.baseTotal);
    resumen.rentaRetenida.baseTotal = redondear(resumen.rentaRetenida.baseTotal);

    // Generar strings de detalle (ej: "10.00 + 5.00")
    resumen.ivaRetenido.detalleStr = resumen.ivaRetenido.valores.join(' + ');
    resumen.rentaRetenida.detalleStr = resumen.rentaRetenida.valores.join(' + ');

    return resumen;
}

// ============================================
// EXTRACCIÓN DE NOTAS DE CRÉDITO
// ============================================

async function extraerTodasLasNotasCredito() {
    log.debug('🚀 Iniciando extracción de Notas de Crédito...');
    const todasLasNC = [];
    let paginaActual = 1;

    while (true) {
        log.debug('Procesando página ' + paginaActual + ' de NC');
        if (await cortarSiPidieronParar('extracción de notas de crédito')) break;
        await esperarTabla();

        // ELITE v13.1: Feedback de progreso en tiempo real
        if (window.sriAssistant) {
            window.sriAssistant.log(`📄 Procesando página ${paginaActual} de Notas de Crédito...`);
        }

        const ncPagina = await extraerNotasCreditoPaginaActualDeep();
        log.debug('Extraídas ' + ncPagina.length + ' notas de crédito');

        if (ncPagina.length === 0 && paginaActual === 1) {
            // Check if "No existen datos" message is present
            const noDataNC = typeof detectarMensajeNoDatosSRI === 'function'
                ? detectarMensajeNoDatosSRI()
                : { encontrado: false };

            if (noDataNC.encontrado) {
                log.debug(`ℹ️ [Fast-Fail Verídico] Confirmado por SRI: ${noDataNC.texto}`);
                break;
            }
        }

        if (ncPagina.length === 0 && paginaActual > 1) break; // Fin de paginación

        todasLasNC.push(...ncPagina);

        const hayMasPaginas = await irSiguientePagina();
        if (!hayMasPaginas) break;

        paginaActual++;
        await esperarAjaxSri(null, `página ${paginaActual} de notas de crédito`);
    }

    log.debug('Total: ' + todasLasNC.length + ' notas de crédito');

    // Una nota de crédito la emite el mismo proveedor: cuenta igual.
    if (typeof Proveedores !== 'undefined') {
        try {
            await Proveedores.registrarLote(todasLasNC, await rucDelClienteActual());
        } catch (e) { log.warn('🏷️ [PROVEEDORES] No se pudieron anotar:', e.message); }
    }

    return calcularResumenNotasCredito(todasLasNC);
}

function extraerNotasCreditoPaginaActual() {
    log.debug('🔍 DEBUG: Iniciando extraerNotasCreditoPaginaActual');
    const notas = [];

    // Reusar lógica de búsqueda de tabla de Facturas (misma estructura generalmente)
    let tabla = null;
    const todasLasTablas = document.querySelectorAll('table');

    for (const t of todasLasTablas) {
        const encabezados = t.querySelectorAll('thead th, thead td');
        const textoEncabezados = Array.from(encabezados).map(th => th.textContent.toLowerCase().trim()).join(' ');

        // Tablas de NC suelen tener 'Valor sin impuestos' y 'Importe Total' igual que facturas
        if ((textoEncabezados.includes('valor sin impuestos') || textoEncabezados.includes('base imponible')) &&
            textoEncabezados.includes('importe total') &&
            esVisible(t)) {
            tabla = t;
            log.info(`✅ Tabla NC encontrada: ${t.id} (Headers: ${textoEncabezados})`);
            break;
        }
    }

    // Fallback selectors
    if (!tabla) tabla = document.querySelector('table[id*="dtComprobantes"]');
    if (!tabla) tabla = document.querySelector('table[id*="Comprobantes"]');

    if (!tabla) {
        log.warn('⚠️ No se encontró tabla de Notas de Crédito');
        return notas;
    }

    // Indices (Generalmente iguales a Facturas, pero recalculamos por seguridad)
    let idxValorSinImpuestos = -1;
    let idxIva = -1;
    let idxImporteTotal = -1;

    const thead = tabla.querySelector('thead');
    if (thead) {
        const headers = thead.querySelectorAll('th, td');
        headers.forEach((th, index) => {
            const texto = th.textContent.toLowerCase().trim();
            if (texto.includes('valor sin impuestos') || texto.includes('base imponible')) {
                idxValorSinImpuestos = index;
            } else if (texto.includes('iva') && !texto.includes('ret')) {
                idxIva = index;
            } else if (texto.includes('importe total') || texto.includes('total')) {
                idxImporteTotal = index;
            }
        });
    }

    const filas = tabla.querySelectorAll('tbody tr');
    filas.forEach((fila, idx) => {
        try {
            const celdas = fila.querySelectorAll('td');
            if (celdas.length < 7) return;

            // Verificar mensaje
            if (fila.textContent.includes('No se encontraron')) return;

            let valorSinImpuestos = 0, iva = 0, importeTotal = 0;

            // Estrategia Indices Dinámicos
            if (idxValorSinImpuestos !== -1 && idxImporteTotal !== -1) {
                valorSinImpuestos = parseDecimal(celdas[idxValorSinImpuestos].textContent);
                if (idxIva !== -1) iva = parseDecimal(celdas[idxIva].textContent);
                importeTotal = parseDecimal(celdas[idxImporteTotal].textContent);
            }
            // Estrategia  Falta (Últimas columnas)
            else if (celdas.length >= 9) {
                // Asumimos mismas posiciones que Facturas: 6=SinImp, 7=IVA, 8=Total
                valorSinImpuestos = parseDecimal(celdas[6].textContent);
                iva = parseDecimal(celdas[7].textContent);
                importeTotal = parseDecimal(celdas[8].textContent);
            }
            else {
                // Fallback últimas 3
                const ultimas3 = [
                    celdas[celdas.length - 3],
                    celdas[celdas.length - 2],
                    celdas[celdas.length - 1]
                ];
                valorSinImpuestos = parseDecimal(ultimas3[0].textContent);
                iva = parseDecimal(ultimas3[1].textContent);
                importeTotal = parseDecimal(ultimas3[2].textContent);
            }

            if (importeTotal === 0 && valorSinImpuestos === 0) return;

            notas.push({
                numero: idx + 1,
                valorSinImpuestos: valorSinImpuestos,
                iva: iva,
                importeTotal: importeTotal
            });

        } catch (e) {
            log.error('Error procesando fila NC ' + idx, e);
        }
    });

    return notas;
}

async function extraerNotasCreditoPaginaActualDeep() {
    const notas = [];
    const todasLasTablas = document.querySelectorAll('table');
    let tabla = null;

    for (const t of todasLasTablas) {
        const encabezados = t.querySelectorAll('thead th, thead td');
        const textoEncabezados = Array.from(encabezados).map(th => th.textContent.toLowerCase().trim()).join(' ');

        if ((textoEncabezados.includes('valor sin impuestos') || textoEncabezados.includes('base imponible')) &&
            textoEncabezados.includes('importe total') &&
            esVisible(t)) {
            tabla = t;
            break;
        }
    }

    if (!tabla) tabla = document.querySelector('table[id*="dtComprobantes"]');

    if (!tabla) {
        log.warn('⚠️ No se encontró tabla de Notas de Crédito');
        return notas;
    }

    // DETECCIÓN DINÁMICA DE COLUMNAS PARA TABA EXTERNA
    let idxValSin = -1, idxValIva = -1, idxValTot = -1;
    const thead = tabla.querySelector('thead');
    if (thead) {
        const headers = thead.querySelectorAll('th, td');
        headers.forEach((th, idx) => {
            const h = th.textContent.toLowerCase().trim();
            if (h.includes('valor sin') || h.includes('base imponible')) idxValSin = idx;
            else if (h.includes('iva') && !h.includes('retención')) idxValIva = idx;
            else if (h.includes('total')) idxValTot = idx;
        });
    }

    const filas = tabla.querySelectorAll('tbody tr');
    log.debug(`🔍 Deep NC: Procesando ${filas.length} filas en tabla [${tabla.id || 'sin id'}]...`);

    for (let idx = 0; idx < filas.length; idx++) {
        const fila = filas[idx];
        try {
            const celdas = fila.querySelectorAll('td');
            if (celdas.length < 8) continue;
            if (fila.textContent.includes('No se encontraron')) continue;

            const celdaEnlace = celdas[3]; // Clave de Acceso suele ser 3
            const enlace = celdaEnlace.querySelector('a');

            if (!enlace) {
                log.warn(`   ⚠️ No se encontró enlace en fila ${idx + 1}`);
                continue;
            }

            log.debug(`📄 Deep NC [${idx + 1}]: Abriendo modal de detalle...`);
            enlace.click();

            // Esperar que el modal se abra (Checking for specific table presence)
            let datosModal = null;
            for (let t = 0; t < 6; t++) {
                await sleep(800);
                datosModal = await extraerDatosModalNC();
                if (datosModal) break;
            }

            if (datosModal) {
                notas.push({
                    numero: idx + 1,
                    valorSinImpuestos: datosModal.iva0 + datosModal.iva15,
                    iva: datosModal.valorIva,
                    importeTotal: datosModal.iva0 + datosModal.iva15 + datosModal.valorIva,
                    iva0: datosModal.iva0,
                    iva15: datosModal.iva15
                });
                log.info(`   ✅ Detalle NC [${idx + 1}]: Base0=$${datosModal.iva0}, Base15=$${datosModal.iva15}, IVA=$${datosModal.valorIva}`);
            } else {
                log.warn(`   ⚠️ Falló extracción en modal NC [${idx + 1}], usando datos de tabla externa.`);

                // Usar índices detectados o fallback fijo
                const cValSin = idxValSin !== -1 ? idxValSin : 6;
                const cValIva = idxValIva !== -1 ? idxValIva : 7;
                const cValTot = idxValTot !== -1 ? idxValTot : 8;

                // Estricto: null = «no pude leer», que NO es lo mismo que cero.
                const leerCelda = (i) => parseImporteEstricto(celdas[i]?.textContent);
                const sinLeido = leerCelda(cValSin);
                const ivaLeido = leerCelda(cValIva);
                const totLeido = leerCelda(cValTot);

                const valSin = sinLeido === null ? 0 : sinLeido;
                const valTot = totLeido === null ? 0 : totLeido;

                // El portal cumple total = base + IVA. Si la columna del IVA no
                // se pudo leer, se deduce de ahí: la resta no depende de que el
                // índice de columna sea el correcto.
                // total = base + IVA. Es una identidad, no una estimación: si
                // se pueden leer base y total, la resta es la fuente confiable.
                const deducido = (sinLeido !== null && totLeido !== null)
                    ? redondear(totLeido - sinLeido) : null;

                let valIva = ivaLeido;
                let comoSeSupo = 'columna';
                if (valIva === null && deducido !== null) {
                    valIva = deducido;
                    comoSeSupo = 'deducido de total - base';
                } else if (valIva !== null && deducido !== null &&
                           Math.abs(valIva - deducido) > 0.02) {
                    // La columna dice una cosa y la aritmética otra. Pasa
                    // cuando el índice apunta a una columna que no es el IVA
                    // (una de tarifa, por ejemplo: «15%» se lee como 15).
                    log.warn(`   ⚠️ [NC ${idx + 1}] La columna del IVA dice $${valIva} pero total - base da $${deducido}. ` +
                                 'Mando la resta, que es la que no puede mentir.');
                    valIva = deducido;
                    comoSeSupo = 'deducido (la columna no coincidía)';
                }

                if (valIva === null) {
                    // Ni leído ni deducible. Antes esto se declaraba como 0%
                    // en silencio; ahora se avisa, porque de este corte
                    // dependen los casilleros.
                    log.error(`   🚨 [NC ${idx + 1}] No pude leer ni deducir el IVA de esta nota. Se declara como 0% pero HAY QUE REVISARLA A MANO: "${(fila.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120)}"`);
                    if (typeof anotarBitacora === 'function') {
                        await anotarBitacora('⚠️ NC sin IVA legible', `nota ${idx + 1} · revisar a mano`);
                    }
                    valIva = 0;
                    comoSeSupo = 'NO SE PUDO';
                }

                // Una nota con IVA es 15%; sin IVA, 0%. El umbral en centavos
                // evita que un redondeo de la resta la mande al lado que no es.
                const con15 = valIva > 0.005;

                notas.push({
                    numero: idx + 1,
                    valorSinImpuestos: valSin,
                    iva: valIva,
                    importeTotal: valTot,
                    iva0: con15 ? 0 : valSin,
                    iva15: con15 ? valSin : 0
                });
                log.debug(`   🔸 Fallback NC [${idx + 1}]: Sin=$${valSin}, IVA=$${valIva} (${comoSeSupo}) → ${con15 ? '15%' : '0%'}`);
            }

            await cerrarModal();
            await sleep(500);

        } catch (e) {
            log.error(`   ❌ Error en Deep NC fila ${idx}`, e);
            await cerrarModal();
        }
    }

    return notas;
}

async function extraerDatosModalNC() {
    try {
        await sleep(500); // Pequeña pausa inicial

        // 1. ESTRATEGIA: ID Específico (según imagen del usuario)
        let tablaTotales = document.querySelector('table[id*="tabla-totales-impuesto-nota-credito"]');

        if (!tablaTotales) {
            // 2. ESTRATEGIA: Búsqueda por headers en tablas del diálogo
            const dialogTables = document.querySelectorAll('.ui-dialog table, [id*="form-detalle"] table');
            for (const t of dialogTables) {
                const hText = t.textContent.toLowerCase();
                // Verificamos que sea la tabla de TOTALES y no la de ítems
                if (hText.includes('totales por impuesto') ||
                    (hText.includes('impuesto') && hText.includes('base imponible') && hText.includes('valor') && !hText.includes('precio unitario'))) {
                    tablaTotales = t;
                    break;
                }
            }
        }

        if (!tablaTotales) return null;

        const filasTotales = Array.from(tablaTotales.querySelectorAll('tbody tr, .rf-dt-r'));
        // IMPORTANTE: Si la tabla existe pero no tiene filas de datos (vacia o cargando), seguimos esperando
        if (filasTotales.length === 0 || filasTotales[0].textContent.includes('No se encontraron')) {
            return null;
        }

        log.info(`      ✅ Tabla NC hallada con ${filasTotales.length} filas de impuestos.`);
        let iva0 = 0;
        let iva5 = 0;
        let iva15 = 0;
        let valorIva = 0;

        filasTotales.forEach(fila => {
            const celdas = fila.querySelectorAll('td');
            if (celdas.length >= 4) {
                const impuesto = celdas[1].textContent.toLowerCase();
                const codigo = celdas[2].textContent.trim();
                const base = parseDecimal(celdas[3].textContent);
                const valor = celdas[4] ? parseDecimal(celdas[4].textContent) : 0;

                if (impuesto.includes('iva')) {
                    // codigoPorcentaje del SRI. Acá no se deduce nada: es la
                    // tarifa que declaró quien emitió el comprobante.
                    //   0 = 0%   ·  2 = 12%  ·  3 = 14%  ·  4 y 10 = 15%
                    //   5 = 5%   ·  6 = no objeto  ·  7 = exento
                    const cod = codigo.replace(/\.0+$/, '');
                    if (cod === '0' || cod === '6' || cod === '7') {
                        iva0 += base;
                    } else if (cod === '5') {
                        iva5 += base;
                        valorIva += valor;
                    } else {
                        iva15 += base;
                        valorIva += valor;
                    }
                }
            }
        });

        // Solo retornamos si al menos capturamos algo o confirmamos que procesamos filas
        return { iva0, iva5, iva15, valorIva, processed: true };

    } catch (e) {
        log.error('❌ Error parseando modal NC:', e);
        return null;
    }
}

function calcularResumenNotasCredito(notas) {
    const resumen = {
        totalNotas: notas.length,
        valorSinImpuestos: 0,
        iva: { total: 0 },
        totalGeneral: 0,
        iva0: { baseImponible: 0, total: 0 },
        iva5: { baseImponible: 0, total: 0 },
        iva15: { baseImponible: 0, total: 0 },
        ambiguas: []
    };

    notas.forEach((nc, i) => {
        resumen.valorSinImpuestos += (nc.valorSinImpuestos || 0);
        resumen.iva.total += (nc.iva || 0);
        resumen.totalGeneral += (nc.importeTotal || 0);

        // Si tenemos datos del deep extraction (el modal trae el código de
        // porcentaje del SRI), los usamos: son la tarifa exacta, no deducida.
        if (typeof nc.iva0 === 'number' && typeof nc.iva15 === 'number') {
            resumen.iva0.baseImponible += nc.iva0;
            resumen.iva0.total += nc.iva0; // Reflejar en el total de esa base
            resumen.iva5.baseImponible += (nc.iva5 || 0);
            resumen.iva5.total += (nc.iva5 || 0);
            resumen.iva15.baseImponible += nc.iva15;
            resumen.iva15.total += nc.iva15 + (nc.iva || 0);
        } else {
            // Sin modal hay que deducir la tarifa como en las facturas. Una NC
            // al 5% que se reste del 510 en vez del 550 deja los dos casilleros
            // mal, así que tampoco acá se parte en dos baldes nomás.
            const { tarifa, motivo } = clasificarTarifaIva(nc.valorSinImpuestos, nc.iva || 0);
            if (tarifa === 5) {
                resumen.iva5.baseImponible += nc.valorSinImpuestos;
                resumen.iva5.total += nc.importeTotal;
            } else if (tarifa === 0) {
                resumen.iva0.baseImponible += nc.valorSinImpuestos;
                resumen.iva0.total += nc.importeTotal;
            } else {
                resumen.iva15.baseImponible += nc.valorSinImpuestos;
                resumen.iva15.total += nc.importeTotal;
                if (tarifa === null) {
                    resumen.ambiguas.push({
                        numero: nc.numero || i + 1,
                        rucRazon: 'nota de crédito ' + (nc.comprobanteNo || nc.rucRazon || 'S/N'),
                        base: redondear(nc.valorSinImpuestos),
                        iva: redondear(nc.iva || 0),
                        motivo
                    });
                }
            }
        }
    });

    resumen.valorSinImpuestos = redondear(resumen.valorSinImpuestos);
    resumen.iva.total = redondear(resumen.iva.total);
    resumen.totalGeneral = redondear(resumen.totalGeneral);
    [resumen.iva0, resumen.iva5, resumen.iva15].forEach((b) => {
        b.baseImponible = redondear(b.baseImponible);
        b.total = redondear(b.total);
    });

    return resumen;
}

/**
 * Motor de Cálculo Técnico Elite (Reinforcement Engine)
 * Calcula 615 y 617 siguiendo las reglas técnicas del SRI cuando el sugerido no es detectable.
 */
