const SafeStorage = {
    async get(keys) {
        try {
            return await chrome.storage.local.get(keys);
        } catch (e) {
            if (e.message.includes('context invalidated')) {
                this.handleDisconnection();
            }
            throw e;
        }
    },
    async set(items) {
        try {
            return await chrome.storage.local.set(items);
        } catch (e) {
            if (e.message.includes('context invalidated')) {
                this.handleDisconnection();
            }
            throw e;
        }
    },
    async remove(keys) {
        try {
            return await chrome.storage.local.remove(keys);
        } catch (e) {
            if (e.message.includes('context invalidated')) {
                this.handleDisconnection();
            }
            throw e;
        }
    },
    handleDisconnection() {
        log.error('🛑 [CRITICO] La extensión se ha desconectado o actualizado.');
        const overlay = document.createElement('div');
        overlay.id = 'sri-disconnection-overlay';
        overlay.innerHTML = `
            <div style="position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.85); z-index: var(--sc-z-modal, 2147483500); color: white; display: flex; flex-direction: column; align-items: center; justify-content: center; font-family: 'Inter', sans-serif; text-align: center; padding: 20px;">
                <div style="font-size: 50px; margin-bottom: 20px;">🛡️</div>
                <h1 style="margin: 0; font-size: 24px;">Extensión Actualizada</h1>
                <p style="margin: 15px 0; font-size: 16px; max-width: 400px; color: #cbd5e1;">La extensión se ha actualizado o reiniciado. Para continuar con el proceso de extracción o navegación sin errores:</p>
                <div style="display: flex; gap: 15px; margin-top: 10px;">
                    <button onclick="window.location.reload()" style="background: #4f46e5; color: white; border: none; padding: 12px 25px; border-radius: 12px; font-weight: bold; cursor: pointer; font-size: 15px; box-shadow: 0 4px 15px rgba(79, 70, 229, 0.4);">🔄 RECARGAR PÁGINA</button>
                    <button onclick="document.getElementById('sri-disconnection-overlay').remove()" style="background: #334155; color: white; border: none; padding: 12px 25px; border-radius: 12px; font-weight: bold; cursor: pointer; font-size: 15px;">🔓 DESCONGELAR</button>
                </div>
            </div>
        `;
        if (!document.getElementById('sri-disconnection-overlay')) {
            document.body.appendChild(overlay);
        }
    }
};

// 💤 DORMIDA POR DEFECTO — elección del usuario, 10-sep-2026.
//
// En el portal del SRI la extensión NO monta nada (ni barra, ni panel, ni
// escáner) a menos que esté DESPIERTA. La despiertan, poniendo
// `sri_master_switch_on: true`:
//   · tu web (bridge_content.js: "declarar este cliente" / "correr el lote")
//   · el popup de la extensión (botón ▶ de un cliente)
// También cuenta como despierta un lote vivo (sc_loop CORRIENDO/PAUSADO) o un
// autofill manual pendiente — para no cortar algo a mitad de camino.
//
// Ante un error de lectura de storage, devuelve `true`: mejor de más que
// dejar al usuario sin barra en una corrida real.
async function extensionDespierta() {
    try {
        const st = await SafeStorage.get(['sri_master_switch_on', 'sc_loop', 'pending_sri_autofill']);
        if (st.sri_master_switch_on === true) return true;
        const e = st.sc_loop && st.sc_loop.estado;
        if (e === 'CORRIENDO' || e === 'PAUSANDO' || e === 'PAUSADO') return true;
        if (st.pending_sri_autofill && st.pending_sri_autofill.manual) return true;
        return false;
    } catch (err) {
        return true;
    }
}

// 🕯️ LA LISTA BENDITA — quién corre, decidido por el contador en el popup.
// La escribe popup.js en `sc_lista_bendita`:
//   - ausente/null  → inactiva: corre todo pendiente (comportamiento de siempre)
//   - array de RUC  → activa: en el lote SOLO corren esos RUC
// El arranque manual de un cliente suelto NO pasa por acá: es una decisión
// explícita de una persona. Estas son las puertas del LOTE automático.
const SC_BENDITA_KEY = 'sc_lista_bendita';

async function leerBendita() {
    try {
        const r = await SafeStorage.get([SC_BENDITA_KEY]);
        const v = r[SC_BENDITA_KEY];
        return Array.isArray(v) ? v : null;
    } catch (e) {
        return null;
    }
}

/** ¿Puede este RUC correr en el lote automático? null = inactiva = todos pueden. */
async function benditaPermite(ruc) {
    const bendita = await leerBendita();
    if (bendita === null) return true;               // nunca se creó: modo clásico
    if (!ruc) return false;
    return bendita.includes(String(ruc));
}

/** Filtra una cola por la Bendita. Si está inactiva devuelve la cola intacta. */
async function filtrarColaPorBendita(cola) {
    const bendita = await leerBendita();
    if (bendita === null) return cola;
    const set = new Set(bendita.map(String));
    return (cola || []).filter((q) => q && set.has(String(q.ruc)));
}

/**
 * ============================================================================
 * 🛡️ SRI AUDITOR: Registro y Auditoría de Progreso por Cliente y Período
 * ============================================================================
 * Memoria persistente anti-bucle y trazabilidad milimétrica de hitos:
 *   1_INICIADO -> 2_FACTURAS_EXTRAIDAS -> 3_FORMULARIO_LLENADO ->
 *   4_DECLARACION_ENVIADA -> 5_COMPROBANTE_CAPTURADO -> 6_COMPROBANTE_SUBIDO ->
 *   7_COMPLETADO
 *
 * Previene:
 *  1. Bucle infinito al ingresar al perfil si el SRI aún no actualiza la obligación (lag de 15-30m).
 *  2. Re-declaración de períodos ya presentados.
 *  3. Pérdida del comprobante PDF en la nube si falló la subida post-envío.
 */
const SriAuditor = {
    _KEY: 'sc_auditor_progreso',

    normalizarPeriodo(periodo) {
        if (!periodo) return '';
        if (typeof periodo === 'string') {
            const m = periodo.trim().match(/^(\d{4})[-/.]?(\d{1,2})$/);
            if (m) {
                return `${m[1]}-${m[2].padStart(2, '0')}`;
            }
            return periodo.trim();
        }
        if (typeof periodo === 'object') {
            const y = periodo.year || periodo.anio || periodo.ano;
            let m = (periodo.monthIndex !== undefined) ? (Number(periodo.monthIndex) + 1) : (periodo.month || periodo.mes);
            if (y && m !== undefined) {
                return `${y}-${String(m).padStart(2, '0')}`;
            }
        }
        return String(periodo);
    },

    clave(ruc, periodo) {
        const r = String(ruc || '').trim();
        const p = this.normalizarPeriodo(periodo);
        return `${r}|${p}`;
    },

    async obtenerTodos() {
        try {
            const r = await SafeStorage.get([this._KEY]);
            return r[this._KEY] || {};
        } catch (e) {
            return {};
        }
    },

    async obtenerEstado(ruc, periodo) {
        if (!ruc || !periodo) return null;
        const cl = this.clave(ruc, periodo);
        const todos = await this.obtenerTodos();
        return todos[cl] || null;
    },

    /**
     * Registra un hito de progreso para un RUC y período.
     * Hitos sugeridos:
     *   'INICIADO', 'FACTURAS_EXTRAIDAS', 'FORMULARIO_LLENADO',
     *   'DECLARACION_ENVIADA', 'COMPROBANTE_CAPTURADO',
     *   'COMPROBANTE_SUBIDO', 'COMPLETADO'
     */
    async registrarHito(ruc, periodo, hito, extra = {}) {
        if (!ruc || !periodo) return null;
        const normPer = this.normalizarPeriodo(periodo);
        const cl = this.clave(ruc, periodo);
        const todos = await this.obtenerTodos();
        const ahora = Date.now();

        const actual = todos[cl] || {
            ruc: String(ruc).trim(),
            periodo: normPer,
            nombre: extra.nombre || '',
            creadoEn: ahora,
            hitos: {},
            declarado: false,
            comprobanteSubido: false,
            cep: '',
            pdfUrl: '',
            intentos: 0
        };

        if (extra.nombre && !actual.nombre) actual.nombre = extra.nombre;
        actual.actualizadoEn = ahora;
        actual.ultimoHito = hito;
        actual.hitos[hito] = {
            ts: ahora,
            detalle: extra.detalle || '',
            ...(extra.cep ? { cep: extra.cep } : {}),
            ...(extra.url ? { url: extra.url } : {}),
            ...(extra.provider ? { provider: extra.provider } : {})
        };

        if (hito === 'DECLARACION_ENVIADA' || extra.declarado) {
            actual.declarado = true;
            actual.declaradoEn = actual.declaradoEn || ahora;
            if (extra.cep) actual.cep = extra.cep;
        }

        if (hito === 'COMPROBANTE_SUBIDO' || extra.pdfSubido) {
            actual.comprobanteSubido = true;
            if (extra.url) actual.pdfUrl = extra.url;
            if (extra.provider) actual.pdfProvider = extra.provider;
        }

        if (hito === 'COMPLETADO') {
            actual.completado = true;
            actual.completadoEn = ahora;
        }

        todos[cl] = actual;
        await SafeStorage.set({ [this._KEY]: todos });

        log.debug(`🛡️ [AUDITOR] Hito registrado [${hito}] para ${actual.nombre || ruc} (${normPer})`, extra);
        if (typeof anotarBitacora === 'function') {
            anotarBitacora(`AUDITOR · ${hito}`, `${actual.nombre || ruc} · ${normPer}`);
        }
        return actual;
    },

    /**
     * Determina si el cliente ya fue declarado exitosamente para este período.
     * Revisa tanto sc_auditor_progreso como sc_declaraciones_locales.
     */
    async yaFueDeclarado(ruc, periodo) {
        if (!ruc || !periodo) return false;
        const cl = this.clave(ruc, periodo);
        const normPer = this.normalizarPeriodo(periodo);
        const r = String(ruc || '').trim();
        const todos = await this.obtenerTodos();
        const est = todos[cl] || todos[`${r}|${normPer}`] || todos[`${r}_${normPer}`];

        if (est && (est.declarado || est.completado || est.comprobanteSubido || est.ultimoHito === 'DECLARACION_ENVIADA')) {
            return true;
        }

        // Respaldo en sc_declaraciones_locales (clave con pipe o guion bajo)
        try {
            const stor = await SafeStorage.get(['sc_declaraciones_locales']);
            const loc = stor.sc_declaraciones_locales || {};
            if (loc[cl] || loc[`${r}|${normPer}`] || loc[`${r}_${normPer}`]) return true;
        } catch (e) { /* sin declaraciones locales: se asume que falta */ }

        // Respaldo en formato histórico filed_RUC_2011_MES_AÑO
        try {
            let mIdx = null;
            let y = null;
            if (typeof periodo === 'object') {
                y = periodo.year || periodo.anio || periodo.ano;
                mIdx = periodo.monthIndex !== undefined ? periodo.monthIndex : (periodo.month ? periodo.month - 1 : null);
            } else if (typeof periodo === 'string') {
                const match = periodo.match(/^(\d{4})[-/.]?(\d{1,2})$/);
                if (match) {
                    y = parseInt(match[1], 10);
                    mIdx = parseInt(match[2], 10) - 1;
                }
            }
            if (y !== null && mIdx !== null) {
                const legacyKey = `filed_${r}_2011_${mIdx}_${y}`;
                const legRes = await SafeStorage.get([legacyKey]);
                if (legRes[legacyKey]) return true;
            }
        } catch (e) { /* sin clave legacy: se sigue con las actuales */ }

        return false;
    },

    /**
     * Determina si la declaración ya se envió pero aún falta subir o capturar el comprobante.
     */
    async faltaComprobante(ruc, periodo) {
        if (!ruc || !periodo) return false;
        const cl = this.clave(ruc, periodo);
        const todos = await this.obtenerTodos();
        const est = todos[cl];

        if (est && est.declarado && !est.comprobanteSubido && !est.pdfUrl) {
            return true;
        }

        // Si en sc_declaraciones_locales está declarado pero sin pdf
        try {
            const r = await SafeStorage.get(['sc_declaraciones_locales']);
            const loc = (r.sc_declaraciones_locales || {})[cl];
            if (loc && !loc.pdfSubido) return true;
        } catch (e) { /* sin registro local: no se puede afirmar que falte el PDF */ }

        return false;
    },

    /**
     * Imprime reporte en consola y devuelve resumen de auditoría.
     */
    async imprimirReporte() {
        const todos = await this.obtenerTodos();
        const filas = Object.values(todos).sort((a, b) => (b.actualizadoEn || 0) - (a.actualizadoEn || 0));
        if (!filas.length) {
            log.debug('🛡️ [AUDITOR] No hay registros de progreso aún.');
            return [];
        }
        console.table(filas.map(f => ({
            RUC: f.ruc,
            Nombre: f.nombre || 'N/D',
            Período: f.periodo,
            'Último Hito': f.ultimoHito,
            Declarado: f.declarado ? '✅ SÍ' : '❌ NO',
            CEP: f.cep || '—',
            Comprobante: f.comprobanteSubido ? '✅ Subido' : (f.declarado ? '⚠️ Pendiente' : '—'),
            'Actualizado': f.actualizadoEn ? new Date(f.actualizadoEn).toLocaleTimeString('es-EC') : '—'
        })));
        return filas;
    },

    async limpiar(ruc, periodo) {
        if (!ruc || !periodo) return;
        const cl = this.clave(ruc, periodo);
        const todos = await this.obtenerTodos();
        delete todos[cl];
        await SafeStorage.set({ [this._KEY]: todos });
        log.debug(`🛡️ [AUDITOR] Limpiado registro para ${cl}`);
    }
};

if (typeof window !== 'undefined') {
    window.SriAuditor = SriAuditor;
}

const SriLoop = {
    _KEY: 'sc_loop',
    // paso: el lote frena solo al empezar cada fase, hasta que se pulse ▶.
    // ultimaFase: contra qué se compara para saber que la fase cambió.
    _DEF: { estado: 'DETENIDO', cola: [], indice: 0, periodo: null, latido: 0, motivo: '',
            paso: false, ultimaFase: '' },
    TIMEOUT_LATIDO_MS: 15 * 60 * 1000,

    async get() {
        try {
            const r = await SafeStorage.get([this._KEY]);
            return Object.assign({}, this._DEF, r[this._KEY] || {});
        } catch (e) {
            return Object.assign({}, this._DEF);
        }
    },

    async _set(patch) {
        const previo = await this.get();
        const nuevo = Object.assign({}, previo, patch);

        // Traza de transiciones: si algo apaga el bucle sin que se lo pidan,
        // acá queda quién fue. Sin esto es imposible perseguir un apagón.
        if (patch.estado && patch.estado !== previo.estado) {
            let quien = '';
            try {
                const pila = (new Error().stack || '').split('\n').slice(2, 5)
                    .map((l) => l.trim().replace(/^at\s+/, '').split(' ')[0])
                    .filter((x) => x && x !== 'async').join(' ← ');
                quien = pila ? `  [${pila}]` : '';
            } catch (e) { /* sin pila */ }
            log.debug(`🚦 [BUCLE] ${previo.estado} → ${nuevo.estado}${nuevo.motivo ? ' · ' + nuevo.motivo : ''}${quien}`);
            anotarBitacora(`semáforo ${previo.estado}→${nuevo.estado}`, nuevo.motivo || '');
        }

        await SafeStorage.set({ [this._KEY]: nuevo });
        return nuevo;
    },

    /**
     * ÚNICA AUTORIDAD. Todo paso automático pregunta acá primero.
     * Si devuelve false, no se toca nada del portal.
     */
    async puedeAvanzar() {
        const e = await this.get();
        if (e.estado !== 'CORRIENDO') return false;
        if (e.latido && Date.now() - e.latido > this.TIMEOUT_LATIDO_MS) {
            log.warn('🐕 [WATCHDOG] Sin avance en 15 min. Deteniendo el lote por seguridad.');
            await this.detener('Sin avance por más de 15 minutos');
            return false;
        }
        return true;
    },

    async latir() {
        const e = await this.get();
        if (e.estado === 'CORRIENDO') await this._set({ latido: Date.now() });
    },

    async iniciar(cola, periodo, indice = 0) {
        log.debug(`▶️ [BUCLE] Iniciando lote: ${cola.length} clientes.`);
        await this._set({ estado: 'CORRIENDO', cola, indice, periodo, latido: Date.now(), motivo: '' });
        await this._sincronizarLegado(true);
        // Un arranque deliberado levanta la parada pedida en esta página.
        if (typeof limpiarParadaPedida === 'function') limpiarParadaPedida();
    },

    /**
     * @param {string} faseAhora fase en la que se reanuda. En modo paso hay que
     *   guardarla: si no, el primer repintado ve «cambió» contra una fase vieja
     *   y vuelve a frenar sin que el bot haya hecho nada.
     */
    async reanudar(faseAhora = null) {
        log.debug('▶️ [BUCLE] Reanudando.');
        const patch = { estado: 'CORRIENDO', latido: Date.now(), motivo: '' };
        if (faseAhora) patch.ultimaFase = faseAhora;
        await this._set(patch);
        await this._sincronizarLegado(true);
        if (typeof limpiarParadaPedida === 'function') limpiarParadaPedida();
    },

    /** Enciende o apaga el modo paso a paso. Devuelve cómo quedó. */
    async alternarPaso(faseAhora = null) {
        const e = await this.get();
        const paso = !e.paso;
        const patch = { paso };
        if (paso && faseAhora) patch.ultimaFase = faseAhora;
        await this._set(patch);
        log.debug(paso
            ? '👣 [BUCLE] Modo paso a paso: el lote frena al empezar cada fase.'
            : '🏃 [BUCLE] Modo corrido: el lote avanza sin parar.');
        anotarBitacora(paso ? 'modo paso a paso' : 'modo corrido', '');
        return paso;
    },

    /**
     * En modo paso, frena cuando la fase cambió.
     *
     * Frenar es siempre seguro: puedeAvanzar() es la única autoridad y con el
     * semáforo en PAUSADO nada toca el portal. Lo peor que puede pasar es
     * parar en un momento poco elegante, nunca en uno peligroso.
     *
     * @returns {Promise<string|null>} la fase en la que frenó, o null.
     */
    async frenarSiCambioLaFase(faseAhora) {
        if (!faseAhora) return null;
        const e = await this.get();
        if (!e.paso || e.estado !== 'CORRIENDO') return null;
        if (faseAhora === e.ultimaFase) return null;

        await this._set({ estado: 'PAUSADO', ultimaFase: faseAhora,
                          motivo: 'Modo paso a paso' });
        await this._sincronizarLegado(false);
        log.debug(`👣 [PASO] Llegó a «${faseAhora}». Freno acá: pulsá ▶ para dar el paso.`);
        return faseAhora;
    },

    /**
     * Mueve el puntero al cliente indicado. Lo llama handleBatchNextClient al
     * saltar, para que el contador del HUD (cliente N/M) siga la realidad.
     */
    async avanzarIndice(indice) {
        const e = await this.get();
        if (e.estado !== 'CORRIENDO') return;
        await this._set({ indice, latido: Date.now() });
        log.debug(`🚦 [BUCLE] Avanzando a cliente ${indice + 1}/${(e.cola || []).length}.`);
    },

    /** Pausa suave: termina el cliente en curso y NO salta al siguiente. */
    async pausar() {
        const e = await this.get();
        if (e.estado !== 'CORRIENDO') return;
        log.debug('⏸️ [BUCLE] Pausa pedida: se terminará el cliente actual y ahí para.');
        await this._set({ estado: 'PAUSANDO', motivo: 'Pausa pedida por el usuario' });
        if (typeof window !== 'undefined' && window.sriAssistant?.showEliteToast) {
            window.sriAssistant.showEliteToast({
                title: '⏸️ Pausa pedida',
                msg: 'Se termina el cliente actual y ahí para. Para cortar ya mismo usá 🛑.',
                duration: 7000
            });
        }
    },

    /**
     * Corte inmediato: no se da un paso más, aunque quede algo a medias.
     *
     * El único que llama acá es el botón 🛑 del HUD. Se dice en el log porque
     * leyendo una corrida larga, un «PARADA DE EMERGENCIA» suelto parece una
     * falla del bot cuando en realidad es alguien apretando el botón.
     */
    async emergencia(quien = 'el botón 🛑 del panel') {
        log.warn(`🛑 [BUCLE] PARADA DE EMERGENCIA, pedida por ${quien}. No es una falla: el lote se cortó a mano.`);
        if (typeof marcarParadaPedida === 'function') marcarParadaPedida();
        if (typeof anotarBitacora === 'function') anotarBitacora('🛑 parada de emergencia', quien);
        await this._set({ estado: 'DETENIDO', motivo: `Parada de emergencia (${quien})` });
        await this._descartarLoPendiente('la parada de emergencia');
        await this._sincronizarLegado(false);
    },

    /**
     * Borra la acción que quedó a medias en el almacén.
     *
     * **Parar tiene que parar.** El 07-sep-2026 el semáforo decía DETENIDO por
     * una parada de emergencia y `recuperar_comprobante` seguía corriendo
     * igual, recargando la página cada dos segundos. El usuario lo describió
     * como «una barrera invisible para no poder dar check»: no había barrera
     * — la página se recargaba antes de que el clic llegara a registrarse.
     *
     * Una acción pendiente que sobrevive al botón rojo no es un residuo
     * inofensivo: deja el navegador inservible hasta que alguien adivine que
     * hay que limpiar el almacén.
     */
    async _descartarLoPendiente(porQue = '') {
        try {
            const r = await SafeStorage.get(['pendingAction']);
            if (!r.pendingAction) return;
            log.debug(`🧹 [BUCLE] Se descarta la acción «${r.pendingAction}» que quedó a medias` +
                        `${porQue ? ' por ' + porQue : ''}.`);
            await SafeStorage.remove(['pendingAction', 'actionTimestamp', 'recuperarComprobante',
                                      'bajarTodos', 'accionEnCurso', 'accionVueltas',
                                      'accionDeQuien']);
        } catch (e) { /* parar no puede fallar por esto */ }
    },

    async detener(motivo = '') {
        log.debug('⏹️ [BUCLE] Detenido.', motivo);
        await this._set({ estado: 'DETENIDO', cola: [], indice: 0, motivo });
        await this._descartarLoPendiente('la detención del lote');
        await this._sincronizarLegado(false);
    },

    /** Marca que el cliente actual terminó. Devuelve true si hay que frenar. */
    async debeFrenarTrasCliente() {
        const e = await this.get();
        if (e.estado === 'PAUSANDO') {
            await this._set({ estado: 'PAUSADO' });
            await this._sincronizarLegado(false);
            log.info('⏸️ [BUCLE] Cliente terminado. Lote en pausa: no se salta al siguiente.');
            return true;
        }
        return e.estado !== 'CORRIENDO';
    },

    /**
     * Normaliza el estado la primera vez que corre la versión con semáforo.
     *
     * Antes del semáforo, las banderas sueltas quedaban encendidas en
     * chrome.storage para siempre. Al recargar cualquier página del SRI eso
     * disparaba un "lote fantasma" sin sesión, que chocaba contra el login y
     * moría. Si encontramos ese estado viejo, lo apagamos todo.
     */
    async normalizarEstadoInicial() {
        try {
            const r = await SafeStorage.get([
                this._KEY, 'auto_batch_enabled', 'sri_auto_mode',
                'autoDeclaration', 'sri_master_switch_on', 'actionTimestamp', 'pendingAction'
            ]);
            if (r[this._KEY]) return false;   // ya migrado

            // 🛡️ Auto-reparación: Si la acción fue solicitada recientemente (< 2 min), es una corrida nueva
            // disparada desde la web. No es estado viejo/basura: inicializamos el semáforo en CORRIENDO.
            const recienIniciada = r.actionTimestamp && (Date.now() - r.actionTimestamp < 120000);
            if (recienIniciada && (r.pendingAction || r.auto_batch_enabled)) {
                log.info('🚦 [BUCLE] Acción recién iniciada desde web sin semáforo previo. Inicializando semáforo en CORRIENDO...');
                const qRes = await SafeStorage.get(['auto_batch_queue', 'workflowPeriod', 'auto_batch_period', 'pending_sri_autofill']);
                const q = qRes.auto_batch_queue || (qRes.pending_sri_autofill ? [qRes.pending_sri_autofill] : []);
                const p = qRes.workflowPeriod || qRes.auto_batch_period || this.periodoPorDefecto();
                await SafeStorage.set({
                    [this._KEY]: {
                        estado: 'CORRIENDO',
                        cola: q,
                        indice: 0,
                        periodo: p,
                        latido: Date.now(),
                        motivo: 'Auto-migrado de acción activa reciente',
                        paso: false,
                        ultimaFase: ''
                    }
                });
                return false;
            }

            const basura = !!(r.auto_batch_enabled || r.sri_auto_mode ||
                              r.autoDeclaration || r.sri_master_switch_on);
            if (basura) {
                log.warn('🧹 [BUCLE] Estado viejo encendido sin semáforo. Se apaga todo por seguridad; usá ▶ para arrancar.');
            }
            await this.detener(basura ? 'Estado viejo normalizado' : '');
            return basura;
        } catch (e) {
            log.warn('No se pudo normalizar el estado inicial:', e);
            return false;
        }
    },

    /**
     * Purga TODO el estado de automatización. Deja intactos los clientes
     * (sc_clients_cache) y el token. Pensado para el usuario:
     *     window.sriLimpiarEstado()
     */
    async limpiarEstado() {
        const CLAVES = [
            this._KEY, 'pendingAction', 'actionTimestamp', 'workflowPeriod',
            'pending_sri_autofill', 'auto_batch_enabled', 'auto_batch_queue',
            'auto_batch_index', 'auto_batch_period', 'auto_batch_mode',
            'sri_auto_mode', 'autoDeclaration', 'sriAutomationPaused',
            'sri_master_switch_on', 'ghost_manual_mode', 'declaration_synced_flag',
            'iva_sin_ubicar',
            'summary_page_clicked', 'turboMode', 'checkFacturas', 'checkRetenciones',
            'checkNC', 'skipSafetyCheck', 'sri_diagnostico_resumen',
            'sri_verificacion_sello', 'sri_obligacion_actual'
        ];
        const antes = await SafeStorage.get(null);
        const habia = CLAVES.filter((k) => k in antes);
        await SafeStorage.remove(CLAVES);
        if (typeof GhostMemory !== 'undefined' && GhostMemory.clearCurrent) {
            await GhostMemory.clearCurrent().catch(() => {});
        }
        await this.detener('Estado limpiado a mano');
        log.debug(`🧹 [BUCLE] Estado limpiado. Se borraron ${habia.length} claves:`, habia);
        log.debug('   Los clientes y sus claves NO se tocaron.');
        return habia;
    },

    /** Clave del registro local para un contribuyente y periodo. Normalizada y segura contra strings y objetos. */
    _claveDecl(ruc, periodo) {
        return SriAuditor.clave(ruc, periodo);
    },

    /**
     * Deja constancia de que ESTE contribuyente ya declaró ESTE periodo.
     * Se llama en cuanto el SRI confirma el envío, antes de intentar subir nada.
     */
    async marcarDeclarado(ruc, periodo, extra = {}) {
        if (!ruc || !periodo) return;
        const r = await SafeStorage.get(['sc_declaraciones_locales']);
        const reg = r.sc_declaraciones_locales || {};
        const clave = this._claveDecl(ruc, periodo);
        const normPer = SriAuditor.normalizarPeriodo(periodo);

        reg[clave] = {
            ruc,
            periodo: normPer,
            cuando: Date.now(),
            nombre: extra.nombre || '',
            cep: extra.cep || '',
            pdfSubido: !!extra.pdfSubido
        };
        await SafeStorage.set({ sc_declaraciones_locales: reg });
        await SriAuditor.registrarHito(ruc, periodo, 'DECLARACION_ENVIADA', {
            ...extra,
            declarado: true
        });
        log.debug(`🧾 [REGISTRO] ${extra.nombre || ruc} declaró ${reg[clave].periodo}. No se volverá a declarar.`);
        anotarBitacora('DECLARADA', `${extra.nombre || ruc} · ${reg[clave].periodo}`);
    },

    /** ¿Ya declaramos a este contribuyente en este periodo? */
    /** La entrada del registro local, con su estado de PDF. null si no declaró. */
    async declaracionLocal(ruc, periodo) {
        const r = await SafeStorage.get(['sc_declaraciones_locales']);
        return (r.sc_declaraciones_locales || {})[this._claveDecl(ruc, periodo)] || null;
    },

    async yaDeclaro(ruc, periodo) {
        return await SriAuditor.yaFueDeclarado(ruc, periodo);
    },

    /** Marca que el comprobante finalmente sí llegó a la nube. */
    async marcarPdfSubido(ruc, periodo, extra = {}) {
        const r = await SafeStorage.get(['sc_declaraciones_locales']);
        const reg = r.sc_declaraciones_locales || {};
        const clave = this._claveDecl(ruc, periodo);
        if (reg[clave]) {
            reg[clave].pdfSubido = true;
            reg[clave].pdfUrl = extra.url || '';
            reg[clave].pdfDonde = extra.provider || '';
            await SafeStorage.set({ sc_declaraciones_locales: reg });
        }
        await SriAuditor.registrarHito(ruc, periodo, 'COMPROBANTE_SUBIDO', {
            url: extra.url || '',
            provider: extra.provider || '',
            pdfSubido: true
        });
    },

    /** Las declaraciones registradas localmente, para el panel y la consola. */
    async verDeclaraciones() {
        const r = await SafeStorage.get(['sc_declaraciones_locales']);
        const reg = r.sc_declaraciones_locales || {};
        const filas = Object.values(reg).sort((a, b) => b.cuando - a.cuando);
        if (!filas.length) { log.debug('🧾 Todavía no hay declaraciones registradas.'); return []; }
        console.table(filas.map((d) => ({
            RUC: d.ruc,
            nombre: d.nombre,
            periodo: d.periodo,
            cuando: new Date(d.cuando).toLocaleString('es-EC'),
            PDF: d.pdfSubido ? `✅ ${d.pdfDonde || 'subido'}` : '⚠️ pendiente de subir'
        })));
        return filas;
    },

    /** Periodo por defecto: el mes anterior (el que se declara). */
    periodoPorDefecto() {
        const h = new Date();
        let m = h.getMonth() - 1, a = h.getFullYear();
        if (m < 0) { m = 11; a--; }
        return { year: a, monthIndex: m };
    },

    /**
     * El período que MANDA en el lote. Preferencia del usuario primero
     * (sri_target_period, elegido en el popup o el HUD con ◀ ▶ /🎯), después lo
     * que el flujo activo dejó en workflowPeriod, y por último el mes anterior.
     */
    async resolverPeriodoObjetivo() {
        const r = await SafeStorage.get(['sri_target_period', 'workflowPeriod', 'selected_period_updated_at']);
        if (r.workflowPeriod && r.workflowPeriod.year && typeof r.workflowPeriod.monthIndex === 'number') {
            return { year: r.workflowPeriod.year, monthIndex: r.workflowPeriod.monthIndex };
        }
        const t = r.sri_target_period;
        const isRecent = r.selected_period_updated_at && (Date.now() - r.selected_period_updated_at < 3600000);
        if (isRecent && t && t.year && typeof t.monthIndex === 'number') {
            return { year: t.year, monthIndex: t.monthIndex };
        }
        return this.periodoPorDefecto();
    },

    /** Cuenta cuántos clientes de la caché faltan declarar ESTE período (sin
     *  efectos secundarios: no anota Omitidos ni consulta la bóveda). Replica la
     *  decisión de armarCola() para que «mes que falta» diga lo mismo que el lote. */
    async pendientesDePeriodo(periodo) {
        const r = await SafeStorage.get(['sc_clients_cache', 'flagged_errors', 'sri_tried_credentials', 'sc_declaraciones_locales']);
        let lista = Array.isArray(r.sc_clients_cache) ? r.sc_clients_cache : [];
        const errs = r.flagged_errors || {};
        const tried = r.sri_tried_credentials || {};
        const regs = r.sc_declaraciones_locales || {};
        const pStr = `${periodo.year}-${String(periodo.monthIndex + 1).padStart(2, '0')}`;
        const claveDecl = (ruc) => `${ruc}|${pStr}`;

        let aDeclarar = 0, sinPdf = 0, sinClave = 0;
        for (const c of lista) {
            if (!c || !c.ruc) continue;
            if (typeof clientAunNoEmpiezaADeclarar === 'function' &&
                clientAunNoEmpiezaADeclarar(c, c.tax_profile || c.taxProfile || {}, periodo)) continue;
            if (errs[c.ruc] === 'cuenta_bloqueada' || tried[c.ruc]?.status === 'locked') continue;
            const clave = c.password || c.sri_password || c.sriPassword || '';
            if (!clave) { sinClave++; continue; }

            const reg = regs[claveDecl(c.ruc)];
            if (reg) {
                if (!reg.pdfSubido) sinPdf++;   // declaró, pero el comprobante no quedó: también falta
                continue;
            }
            const decs = Array.isArray(c.declarations) ? c.declarations
                       : (Array.isArray(c.declaration_history) ? c.declaration_history : []);
            const hecho = decs.some((d) => d &&
                (d.proof_file || d.pdfUrl || d.proofFile) &&
                String(d.period || '').includes(pStr));
            if (hecho) continue;
            aDeclarar++;
        }
        return { periodo: pStr, aDeclarar, sinPdf, sinClave, total: aDeclarar + sinPdf };
    },

    /** 🎯 Primer período más antiguo pendiente (hasta 24 meses hacia atrás desde `desde`)
     *  con clientes sin declarar. Permite desahogar períodos atrasados en orden cronológico. */
    async mesQueFalta(desde) {
        const base = desde || await this.resolverPeriodoObjetivo();
        for (let back = 24; back >= 0; back--) {
            const d = new Date(base.year, base.monthIndex - back, 1);
            const p = { year: d.getFullYear(), monthIndex: d.getMonth() };
            const c = await this.pendientesDePeriodo(p);
            if (c.total > 0) {
                return { encontrado: true, year: p.year, monthIndex: p.monthIndex, ...c };
            }
        }
        return { encontrado: false };
    },

    /** Fija el período objetivo del lote como preferencia (popup y HUD). */
    async fijarPeriodo(p) {
        if (!p || !p.year || typeof p.monthIndex !== 'number') return { ok: false };
        await SafeStorage.set({
            sri_target_period: { year: p.year, monthIndex: p.monthIndex },
            selected_period_month: p.monthIndex,
            selected_period_year: p.year,
            selected_period_updated_at: Date.now(),
            workflowPeriod: { year: p.year, monthIndex: p.monthIndex }
        });
        return { ok: true };
    },

    /** Mueve el período objetivo ±N meses (◀ ▶ del HUD). */
    async moverPeriodo(delta) {
        const base = await this.resolverPeriodoObjetivo();
        const d = new Date(base.year, base.monthIndex + delta, 1);
        return this.fijarPeriodo({ year: d.getFullYear(), monthIndex: d.getMonth() });
    },

    /** Vuelve al comportamiento normal (el mes anterior). */
    async quitarPeriodoManual() {
        await SafeStorage.remove(['sri_target_period', 'selected_period_updated_at']);
    },

    /**
     * Arma la cola con los clientes que TODAVÍA no tienen comprobante del
     * periodo. Excluye los marcados con error y los que no tienen clave
     * guardada (sin clave el auto-login es imposible).
     */
    /** Cola para el modo «probar claves»: TODOS los clientes con clave
     *  guardada que la bóveda deje intentar. A diferencia de `armarCola()`,
     *  NO filtra por declarado/PDF —acá no importa si ya declaró, sólo si
     *  la clave todavía sirve—, así que no reusa esa función. */
    async armarColaPruebaClaves() {
        const r = await SafeStorage.get(['sc_clients_cache', 'flagged_errors', 'sri_tried_credentials']);
        const lista = Array.isArray(r.sc_clients_cache) ? r.sc_clients_cache : [];
        const errs = r.flagged_errors || {};
        const tried = r.sri_tried_credentials || {};

        let cola = [], sinClave = 0, excluidosSeguridad = 0;
        for (const c of lista) {
            if (!c || !c.ruc) continue;
            if (errs[c.ruc] === 'cuenta_bloqueada' || tried[c.ruc]?.status === 'locked') {
                excluidosSeguridad++;
                continue;
            }
            const clave = c.password || c.sri_password || c.sriPassword || '';
            if (!clave) { sinClave++; continue; }
            if (typeof SriCredentialVault !== 'undefined') {
                const check = await SriCredentialVault.canAttemptLogin(c.ruc, clave);
                if (!check.allowed) { excluidosSeguridad++; continue; }
            } else if (errs[c.ruc] || tried[c.ruc]?.status === 'failed') {
                excluidosSeguridad++;
                continue;
            }
            cola.push({ ruc: c.ruc, name: c.name || 'Cliente SRI', password: clave, soloProbarClave: true });
        }
        log.debug(`🔑 [PROBAR CLAVES] Cola: ${cola.length} por probar · ${sinClave} sin clave · ${excluidosSeguridad} excluidos por seguridad.`);
        return { cola, sinClave, excluidosSeguridad, total: lista.length };
    },

    async armarCola(periodo) {
        const r = await SafeStorage.get(['sc_clients_cache', 'flagged_errors', 'sri_tried_credentials']);
        let lista = Array.isArray(r.sc_clients_cache) ? r.sc_clients_cache : [];

        // La caché se llena SOLO al abrir tu web (bridge_content.js) — desde
        // el 10-sep-2026 ya no se completa consultando Supabase por su
        // cuenta (§9c: «la lista real es la de mi web»). Si está vacía, lo
        // que hace falta es abrir santiagocordova.com para sincronizar, no
        // salir a buscar clientes por otro lado.
        if (lista.length === 0) {
            log.debug('📭 [BUCLE] Caché local vacía. Abrí SantiagoCordova.com para sincronizar.');
        }
        const errs = r.flagged_errors || {};
        const tried = r.sri_tried_credentials || {};
        const pStr = `${periodo.year}-${String(periodo.monthIndex + 1).padStart(2, '0')}`;

        let cola = [];
        let sinClave = 0, yaHechos = 0, excluidosSeguridad = 0;
        let sinPdf = [];   // declararon, pero su comprobante no quedó guardado

        for (const c of lista) {
            if (!c || !c.ruc) continue;
            // Aún no empieza a declarar: clientStartPeriod (web) es posterior al
            // período del lote. Defensa en profundidad — la caché ya viene filtrada
            // desde bridge_content.js, pero si entró por otro camino no debe colarse.
            if (typeof clientAunNoEmpiezaADeclarar === 'function' &&
                clientAunNoEmpiezaADeclarar(c, c.tax_profile || c.taxProfile || {}, periodo)) {
                continue;
            }
            if (errs[c.ruc] === 'cuenta_bloqueada' || tried[c.ruc]?.status === 'locked') {
                excluidosSeguridad++;
                await Omitidos.anotar(c.ruc, 'cuenta_bloqueada', {
                    nombre: c.name,
                    detalle: tried[c.ruc]?.reason || 'Cuenta bloqueada en el portal del SRI',
                    contar: false });
                continue;
            }

            const clave = c.password || c.sri_password || c.sriPassword || '';
            if (!clave) { sinClave++; await Omitidos.anotar(c.ruc, 'sin_clave', { nombre: c.name, contar: false }); continue; }

            // 🛡️ Filtro de seguridad: si la clave falló y no ha cambiado, omitir de la cola
            if (typeof SriCredentialVault !== 'undefined') {
                const check = await SriCredentialVault.canAttemptLogin(c.ruc, clave);
                if (!check.allowed) {
                    excluidosSeguridad++;
                    // Que quede en la lista de omitidos: si solo se lo cuenta,
                    // el cliente al que hay que arreglarle la clave es
                    // precisamente el que nadie vuelve a ver.
                    const bloqueada = /bloquead|inactiv/i.test(check.reason || '');
                    await Omitidos.anotar(c.ruc, bloqueada ? 'cuenta_bloqueada' : 'clave_incorrecta',
                        { nombre: c.name, detalle: check.reason || 'La bóveda no permite reintentar',
                          contar: false });
                    continue;
                }
            } else if (errs[c.ruc] || tried[c.ruc]?.status === 'failed') {
                excluidosSeguridad++;
                await Omitidos.anotar(c.ruc, 'clave_incorrecta',
                    { nombre: c.name, detalle: 'El SRI ya rechazó esta clave', contar: false });
                continue;
            }

            // El registro local manda: el portal tarda ~20 min en actualizarse
            // y la subida del PDF puede haber fallado.
            const yaDecl = await this.declaracionLocal(c.ruc, periodo);
            if (yaDecl) {
                if (yaDecl.pdfSubido) { yaHechos++; }
                else { sinPdf.push({ ruc: c.ruc, name: c.name || 'Cliente SRI', password: clave }); }
                continue;
            }

            const decs = Array.isArray(c.declarations) ? c.declarations
                       : (Array.isArray(c.declaration_history) ? c.declaration_history : []);
            const hecho = decs.some((d) => d &&
                (d.proof_file || d.pdfUrl || d.proofFile) &&
                String(d.period || '').includes(pStr));
            if (hecho) { yaHechos++; continue; }

            cola.push({ ruc: c.ruc, name: c.name || 'Cliente SRI', password: clave });
        }

        cola.sort((a, b) => {
            const d = (r2) => (!r2 || r2.length < 9) ? 99 : (parseInt(r2.charAt(8), 10) || 10);
            return d(a.ruc) - d(b.ruc);
        });

        // 🕯️ La Bendita decide quién entra al LOTE (no al arranque manual).
        // Sin lista creada (null) esto no cambia nada: corre todo pendiente.
        const bendita = await leerBendita();
        if (bendita !== null) {
            const set = new Set(bendita.map(String));
            const filtrado = cola.filter((c) => set.has(String(c.ruc)));
            const fuera = cola.length - filtrado.length;
            cola = filtrado;
            sinPdf = sinPdf.filter((c) => set.has(String(c.ruc)));
            if (fuera > 0) {
                log.debug(`🕯️ [BENDITA] ${fuera} pendiente(s) NO corren: no están en la Lista Bendita.`);
            }
        }

        log.debug(`📋 [BUCLE] Cola para ${pStr}: ${cola.length} pendientes · ${yaHechos} ya con PDF · ${sinClave} sin clave${excluidosSeguridad ? ` · ${excluidosSeguridad} excluidos por seguridad/clave errónea` : ''}.`);
        if (excluidosSeguridad || sinClave) {
            log.warn(`   Los ${excluidosSeguridad + sinClave} que quedaron fuera están en el botón ⚠ del HUD, con qué hacer en cada caso.`);
        }
        if (sinPdf.length) {
            log.warn(`🧾 [BUCLE] ${sinPdf.length} declararon pero su comprobante NO quedó guardado: ` +
                         sinPdf.map((c) => c.name).join(', '));
            log.debug('   Se recuperan desde Consulta de declaraciones, sin volver a declarar.');
        }
        return { cola, yaHechos, sinClave, excluidosSeguridad, sinPdf, total: lista.length };
    },

    /** Deja listo el auto-login del cliente que toca. */
    async prepararCliente(cliente, periodo) {
        anotarBitacora('credenciales listas', cliente.name || cliente.ruc);
        const pToUse = cliente.periodo || periodo;
        const perStr = pToUse ? (typeof pToUse === 'string' ? pToUse : `${pToUse.year}-${String(pToUse.monthIndex + 1).padStart(2, '0')}`) : null;
        if (typeof setActiveWorkflowClient === 'function') setActiveWorkflowClient(cliente.ruc, perStr);
        if (typeof clearCapturedPdf === 'function') clearCapturedPdf('prepararCliente_' + cliente.ruc);

        // El contador de rebotes al login es de ESTE intento, no del cliente.
        // Si quedara pegado de una corrida vieja, el primer rebote de la
        // próxima lo mandaría derecho a `sesion_caida` sin darle su reintento.
        // Es la misma trampa que `iva_sin_ubicar` pegada entre clientes.
        try {
            const rb = (await SafeStorage.get(['sc_rebotes'])).sc_rebotes || {};
            if (rb[cliente.ruc] !== undefined) {
                delete rb[cliente.ruc];
                await SafeStorage.set({ sc_rebotes: rb });
            }
        } catch (e) { /* un contador no puede tumbar el arranque */ }

        if (cliente.soloEstarAdentro || cliente.pendingAction === 'solo_perfil') {
            log.debug(`🌐 [SOLO SESIÓN SRI] ${cliente.name || cliente.ruc}: solo entrar al portal y quedarse en el escritorio.`);
            await SafeStorage.set({
                pending_sri_autofill: {
                    ruc: cliente.ruc, password: cliente.password, name: cliente.name,
                    timestamp: Date.now(), manual: true, soloEstarAdentro: true,
                    loginAttempted: false
                },
                pendingAction: 'solo_perfil',
                actionTimestamp: Date.now(),
                autoDeclaration: false,
                sri_auto_mode: false,
                sri_master_switch_on: false,
                sriAutomationPaused: true,
                ghost_manual_mode: false
            });
            await SafeStorage.remove(['declaration_synced_flag', 'iva_sin_ubicar']);
            return;
        }

        if (cliente.soloProbarClave) {
            log.debug(`🔑 [PROBAR CLAVES] ${cliente.name || cliente.ruc}: sólo entra y sale, no declara nada.`);
            await SafeStorage.set({
                pending_sri_autofill: {
                    ruc: cliente.ruc, password: cliente.password, name: cliente.name,
                    timestamp: Date.now(), manual: true, isBatch: true,
                    loginAttempted: false
                },
                pendingAction: 'probar_clave',
                actionTimestamp: Date.now(),
                autoDeclaration: false,
                sri_auto_mode: true,
                sri_master_switch_on: true,
                sriAutomationPaused: false,
                ghost_manual_mode: false
            });
            await SafeStorage.remove(['declaration_synced_flag', 'iva_sin_ubicar']);
            return;
        }

        if (cliente.soloRecuperar) {
            log.debug(`🧾 [BUCLE] ${cliente.name || cliente.ruc} ya declaró: solo se recupera su comprobante.`);
            await SafeStorage.set({
                pending_sri_autofill: {
                    ruc: cliente.ruc, password: cliente.password, name: cliente.name,
                    timestamp: Date.now(), manual: true, isBatch: true,
                    loginAttempted: false
                },
                // Entra, y apenas haya sesión el flujo cruza a Consulta de
                // declaraciones. Nada de abrir el wizard de recepción.
                pendingAction: 'recuperar_comprobante',
                recuperarComprobante: {
                    ruc: cliente.ruc, nombre: cliente.name, periodo: pToUse,
                    per: `${pToUse.year}-${String(pToUse.monthIndex + 1).padStart(2, '0')}`,
                    intentos: 0
                },
                workflowPeriod: pToUse,
                actionTimestamp: Date.now(),
                autoDeclaration: false,
                sri_auto_mode: true,
                sri_master_switch_on: true,
                sriAutomationPaused: false,
                ghost_manual_mode: false
            });
            await SafeStorage.remove(['declaration_synced_flag', 'iva_sin_ubicar']);
            return;
        }

        // 🧾→🚀 «Primero el comprobante, después declarar» — pedido por el
        // usuario el 10-sep-2026. Antes de meterse en el wizard de recepción,
        // se barren TODOS los años de Consulta de declaraciones (lo que ya
        // hace el botón 🧾 manual) y recién cuando eso termina se sigue con
        // la declaración de este período. `bajarTodos.continuarCon` es lo que
        // le dice al handler de `03_ingreso_y_sesion.js` que no corte acá:
        // que siga con el declare en cuanto el barrido esté completo.
        //
        // Es de sólo lectura del lado del SRI (nunca llena ni envía nada) —
        // si algo de esta cadena se traba, el cortacircuitos de `accionVueltas`
        // (§2) la descarta a los 8 recargos, igual que a cualquier otra.
        if (cliente.barrerAntes) {
            log.debug(`🧾 [BUCLE] ${cliente.name || cliente.ruc}: primero el comprobante, después declarar.`);
            await SafeStorage.set({
                pending_sri_autofill: {
                    ruc: cliente.ruc, password: cliente.password, name: cliente.name,
                    timestamp: Date.now(), manual: true, isBatch: true,
                    loginAttempted: false
                },
                pendingAction: 'bajar_todos_comprobantes',
                bajarTodos: {
                    ruc: cliente.ruc, nombre: cliente.name, soloFaltantes: true,
                    continuarCon: 'turbo_step1_facturas', continuarPeriodo: pToUse
                },
                accionDeQuien: cliente.ruc,
                workflowPeriod: pToUse,
                actionTimestamp: Date.now(),
                autoDeclaration: true,
                sri_auto_mode: true,
                sri_master_switch_on: true,
                sriAutomationPaused: false,
                ghost_manual_mode: false
            });
            await SafeStorage.remove(['declaration_synced_flag', 'iva_sin_ubicar']);
            return;
        }

        await SafeStorage.set({
            pending_sri_autofill: {
                ruc: cliente.ruc,
                password: cliente.password,
                name: cliente.name,
                timestamp: Date.now(),
                manual: true,
                isBatch: true,
                loginAttempted: false
            },
            pendingAction: 'turbo_step1_facturas',
            // ── De quién es esta acción ──────────────────────────────────
            //
            // Una acción pendiente sin dueño se ejecuta para quien sea. El
            // 07-sep-2026 el cliente 1 de un lote arrancó con
            // `turbo_step3_retenciones`, que era del contribuyente anterior:
            // se apretó ▶ mientras su extracción seguía en vuelo, y al
            // terminar pisó la acción recién preparada.
            //
            // Con el RUC pegado, una acción que llega tarde y no es de quien
            // está en curso se descarta en vez de ejecutarse sobre otro.
            accionDeQuien: cliente.ruc,
            checkFacturas: true,
            checkRetenciones: true,
            checkNC: true,
            workflowPeriod: pToUse,
            autoDeclaration: true,
            sri_auto_mode: true,
            sri_master_switch_on: true,
            sriAutomationPaused: false,
            actionTimestamp: Date.now(),
            skipSafetyCheck: true,
            ghost_manual_mode: false
        });
        await SafeStorage.remove(['declaration_synced_flag', 'iva_sin_ubicar']);
    },

    /**
     * ▶ TODA LA PELÍCULA: arma la cola, enciende el semáforo, deja preparado
     * al primer cliente y devuelve qué hacer con la pestaña.
     *
     * @param {string} [primeroPreferido] RUC que debe arrancar primero, si
     *   está en la cola resultante — lo usa el cockpit del login, que deja
     *   elegir CUÁL pendiente declarar primero. Sin esto, el cockpit armaba
     *   su propia cola a mano por fuera de armarCola()/arrancarLote(): el
     *   mismo botón "iniciar el bucle" daba una cola distinta según si se
     *   apretaba desde acá o desde el HUD (no aplicaba el registro local de
     *   declaraciones, el barrido histórico, ni los mismos filtros de
     *   seguridad). Ver AGENTS.md / STATE.md 06-nov-2026.
     */
    async arrancarLote(periodo, primeroPreferido) {
        const p = periodo || this.periodoPorDefecto();
        const { cola, yaHechos, sinClave, sinPdf, total } = await this.armarCola(p);
        // Los que solo necesitan recuperar el comprobante van primero y marcados:
        // no se les vuelve a declarar nada. Los que sí van a declarar llevan
        // `barrerAntes` SÓLO la primera vez: es una puesta al día de una sola
        // vez, no un paso mensual — «no es necesario desconfiar de uno mismo
        // en el mes anterior» (el usuario, 10-sep-2026). Una vez que
        // sc_barrido_historico[ruc] queda marcado (sin fallos), los meses
        // siguientes van directo a declarar. El 🧾 manual sigue sirviendo
        // para forzar un repaso cuando haga falta.
        const histBarrido = (await SafeStorage.get(['sc_barrido_historico'])).sc_barrido_historico || {};
        let colaFinal = [
            ...(sinPdf || []).map((c) => ({ ...c, soloRecuperar: true })),
            ...cola.map((c) => (histBarrido[c.ruc] || (Array.isArray(c.declarations) && c.declarations.length > 0)) ? { ...c } : { ...c, barrerAntes: true })
        ];

        if (total === 0) {
            return { ok: false, motivo: 'No hay clientes en la caché. Abrí SantiagoCordova.com para sincronizar.' };
        }
        if (colaFinal.length === 0) {
            return { ok: false, motivo: `Nada pendiente: ${yaHechos} ya declarados${sinClave ? `, ${sinClave} sin clave` : ''}.` };
        }

        if (primeroPreferido) {
            const idx = colaFinal.findIndex((c) => c.ruc === primeroPreferido);
            if (idx > 0) {
                colaFinal = [colaFinal[idx], ...colaFinal.slice(0, idx), ...colaFinal.slice(idx + 1)];
            }
        }

        // Conecta el semáforo con el motor de avance N→N+1.
        // handleBatchNextClient() (01) lee la cola desde auto_batch_queue/auto_batch_index,
        // NO desde sc_loop. Antes arrancarLote solo escribía sc_loop, así que auto_batch_queue
        // quedaba vacío y el lote moría en silencio después del primer cliente.
        await this.iniciar(colaFinal, p);
        await SafeStorage.set({
            auto_batch_queue: colaFinal,
            auto_batch_index: 0,
            auto_batch_enabled: true,
            auto_batch_mode: 'turbo_step1_facturas'
        });
        // BUG real (10-sep-2026): acá decía `cola[0]`, que es el primer
        // cliente a DECLARAR — pero si hay `sinPdf`, el primero de verdad
        // (el que arranca la sesión) es `colaFinal[0]`, uno que sólo necesita
        // recuperar su comprobante. Con `cola[0]` se preparaban las
        // credenciales de un cliente que no era el que iba a correr primero.
        await this.prepararCliente(colaFinal[0], p);
        return { ok: true, total: colaFinal.length, primero: colaFinal[0].name,
                 aRecuperar: (sinPdf || []).length, sinClave };
    },

    /**
     * Mantiene las 6 banderas viejas en sintonía. Se siguen escribiendo por
     * compatibilidad con el código que aún las lee, pero NINGUNA compuerta
     * decide por ellas: la autoridad es puedeAvanzar().
     */
    async _sincronizarLegado(encendido) {
        await SafeStorage.set({
            sri_master_switch_on: !!encendido,
            sriAutomationPaused: !encendido,
            auto_batch_enabled: !!encendido,
            sri_auto_mode: !!encendido,
            autoDeclaration: !!encendido
        });
    },

    /**
     * Devuelve el estado de recuperación tras un corte o desconexión.
     * Permite saber qué cliente estaba corriendo, cuántos faltan, y reanudar con un clic.
     */
    async obtenerEstadoRecuperacion() {
        const st = await SafeStorage.get(['sc_loop', 'sc_ultimo_punto_recuperacion', 'sc_telemetria_pulso', 'sc_declaraciones_locales']);
        const loop = st.sc_loop || {};
        const rec = st.sc_ultimo_punto_recuperacion || {};
        const pulso = st.sc_telemetria_pulso || {};
        const decls = st.sc_declaraciones_locales || {};

        const cola = loop.cola || [];
        const indice = typeof loop.indice === 'number' ? loop.indice : (rec.indice || 0);
        const clienteActual = cola[indice] || null;

        let yaDeclarado = false;
        if (clienteActual && clienteActual.ruc) {
            const p = loop.periodo || this.periodoPorDefecto();
            // 03-dic-2026: la clave real la escribe SriLoop.marcarDeclarado()
            // con `SriAuditor.clave()` (formato `RUC|AAAA-MM`). Esta función
            // armaba su propia clave con guión bajo (`RUC_AAAA-MM`), que nunca
            // coincide con ninguna entrada real de `sc_declaraciones_locales`
            // — `yaDeclarado` quedaba siempre en `false` aunque el cliente ya
            // hubiera declarado. Sin callers hoy (nada en la extensión invoca
            // `obtenerEstadoRecuperacion()`), así que no movió plata ni rompió
            // un lote; se corrige para cuando se conecte a una pantalla.
            const k = SriAuditor.clave(clienteActual.ruc, p);
            yaDeclarado = !!decls[k];
        }

        return {
            interrumpido: loop.estado === 'CORRIENDO' && Date.now() - (loop.latido || 0) > 60000,
            estado: loop.estado || 'DETENIDO',
            indice,
            total: cola.length,
            clienteActual,
            yaDeclarado,
            periodo: loop.periodo,
            ultimoHito: pulso.evento || rec.ultimoHito || '',
            tiempoUltimoPulso: pulso.t || rec.t || 0
        };
    },

    /**
     * Reanuda un lote que quedó interrumpido por caída de internet o cierre de ventana.
     * Garantiza que el índice avance si el cliente actual ya quedó declarado,
     * reactiva las credenciales del cliente pendiente y despierta el portal.
     */
    async reanudarDesdeCorte() {
        const loop = await this.get();
        const queue = loop.cola || [];
        if (!queue.length) {
            log.warn('⚠️ [BUCLE] No hay cola previa para reanudar.');
            return { ok: false, motivo: 'Cola vacía' };
        }

        let idx = typeof loop.indice === 'number' ? loop.indice : 0;
        const st = await SafeStorage.get(['sc_declaraciones_locales']);
        const decls = st.sc_declaraciones_locales || {};
        const p = loop.periodo || this.periodoPorDefecto();

        while (idx < queue.length) {
            const c = queue[idx];
            // Mismo arreglo que en obtenerEstadoRecuperacion(): la clave real
            // es la de SriAuditor.clave() (pipe), no `RUC_periodo` con guión.
            const k = SriAuditor.clave(c.ruc, p);
            if (decls[k]) {
                log.info(`⏩ [BUCLE] Cliente ${c.name || c.ruc} ya completado previamente. Saltando a siguiente...`);
                idx++;
            } else {
                break;
            }
        }

        if (idx >= queue.length) {
            log.info('🏁 [BUCLE] Todos los clientes de la cola ya fueron completados.');
            await this.detener('Lote completado');
            return { ok: true, completado: true };
        }

        const clientePendiente = queue[idx];
        log.debug(`▶️ [BUCLE] Reanudando lote en cliente ${idx + 1}/${queue.length}: ${clientePendiente.name || clientePendiente.ruc}`);

        await this.prepararCliente(clientePendiente, p);
        await this._set({
            estado: 'CORRIENDO',
            indice: idx,
            latido: Date.now(),
            motivo: `Reanudado desde corte en cliente ${idx + 1}`
        });
        await this._sincronizarLegado(true);

        return { ok: true, indice: idx, total: queue.length, cliente: clientePendiente.name || clientePendiente.ruc };
    }
};

// Se ejecuta una sola vez: apaga cualquier lote fantasma heredado.
SriLoop.normalizarEstadoInicial();

if (typeof window !== 'undefined') {
    window.SriLoop = SriLoop;
}

// ── Atajos de consola para probar sin depender del puente web ──────────────
// La caché de clientes la llena bridge_content.js al abrir SantiagoCordova.com.
// Cuando eso no ocurre (perfil nuevo de Chrome, Burp interceptando, la web sin
// sincronizar) no hay forma de arrancar un lote. Estos helpers permiten cargar
// un contribuyente a mano para poder capturar una corrida.
if (typeof window !== 'undefined') {
    /**
     * Agrega o actualiza un contribuyente en la caché local.
     *   sriAgregarCliente('1102605118001', 'MiClave123', 'LABANDA ARMIJOS')
     * La clave queda SOLO en este navegador, igual que las que sincroniza la web.
     */
    window.sriAgregarCliente = async (ruc, clave, nombre) => {
        ruc = String(ruc || '').trim();
        if (!/^\d{10,13}$/.test(ruc)) {
            log.error('❌ RUC inválido. Esperaba 10 a 13 dígitos. Uso: sriAgregarCliente("1790000000001", "clave", "NOMBRE")');
            return null;
        }
        if (!clave) {
            log.error('❌ Falta la clave. Sin ella el auto-login no puede entrar.');
            return null;
        }

        const r = await SafeStorage.get(['sc_clients_cache']);
        const lista = Array.isArray(r.sc_clients_cache) ? r.sc_clients_cache : [];
        const entrada = {
            ruc,
            name: nombre || `Contribuyente ${ruc}`,
            password: clave,
            sri_password: clave,
            sriPassword: clave,
            regime: 'Régimen General',
            tax_profile: { ivaFrequency: 'Mensual' },
            taxProfile: { ivaFrequency: 'Mensual' },
            ivaFrequency: 'Mensual',
            declarations: []
        };

        const i = lista.findIndex((c) => c && c.ruc === ruc);
        if (i >= 0) lista[i] = { ...lista[i], ...entrada };
        else lista.push(entrada);

        await SafeStorage.set({ sc_clients_cache: lista });
        // Un cliente marcado con error quedaría fuera de la cola.
        const errs = (await SafeStorage.get(['flagged_errors'])).flagged_errors || {};
        if (errs[ruc]) { delete errs[ruc]; await SafeStorage.set({ flagged_errors: errs }); }

        log.info(`✅ ${entrada.name} (${ruc}) cargado. La caché tiene ${lista.length} cliente(s).`);
        log.debug('   Ahora pulsá ▶ en el HUD, o corré: window.sriProbarCon("' + ruc + '")');
        return entrada.name;
    };

    /**
     * Carga el cliente (si hace falta) y arranca el lote con él, sin pasar por
     * el confirm. Pensado para capturar una corrida con Burp.
     *   sriProbarCon('1102605118001', 'MiClave123', 'LABANDA')
     *   sriProbarCon('1102605118001')            // si ya está en la caché
     */
    window.sriProbarCon = async (ruc, clave, nombre) => {
        if (clave) await window.sriAgregarCliente(ruc, clave, nombre);

        const r = await SafeStorage.get(['sc_clients_cache']);
        const c = (r.sc_clients_cache || []).find((x) => x && x.ruc === String(ruc).trim());
        if (!c) {
            log.error(`❌ ${ruc} no está en la caché. Cargalo primero: sriAgregarCliente("${ruc}", "clave", "NOMBRE")`);
            return false;
        }
        const pass = c.password || c.sri_password || c.sriPassword;
        if (!pass) {
            log.error(`❌ ${c.name} no tiene clave guardada. Pasala: sriProbarCon("${ruc}", "clave")`);
            return false;
        }

        const periodo = await SriLoop.resolverPeriodoObjetivo();
        await SriLoop.iniciar([{ ruc: c.ruc, name: c.name, password: pass }], periodo);
        await SriLoop.prepararCliente({ ruc: c.ruc, name: c.name, password: pass }, periodo);

        const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
        log.info(`🚀 Lote de prueba iniciado con ${c.name} · periodo ${MESES[periodo.monthIndex]} ${periodo.year}.`);
        log.debug('   Redirigiendo al login del SRI; el auto-login sigue desde ahí.');
        await sleep(600);
        window.location.href = 'https://srienlinea.sri.gob.ec/auth/realms/Internet/protocol/openid-connect/auth?client_id=app-sri-claves-angular&redirect_uri=https%3A%2F%2Fsrienlinea.sri.gob.ec%2Fsri-en-linea%2F%2Fcontribuyente%2Fperfil&response_mode=fragment&response_type=code&scope=openid';
        return true;
    };

    /** Lista lo que hay en la caché, sin mostrar las claves. */
    window.sriVerDeclaraciones = () => SriLoop.verDeclaraciones();
    window.sriVerClientes = async () => {
        const r = await SafeStorage.get(['sc_clients_cache', 'flagged_errors']);
        const lista = Array.isArray(r.sc_clients_cache) ? r.sc_clients_cache : [];
        const errs = r.flagged_errors || {};
        if (!lista.length) {
            log.debug('📭 La caché está vacía. Cargá uno con sriAgregarCliente("RUC", "clave", "NOMBRE").');
            return [];
        }
        console.table(lista.map((c) => ({
            RUC: c.ruc,
            nombre: c.name,
            clave: (c.password || c.sri_password || c.sriPassword) ? '✅ guardada' : '❌ falta',
            marcado: errs[c.ruc] ? '⚠️ con error' : ''
        })));
        return lista.length;
    };

    window.sriLimpiarEstado = () => SriLoop.limpiarEstado();
    window.sriEstado = async () => {
        const e = await SriLoop.get();
        log.debug('🚦 Semáforo:', e.estado,
                    '· cliente', (e.cola || []).length ? (e.indice + 1) + '/' + e.cola.length : '—',
                    e.motivo ? '· ' + e.motivo : '');
        return e;
    };
}

// ═══════════════════════════════════════════════════════════════════════════
// BITÁCORA DE CORRIDA
//
// Una corrida atraviesa muchas navegaciones, y con cada una la consola se
// borra: para diagnosticar había que pegar fragmentos sueltos y adivinar el
// orden. Esto anota los hitos en chrome.storage, que sí sobrevive, y los
// devuelve como un texto comparable con una traza de Burp.
//
//   window.sriBitacora()        → la imprime
//   window.sriBitacoraTexto()   → la devuelve como texto para copiar
//   window.sriBitacoraLimpiar() → empieza de cero
// ═══════════════════════════════════════════════════════════════════════════
/**
 * ¿El lote debe continuar al siguiente cliente? La autoridad es el semáforo;
 * las banderas viejas solo valen como respaldo para corridas ya empezadas.
 */
async function loteDebeContinuar() {
    try {
        if (typeof SriLoop !== 'undefined') {
            const sem = await SriLoop.get();
            // Hay lote en el semáforo: manda él y no se consulta nada más.
            // Sin este corte, una pausa quedaba anulada por las banderas viejas,
            // que pausar() no apaga.
            if (Array.isArray(sem.cola) && sem.cola.length > 0) {
                return await SriLoop.puedeAvanzar();
            }
        }
    } catch (e) { /* seguimos al respaldo */ }
    // Sin semáforo: corrida vieja ya empezada, valen las banderas.
    const r = await SafeStorage.get(['auto_batch_enabled', 'sri_auto_mode']);
    return !!(r.auto_batch_enabled || r.sri_auto_mode);
}

// ═══════════════════════════════════════════════════════════════════════════
// REGISTRO DE OMITIDOS
//
// Todo cliente que el lote saltó, con el motivo y la fecha. Es la lista para
// revisar al final de la corrida: qué quedó sin declarar y por qué, y qué se
// puede arreglar (una clave vencida se cambia; una cuenta bloqueada no).
//
//   window.sriOmitidos()          → tabla en consola
//   window.sriReintentar('RUC')   → lo saca de la lista para volver a intentarlo
//   window.sriOmitidosLimpiar()   → vacía la lista entera
// ═══════════════════════════════════════════════════════════════════════════
/** Registro del modo «probar claves» (§0c del AGENTS.md, pedido por el
 *  usuario el 10-sep-2026): sólo entra y sale, nunca declara. Vive aparte de
 *  `Omitidos` porque acá interesa también el resultado POSITIVO —clave ok—,
 *  no sólo los que quedaron fuera de un lote de declaración. */
const PruebaClaves = {
    _KEY: 'sc_prueba_claves',
    async anotar(ruc, resultado, detalle = '', nombre = '') {
        if (!ruc) return;
        try {
            const r = await SafeStorage.get([this._KEY]);
            const lista = r[this._KEY] || {};
            lista[ruc] = { ruc, nombre: nombre || lista[ruc]?.nombre || '', resultado, detalle, cuando: Date.now() };
            await SafeStorage.set({ [this._KEY]: lista });
        } catch (e) { /* un registro no puede tumbar el lote */ }
    },
    async resumen() {
        const r = await SafeStorage.get([this._KEY]);
        const lista = r[this._KEY] || {};
        const filas = Object.values(lista).sort((a, b) => b.cuando - a.cuando);
        return {
            ok: filas.filter((f) => f.resultado === 'ok').length,
            rechazadas: filas.filter((f) => f.resultado === 'rechazada').length,
            pideCambio: filas.filter((f) => f.resultado === 'pide_cambio').length,
            filas
        };
    },
    async limpiar() {
        await SafeStorage.remove([this._KEY]);
    }
};

const Omitidos = {
    _KEY: 'sc_omitidos',

    // Motivo → si tiene arreglo por parte del usuario y cuál.
    ARREGLO: {
        sin_clave:          'Cargar la clave del SRI en la ficha del cliente.',
        clave_caducada:     'El SRI pide cambiar la clave. Cambiala a mano y reintentá.',
        clave_incorrecta:   'Revisar la clave guardada: el SRI la rechazó.',
        sesion_caida:       'Entró bien y el portal lo devolvió al login, sin decir por qué. La clave NO está marcada como mala: volvé a intentarlo.',
        cuenta_bloqueada:   'Cuenta bloqueada en el SRI. Hay que desbloquearla en el portal.',
        omitido_manual:     'Lo omitiste vos. Reintentá cuando quieras.',
        saldo_a_pagar:      'La declaración da saldo a pagar: se guardó borrador y no se envió. Requiere decisión tuya.',
        compras_sin_casillero: 'Quedaron compras sin casillero (5% sin 540, o facturas que no se pudieron repartir). El formulario quedó lleno y sin enviar.',
        formulario_incompleto: 'El SRI pide un campo que el bot no puede elegir por vos — típicamente el casillero 203, el decreto que habilita la tarifa reducida del 5%. Abrí el borrador, elegí el decreto y enviá a mano.',
        identidad:          'La sesión abierta era de otro contribuyente. Suele resolverse reintentando.',
        sin_datos:          'No se pudieron extraer comprobantes.',
        portal_caido:       'El portal del SRI devolvió un error de servidor — NO es la clave ni la sesión. Se reintentó con esperas crecientes y siguió caído: probá más tarde.',
        no_declara_iva:     'Este contribuyente no tiene obligacion de IVA. Revisar su regimen en la ficha.',
        ya_declarada:       'El periodo ya estaba declarado: el portal abrio una sustitutiva. Si hay que corregirla, hacela vos.'
    },

    /**
     * Anota que un cliente quedó fuera.
     * @param {object} extra  nombre, detalle, periodo, y:
     *   · contar=false  → no suma a `veces` ni repite el aviso. Para cuando se
     *     re-anota algo ya sabido (armar la cola) sin haber intentado nada:
     *     `veces` cuenta intentos fallidos, no veces que se miró la lista.
     */
    async anotar(ruc, motivo, extra = {}) {
        if (!ruc) return;
        const contar = extra.contar !== false;
        try {
            const r = await SafeStorage.get([this._KEY]);
            const lista = r[this._KEY] || {};
            const previo = lista[ruc];
            const repetido = !contar && previo && previo.motivo === motivo;

            lista[ruc] = {
                ruc,
                nombre: extra.nombre || previo?.nombre || '',
                motivo,
                detalle: String(extra.detalle || '').slice(0, 200),
                periodo: extra.periodo || previo?.periodo || '',
                cuando: repetido ? previo.cuando : Date.now(),
                veces: (previo?.veces || 0) + (contar ? 1 : 0)
            };
            await SafeStorage.set({ [this._KEY]: lista });
            if (repetido) return;   // ya estaba dicho: no se repite el aviso
            log.debug(`⏭️ [OMITIDO] ${extra.nombre || ruc}: ${motivo}`);
            anotarBitacora('omitido', `${extra.nombre || ruc} · ${motivo}`);
        } catch (e) { /* nunca romper el lote por registrar */ }
    },

    async lista() {
        const r = await SafeStorage.get([this._KEY]);
        return Object.values(r[this._KEY] || {}).sort((a, b) => b.cuando - a.cuando);
    },

    /** Lo saca de la lista Y le limpia las banderas, para que el lote lo vuelva a tomar. */
    async reintentar(ruc) {
        const r = await SafeStorage.get([this._KEY, 'flagged_errors', 'sri_tried_credentials']);
        const lista = r[this._KEY] || {};
        const errs = r.flagged_errors || {};
        const tried = r.sri_tried_credentials || {};
        const habia = !!lista[ruc];

        delete lista[ruc];
        delete errs[ruc];
        delete tried[ruc];
        await SafeStorage.set({ [this._KEY]: lista, flagged_errors: errs, sri_tried_credentials: tried });

        log.debug(habia
            ? `♻️ ${ruc} vuelve a la cola: se borraron su marca de omitido y sus banderas de error.`
            : `♻️ ${ruc} no estaba omitido, pero igual se limpiaron sus banderas.`);
        return habia;
    },

    /** Saca a TODOS los clientes de la lista Y limpia sus banderas de error en la bóveda. */
    async reintentarTodos() {
        const r = await SafeStorage.get([this._KEY, 'flagged_errors', 'sri_tried_credentials']);
        const lista = r[this._KEY] || {};
        const errs = r.flagged_errors || {};
        const tried = r.sri_tried_credentials || {};
        const rucs = new Set([...Object.keys(lista), ...Object.keys(errs), ...Object.keys(tried)]);
        await SafeStorage.set({ [this._KEY]: {}, flagged_errors: {}, sri_tried_credentials: {} });
        log.error(`♻️ [OMITIDOS] Se limpiaron las marcas y banderas de error para ${rucs.size} clientes. Todos vuelven a la cola.`);
        return rucs.size;
    },

    async limpiar() {
        await SafeStorage.remove([this._KEY]);
        log.error('🧹 Lista de omitidos vaciada. Las banderas de error NO se tocaron.');
    }
};

// ═══════════════════════════════════════════════════════════════════════════
// SINCRONIZADOR DE CLAVES DESDE LA NUBE (UNIFICACIÓN WEB ↔ EXTENSIÓN)
// ═══════════════════════════════════════════════════════════════════════════
const SriSincronizadorClaves = {
    async sincronizar() {
        if (!SC_SUPABASE_URL || !SC_SUPABASE_ANON_KEY) {
            log.error('❌ [SINCRONIZAR] Falta URL o Key de Supabase configurada.');
            return { ok: false, error: 'Faltan credenciales de Supabase' };
        }
        log.debug('🔄 [SINCRONIZAR CLAVES] Consultando base de datos central en Supabase...');
        try {
            const url = `${SC_SUPABASE_URL}/rest/v1/clients?is_deleted=eq.false&select=id,ruc,name,sri_password,is_active,tax_profile`;
            const res = await fetch(url, {
                headers: {
                    apikey: SC_SUPABASE_ANON_KEY,
                    Authorization: `Bearer ${await scBearer(SC_SUPABASE_ANON_KEY)}`
                }
            });
            if (!res.ok) {
                const txt = await res.text();
                throw new Error(`Error Supabase ${res.status}: ${txt}`);
            }
            const dbClients = await res.json();
            log.debug(`📦 [SINCRONIZAR CLAVES] Descargados ${dbClients.length} clientes desde la nube.`);

            const storageRes = await SafeStorage.get(['sc_clients_cache', 'flagged_errors', 'sri_tried_credentials']);
            let cacheList = Array.isArray(storageRes.sc_clients_cache) ? [...storageRes.sc_clients_cache] : [];
            let errs = storageRes.flagged_errors || {};
            let tried = storageRes.sri_tried_credentials || {};

            let actualizadas = 0;
            let agregados = 0;
            let omitidosInactivos = 0;

            const dbMap = new Map();
            for (const c of dbClients) {
                if (c && c.ruc) dbMap.set(c.ruc.trim(), c);
            }

            // 1. Actualizar clientes existentes en caché
            cacheList = cacheList.map(c => {
                const dbC = dbMap.get(c.ruc);
                if (!dbC) return c;

                // Excluir si está inactivo en la web
                if (dbC.is_active === false) {
                    omitidosInactivos++;
                    return null;
                }

                const nuevaClave = (dbC.sri_password || '').trim();
                const claveAnterior = (c.password || c.sri_password || c.sriPassword || '').trim();

                if (nuevaClave && nuevaClave !== claveAnterior) {
                    actualizadas++;
                    delete errs[c.ruc];
                    delete tried[c.ruc];
                }

                return {
                    ...c,
                    name: dbC.name || c.name,
                    password: nuevaClave || claveAnterior,
                    sri_password: nuevaClave || claveAnterior,
                    sriPassword: nuevaClave || claveAnterior,
                    tax_profile: dbC.tax_profile || c.tax_profile,
                    taxProfile: dbC.tax_profile || c.taxProfile
                };
            }).filter(Boolean);

            // 03-dic-2026: ANTES acá se incorporaban a la caché los clientes
            // de Supabase que todavía no estaban en ella — y si el cliente no
            // tenía `tax_profile` en la base, se le INVENTABA
            // `ivaFrequency: 'Mensual'` en vez de dejarlo sin frecuencia.
            // Dos problemas reales, no teóricos:
            //
            //  1. Este botón dice «descarga las contraseñas vigentes de la web
            //     a la extensión y limpia bloqueos obsoletos» (su propio
            //     aria-label/title en 07_navegacion_sri.js). Agregar clientes
            //     nuevos no es parte de esa promesa.
            //  2. Es EXACTAMENTE el síntoma del 10-sep-2026 (AGENTS.md §9c):
            //     «de la nada aparecieron clientes que no había visto en mucho
            //     tiempo, hasta de prueba». Ese día se cambió
            //     `fetchClientsDirectly()` para que la lista salga SÓLO de la
            //     caché que llena `bridge_content.js` espejando el menú
            //     Declaraciones de la web — nunca de una consulta directa a
            //     Supabase. Este botón reabría esa misma puerta por otro lado.
            //  3. Peor: el `ivaFrequency: 'Mensual'` inventado hacía que un
            //     cliente sin frecuencia configurada en la web pasara igual el
            //     filtro `isClientMensual()` (corregido hoy mismo en este
            //     archivo y en 03/06) y pudiera terminar en la cola real de
            //     declaración automática sin que nadie lo hubiera puesto ahí.
            //
            // Se saca por completo: sincronizar() ahora SÓLO actualiza clave y
            // tax_profile de quien YA está en `sc_clients_cache` — que es lo
            // que el botón promete y nada más. Incorporar un cliente nuevo
            // sigue siendo trabajo de la web (menú Declaraciones), no de este
            // botón.

            await SafeStorage.set({
                sc_clients_cache: cacheList,
                flagged_errors: errs,
                sri_tried_credentials: tried
            });

            log.info(`✅ [SINCRONIZAR CLAVES] Listo: ${actualizadas} actualizadas, ${agregados} agregados, ${omitidosInactivos} inactivos depurados.`);
            return { ok: true, actualizadas, agregados, total: cacheList.length };
        } catch (err) {
            log.error('❌ [SINCRONIZAR CLAVES] Error al sincronizar:', err);
            return { ok: false, error: err.message };
        }
    }
};

if (typeof window !== 'undefined') {
    window.sriOmitidos = async () => {
        const l = await Omitidos.lista();
        if (!l.length) { log.info('✅ No hay clientes omitidos.'); return []; }
        console.table(l.map(o => ({
            RUC: o.ruc,
            nombre: o.nombre,
            motivo: o.motivo,
            'qué hacer': Omitidos.ARREGLO[o.motivo] || o.detalle || '—',
            cuando: new Date(o.cuando).toLocaleString('es-EC')
        })));
        log.debug('Para reintentar uno: sriReintentar("RUC")');
        return l;
    };
    window.sriReintentar = (ruc) => Omitidos.reintentar(String(ruc).trim());
    window.sriOmitidosLimpiar = () => Omitidos.limpiar();
    window.sriSincronizarClaves = () => SriSincronizadorClaves.sincronizar();
}

const SriApi = {
    BASE: 'https://srienlinea.sri.gob.ec',

    /** ¿Tiene pinta de JWT? Tres partes separadas por punto, la primera "ey…". */
    _pareceJwt(v) {
        return typeof v === 'string' && v.length > 40 &&
               /^ey[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\./.test(v);
    },

    /** ¿Sigue vigente? Un token vencido es peor que ninguno: da 401 en silencio. */
    _vigente(jwt) {
        try {
            const carga = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
            if (!carga.exp) return true;               // sin caducidad declarada
            return carga.exp * 1000 > Date.now() + 5000;
        } catch (e) { return true; }                    // no se pudo leer: se prueba igual
    },

    /**
     * Busca un JWT del portal en todo lo que el content script puede ver.
     * @param {boolean} conDetalle si true, devuelve también DÓNDE lo encontró.
     */
    _buscarToken(conDetalle = false) {
        const hallazgos = [];

        // Recorre un objeto anidado buscando cadenas con pinta de JWT.
        const MAX_PROF = 8;
        const hurgar = (valor, ruta, prof = 0) => {
            if (!valor) return;
            if (typeof valor === 'string') {
                // Una cadena SIEMPRE se evalúa: es la hoja, y es donde está el
                // token. El tope solo limita cuánto se sigue descendiendo.
                if (this._pareceJwt(valor)) { hallazgos.push({ ruta, jwt: valor }); return; }
                if (prof < MAX_PROF && valor.length > 2 && (valor[0] === '{' || valor[0] === '[')) {
                    try { hurgar(JSON.parse(valor), ruta, prof + 1); } catch (e) { /* no era JSON */ }
                }
                return;
            }
            if (typeof valor === 'object' && prof < MAX_PROF) {
                for (const k of Object.keys(valor)) hurgar(valor[k], `${ruta}.${k}`, prof + 1);
            }
        };

        for (const [nombre, almacen] of [['sessionStorage', sessionStorage], ['localStorage', localStorage]]) {
            try {
                for (let i = 0; i < almacen.length; i++) {
                    const clave = almacen.key(i);
                    hurgar(almacen.getItem(clave), `${nombre}[${clave}]`);
                }
            } catch (e) { /* almacenamiento bloqueado */ }
        }

        // Cookies legibles (las HttpOnly no se ven desde JS, y está bien así).
        try {
            for (const par of String(document.cookie || '').split(';')) {
                const c = par.indexOf('=');
                if (c < 0) continue;
                const clave = par.slice(0, c).trim();
                const val = decodeURIComponent(par.slice(c + 1).trim());
                if (this._pareceJwt(val)) hallazgos.push({ ruta: `cookie[${clave}]`, jwt: val });
            }
        } catch (e) { /* sin cookies legibles */ }

        // Primero los vigentes, y entre ellos el más largo (el access_token
        // suele traer más claims que el id_token).
        hallazgos.sort((a, b) => (this._vigente(b.jwt) - this._vigente(a.jwt)) || (b.jwt.length - a.jwt.length));

        if (conDetalle) return hallazgos;
        const bueno = hallazgos.find((h) => this._vigente(h.jwt));
        return bueno ? bueno.jwt : null;
    },

    /** Un JWT del portal guardado por la SPA. Devuelve null si no hay sesión. */
    _token() {
        return this._buscarToken(false);
    },

    async _get(ruta) {
        const token = this._token();
        // La SPA del SRI guarda el token fuera del alcance del content script
        // (memoria de Angular / cookies HttpOnly). No encontrarlo es lo normal
        // en cada navegación, no un error: se cae al chequeo por pantalla.
        if (!token) { log.debug('🔌 [API SRI] Sin token visible; se usa la pantalla como respaldo.'); return null; }
        try {
            const r = await fetch(this.BASE + ruta, {
                credentials: 'include',
                headers: { Accept: 'application/json', Authorization: 'bearer ' + token }
            });
            if (!r.ok) { log.warn(`🔌 [API SRI] ${ruta} devolvió HTTP ${r.status}.`); return null; }
            return await r.json();
        } catch (e) {
            log.warn(`🔌 [API SRI] Falló ${ruta}:`, e.message);
            return null;
        }
    },

    /**
     * ¿El SRI está exigiendo cambiar la clave de este contribuyente?
     *
     * CONFIRMADO el 06-sep-2026 con la traza `cambio_de_clave_obligatorio`:
     *
     *   GET /sri-claves-servicio-internet/rest/privado/Verificar/vigencia
     *   → {"objeto":"Su clave expiro, acceda a la opción cambiar clave y
     *      modifíquela.", "mensajeServidor":{"texto":"ok"}, "data":[]}
     *
     * Devuelve **tres** respuestas, y la tercera importa: `null` es «no pude
     * preguntar», que NO es «está vigente». Con un `null` no se declara ni se
     * omite por esto — se sigue mirando la pantalla.
     *
     * 🛑 En ese mismo servicio viven `Verificar/persona` y `Verificar/modificar`,
     * que son los que CAMBIAN la clave. **El bot no los llama nunca.**
     *
     * @returns {Promise<{vencida: boolean, mensaje: string}|null>}
     */
    async claveVencida() {
        const r = await this._get('/sri-claves-servicio-internet/rest/privado/Verificar/vigencia');
        if (!r) return null;

        const mensaje = String(r.objeto || '').trim();
        if (!mensaje) return { vencida: false, mensaje: '' };

        // En positivo a propósito: sólo un texto que HABLA de la clave vencida
        // cuenta como vencida. Cualquier otra cosa no se interpreta.
        const limpio = mensaje.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        const vencida = /(clave|contrasena).{0,30}(expir|caduc|vencid)|cambiar (su )?clave|actualiz\w*.{0,15}clave/.test(limpio);
        return { vencida, mensaje };
    },

    /** Quién está realmente dentro de la sesión. Más fiable que leer la cabecera. */
    async perfil() {
        return this._get('/sri-catastro-sujeto-servicio-internet/rest/privado/contribuyente/perfil');
    },

    async obligacionesVigentes() {
        return this._get('/sri-obligacion-beneficio-servicio-internet/rest/privado/obligaciones/tributarias/vigentes');
    },

    async alertas() {
        return this._get('/sri-obligacion-beneficio-servicio-internet/rest/privado/alertas/vencimiento');
    },

    /**
     * Qué declaración de IVA le toca a quien está logueado, según el propio
     * portal: período, vencimiento y si ya la presentó. Reemplaza suponer
     * "el mes pasado" y esperar a que el perfil deje de pedirla.
     */
    async ivaPendiente() {
        const a = await this.alertas();
        if (!a) return null;

        const MESES = ['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO',
                       'AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];
        const grupos = [
            ['vencida', a.obligacionesVencidas],
            ['hoy', a.obligacionesPorVencerDia],
            ['esta quincena', a.obligacionesPorVencerQuincena],
            ['este mes', a.obligacionesPorVencerMes]
        ];

        for (const [urgencia, lista] of grupos) {
            for (const o of (lista || [])) {
                if (!/IVA/i.test(o.descripcionObligacionTributaria || '')) continue;
                const partes = String(o.descripcionPeriodo || '').trim().toUpperCase().split(/\s+/);
                const mi = MESES.indexOf(partes[0]);
                const anio = parseInt(partes[1], 10);
                if (mi < 0 || !anio) continue;
                return {
                    periodo: { year: anio, monthIndex: mi },
                    periodoTexto: o.descripcionPeriodo,
                    vence: (o.fechaVencimiento || '').slice(0, 10),
                    dias: o.dias,
                    estado: o.estadoPresentacionDescripcion || '',
                    urgencia,
                    // El portal dice "Por cumplir" mientras siga pendiente.
                    pendiente: !/present|cumplid/i.test(o.estadoPresentacionDescripcion || '')
                };
            }
        }
        return null;   // nada de IVA a la vista
    }
};

if (typeof window !== 'undefined') {
    /**
     * ¿Dónde guarda el portal su token? Imprime SOLO la ubicación y la
     * caducidad; jamás el token, que es una credencial de sesión viva.
     */
    window.sriBuscarToken = () => {
        const h = SriApi._buscarToken(true);
        if (!h.length) {
            log.warn('🔌 No hay ningún JWT visible para el content script.');
            log.debug('   Claves en sessionStorage:', Object.keys(sessionStorage));
            log.debug('   Claves en localStorage:  ', Object.keys(localStorage));
            log.debug('   Si están vacías, la SPA lo guarda solo en memoria y desde acá no se puede leer.');
            return [];
        }
        console.table(h.map((x) => {
            let exp = '?';
            try {
                const c = JSON.parse(atob(x.jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
                exp = c.exp ? new Date(c.exp * 1000).toLocaleTimeString('es-EC') : 'sin caducidad';
            } catch (e) { /* JWT ilegible: la caducidad queda como desconocida */ }
            return { donde: x.ruta, largo: x.jwt.length, vence: exp, vigente: SriApi._vigente(x.jwt) ? 'sí' : 'NO' };
        }));
        log.debug('(No se imprime el token: es una credencial de sesión.)');
        return h.map((x) => x.ruta);
    };

    window.sriApiPerfil = () => SriApi.perfil().then((r) => { log.debug(r); return r; });
    window.sriApiPendiente = () => SriApi.ivaPendiente().then((r) => {
        if (!r) log.debug('🔌 Sin IVA pendiente a la vista (o sin sesión).');
        else log.debug(`🔌 IVA ${r.periodoTexto} · vence ${r.vence} (${r.dias} días) · ${r.estado}`);
        return r;
    });
}

/**
 * El RUC del contribuyente que está declarando ahora.
 *
 * Primero lo que dijo el lote —que es la verdad de a quién se está
 * declarando— y recién después la cabecera de la página, que en el SRI llega
 * cacheada de otra pantalla más seguido de lo que uno querría.
 */
async function rucDelClienteActual() {
    try {
        const af = (await SafeStorage.get(['pending_sri_autofill'])).pending_sri_autofill;
        if (af && af.ruc) return String(af.ruc).replace(/\D/g, '');
    } catch (e) { /* sigue por la cabecera */ }
    try {
        const info = window.sriAssistant && window.sriAssistant.extractClientInfo
            ? window.sriAssistant.extractClientInfo() : null;
        if (info && info.ruc) return String(info.ruc).replace(/\D/g, '');
    } catch (e) { /* nada */ }
    return '';
}

/**
 * El período que se está declarando, en el único formato que se guarda: `YYYY-MM`.
 *
 * Sirve para etiquetar cada compra con SU período. Sin eso, el historial de un
 * proveedor no se puede separar por mes y «este proveedor le facturó en
 * octubre» termina siendo «alguna vez le facturó».
 *
 * Acepta las tres formas que usa el proyecto: `{ year, monthIndex }` (0-based),
 * `MM/YYYY` y `YYYY-MM`. Cuando no hay nada, devuelve `''` — nunca inventa un
 * período, porque un dato falso es peor que un dato ausente.
 *
 * @param {string} [fechaEmision] Fecha de una factura, si la trae.
 * @returns {Promise<string>} `YYYY-MM` o `''`.
 */
function periodoDeFechaEmision(fechaEmision = '') {
    // Formatos vistos en el portal: `dd/mm/yyyy` y `yyyy-mm-dd`.
    const f = String(fechaEmision || '').trim();
    let m = f.match(/^(\d{4})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}`;
    m = f.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return `${m[3]}-${String(m[2]).padStart(2, '0')}`;
    return '';
}

async function periodoDeTrabajo(fechaEmision = '') {
    // La fecha de la propia factura es la fuente más honesta: si el TXT la
    // trae, ese comprobante pertenece a ese mes aunque la consulta abarque otro.
    const deLaFecha = periodoDeFechaEmision(fechaEmision);
    if (deLaFecha) return deLaFecha;

    let m;
    try {
        const st = await SafeStorage.get(['workflowPeriod', 'pending_sri_autofill']);
        const p = st.workflowPeriod || (st.pending_sri_autofill && st.pending_sri_autofill.periodo);
        if (p && typeof p === 'object' && p.year) {
            return `${p.year}-${String((Number(p.monthIndex) || 0) + 1).padStart(2, '0')}`;
        }
        if (typeof p === 'string') {
            m = p.match(/^(\d{4})-(\d{1,2})/);
            if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}`;
            m = p.match(/^(\d{1,2})\/(\d{4})/);
            if (m) return `${m[2]}-${String(m[1]).padStart(2, '0')}`;
        }
    } catch (e) { /* sin período se guarda igual, con la etiqueta vacía */ }
    return '';
}

// ═══════════════════════════════════════════════════════════════════════════
// 🩺 CHEQUEO — ¿está todo listo para correr el lote?
// ═══════════════════════════════════════════════════════════════════════════
// Los problemas se descubren a mitad de camino: la subida no anda y uno se
// entera en el cliente 12; la marca de «IVA sin ubicar» quedó pegada de ayer y
// frena el envío sin que nadie entienda por qué.
//
// Todo eso ya está registrado en algún lado. Lo que faltaba era un lugar donde
// mirarlo junto, ANTES de arrancar.
//
// Tres estados y ninguno más: `ok` (anda), `aviso` (anda, pero mirá esto) y
// `problema` (esto te va a morder). Cada uno dice QUÉ HACER, porque un
// diagnóstico que no dice qué hacer no sirve de nada.
const Chequeo = {
    /**
     * Corre todas las comprobaciones.
     *
     * @param {{incluirSubida?: boolean}} opciones La subida se prueba contra la
     *        red, así que tarda; se puede pedir sin ella.
     * @returns {Promise<Array<{clave, titulo, estado, detalle, queHacer}>>}
     */
    async correr(opciones = {}) {
        const { incluirSubida = true } = opciones;
        const r = [];
        const anotar = (clave, titulo, estado, detalle, queHacer) =>
            r.push({ clave, titulo, estado, detalle, queHacer: queHacer || '' });

        // ── La extensión ────────────────────────────────────────────────
        let version = '?';
        try { version = chrome.runtime.getManifest().version; } catch (e) { /* nada */ }
        anotar('version', 'Extensión', 'ok', `Nueva Luz ${version}, viva en esta página.`);

        // ── ¿Estamos donde hay que estar? ───────────────────────────────
        const enSri = location.hostname.includes('sri.gob.ec');
        anotar('portal', 'Portal del SRI', enSri ? 'ok' : 'problema',
            enSri ? location.pathname : 'Esta página no es del SRI.',
            enSri ? '' : 'Abrí srienlinea.sri.gob.ec y volvé a chequear.');

        // ── El lote ─────────────────────────────────────────────────────
        try {
            const e = await SriLoop.get();
            const total = (e.cola || []).length;
            anotar('cola', 'La cola', total ? 'ok' : 'aviso',
                total ? `${total} contribuyente(s) · estado ${e.estado}`
                      : 'No hay nadie en la cola.',
                total ? '' : 'Cargá el lote desde el popup de la extensión.');
        } catch (e) {
            anotar('cola', 'La cola', 'aviso', 'No se pudo leer el semáforo.');
        }

        // ── La marca que frena el envío ─────────────────────────────────
        // Si quedó pegada de una corrida anterior, el cierre mágico no manda
        // NADA y no es obvio por qué. Es el chequeo que más veces va a salvar
        // una tarde.
        try {
            const p = (await SafeStorage.get(['iva_sin_ubicar'])).iva_sin_ubicar;
            const n = (p && p.motivos && p.motivos.length) || 0;
            anotar('sinUbicar', 'Compras sin casillero', n ? 'problema' : 'ok',
                n ? `${n} caso(s) sin ubicar: el cierre mágico NO va a enviar.`
                  : 'Nada pendiente de ubicar.',
                n ? 'Mirá el detalle en la consola o volvé a declarar el cliente. Si es de una corrida vieja, arrancar una declaración nueva la limpia.' : '');
        } catch (e) { /* nada */ }

        // ── Los clientes que quedaron afuera ────────────────────────────
        try {
            // Omitidos expone lista(), no contar().
            const om = typeof Omitidos !== 'undefined' && Omitidos.lista
                ? ((await Omitidos.lista()) || []).length : 0;
            anotar('omitidos', 'Quedaron sin declarar', om ? 'aviso' : 'ok',
                om ? `${om} contribuyente(s).` : 'Ninguno.',
                om ? 'Abrí ⚠️ en la barra para ver por qué quedó cada uno.' : '');
        } catch (e) { /* nada */ }

        // ── Las claves: no alcanza con que HAYA una, importa DE DÓNDE sale ──
        // La que está en `shared_config.js` viaja en el repositorio y en la
        // extensión: es una clave publicada. Que la subida funcione con ella no
        // es una buena noticia — es la señal de que todavía no se rotó.
        try {
            const g = await SafeStorage.get(['sc_r2_credenciales', 'sc_ia_credenciales']);
            const guardadas = g.sc_r2_credenciales || {};
            const cfg = (typeof window !== 'undefined' && window.SC_CONFIG) || {};

            const secretoGuardado = !!guardadas.R2_SECRET_ACCESS_KEY;
            const idGuardado = !!guardadas.R2_ACCESS_KEY_ID;
            const secretoEnCodigo = !!cfg.R2_SECRET_ACCESS_KEY;

            if (secretoGuardado && idGuardado) {
                anotar('clavesR2', 'Clave de R2', 'ok',
                    'Las dos vienen del almacén de la extensión, no del código.');
            } else if (secretoGuardado) {
                // Al rotar el token de Cloudflare cambian LOS DOS. Guardar sólo
                // el secreto deja la mitad vieja en el código y la firma falla.
                anotar('clavesR2', 'Clave de R2', 'aviso',
                    'Está el secreto pero falta el Access Key ID: se sigue usando el del código.',
                    'Al rotar el token cambian los dos. Cargá también el Access Key ID en Ajustes.');
            } else if (secretoEnCodigo) {
                anotar('clavesR2', 'Clave de R2', 'problema',
                    'Se está usando la clave que está escrita en shared_config.js.',
                    'Esa clave está en el historial de git: cualquiera con el repositorio la tiene. ' +
                    'Rotala en Cloudflare (R2 → Manage R2 API Tokens) y cargá la nueva en Ajustes.');
            } else {
                anotar('clavesR2', 'Clave de R2', 'aviso', 'No hay ninguna.',
                    'Cargala en Ajustes: clic derecho en el ícono de la extensión → Opciones.');
            }

            const ia = !!(g.sc_ia_credenciales && g.sc_ia_credenciales.apiKey);
            anotar('claveIa', 'Clave de IA', ia ? 'ok' : 'aviso',
                ia ? 'Guardada. El 🤖 del panel de proveedores puede trabajar.'
                   : 'No hay. El 🤖 no va a poder sugerir categorías.',
                ia ? '' : 'Es opcional: sin ella la cascada llega hasta el catastro y ahí para.');
        } catch (e) { /* nada */ }

        // ── El catastro ─────────────────────────────────────────────────
        try {
            const hay = typeof Catastro !== 'undefined' && await Catastro.cargar();
            anotar('catastro', 'Catastro del SRI', hay ? 'ok' : 'aviso',
                hay ? `${Catastro.cuantos().toLocaleString('es-EC')} RUC listos para consultar.`
                    : 'No está cargado.',
                hay ? '' : 'Se genera con tools/construir_catastro.py a partir del ZIP del SRI.');
        } catch (e) { /* nada */ }

        // ── Los proveedores ─────────────────────────────────────────────
        try {
            const p = typeof Proveedores !== 'undefined' ? await Proveedores.resumen() : null;
            if (p) {
                const faltan = p.total - p.clasificados;
                anotar('proveedores', 'Base de proveedores', faltan ? 'aviso' : 'ok',
                    `${p.total} proveedor(es) · ${faltan} sin clasificar` +
                    (p.sinCredito ? ` · ${p.sinCredito} sin derecho a crédito` : ''),
                    faltan ? 'Abrí 🏷️ y pulsá 🗂️ Catastro: completa la actividad de casi todos de una. ' +
                             'Marcar «sin derecho» mueve esa compra al 502; sin marcar no se mueve nada.'
                           : '');
            }
        } catch (e) { /* nada */ }

        // ── Notas de venta ──────────────────────────────────────────────
        try {
            if (typeof NotasDeVenta !== 'undefined') {
                const on = await NotasDeVenta.estaEncendido();
                anotar('notas', 'Notas de venta', 'ok',
                    on ? 'Encendido: el lote va a preguntar el 508 y el 117.'
                       : 'Apagado: no se toca el 508 ni el 117.',
                    on ? 'Si no vas a estar mirando la pantalla, apagalo: cada cliente espera el temporizador.' : '');
            }
        } catch (e) { /* nada */ }

        // ── La subida, que es el objetivo §0 ────────────────────────────
        // ── La llave de la web ──────────────────────────────────────────
        // Se prueba contra la red porque una llave puede estar puesta y no
        // servir: el 06-sep-2026 la anon estaba revocada del lado de Supabase
        // —no vencida— y TODA la corrida perdió las métricas. Nadie se enteró
        // hasta leer el log, catorce contribuyentes después.
        if (incluirSubida) {
            if (!SC_SUPABASE_URL || !SC_SUPABASE_ANON_KEY) {
                anotar('web', 'Panel web', 'problema',
                    'No hay llave de Supabase configurada.',
                    'Pegá la llave anon en Ajustes de la extensión.');
            } else {
                try {
                    const rw = await fetch(`${SC_SUPABASE_URL}/rest/v1/clients?select=id&limit=1`, {
                        headers: {
                            apikey: SC_SUPABASE_ANON_KEY,
                            Authorization: `Bearer ${await scBearer(SC_SUPABASE_ANON_KEY)}`
                        }
                    });
                    const origen = typeof SC_SUPABASE_ORIGEN === 'string' ? SC_SUPABASE_ORIGEN : 'del código';
                    if (rw.ok) {
                        anotar('web', 'Panel web', 'ok',
                            `La llave anon (${origen}) funciona: las declaraciones van a llegar al panel.`);
                    } else if (rw.status === 401 || rw.status === 403) {
                        // Se prueba también la del CÓDIGO. Un diagnóstico que
                        // dice «la llave no sirve» y para ahí obliga a adivinar
                        // cuál de las dos: la guardada en Ajustes pisa a la del
                        // código, así que una guardada mala tapa una buena.
                        //
                        // Pasó el 07-sep-2026: la del código estaba sana y la
                        // de Ajustes daba 401. La corrida entera perdió las
                        // métricas y la solución era borrar la de Ajustes.
                        let laDelCodigo = null;
                        const kCodigo = (typeof window !== 'undefined' && window.SC_CONFIG &&
                                         window.SC_CONFIG.SUPABASE_ANON_KEY) || '';
                        if (origen === 'de Ajustes' && kCodigo && kCodigo !== SC_SUPABASE_ANON_KEY) {
                            try {
                                const rc = await fetch(`${SC_SUPABASE_URL}/rest/v1/clients?select=id&limit=1`, {
                                    headers: { apikey: kCodigo, Authorization: `Bearer ${kCodigo}` }
                                });
                                laDelCodigo = rc.ok;
                            } catch (e) { laDelCodigo = null; }
                        }

                        anotar('web', 'Panel web', 'problema',
                            `Supabase rechaza la llave anon (${origen}): HTTP ${rw.status}.` +
                            (laDelCodigo === true ? ' La del CÓDIGO, en cambio, funciona.' : '') +
                            (laDelCodigo === false ? ' La del código tampoco funciona.' : ''),
                            laDelCodigo === true
                                ? 'Abrí Ajustes y apretá «Borrar»: la llave guardada pisa a la del ' +
                                  'código, que está sana. Con eso alcanza; no hace falta buscar otra.'
                                : 'Copiá la llave nueva del panel de Supabase (Project Settings → API) y ' +
                                  'pegala en Ajustes. Sin esto el bot declara, guarda el comprobante, y ' +
                                  'el panel web no se entera de nada.');
                    } else {
                        anotar('web', 'Panel web', 'aviso',
                            `Supabase contestó HTTP ${rw.status}.`,
                            'Puede ser pasajero. Si sigue, mirá el panel de Supabase.');
                    }
                } catch (e) {
                    anotar('web', 'Panel web', 'aviso',
                        `No se pudo llegar a Supabase: ${e.message}`,
                        'Suele ser la red o un proxy. La declaración igual se hace; lo que se ' +
                        'pierde son las métricas del panel.');
                }
            }
        }

        if (incluirSubida) {
            try {
                const cfg = (typeof window !== 'undefined' && window.SC_CONFIG) || {};
                const d = await chrome.runtime.sendMessage({ tipo: 'SC_DIAGNOSTICO_SUBIDA', config: cfg });
                if (!d) {
                    anotar('subida', 'Subida de comprobantes', 'problema',
                        'El service worker no contestó.',
                        'Recargá la extensión en chrome://extensions.');
                } else if (d.ok) {
                    anotar('subida', 'Subida de comprobantes', 'ok', `Funciona por «${d.via}».`);
                } else {
                    const porQue = (d.intentos || [])
                        .map((i) => `${i.via}: ${i.error || i.omitido || ('HTTP ' + i.estado)}`)
                        .join(' · ');
                    // Sin esto, el bot declara y tira el comprobante — que es
                    // justo lo contrario del objetivo del proyecto.
                    anotar('subida', 'Subida de comprobantes', 'problema',
                        porQue || 'Ningún camino funcionó.',
                        'Sin esto el bot declara y el comprobante no queda guardado en ningún lado.');
                }
            } catch (e) {
                anotar('subida', 'Subida de comprobantes', 'problema', e.message,
                    'Recargá la extensión en chrome://extensions.');
            }
        }

        return r;
    },

    /** Un resumen de una línea, para el rótulo del botón. */
    resumir(filas) {
        const problemas = filas.filter((f) => f.estado === 'problema').length;
        const avisos = filas.filter((f) => f.estado === 'aviso').length;
        if (problemas) return { estado: 'problema', texto: `${problemas} problema(s)` };
        if (avisos) return { estado: 'aviso', texto: `${avisos} aviso(s)` };
        return { estado: 'ok', texto: 'todo en orden' };
    }
};

// ═══════════════════════════════════════════════════════════════════════════
// NOTAS DE VENTA — casilleros 508 y 117
// ═══════════════════════════════════════════════════════════════════════════
// Son comprobantes FÍSICOS: nunca aparecen en «comprobantes electrónicos
// recibidos» y el bot no tiene de dónde sacarlos. El dato lo tiene el contador
// y nadie más.
//
//   508 · Adquisiciones a contribuyentes RISE (hasta dic-2021) /
//         NEGOCIOS POPULARES (desde ene-2022) — el importe
//   117 · Total de notas de venta recibidas — la cantidad
//
// **Si no hay dato, no se escribe nada.** Un cero inventado ahí es una
// declaración mal hecha, igual que una estimación presentada como dato.
//
// Y el lote NUNCA se queda esperando: la pregunta tiene temporizador. Vale la
// misma lección del `confirm()` que bloqueaba la automatización — un lote de
// 27 clientes no puede frenarse porque nadie está mirando la pantalla.
const NotasDeVenta = {
    _KEY: 'sc_notas_venta',
    SEGUNDOS_POR_DEFECTO: 40,
    // Tres períodos seguidos en cero y se deja de preguntar por ese cliente.
    // Con 500 contribuyentes, preguntar por los que nunca usan notas de venta
    // es lo que haría inservible al interruptor.
    CEROS_PARA_DEJAR_DE_PREGUNTAR: 3,

    // ENCENDIDO por defecto desde el 06-sep-2026, a pedido del usuario.
    //
    // Nació apagado por miedo a trabar un lote de 27, pero ese miedo ya está
    // resuelto por otras dos piezas: la pregunta se resuelve sola por
    // temporizador —un silencio vale `null`, que no escribe nada— y tres
    // períodos en cero apagan la pregunta para ese contribuyente. Apagado, el
    // 508 y el 117 no se declaraban nunca y nadie se enteraba.
    ARRANCA_ENCENDIDO: true,

    async _estado() {
        const porOmision = () => ({
            encendido: this.ARRANCA_ENCENDIDO,
            segundos: this.SEGUNDOS_POR_DEFECTO,
            porCliente: {}
        });
        try {
            return (await SafeStorage.get([this._KEY]))[this._KEY] || porOmision();
        } catch (e) {
            return porOmision();
        }
    },

    async _guardar(e) {
        try { await SafeStorage.set({ [this._KEY]: e }); return true; } catch (err) { return false; }
    },

    async estaEncendido() { return !!(await this._estado()).encendido; },

    async alternar() {
        const e = await this._estado();
        e.encendido = !e.encendido;
        await this._guardar(e);
        log.debug(`📒 [NOTAS DE VENTA] Interruptor ${e.encendido ? 'ENCENDIDO' : 'apagado'}.`);
        return e.encendido;
    },

    /**
     * ¿Hay que preguntarle a este cliente?
     *
     * No, si el interruptor está apagado o si este contribuyente ya demostró
     * que no usa notas de venta.
     */
    async debePreguntar(ruc) {
        const e = await this._estado();
        if (!e.encendido) return false;
        const c = e.porCliente[String(ruc || '')];
        return !(c && c.noUsa);
    },

    /** Lo que se cargó para este cliente y período, o null. */
    async saber(ruc, periodo) {
        const e = await this._estado();
        const c = e.porCliente[String(ruc || '')];
        return (c && c.periodos && c.periodos[periodo]) || null;
    },

    /**
     * Guarda lo que dijo el contador para un período.
     *
     * Dos ceros seguidos no dicen nada; tres sí: este contribuyente no usa
     * notas de venta y no hace falta seguir preguntándole.
     *
     * @param {string} ruc
     * @param {string} periodo 'YYYY-MM'
     * @param {{monto: number, cantidad: number}} datos
     */
    async guardar(ruc, periodo, datos) {
        const r = String(ruc || '');
        if (!r || !periodo) return false;

        const e = await this._estado();
        const c = e.porCliente[r] || { noUsa: false, ceros: 0, periodos: {} };

        const monto = Number(datos && datos.monto) || 0;
        const cantidad = Math.round(Number(datos && datos.cantidad) || 0);
        // Las notas de crédito de esas notas de venta, para el 518. Se guardan
        // porque sin ellas el neto no se puede recalcular al recargar.
        const nc = Number(datos && datos.nc) || 0;
        c.periodos[periodo] = { monto, cantidad, nc, cuando: Date.now() };

        if (monto === 0 && cantidad === 0) {
            c.ceros = (c.ceros || 0) + 1;
            if (c.ceros >= this.CEROS_PARA_DEJAR_DE_PREGUNTAR) {
                c.noUsa = true;
                log.debug(`📒 [NOTAS DE VENTA] ${r}: ${c.ceros} períodos en cero. Dejo de preguntarle.`);
            }
        } else {
            c.ceros = 0;
            c.noUsa = false;
        }

        e.porCliente[r] = c;
        return this._guardar(e);
    },

    /** Vuelve a preguntarle a un cliente que se había marcado como que no usa. */
    async volverAPreguntar(ruc) {
        const e = await this._estado();
        const c = e.porCliente[String(ruc || '')];
        if (!c) return false;
        c.noUsa = false;
        c.ceros = 0;
        return this._guardar(e);
    },

    /**
     * Le pregunta al contador, con temporizador.
     *
     * Devuelve lo que haya cargado, o **null si nadie contestó**. Un null acá
     * significa «no sé», no «cero»: quien lo reciba no escribe nada.
     *
     * La pregunta se dibuja en el HUD, no con un `confirm()`: un diálogo del
     * navegador congela la página y el lote entero se queda ahí.
     *
     * @param {string} ruc
     * @param {string} nombre
     * @param {string} periodo
     * @returns {Promise<{monto, cantidad}|null>}
     */
    async preguntar(ruc, nombre, periodo) {
        const e = await this._estado();
        const segundos = Math.max(10, Number(e.segundos) || this.SEGUNDOS_POR_DEFECTO);

        if (typeof SriLoopHUD === 'undefined' || !SriLoopHUD.preguntarNotasDeVenta) {
            log.warn('📒 [NOTAS DE VENTA] No hay dónde preguntar: sigo sin tocar el 508 ni el 117.');
            return null;
        }

        const r = await SriLoopHUD.preguntarNotasDeVenta({ ruc, nombre, periodo, segundos });
        if (!r) {
            log.debug(`📒 [NOTAS DE VENTA] Nadie contestó en ${segundos}s. ` +
                        'El 508 y el 117 quedan sin tocar, que es lo correcto: no se inventa un cero.');
            return null;
        }
        await this.guardar(ruc, periodo, r);
        return r;
    }
};

// ═══════════════════════════════════════════════════════════════════════════
// EL CATASTRO DEL SRI
// ═══════════════════════════════════════════════════════════════════════════
// El padrón público, reducido a lo único que hace falta para SUGERIR a qué se
// dedica un proveedor: RUC, código CIIU, estado y si es agente de retención.
//
// Se trae bajo demanda, igual que jsPDF: son 6 MB y no tienen por qué estar en
// cada página del SRI. Y no se arma un Map de 283.000 entradas — el archivo
// viene ordenado y de ancho fijo, así que se busca por bisección sobre el
// texto. Una consulta son ~18 comparaciones.
//
// **Acá no se decide nada.** Lo que sale entra a la base de proveedores con
// origen 'catastro', y por la regla de la §7 una sugerencia jamás pisa una
// decisión del contador.
const Catastro = {
    _ANCHO: 23,          // 13 RUC + 7 CIIU + 1 estado + 1 agente + salto
    _texto: null,
    _ciiu: null,
    _cargando: null,

    ESTADOS: { A: 'ACTIVO', S: 'SUSPENDIDO', P: 'PASIVO' },

    /** Trae los dos archivos una sola vez. Devuelve false si no están. */
    async cargar() {
        if (this._texto) return true;
        if (this._cargando) return this._cargando;

        this._cargando = (async () => {
            try {
                const url = (p) => chrome.runtime.getURL(p);
                const [t, c] = await Promise.all([
                    fetch(url('vendor/catastro_eloro.txt')).then((r) => r.ok ? r.text() : null),
                    fetch(url('vendor/ciiu.json')).then((r) => r.ok ? r.json() : null)
                ]);
                if (!t) {
                    log.warn('🗂️ [CATASTRO] No está vendor/catastro_eloro.txt. ' +
                                 'Se genera con el script del proyecto a partir del ZIP del SRI.');
                    return false;
                }
                this._texto = t;
                this._ciiu = c || {};
                const n = Math.floor(this._texto.length / this._ANCHO);
                log.debug(`🗂️ [CATASTRO] ${n.toLocaleString('es-EC')} RUC cargados.`);
                return true;
            } catch (e) {
                log.warn('🗂️ [CATASTRO] No se pudo cargar:', e.message);
                return false;
            } finally {
                this._cargando = null;
            }
        })();
        return this._cargando;
    },

    /**
     * Busca un RUC por bisección sobre el texto de ancho fijo.
     *
     * @param {string} ruc
     * @returns {{ruc, ciiu, actividad, estado, activo, agenteRetencion}|null}
     */
    buscar(ruc) {
        const limpio = String(ruc || '').replace(/\D/g, '');
        if (limpio.length !== 13 || !this._texto) return null;

        const A = this._ANCHO;
        let lo = 0, hi = Math.floor(this._texto.length / A) - 1;
        while (lo <= hi) {
            const medio = (lo + hi) >> 1;
            const p = medio * A;
            const clave = this._texto.substr(p, 13);
            if (clave === limpio) {
                const ciiu = this._texto.substr(p + 13, 7).trim();
                const est = this._texto.charAt(p + 20);
                return {
                    ruc: limpio,
                    ciiu,
                    actividad: (this._ciiu && this._ciiu[ciiu]) || '',
                    estado: this.ESTADOS[est] || 'DESCONOCIDO',
                    activo: est === 'A',
                    agenteRetencion: this._texto.charAt(p + 21) === 'S'
                };
            }
            if (clave < limpio) lo = medio + 1; else hi = medio - 1;
        }
        return null;
    },

    /** Cuántos RUC tiene cargados. 0 si no se cargó. */
    cuantos() {
        return this._texto ? Math.floor(this._texto.length / this._ANCHO) : 0;
    }
};

// ═══════════════════════════════════════════════════════════════════════════
// LA BASE DE PROVEEDORES
// ═══════════════════════════════════════════════════════════════════════════
// El bot mete todas las compras en un solo bloque, pero la declaración separa
// lo deducible de lo no deducible según la ACTIVIDAD del proveedor. Lo que
// falta no es lógica: es saber a qué se dedica cada RUC.
//
// Se aprende una vez y sirve para siempre. Un proveedor clasificado sirve para
// todos los clientes que le compren, y en un estudio los proveedores se repiten
// muchísimo: la base se llena sola en los primeros meses.
//
// La misma pregunta la hacen tres extensiones —IVA, anexo de gastos personales
// y devolución de tercera edad— y hoy cada una la resuelve por su cuenta.
//
// **Acá NO se decide nada.** Esto guarda lo que se aprende; qué compra es
// deducible es criterio contable y lo pone el contador.
const Proveedores = {
    _KEY: 'sc_proveedores',
    // Guardar los 500 clientes de un proveedor no sirve para nada y ocupa.
    // Con saber que le compran muchos alcanza.
    _TOPE_CLIENTES: 40,

    async _todos() {
        try { return (await SafeStorage.get([this._KEY]))[this._KEY] || {}; }
        catch (e) { return {}; }
    },

    /**
     * Anota que este RUC emitió un comprobante. No clasifica: solo recuerda.
     *
     * @param {string} ruc RUC del emisor (13 dígitos).
     * @param {string} nombre Razón social, tal como la da el portal.
     * @param {string} clienteRuc A quién le facturó.
     */
    async registrar(ruc, nombre, clienteRuc) {
        const limpio = String(ruc || '').replace(/\D/g, '');
        if (limpio.length !== 13) return false;

        const base = await this._todos();
        const previo = base[limpio] || {
            nombre: '', actividad: null, deducible: null, origen: null,
            vistoEn: [], veces: 0, primero: Date.now()
        };

        // El nombre puede llegar vacío desde la tabla y completo desde el TXT:
        // se queda el más informativo, nunca se pisa uno bueno con uno vacío.
        const nom = String(nombre || '').trim();
        if (nom.length > (previo.nombre || '').length) previo.nombre = nom.slice(0, 120);

        previo.veces = (previo.veces || 0) + 1;
        previo.ultimo = Date.now();

        const cli = String(clienteRuc || '').replace(/\D/g, '');
        if (cli.length === 13 && !previo.vistoEn.includes(cli) &&
            previo.vistoEn.length < this._TOPE_CLIENTES) {
            previo.vistoEn.push(cli);
        }

        base[limpio] = previo;
        try { await SafeStorage.set({ [this._KEY]: base }); } catch (e) { return false; }
        return true;
    },

    /**
     * Registra varios de una. Una sola escritura, no una por comprobante.
     *
     * @param {Array<{rucEmisor?: string, ruc?: string, razonSocial?: string,
     *                rucRazon?: string, nombre?: string}>} lista
     * @param {string} clienteRuc
     * @returns {Promise<number>} cuántos RUC distintos quedaron anotados.
     */
    async registrarLote(lista, clienteRuc, periodo = '') {
        if (!Array.isArray(lista) || !lista.length) return 0;

        const base = await this._todos();
        const cli = String(clienteRuc || '').replace(/\D/g, '');
        const nuevos = new Set();
        const periodoBase = periodo || await periodoDeTrabajo();

        // Una extracción es una FOTO completa del período, no un goteo de
        // facturas. Por eso cada lote REEMPLAZA lo que había para ese
        // (proveedor, cliente, período, tipo) en vez de sumársele: correr la
        // extracción dos veces —tabla primero, TXT después— duplicaba montos
        // y «comprobantes», y el perfil mostraba el doble de lo real.
        const lotes = new Map();

        lista.forEach((f) => {
            // La tabla del portal da "RUC Razón social" pegados; el TXT los da
            // separados. Se acepta cualquiera de las dos formas.
            let ruc = String(f.rucEmisor || f.ruc || '').replace(/\D/g, '');
            let nombre = String(f.razonSocial || f.nombre || '').trim();
            if (ruc.length !== 13 && f.rucRazon) {
                const m = String(f.rucRazon).match(/\b(\d{13})\b/);
                if (m) {
                    ruc = m[1];
                    if (!nombre) nombre = String(f.rucRazon).replace(m[1], '').trim();
                }
            }
            if (ruc.length !== 13) return;

            const esNC = f.esNotaCredito === true ||
                /nota\s*de\s*cr[eé]dito/i.test(String(f.tipo || f.tipoComprobante || ''));
            const tipo = esNC ? 'notasCredito' : 'facturas';
            const clave = `${ruc}|${tipo}`;
            const lote = lotes.get(clave) || { ruc, tipo, filas: [], nombre: '' };
            lote.filas.push(f);
            const limpio = String(nombre || '').replace(/^[\s\-·|]+/, '').trim();
            if (limpio.length > lote.nombre.length) lote.nombre = limpio.slice(0, 120);
            lotes.set(clave, lote);
        });

        lotes.forEach((lote) => {
            const { ruc } = lote;
            const previo = base[ruc] || {
                nombre: '', actividad: null, deducible: null, origen: null,
                vistoEn: [], veces: 0, primero: Date.now(),
                // A qué tarifa factura este proveedor, contado de lo que se ve.
                // No es un dato que haya que preguntar: está en cada factura.
                tarifas: {}
            };
            if (!base[ruc]) nuevos.add(ruc);

            if (lote.nombre.length > (previo.nombre || '').length) {
                previo.nombre = lote.nombre;
            }

            // ── Agregado por cliente y período ───────────────────────────
            // `vistoEn` sólo decía «alguna vez le facturó». Esto dice CUÁNTO,
            // CUÁNDO y A QUÉ TARIFA, que es lo que convierte la lista de
            // proveedores en un perfil del cliente.
            const foto = this._fotoDeLote(lote.filas, periodoBase);

            let deltaVeces = foto.veces;
            let deltaTarifas = foto.tarifas;

            if (cli.length === 13) {
                previo.clientes = previo.clientes || {};
                const c = previo.clientes[cli] || { periodos: {}, primero: Date.now() };
                const antesVeces = c.veces || 0;
                const antesTarifas = { ...(c.tarifas || {}) };

                const per = (foto.periodo || '') || '';
                c.periodos = c.periodos || {};
                c.periodos[per] = c.periodos[per] || {};
                // Reemplaza SÓLO ese tipo dentro de ese período: las notas de
                // crédito y las facturas se extraen en pasadas distintas y no
                // pueden pisarse entre sí.
                c.periodos[per][lote.tipo] = {
                    veces: foto.veces,
                    base: foto.base,
                    iva: foto.iva,
                    total: foto.total,
                    tarifas: foto.tarifas,
                    actualizado: Date.now()
                };
                if (lote.nombre && lote.nombre.length > String(c.nombre || '').length) {
                    c.nombre = lote.nombre;
                }
                this._recalcularCliente(c);
                c.ultimo = Date.now();
                previo.clientes[cli] = c;
                this._podarClientes(previo.clientes);

                // El global avanza sólo por la DIFERENCIA de este cliente:
                // re-extraer el mismo período ya no infla los contadores.
                deltaVeces = (c.veces || 0) - antesVeces;
                deltaTarifas = {};
                Object.keys(c.tarifas || {}).forEach((k) => {
                    const d = (c.tarifas[k] || 0) - (antesTarifas[k] || 0);
                    if (d) deltaTarifas[k] = d;
                });

                if (!previo.vistoEn.includes(cli) &&
                    previo.vistoEn.length < this._TOPE_CLIENTES) {
                    previo.vistoEn.push(cli);
                }
            }

            previo.veces = Math.max(0, (previo.veces || 0) + deltaVeces);
            previo.ultimo = Date.now();
            // La tarifa global se sigue contando como siempre: es la que usa
            // `porQueDecidir()` para avisar del 5%.
            Object.keys(deltaTarifas).forEach((k) => {
                previo.tarifas = previo.tarifas || {};
                previo.tarifas[k] = Math.max(0, (previo.tarifas[k] || 0) + deltaTarifas[k]);
            });

            base[ruc] = previo;
        });

        try { await SafeStorage.set({ [this._KEY]: base }); } catch (e) { return 0; }
        if (nuevos.size) log.debug(`🏷️ [PROVEEDORES] ${nuevos.size} proveedor(es) nuevo(s) anotado(s).`);
        return nuevos.size;
    },

    /**
     * Convierte las filas de UN lote en los totales que se guardan.
     *
     * No toca el almacén: es la misma cuenta para el agregado global y para el
     * de cada cliente, y tenerla en un solo lugar evita que los dos números
     * discrepen.
     *
     * @param {Array<object>} filas
     * @param {string} periodoBase `YYYY-MM` de la consulta, por si la fila no trae fecha.
     */
    _fotoDeLote(filas, periodoBase = '') {
        const foto = {
            periodo: '', veces: 0, base: 0, iva: 0, total: 0, tarifas: {}
        };
        const fechas = new Set();

        (filas || []).forEach((f) => {
            const base = Number(f.valorSinImpuestos !== undefined ? f.valorSinImpuestos
                        : (f.sinImpuestos !== undefined ? f.sinImpuestos : f.base)) || 0;
            const iva = Number(f.iva) || 0;
            const total = Number(f.importeTotal !== undefined ? f.importeTotal
                          : (f.total !== undefined ? f.total : base + iva)) || 0;

            foto.veces += 1;
            foto.base += base;
            foto.iva += iva;
            foto.total += total;

            const p = periodoDeFechaEmision(f.fechaEmision || f.fecha || '');
            if (p) fechas.add(p);

            // La tarifa se deduce del cociente IVA/base, igual que en el
            // llenado. Se cuenta, no se promedia: un proveedor puede facturar
            // al 15% y al 5% —materiales y obra— y las dos cosas son ciertas.
            if (typeof clasificarTarifaIva === 'function' && typeof base === 'number') {
                let t;
                try { t = clasificarTarifaIva(base, iva).tarifa; }
                catch (e) { t = undefined; }
                const nomFila = String(f.razonSocial || f.nombre || f.rucRazon || '');
                const esMinorista = /farma|farmacia|medicity|economica|supermaxi|favorita|tia\b|coral\b|megamaxi|supermercado|comisariato|botica|minimarket|tienda/i.test(nomFila);
                if (t === 5 && (base < 5 || esMinorista)) t = null; // No registrar como 5%
                const clave = (t === null || t === undefined) ? '?' : String(t);
                foto.tarifas[clave] = (foto.tarifas[clave] || 0) + 1;
            }
        });

        const red = (n) => (typeof redondear === 'function' ? redondear(n) : Math.round(n * 100) / 100);
        foto.base = red(foto.base);
        foto.iva = red(foto.iva);
        foto.total = red(foto.total);
        // Un período mezclado (la consulta abarca dos meses) se guarda en el
        // mes más frecuente. Nunca se parte una factura en dos.
        if (fechas.size === 1) {
            foto.periodo = [...fechas][0];
        } else if (fechas.size > 1) {
            const cuenta = {};
            (filas || []).forEach((f) => {
                const p = periodoDeFechaEmision(f.fechaEmision || f.fecha || '');
                if (p) cuenta[p] = (cuenta[p] || 0) + 1;
            });
            foto.periodo = Object.keys(cuenta).sort((a, b) => cuenta[b] - cuenta[a])[0] || periodoBase;
        } else {
            foto.periodo = periodoBase || '';
        }
        return foto;
    },

    /** Recalcula los totales de un cliente a partir de sus fotos por período. */
    _recalcularCliente(c) {
        const red = (n) => (typeof redondear === 'function' ? redondear(n) : Math.round(n * 100) / 100);
        let veces = 0;
        let baseFac = 0, baseNc = 0, ivaFac = 0, ivaNc = 0, totalFac = 0, totalNc = 0;
        const tarifas = {};
        Object.keys(c.periodos || {}).forEach((per) => {
            ['facturas', 'notasCredito'].forEach((k) => {
                const s = c.periodos[per] && c.periodos[per][k];
                if (!s) return;
                veces += s.veces || 0;
                if (k === 'facturas') {
                    baseFac += s.base || 0;
                    ivaFac += s.iva || 0;
                    totalFac += s.total || 0;
                } else {
                    baseNc += s.base || 0;
                    ivaNc += s.iva || 0;
                    totalNc += s.total || 0;
                }
                Object.keys(s.tarifas || {}).forEach((t) => {
                    tarifas[t] = (tarifas[t] || 0) + s.tarifas[t];
                });
            });
        });
        c.veces = veces;
        // La base que cuenta es la NETA: una nota de crédito devuelve plata y
        // no puede seguir sumando como si fuera una compra.
        c.base = red(baseFac - baseNc);
        c.iva = red(ivaFac - ivaNc);
        c.total = red(totalFac - totalNc);
        c.baseBruto = red(baseFac);
        c.notasCreditoBase = red(baseNc);
        c.tarifas = tarifas;
        if (!c.primero) c.primero = Date.now();
    },

    /** Mantiene el tope de clientes por proveedor, botando el más viejo. */
    _podarClientes(clientes) {
        const claves = Object.keys(clientes || {});
        if (claves.length <= this._TOPE_CLIENTES) return;
        claves.sort((a, b) => (clientes[a].ultimo || 0) - (clientes[b].ultimo || 0));
        while (claves.length > this._TOPE_CLIENTES) {
            delete clientes[claves.shift()];
        }
    },

    /**
     * Junta los TRES datos que deciden si una compra da crédito tributario.
     *
     * **No decide.** Junta. El crédito tributario no es una propiedad del
     * proveedor: sale de la tarifa, de a qué se dedica el proveedor y de a qué
     * se dedica el cliente —porque una compra da crédito cuando alimenta una
     * actividad que a su vez está gravada—. Con `deducible` colgando sólo del
     * RUC del proveedor, la misma factura daba la misma respuesta para un
     * constructor y para una peluquería, y eso es falso.
     *
     * Lo dijo el usuario el 06-sep-2026 y por eso existe esto.
     *
     * @param {string} rucProveedor Quien emitió la factura.
     * @param {string} rucCliente El contribuyente que la recibió.
     * @returns {Promise<object>} Los tres datos, la decisión si alguien la tomó
     *   (o `null`), y los avisos que valga la pena mirar.
     */
    async porQueDecidir(rucProveedor, rucCliente) {
        const rp = String(rucProveedor || '').replace(/\D/g, '');
        const rc = String(rucCliente || '').replace(/\D/g, '');
        const p = (await this._todos())[rp] || null;

        // El catastro está en disco: preguntarle no cuesta una petición.
        let cat = null, catCliente = null;
        if (typeof Catastro !== 'undefined') {
            try {
                if (await Catastro.cargar()) {
                    cat = Catastro.buscar(rp);
                    catCliente = Catastro.buscar(rc);
                }
            } catch (e) { /* sin catastro se sigue, con menos datos */ }
        }

        const tarifas = (p && p.tarifas) || {};
        const avisos = [];

        // El 5%: el usuario avisó que esa tarifa es del sector construcción.
        // Queda anotado como lo que es —lo que dijo él, no una lectura de la
        // ley— y sirve para que salte a la vista, no para decidir por nadie.
        if (tarifas['5']) {
            avisos.push(
                `Facturó al 5% en ${tarifas['5']} comprobante(s). Según el usuario esa tarifa ` +
                'es del sector construcción: confirmá que la actividad del proveedor y la del ' +
                'cliente la justifiquen antes de darle crédito tributario.');
        }
        if (tarifas['?']) {
            avisos.push(`${tarifas['?']} comprobante(s) suyos quedaron sin tarifa reconocible.`);
        }
        if (cat && !cat.activo) {
            avisos.push(`El catastro lo da como ${cat.estado} y sigue emitiendo.`);
        }
        if (!catCliente) {
            avisos.push('No se sabe a qué se dedica el CLIENTE: sin eso no se puede juzgar ' +
                        'si la compra es compatible con su actividad.');
        }

        // La decisión se resuelve para ESTE cliente: si el contador lo marcó
        // para él, eso manda; si no, rige el criterio general del proveedor.
        const decision = this._resolver(p, rc);

        return {
            proveedor: {
                ruc: rp,
                nombre: (p && p.nombre) || '',
                actividad: (p && p.actividad) || (cat && cat.actividad) || null,
                ciiu: (cat && cat.ciiu) || null,
                estado: (cat && cat.estado) || null
            },
            cliente: {
                ruc: rc,
                actividad: (catCliente && catCliente.actividad) || null,
                ciiu: (catCliente && catCliente.ciiu) || null
            },
            tarifas,
            // `null` es «nadie lo decidió», y no se convierte en un sí ni en un
            // no. Es la misma regla de todo el proyecto.
            credito: decision.deducible,
            origen: decision.origen,
            ambito: decision.ambito,
            avisos
        };
    },

    /**
     * Sugerencias para clasificar, armadas con lo que ya se sabe.
     *
     * **Son sugerencias, no decisiones.** No escriben nada ni mueven plata al
     * 502: sólo ponen delante del contador la pista que él tendría que buscar
     * a mano. La regla de siempre —lo que decide una persona no lo pisa una
     * máquina— sigue intacta.
     *
     * Se miran cuatro cosas, de la más barata a la más cara:
     *
     *   1. el nombre del proveedor (ferretería, farmacia, CNEL, banco…),
     *   2. su tarifa (0% servicios básicos, 5% construcción),
     *   3. cuántos meses le facturó (de 3 en adelante huele a gasto fijo),
     *   4. si su rubro es compatible con la actividad del cliente.
     *
     * @param {object} p Registro del proveedor.
     * @param {string} clienteRuc
     * @param {string} [actividadCliente] Para comparar rubros.
     * @returns {string[]} Sugerencias cortas, la más útil primero.
     */
    sugerencias(p, clienteRuc, actividadCliente = '') {
        if (!p) return [];
        const rc = String(clienteRuc || '').replace(/\D/g, '');
        const c = (p.clientes || {})[rc] || null;
        const nom = String(p.nombre || '').toUpperCase();
        const tarifas = (c && c.tarifas) || p.tarifas || {};
        const meses = c && c.periodos ? Object.keys(c.periodos).length : 0;
        const cliente = String(actividadCliente || '').toUpperCase();
        const out = [];

        const rubros = [
            [/FERRETER|CONSTRUC|CEMENT|HIERRO|ACERO|MATERIAL|BLOQUE|CERAMIC/, 'ferretería/construcción'],
            [/FARMA|BOTICA|MEDIC|CLINIC|LABORATOR|SALUD|ODONTO/, 'salud/farmacia'],
            [/SUPERMAXI|SUPERMERCADO|COMISARIATO|MINIMARKET|ALIMENT|PANADER|TIENDA/, 'alimentos/comercio'],
            [/ELECTRIC|CNEL|AGUA|EPMAP|TELECOM|CNT\b|CLARO|MOVISTAR|INTERNET|CELULAR/, 'servicios básicos'],
            [/BANCO|COOPERATIVA|FINANC|SEGURO|CREDITO|MUTUAL/, 'financiero/seguros'],
            [/COMBUSTIBLE|GASOLIN|PETRO|ESTACION|LUBRICANT/, 'combustible'],
            [/TRANSPORT|FLOTA|LOGISTIC|CARGA|FLETE/, 'transporte/logística'],
            [/RESTAURANT|HOTEL|HOSTAL|CAFETER|COMIDA|CATERING/, 'alimentos/hospedaje'],
            [/INMOBILIAR|ARQUITECT|URBANIZ|PROPIEDAD/, 'construcción/inmobiliaria'],
            [/SOFTWARE|TECNOLOG|SISTEMA|COMPUT|LICENCIA|HOSTING/, 'tecnología'],
            [/PUBLICIDAD|MARKETING|MEDIOS|RADIO|PRENSA|VALLAS/, 'publicidad'],
            [/CAPACIT|EDUCAT|COLEGIO|UNIVERS|INSTITUTO|ACADEMIA/, 'educación'],
            [/ASESOR|CONSULT|CONTAD|ABOGAD|PROFESIONAL|AUDITOR/, 'servicios profesionales'],
            [/ARREND|ALQUIL|RENTA|INQUILIN/, 'arriendo']
        ];

        const rubro = rubros.find(([re]) => re.test(nom));
        if (rubro) out.push(`El nombre sugiere ${rubro[1]}.`);

        if (tarifas['5']) {
            out.push(`Facturó al 5% (${tarifas['5']} comp.): tarifa de construcción. Verificá que el cliente sea del rubro.`);
        }
        if (tarifas['0'] || tarifas['?']) {
            out.push('Tiene comprobantes al 0% o sin tarifa reconocible: no generan crédito por sí solos.');
        }
        if (meses >= 3) {
            out.push(`Le facturó en ${meses} períodos: parece gasto fijo (arriendo, servicio, contrato).`);
        }
        const tieneNC = !!(c && c.notasCredito > 0) ||
            !!(c && c.periodos && Object.values(c.periodos).some(
                (x) => x && x.notasCredito && x.notasCredito.veces > 0));
        if (tieneNC) {
            out.push('Tiene notas de crédito: la base que cuenta es la neta, no la bruta.');
        }
        if (p.estadoSri && !/ACTIVO/i.test(String(p.estadoSri))) {
            out.push(`El catastro lo da como ${p.estadoSri}: una compra a un RUC no activo es objetable.`);
        }
        if (rubro && cliente) {
            const compatible = rubro[0].test(cliente) ||
                /COMERCIO|SERVICIO|CONSTRUC|TRANSPORT|ALIMENT|SALUD|EDUCAC|PROFESIONAL|INMOBILIAR/.test(cliente);
            if (!compatible) {
                out.push(`Su rubro (${rubro[1]}) no coincide con la actividad declarada del cliente: revisá si es gasto personal.`);
            }
        }
        return out;
    },

    /**
     * Los RUC a los que ya se les vio un comprobante al 5%.
     *
     * Sirve para no repartir a ojo una factura mezclada suya: si el emisor
     * factura al 5%, «$61 con IVA $1,83» puede ser $12,20 al 15% o $36,60 al
     * 5%, y las dos cuentas caben. Ver `calcularResumen()` en el 04.
     *
     * @returns {Promise<Set<string>>}
     */
    async losQueFacturanAl5() {
        const base = await this._todos();
        return new Set(Object.keys(base).filter((r) => {
            const p = base[r];
            if (!p || !p.tarifas || !p.tarifas['5']) return false;
            const nom = String(p.nombre || '');
            if (/farma|farmacia|medicity|economica|supermaxi|favorita|tia\b|coral\b|megamaxi|supermercado|comisariato|botica|minimarket|tienda/i.test(nom)) {
                return false;
            }
            return true;
        }));
    },

    /** Lo que se sabe de un RUC, o null si nunca se lo vio. */
    async saber(ruc) {
        const limpio = String(ruc || '').replace(/\D/g, '');
        const base = await this._todos();
        return base[limpio] ? { ruc: limpio, ...base[limpio] } : null;
    },

    /**
     * Clasifica un proveedor.
     *
     * **Una suposición nunca pisa lo que confirmó el contador.** El `origen` no
     * es decoración: es la misma regla de todo el proyecto —nunca presentar
     * como dato lo que es una suposición—. Sólo otra decisión del usuario puede
     * cambiar una decisión del usuario.
     *
     * @param {string} ruc
     * @param {{actividad?: string, deducible?: boolean, origen: string,
     *          clienteRuc?: string}} datos
     *        origen: 'usuario' | 'catastro' | 'sugerido' | 'ia'
     *        `clienteRuc`: si viene, la decisión vale para ESE contribuyente y
     *        no para el proveedor en general. Es lo que hace falta para el IVA:
     *        la ferretería de la esquina es crédito para un maestro constructor
     *        y gasto personal para una odontóloga. `deducible` a secas sigue
     *        siendo el criterio por defecto de todos los clientes.
     * @returns {Promise<boolean>} false si se rechazó por no pisar al usuario.
     */
    async clasificar(ruc, datos = {}) {
        const limpio = String(ruc || '').replace(/\D/g, '');
        if (limpio.length !== 13) return false;

        const base = await this._todos();
        const previo = base[limpio];
        if (!previo) {
            log.warn(`🏷️ [PROVEEDORES] ${limpio} no está en la base: primero hay que verlo en una factura.`);
            return false;
        }

        const origen = datos.origen || 'sugerido';
        const cli = String(datos.clienteRuc || '').replace(/\D/g, '');

        // ── Decisión POR CLIENTE ────────────────────────────────────────
        // El crédito tributario no es una propiedad del proveedor: depende de
        // si la compra alimenta la actividad gravada de quien la recibe. Por
        // eso la decisión se puede guardar por contribuyente, y esa manda
        // sobre la general. Una sugerencia no pisa a ninguna de las dos.
        if (cli.length === 13 && datos.deducible !== undefined) {
            previo.porCliente = previo.porCliente || {};
            const suyo = previo.porCliente[cli] || null;
            const yaDecidido = (suyo && suyo.origen === 'usuario') || previo.origen === 'usuario';
            if (origen !== 'usuario' && yaDecidido) {
                log.warn(`🏷️ [PROVEEDORES] ${limpio} ya lo clasificó el contador para ${cli}. ` +
                             `Una sugerencia (${origen}) no lo pisa.`);
                return false;
            }
            previo.porCliente[cli] = {
                deducible: !!datos.deducible,
                origen,
                cuando: Date.now()
            };
            if (datos.actividad !== undefined) previo.porCliente[cli].actividad = datos.actividad;
            base[limpio] = previo;
            try { await SafeStorage.set({ [this._KEY]: base }); } catch (e) { return false; }
            return true;
        }

        if (previo.origen === 'usuario' && origen !== 'usuario') {
            log.warn(`🏷️ [PROVEEDORES] ${limpio} ya lo clasificó el contador. ` +
                         `Una sugerencia (${origen}) no lo pisa.`);
            return false;
        }

        if (datos.actividad !== undefined) previo.actividad = datos.actividad;
        if (datos.deducible !== undefined) previo.deducible = datos.deducible;
        previo.origen = origen;
        previo.clasificado = Date.now();

        base[limpio] = previo;
        try { await SafeStorage.set({ [this._KEY]: base }); } catch (e) { return false; }
        return true;
    },

    /**
     * Resuelve la decisión que le corresponde a un RUC, sin tocar el almacén.
     *
     * Tres estados, y el del medio no es un «no»:
     *
     *   - `true`  → la compra da crédito tributario
     *   - `false` → se marcó sin derecho (el único caso que mueve plata al 502)
     *   - `null`  → nadie decidió. **No es «no da crédito».**
     *
     * El `ambito` dice de dónde salió: `cliente` si lo decidió el contador para
     * este contribuyente, `global` si es el criterio por defecto del proveedor.
     *
     * @param {object|null} p Registro del proveedor.
     * @param {string} rucCliente
     * @returns {{deducible: boolean|null, origen: string|null, ambito: string|null}}
     */
    _resolver(p, rucCliente) {
        const rc = String(rucCliente || '').replace(/\D/g, '');
        if (!p) return { deducible: null, origen: null, ambito: null };

        const suyo = rc.length === 13 ? ((p.porCliente || {})[rc] || null) : null;
        if (suyo && typeof suyo.deducible === 'boolean') {
            return { deducible: suyo.deducible, origen: suyo.origen || null, ambito: 'cliente' };
        }
        if (typeof p.deducible === 'boolean') {
            return { deducible: p.deducible, origen: p.origen || null, ambito: 'global' };
        }
        return { deducible: null, origen: null, ambito: null };
    },

    /**
     * Qué le corresponde a este proveedor para ESTE contribuyente.
     *
     * Es la pregunta que hace el llenado del formulario, y la respuesta puede
     * ser `null` — que significa «nadie lo decidió», no «no da crédito».
     *
     * @param {string} rucProveedor
     * @param {string} rucCliente
     * @returns {Promise<{deducible: boolean|null, origen: string|null, ambito: string|null}>}
     */
    async creditoDe(rucProveedor, rucCliente) {
        const rp = String(rucProveedor || '').replace(/\D/g, '');
        const base = await this._todos();
        return this._resolver(base[rp] || null, rucCliente);
    },

    /**
     * El mapa RUC → decisión para un contribuyente, de una sola lectura.
     *
     * El llenado del formulario recorre decenas de facturas; preguntar por cada
     * una sería releer el almacén decenas de veces. Acá se lee una vez y se
     * devuelve sólo lo que alguien decidió: los `null` no entran, y por eso un
     * proveedor sin clasificar nunca puede caer en el 502.
     *
     * @param {string} rucCliente
     * @returns {Promise<Map<string, {deducible: boolean, origen: string|null, ambito: string}>>}
     */
    async mapaCredito(rucCliente) {
        const rc = String(rucCliente || '').replace(/\D/g, '');
        const base = await this._todos();
        const mapa = new Map();
        Object.keys(base).forEach((ruc) => {
            const d = this._resolver(base[ruc], rc);
            if (d.deducible === true || d.deducible === false) mapa.set(ruc, d);
        });
        return mapa;
    },

    /**
     * Toda la base, con la decisión ya resuelta para un contribuyente.
     *
     * El panel la usa para pintar los pendientes y, sobre todo, para poder
     * **deshacer** una clasificación: sin ver lo ya decidido no hay forma de
     * encontrar un click equivocado.
     *
     * @param {string} rucCliente
     * @returns {Promise<Array<object>>}
     */
    async todos(rucCliente = '') {
        const rc = String(rucCliente || '').replace(/\D/g, '');
        const base = await this._todos();
        return Object.keys(base).map((r) => ({
            ruc: r,
            ...base[r],
            decision: this._resolver(base[r], rc)
        }));
    },

    /**
     * Todos los proveedores de UN cliente, con plata y períodos.
     *
     * `vistoEn` contestaba «¿alguna vez le facturó?»; esto contesta «cuánto,
     * cuándo y a qué tarifa». Es la diferencia entre una lista de nombres y un
     * perfil: con los montos se puede ver que el 80% de sus compras son de dos
     * proveedores, o que uno le factura todos los meses y otro una sola vez.
     *
     * Incluye también los proveedores que sólo aparecen en `vistoEn` (datos
     * anteriores a este agregado): no tienen montos, pero siguen siendo
     * visibles y clasificables. `sinMontos` lo dice explícitamente.
     *
     * @param {string} rucCliente
     * @param {string} [periodo] `YYYY-MM` para marcar quién facturó en el período.
     * @returns {Promise<Array<object>>}
     */
    async deCliente(rucCliente, periodo = '') {
        const rc = String(rucCliente || '').replace(/\D/g, '');
        if (rc.length !== 13) return [];

        const base = await this._todos();
        const salida = [];

        Object.keys(base).forEach((ruc) => {
            const p = base[ruc];
            const c = (p.clientes || {})[rc] || null;
            const loVio = Array.isArray(p.vistoEn) && p.vistoEn.includes(rc);
            if (!c && !loVio) return;

            const per = (c && c.periodos && periodo) ? c.periodos[periodo] : null;
            const sumaPer = (tipo) => (per && per[tipo]) ? per[tipo] : null;
            const fac = sumaPer('facturas');
            const nc = sumaPer('notasCredito');

            salida.push({
                ruc,
                nombre: (c && c.nombre) || p.nombre || '',
                veces: c ? (c.veces || 0) : 0,
                base: c ? (c.base || 0) : 0,
                iva: c ? (c.iva || 0) : 0,
                total: c ? (c.total || 0) : 0,
                tarifas: (c && c.tarifas) || p.tarifas || {},
                periodos: c && c.periodos ? Object.keys(c.periodos).sort() : [],
                primero: (c && c.primero) || p.primero || null,
                ultimo: (c && c.ultimo) || p.ultimo || null,
                enPeriodo: !!(fac || nc),
                basePeriodo: ((fac && fac.base) || 0) - ((nc && nc.base) || 0),
                ivaPeriodo: ((fac && fac.iva) || 0) - ((nc && nc.iva) || 0),
                sinMontos: !c,
                actividad: p.actividad || null,
                categoria: p.categoria || null,
                estadoSri: p.estadoSri || null,
                decision: this._resolver(p, rc)
            });
        });

        // Primero los del período (los que hay que declarar ahora), después
        // por plata: clasificar al proveedor de $4.000 rinde más que al de $12.
        salida.sort((a, b) =>
            (b.enPeriodo ? 1 : 0) - (a.enPeriodo ? 1 : 0) ||
            (b.basePeriodo || 0) - (a.basePeriodo || 0) ||
            (b.base || 0) - (a.base || 0) ||
            String(a.nombre).localeCompare(String(b.nombre)));

        return salida;
    },

    /**
     * El «nivel de perfil» de un cliente: cuánto se sabe de sus proveedores.
     *
     * No es una nota de crédito ni una decisión: es una medida de cuánto falta
     * para poder clasificar sus compras sin adivinar. Se calcula con datos, no
     * con una corazonada, y por eso se puede mostrar sin miedo.
     *
     * @param {string} rucCliente
     * @param {string} [periodo]
     * @returns {Promise<{proveedores: number, clasificados: number, conActividad: number,
     *                    conPeriodo: number, conMontos: number, nivel: number,
     *                    faltan: number}>}
     */
    async perfilDeCliente(rucCliente, periodo = '') {
        const lista = await this.deCliente(rucCliente, periodo);
        const total = lista.length;
        const clasificados = lista.filter((p) => p.decision && p.decision.deducible !== null).length;
        const conActividad = lista.filter((p) => p.actividad).length;
        const conPeriodo = lista.filter((p) => p.enPeriodo).length;
        const conMontos = lista.filter((p) => !p.sinMontos).length;

        // Tres cosas hacen falta para no adivinar: saber A QUIÉN se le compra
        // (montos), saber QUÉ hace (actividad) y haber decidido si da crédito.
        // La actividad y el crédito pesan más porque son los que cambian el
        // casillero; los montos son el contexto.
        const nivel = total === 0 ? 0 : Math.round(
            (clasificados / total) * 50 +
            (conActividad / total) * 25 +
            (conMontos / total) * 15 +
            (conPeriodo / total) * 10
        );

        return {
            proveedores: total,
            clasificados,
            conActividad,
            conPeriodo,
            conMontos,
            nivel: Math.max(0, Math.min(100, nivel)),
            faltan: Math.max(0, total - clasificados)
        };
    },

    /**
     * Deshace una clasificación.
     *
     * Con `clienteRuc` borra sólo la decisión de ese contribuyente y el
     * proveedor vuelve a su criterio general. Sin él borra el criterio general.
     * La actividad del catastro se conserva: eso no lo decidió nadie.
     *
     * @returns {Promise<boolean>}
     */
    async olvidarClasificacion(ruc, clienteRuc = '') {
        const limpio = String(ruc || '').replace(/\D/g, '');
        const rc = String(clienteRuc || '').replace(/\D/g, '');
        if (limpio.length !== 13) return false;

        const base = await this._todos();
        const p = base[limpio];
        if (!p) return false;

        if (rc.length === 13) {
            if (!p.porCliente || !p.porCliente[rc]) return false;
            delete p.porCliente[rc];
        } else {
            p.deducible = null;
            p.origen = null;
            p.clasificado = null;
        }
        base[limpio] = p;
        try { await SafeStorage.set({ [this._KEY]: base }); } catch (e) { return false; }
        return true;
    },

    /**
     * Los que faltan clasificar, los más frecuentes primero.
     *
     * El orden importa: clasificar el proveedor que aparece en 200 facturas
     * rinde doscientas veces más que el que aparece en una.
     *
     * Con `clienteRuc` se miran los pendientes **de ese contribuyente**: un
     * proveedor con criterio general ya no está pendiente, y uno que le
     * facturó a este cliente va primero. `leCompro` sirve para eso y se apoya
     * en `vistoEn`, que tiene tope de 40 clientes por proveedor.
     *
     * @param {number} tope
     * @param {string} clienteRuc
     * @returns {Promise<Array<object>>}
     */
    async pendientes(tope = 200, clienteRuc = '') {
        const rc = String(clienteRuc || '').replace(/\D/g, '');
        const base = await this._todos();
        return Object.keys(base)
            .filter((r) => this._resolver(base[r], rc).deducible === null)
            .map((r) => ({
                ruc: r,
                ...base[r],
                leCompro: rc.length === 13 && (base[r].vistoEn || []).includes(rc)
            }))
            .sort((a, b) => ((b.leCompro ? 1 : 0) - (a.leCompro ? 1 : 0)) ||
                            ((b.veces || 0) - (a.veces || 0)))
            .slice(0, tope);
    },

    /**
     * El estado de la base, para el panel.
     *
     * `sinCredito` es el número que importa de verdad: son los proveedores que
     * un contador marcó sin derecho, o sea los únicos que mueven plata al 502.
     * `sinClasificar` no es un error: es lo que todavía no se decidió y por eso
     * sigue yendo a los casilleros de siempre.
     *
     * @param {string} clienteRuc Si viene, cuenta también las decisiones
     *        propias de ese contribuyente.
     */
    async resumen(clienteRuc = '') {
        const rc = String(clienteRuc || '').replace(/\D/g, '');
        const base = await this._todos();
        const rucs = Object.keys(base);
        const porOrigen = {};
        rucs.forEach((r) => {
            const o = base[r].origen || 'sin clasificar';
            porOrigen[o] = (porOrigen[o] || 0) + 1;
        });
        const decisiones = rucs.map((r) => this._resolver(base[r], rc));
        return {
            total: rucs.length,
            clasificados: decisiones.filter((d) => d.deducible !== null).length,
            porOrigen,
            comprobantes: rucs.reduce((a, r) => a + (base[r].veces || 0), 0),
            porCliente: rc.length === 13
                ? rucs.filter((r) => (base[r].porCliente || {})[rc]).length : 0,
            // Proveedores con historial de compras de ESTE cliente. No es lo
            // mismo que `porCliente` (que cuenta decisiones): acá hay plata.
            conCompras: rc.length === 13
                ? rucs.filter((r) => (base[r].clientes || {})[rc]).length : 0,
            sinCredito: decisiones.filter((d) => d.deducible === false).length,
            sinClasificar: decisiones.filter((d) => d.deducible === null).length
        };
    },

    /** Texto para copiar y revisar afuera. Sin datos de los clientes. */
    async exportar() {
        const base = await this._todos();
        const filas = Object.keys(base).sort((a, b) => (base[b].veces || 0) - (base[a].veces || 0));
        return ['RUC\tRAZON_SOCIAL\tACTIVIDAD\tDEDUCIBLE\tORIGEN\tCOMPROBANTES\tCLIENTES']
            .concat(filas.map((r) => {
                const p = base[r];
                return [r, p.nombre || '', p.actividad || '',
                        p.deducible === null || p.deducible === undefined ? '' : (p.deducible ? 'SI' : 'NO'),
                        p.origen || 'sin clasificar', p.veces || 0,
                        (p.vistoEn || []).length].join('\t');
            })).join('\n');
    },

    async olvidarTodo() {
        try { await SafeStorage.remove(this._KEY); return true; } catch (e) { return false; }
    },

    /**
     * Le pide a la IA la categoría de los proveedores que quedaron sin nada.
     *
     * **Es el último escalón de la cascada**, y a propósito:
     *
     *   1. lo que decidió el contador  → manda, gratis, instantáneo
     *   2. el catastro del SRI         → sugiere, gratis, en disco
     *   3. la IA                       → sugiere, cuesta y sale de casa
     *
     * Por eso sólo se le pregunta por los que llegaron hasta acá sin categoría.
     * Y lo que ella confirme se guarda: al mes siguiente ese proveedor ya no
     * cuesta nada. Con 500 contribuyentes los proveedores se repiten muchísimo,
     * así que el gasto tiende a cero solo.
     *
     * Sale por el service worker: la clave no tiene por qué estar dentro de la
     * página del SRI, y un fetch del content script está sujeto a CORS.
     *
     * @param {{tope?: number, modelo?: string}} opciones
     * @returns {Promise<{preguntados, sugeridos, error?: string}>}
     */
    async sugerirDesdeIA(opciones = {}) {
        const { tope = 40, modelo } = opciones;
        const informe = { preguntados: 0, sugeridos: 0 };

        const base = await this._todos();
        // Sólo los que nadie pudo resolver antes, y los más frecuentes
        // primero: si hay que gastar, que sea en los que más rinden.
        const candidatos = Object.keys(base)
            .filter((r) => base[r].origen !== 'usuario' && !base[r].categoria)
            .sort((a, b) => (base[b].veces || 0) - (base[a].veces || 0))
            .slice(0, tope);

        if (!candidatos.length) return informe;

        // Lo ÚNICO que sale: el nombre y la actividad pública del catastro.
        // Ni el RUC del proveedor, ni el del cliente, ni un importe.
        const nombres = candidatos.map((r) => base[r].nombre || '(sin nombre)');
        const actividades = candidatos.map((r) => base[r].actividad || '');
        informe.preguntados = candidatos.length;

        let r;
        try {
            r = await chrome.runtime.sendMessage({
                tipo: 'SC_CLASIFICAR_IA', nombres, actividades, modelo
            });
        } catch (e) {
            informe.error = 'No se pudo hablar con el service worker: ' + e.message;
            return informe;
        }

        if (!r || !r.ok) {
            informe.error = (r && r.error) || 'La IA no contestó.';
            log.warn('🤖 [IA] ' + informe.error);
            return informe;
        }

        let toco = false;
        candidatos.forEach((ruc, i) => {
            const cat = r.categorias[i];
            // «ninguna» es una respuesta honesta —«no sé»— y no se guarda como
            // si fuera una clasificación.
            if (!cat || cat === 'ninguna') return;
            base[ruc].categoria = cat;
            base[ruc].origen = 'ia';
            base[ruc].clasificado = Date.now();
            informe.sugeridos++;
            toco = true;
        });

        if (toco) { try { await SafeStorage.set({ [this._KEY]: base }); } catch (e) { /* nada */ } }
        log.debug(`🤖 [IA] ${informe.sugeridos} de ${informe.preguntados} clasificados. ` +
                    'Son SUGERENCIAS: quedan marcadas como tales hasta que las confirmes.');
        return informe;
    },

    /**
     * Completa la actividad de los proveedores con lo que dice el catastro.
     *
     * **Sólo la actividad.** El catastro dice a qué se dedica un RUC; NO dice
     * si esa compra es deducible — eso depende del gasto y lo decide el
     * contador. Poner `deducible` desde acá sería exactamente inventar un dato.
     *
     * Queda con `origen: 'catastro'`, así que se ve que es una sugerencia y no
     * pisa nada que haya decidido el usuario.
     *
     * @returns {Promise<{mirados, sugeridos, sinDatos, inactivos: Array}>}
     */
    async sugerirDesdeCatastro() {
        const informe = { mirados: 0, sugeridos: 0, sinDatos: 0, inactivos: [] };
        if (typeof Catastro === 'undefined' || !(await Catastro.cargar())) return informe;

        const base = await this._todos();
        let toco = false;

        for (const ruc of Object.keys(base)) {
            const p = base[ruc];
            // Lo que decidió el contador no se toca, ni para completarlo.
            if (p.origen === 'usuario') continue;
            informe.mirados++;

            const c = Catastro.buscar(ruc);
            if (!c) { informe.sinDatos++; continue; }

            if (c.actividad && p.actividad !== c.actividad) {
                p.actividad = c.actividad;
                p.ciiu = c.ciiu;
                p.origen = 'catastro';
                p.clasificado = Date.now();
                informe.sugeridos++;
                toco = true;
            }

            // El aviso que protege la firma: un proveedor que figura suspendido
            // o pasivo y sigue emitiendo es una compra que el SRI puede objetar.
            if (!c.activo) {
                p.estadoSri = c.estado;
                toco = true;
                informe.inactivos.push({ ruc, nombre: p.nombre, estado: c.estado, veces: p.veces });
            } else if (p.estadoSri) {
                delete p.estadoSri;
                toco = true;
            }
        }

        if (toco) { try { await SafeStorage.set({ [this._KEY]: base }); } catch (e) { /* nada */ } }

        log.debug(`🗂️ [CATASTRO] ${informe.sugeridos} actividad(es) sugerida(s) de ${informe.mirados} miradas · ` +
                    `${informe.sinDatos} sin datos · ${informe.inactivos.length} no activo(s).`);
        return informe;
    }
};

// ═══════════════════════════════════════════════════════════════════════════
// EL PERFIL DE CRÉDITO DEL CONTRIBUYENTE
// ═══════════════════════════════════════════════════════════════════════════
// Hay una pregunta que no se contesta mirando al proveedor: **¿este cliente
// vende algo gravado?** Un centro médico, una escuela o una cooperativa de
// transporte venden al 0% (o exento): el IVA de sus compras al 15% o al 5% no
// es crédito tributario, es costo. Ninguna clasificación de proveedor arregla
// eso, porque no depende del proveedor.
//
// Lo dijo el usuario el 10-sep-2026, y es la razón #4 de su lista (AGENTS §12):
// «un flag por cliente cubre muchísimo con una sola línea de criterio».
//
// Tres estados otra vez, y el del medio no es un «no»:
//   - `soloCero: true`  → sus compras gravadas van SIN derecho a crédito
//   - `soloCero: false` → el contador dijo que sí vende gravado
//   - `null` / ausente  → nadie lo dijo, y no se supone nada
//
// **Esto no se deduce del catastro.** El CIIU dice a qué se dedica alguien, no
// si su facturación es 0%. Deducirlo sería inventar un dato, y encima uno que
// se lleva el crédito tributario de todo un período.
const CreditoCliente = {
    _KEY: 'sc_credito_cliente',

    async _todos() {
        try { return (await SafeStorage.get([this._KEY]))[this._KEY] || {}; }
        catch (e) { return {}; }
    },

    /**
     * El perfil guardado de un contribuyente, o `null` si nunca se dijo nada.
     *
     * @param {string} rucCliente
     * @returns {Promise<{ruc: string, soloCero: boolean|null, actividad: string|null,
     *                    origen: string|null, cuando: number|null}|null>}
     */
    async saber(rucCliente) {
        const ruc = String(rucCliente || '').replace(/\D/g, '');
        if (ruc.length !== 13) return null;
        const base = await this._todos();
        return base[ruc] ? { ruc, ...base[ruc] } : null;
    },

    /**
     * Guarda el perfil. Una sugerencia no pisa lo que decidió el contador.
     *
     * @param {string} rucCliente
     * @param {{soloCero?: boolean|null, actividad?: string|null, origen?: string}} datos
     * @returns {Promise<boolean>} false si se rechazó por no pisar al usuario.
     */
    async poner(rucCliente, datos = {}) {
        const ruc = String(rucCliente || '').replace(/\D/g, '');
        if (ruc.length !== 13) return false;

        const base = await this._todos();
        const previo = base[ruc] || null;
        const origen = datos.origen || 'usuario';

        if (previo && previo.origen === 'usuario' && origen !== 'usuario') {
            log.warn(`👤 [CRÉDITO] El perfil de ${ruc} ya lo decidió el contador. ` +
                         `Una sugerencia (${origen}) no lo pisa.`);
            return false;
        }

        const nuevo = previo || { soloCero: null, actividad: null, origen: null, cuando: null };
        if (datos.soloCero !== undefined) nuevo.soloCero = datos.soloCero;
        if (datos.actividad !== undefined) nuevo.actividad = datos.actividad;
        nuevo.origen = origen;
        nuevo.cuando = Date.now();

        base[ruc] = nuevo;
        try { await SafeStorage.set({ [this._KEY]: base }); } catch (e) { return false; }
        return true;
    },

    /** Borra el perfil de un contribuyente. */
    async limpiar(rucCliente) {
        const ruc = String(rucCliente || '').replace(/\D/g, '');
        const base = await this._todos();
        if (!base[ruc]) return false;
        delete base[ruc];
        try { await SafeStorage.set({ [this._KEY]: base }); } catch (e) { return false; }
        return true;
    },

    /**
     * ¿Este contribuyente vende SÓLO al 0%? Devuelve `true` únicamente cuando
     * alguien lo afirmó: ni `null` ni `false` quitan crédito.
     */
    async soloCero(rucCliente) {
        const p = await this.saber(rucCliente);
        return !!(p && p.soloCero === true);
    },

    async olvidarTodo() {
        try { await SafeStorage.remove(this._KEY); return true; } catch (e) { return false; }
    }
};

/**
 * Deja constancia de compras cuya tarifa no se pudo llevar a un casillero.
 *
 * Dos casos distintos caen acá:
 *  - Plata al 5% que no encontró el 540 o el 550 en el DOM.
 *  - Facturas cuyo cociente IVA/base no coincide con ninguna tarifa: casi
 *    siempre son de tarifa mezclada, y desde la tabla de recibidos no hay
 *    forma de partirlas. Eso lo decide el contador, no el bot.
 *
 * Se guarda en `iva_sin_ubicar` para que el cierre mágico lo lea antes de
 * enviar. Sin motivos, la llave se borra: una corrida limpia no puede quedar
 * frenada por la anterior.
 *
 * @param {string[]} problemas Casilleros que no aparecieron, ya redactados.
 * @param {Array<Object>} ambiguas Facturas sin tarifa reconocible.
 */
async function anotarIvaSinUbicar(problemas = [], ambiguas = []) {
    const motivos = [].concat(problemas || []).filter(Boolean);

    (ambiguas || []).forEach((f) => {
        motivos.push(`factura ${f.numero} (${f.rucRazon}): base $${f.base} con IVA $${f.iva} — ${f.motivo}`);
    });

    if (motivos.length === 0) {
        try { await SafeStorage.remove('iva_sin_ubicar'); } catch (e) { /* nada que borrar */ }
        return false;
    }

    log.error('🛑 [IVA SIN UBICAR] Hay compras que no se pudieron declarar en su casillero:');
    motivos.forEach((m) => log.error('   · ' + m));

    try {
        await SafeStorage.set({
            iva_sin_ubicar: { motivos, cuando: new Date().toISOString() }
        });
    } catch (e) { /* si no se puede guardar, igual quedó el error en consola */ }

    if (typeof anotarBitacora === 'function') {
        anotarBitacora('⚠ IVA sin ubicar', motivos.length + ' caso(s)');
    }
    return true;
}

/**
 * Corta el envío si quedó plata sin casillero. Mismo criterio que la
 * sustitutiva: ante la duda no se manda, se guarda borrador y decide el
 * contador. Una declaración mal repartida entre casilleros de IVA cambia el
 * crédito tributario, así que el silencio acá cuesta plata.
 *
 * @returns {Promise<boolean>} true si hay que frenar.
 */
async function frenarSiHayIvaSinUbicar(donde = '') {
    let pendiente = null;
    try {
        pendiente = (await SafeStorage.get(['iva_sin_ubicar'])).iva_sin_ubicar;
    } catch (e) { return false; }

    if (!pendiente || !Array.isArray(pendiente.motivos) || pendiente.motivos.length === 0) return false;

    log.error(`🛑 [IVA SIN UBICAR] No se envía${donde ? ' (' + donde + ')' : ''}: ` +
                  `${pendiente.motivos.length} caso(s) de compras sin casillero.`);
    pendiente.motivos.forEach((m) => log.error('   · ' + m));

    if (typeof anotarBitacora === 'function') {
        anotarBitacora('⛔ no se envió', 'compras sin casillero (IVA sin ubicar)');
    }

    if (window.sriAssistant && window.sriAssistant.showEliteToast) {
        window.sriAssistant.showEliteToast({
            title: '🛑 Compras sin casillero',
            msg: 'Hay compras cuya tarifa de IVA no se pudo ubicar:<br>· ' +
                 pendiente.motivos.map((m) => escapeHtml(String(m))).join('<br>· ') +
                 '<br><br>El formulario queda lleno y sin enviar. Repartirlas es decisión tuya.',
            duration: 20000
        });
    }
    return true;
}

/**
 * Lo que el formulario del SRI reclama y todavía no está puesto.
 *
 * El portal escribe sus reclamos en `panelMensajes` y **se queda en el
 * formulario** hasta que se resuelvan: no hay resumen, no hay botón Aceptar,
 * no hay saldo que leer. Eso importa porque el cierre mágico, al no llegar al
 * resumen, echaba la culpa al selector del saldo y anotaba al contribuyente
 * como `saldo_a_pagar`. **No había ningún saldo**: faltaba un campo.
 *
 * Pasó de verdad el 07-sep-2026, con dos contribuyentes al 5%:
 *
 *   «casillero 203. seleccione el decreto que determina la tarifa reducida
 *    a aplicar.»
 *
 * Declarar al 5% en el 540/550 obliga a decir **qué decreto** habilita esa
 * tarifa reducida, y eso es una elección legal: la pone el contador, no se
 * adivina. Lo que sí corresponde es decirlo con esas palabras en vez de
 * inventar un saldo.
 *
 * Los del casillero 625 son informativos y el flujo ya los saltea; se los
 * excluye acá para no cambiar ese comportamiento.
 *
 * @returns {{textos: string[], casilleros: string[], resumen: string}}
 *          `textos` vacío = el formulario no reclama nada.
 */
function loQuePideElFormulario() {
    const vacio = { textos: [], casilleros: [], resumen: '' };

    // Informativos conocidos: no frenan nada y ya se saltean río arriba.
    const INFORMATIVOS = [
        'casillero 625',
        'facultad determinadora',
        'código tributario',
        'crédito tributario no haya superado los 5 años',
        'artículo 68'
    ];

    let panel;
    try {
        panel = document.getElementById('frmFlujoDeclaracion:panelMensajes') ||
                document.querySelector('[id*="panelMensajes"]');
    } catch (e) { return vacio; }
    if (!panel) return vacio;

    // `offsetParent` no sirve acá tampoco: ver la nota del AGENTS.md.
    if (typeof esVisible === 'function' && !esVisible(panel)) return vacio;

    let items;
    try {
        items = Array.from(panel.querySelectorAll(
            'li.estiloItemsMensajes, li[class*="Mensajes"], .ui-messages-warn li, ' +
            '.ui-messages-error li, .ui-messages-info li'));
    } catch (e) { return vacio; }

    const textos = [];
    items.forEach((li) => {
        const t = (li.innerText || '').trim();
        if (!t) return;
        const bajo = t.toLowerCase();
        if (INFORMATIVOS.some((p) => bajo.includes(p))) return;
        if (textos.indexOf(t) === -1) textos.push(t);
    });
    if (textos.length === 0) return vacio;

    // El número de casillero es lo único accionable del mensaje: dice dónde
    // mirar. Se sacan del texto, sin suponer ninguno.
    const casilleros = [];
    textos.forEach((t) => {
        const m = t.match(/casillero\s+(\d{3})/gi) || [];
        m.forEach((c) => {
            const n = c.replace(/\D/g, '');
            if (n && casilleros.indexOf(n) === -1) casilleros.push(n);
        });
    });

    const resumen = casilleros.length
        ? `el formulario reclama el casillero ${casilleros.join(', ')}`
        : 'el formulario reclama campos sin completar';

    return { textos, casilleros, resumen };
}

/**
 * ¿Esta pantalla es una caída del portal, y no una página del SRI?
 *
 * El 09-sep-2026 el portal empezó a devolver HTTP 500 en
 * `comprobantesRecibidos.jsf`. La raíz, en el stack que devuelve JBoss:
 *
 *     javax.ejb.ConcurrentAccessTimeoutException: JBAS014373
 *       could not obtain lock within 5000MILLISECONDS
 *       ec.gob.sri...ConfigSistemaBean.getAmbienteEjecucion
 *
 * `ConfigSistemaBean` es un EJB **singleton** del SRI con concurrencia
 * gestionada por el contenedor. Cada visita a esa página construye un
 * `ControladorBase` cuyo `init()` le pide algo a ese singleton; con mucha
 * carga todas las peticiones hacen cola por el mismo lock y a los cinco
 * segundos se rinden. **Es el servidor del SRI saturado**, no la clave del
 * contribuyente ni la sesión ni nada nuestro.
 *
 * Sin esto el bot cargaba la página de error, no encontraba el formulario y
 * se ponía a esperarlo ocho segundos; después recargaba, y volvía a esperar,
 * ocho veces. **Reintentar rápido contra una saturación la empeora**: cada
 * recarga es una petición más peleando por el mismo lock.
 *
 * @param {HTMLElement} [zona] Dónde mirar. Por defecto la página entera, que
 *        es lo que la página de error del SRI ocupa. Los bancos le pasan su
 *        propio contenedor para no leerse a sí mismos.
 * @returns {{caido: boolean, saturado: boolean, motivo: string}}
 *          `caido: false` cuando la pantalla es normal.
 */
function elPortalSeCayo(zona) {
    const sano = { caido: false, saturado: false, motivo: '' };
    const raiz = zona || (typeof document !== 'undefined' ? document.body : null);
    if (!raiz) return sano;

    // **Si hay estructura del portal, no hay caída.** La página de error de
    // JBoss reemplaza la página entera: no conserva el formulario ni las
    // tablas del SRI. Exigir esto es lo que impide que una pantalla normal que
    // MENCIONE un error —un aviso, un texto de ayuda, el propio HUD— se lea
    // como si el servidor se hubiera caído. Un falso positivo acá deja al
    // lote entero sin declarar a nadie.
    try {
        const DEL_PORTAL = '[id^="frmPrincipal"], [id^="frmFlujoDeclaracion"], ' +
                           '[id^="formPresentada"], [id^="tblIcono"], .ui-datatable, .ui-selectonemenu';
        if (raiz.querySelector(DEL_PORTAL)) return sano;
    } catch (e) { /* si el selector falla, se sigue con el texto */ }

    let cuerpo = '';
    try {
        // Se saca el HUD antes de leer: la extensión escribe en la página, y
        // ya tropezamos tres veces con el bot leyéndose a sí mismo.
        const limpio = raiz.cloneNode(true);
        limpio.querySelectorAll('[id^="sri-"], [id^="slh-"], [class*="sri-assistant"], [class*="ghost-"]')
              .forEach((n) => n.remove());
        cuerpo = (limpio.innerText || '').slice(0, 4000);
    } catch (e) { return sano; }
    if (!cuerpo) return sano;

    // Marcas del servidor de aplicaciones del SRI (JBoss/JBWEB). Son códigos
    // propios, no palabras sueltas: «error» a secas no alcanza para acusar al
    // portal de estar caído.
    const MARCAS = [
        'JBWEB000065',       // HTTP Status 500
        'JBAS011048',        // Failed to construct component instance
        'JBAS014373',        // el timeout de concurrencia
        'ConcurrentAccessTimeoutException',
        'Failed to construct component instance',
        'JBoss Web/'
    ];
    const golpe = MARCAS.find((m) => cuerpo.includes(m));

    // Y el 500 genérico, por si el portal cambia de servidor algún día.
    const quinientos = /HTTP\s*Status\s*5\d\d/i.test(cuerpo) ||
                       /Internal Server Error/i.test(cuerpo);

    if (!golpe && !quinientos) return sano;

    // La saturación tiene su propia firma, y cambia qué hacer: no se arregla
    // reintentando rápido, se arregla esperando.
    const saturado = /ConcurrentAccessTimeoutException|could not obtain lock|JBAS014373/i.test(cuerpo);

    return {
        caido: true,
        saturado,
        motivo: saturado
            ? 'el portal del SRI está saturado (timeout de concurrencia en su servidor)'
            : `el portal del SRI devolvió un error de servidor${golpe ? ' (' + golpe + ')' : ''}`
    };
}

/**
 * Cuánto esperar antes de volver a probar, y cuándo rendirse.
 *
 * Cada intento espera más que el anterior. Contra una saturación eso no es
 * cortesía: es lo único que funciona — machacar suma peticiones a la cola que
 * ya está trabada.
 *
 * @returns {Promise<{seguir: boolean, esperaMs: number, intento: number}>}
 *          `seguir: false` cuando ya se probó suficiente.
 */
async function anotarPortalCaido() {
    const ESPERAS = [30000, 60000, 120000];   // 30 s · 1 min · 2 min
    let estado = null;
    try {
        estado = (await SafeStorage.get(['sc_portal_caido'])).sc_portal_caido;
    } catch (e) { /* sin almacén, se trata como primer intento */ }

    // Si la última caída fue hace rato, esto es un episodio nuevo.
    const FRESCO = 10 * 60 * 1000;
    const ahora = Date.now();
    const intentos = (estado && (ahora - (estado.cuando || 0)) < FRESCO)
        ? (estado.intentos || 0) + 1 : 1;

    try {
        await SafeStorage.set({ sc_portal_caido: { cuando: ahora, intentos } });
    } catch (e) { /* ídem */ }

    if (intentos > ESPERAS.length) return { seguir: false, esperaMs: 0, intento: intentos };
    return { seguir: true, esperaMs: ESPERAS[intentos - 1], intento: intentos };
}

/** Se olvida de la caída: el portal volvió. */
async function elPortalVolvio() {
    try { await SafeStorage.remove(['sc_portal_caido']); } catch (e) { /* nada */ }
}

/**
 * Qué hacer cuando el portal contestó con un error de servidor.
 *
 * Está en un solo lugar a propósito: `autoLlenarBusqueda()` tiene cuatro
 * llamadores y no puede cada uno tener su propia idea de qué significa que el
 * SRI esté caído.
 *
 * Tres decisiones, y las tres importan:
 *
 * 1. **Esperar más cada vez** (30 s · 1 min · 2 min). Contra una saturación
 *    reintentar rápido la empeora: cada recarga suma una petición a la cola
 *    que ya está trabada.
 * 2. **No culpar al contribuyente.** Su clave está bien, su sesión está bien.
 *    Marcarlo como `clave_incorrecta` o `sin_datos` sería mentir en el
 *    registro, y encima lo excluiría de la próxima corrida.
 * 3. **Detener el lote, no pasar al siguiente.** Si el portal está caído, el
 *    cliente 2 va a fallar igual que el 1. Avanzar sólo quema los 500 y le
 *    agrega carga a un servidor que ya no da abasto.
 *
 * @param {{caido: boolean, saturado: boolean, motivo: string}} salud
 * @param {{ruc?: string, nombre?: string}} quien El cliente en curso, si se sabe.
 * @returns {Promise<boolean>} `true` si va a reintentar (y la página se recarga).
 */
async function manejarPortalCaido(salud, quien = {}) {
    log.error(`🏥 [PORTAL] ${salud.motivo}.`);
    log.error('   No es la clave, ni la sesión, ni la extensión: es el servidor del SRI.');
    anotarBitacora('portal caído', salud.motivo);

    const plan = await anotarPortalCaido();

    if (plan.seguir) {
        const seg = Math.round(plan.esperaMs / 1000);
        log.warn(`⏳ [PORTAL] Intento ${plan.intento}: espero ${seg}s y vuelvo a probar. ` +
                     'Insistir rápido contra un servidor saturado lo empeora.');
        if (typeof window !== 'undefined' && window.sriAssistant?.showEliteToast) {
            window.sriAssistant.showEliteToast({
                title: '🏥 El portal del SRI está caído',
                msg: `${escapeHtml(salud.motivo)}.<br><br>` +
                     `No es tu clave ni la extensión. Espero <b>${seg} segundos</b> y reintento ` +
                     `(intento ${plan.intento} de 3).`,
                duration: Math.min(plan.esperaMs, 15000)
            });
        }
        await sleep(plan.esperaMs);
        try { window.location.reload(); } catch (e) { /* la página ya se fue */ }
        return true;
    }

    // Se probó suficiente. Se para el lote y se dice por qué, sin inventarle
    // una falla al contribuyente.
    log.error('🛑 [PORTAL] Sigue caído después de tres intentos con esperas crecientes. ' +
                  'Se detiene el lote: con el portal así, el siguiente cliente falla igual.');

    if (quien.ruc && typeof Omitidos !== 'undefined') {
        await Omitidos.anotar(quien.ruc, 'portal_caido',
            { nombre: quien.nombre, detalle: salud.motivo });
    }
    if (typeof window !== 'undefined' && window.sriAssistant?.showEliteToast) {
        window.sriAssistant.showEliteToast({
            title: '🛑 El SRI no responde',
            msg: `${escapeHtml(salud.motivo)}.<br><br>` +
                 'Se probó tres veces con esperas crecientes. El lote queda detenido: ' +
                 '<b>ningún cliente quedó mal marcado</b>, es el portal. Probá más tarde.',
            duration: 25000
        });
    }
    try { await SriLoop.detener('El portal del SRI está caído'); } catch (e) { /* nada */ }
    return false;
}

function anotarBitacora(evento, detalle = '') {
    try { return Bitacora.anotar(evento, detalle); } catch (e) { /* aún no existe */ }
}

const Bitacora = {
    _KEY: 'sc_bitacora',
    MAX: 400,

    async anotar(evento, detalle = '') {
        try {
            const r = await SafeStorage.get([this._KEY, 'pending_sri_autofill']);
            const lista = Array.isArray(r[this._KEY]) ? r[this._KEY] : [];
            const af = r.pending_sri_autofill || {};

            let sem = {};
            try { sem = await SriLoop.get(); } catch (e) { /* sin estado del bucle: sem queda vacío */ }

            lista.push({
                t: Date.now(),
                evento,
                detalle: String(detalle).slice(0, 200),
                url: location.pathname.split('/').slice(-1)[0] || location.pathname,
                cliente: af.name || '',
                paso: (sem.cola && sem.cola.length) ? `${(sem.indice || 0) + 1}/${sem.cola.length}` : '',
                estado: sem.estado || ''
            });

            while (lista.length > this.MAX) lista.shift();

            const totalCola = (sem.cola && sem.cola.length) || 0;
            const indiceActual = typeof sem.indice === 'number' ? sem.indice : 0;
            const periodoStr = (typeof sem.periodo === 'string' ? sem.periodo : (sem.periodo ? `${sem.periodo.year}-${String((sem.periodo.monthIndex || 0) + 1).padStart(2, '0')}` : '')) || '';

            const pulso = {
                t: Date.now(),
                evento,
                detalle: String(detalle).slice(0, 180),
                cliente: af.name || (sem.cola && sem.cola[indiceActual]?.name) || '',
                ruc: af.ruc || (sem.cola && sem.cola[indiceActual]?.ruc) || '',
                indice: indiceActual,
                total: totalCola,
                paso: totalCola ? `${indiceActual + 1}/${totalCola}` : '',
                periodo: periodoStr,
                estado: sem.estado || 'CORRIENDO',
                fase: sem.ultimaFase || ''
            };

            const puntoRecuperacion = {
                t: Date.now(),
                ruc: pulso.ruc,
                cliente: pulso.cliente,
                indice: indiceActual,
                total: totalCola,
                periodo: periodoStr,
                estado: sem.estado || 'CORRIENDO',
                ultimoHito: evento
            };

            await SafeStorage.set({
                [this._KEY]: lista,
                sc_telemetria_pulso: pulso,
                sc_ultimo_punto_recuperacion: puntoRecuperacion
            });
        } catch (e) { /* nunca romper el flujo por anotar */ }
    },

    async texto() {
        const r = await SafeStorage.get([this._KEY]);
        const lista = Array.isArray(r[this._KEY]) ? r[this._KEY] : [];
        if (!lista.length) return '(bitácora vacía)';

        const hora = (t) => new Date(t).toLocaleTimeString('es-EC', { hour12: false });
        const filas = lista.map((e, i) => {
            const dt = i === 0 ? 0 : Math.round((e.t - lista[i - 1].t) / 1000);
            const salto = dt >= 8 ? `  ⏱️+${dt}s` : '';
            const quien = e.cliente ? ` · ${e.cliente.split(' ').slice(0, 2).join(' ')}` : '';
            const paso = e.paso ? ` [${e.paso}]` : '';
            return `${hora(e.t)}${paso}  ${e.evento}${e.detalle ? ': ' + e.detalle : ''}${quien}${salto}`;
        });

        const dur = Math.round((lista[lista.length - 1].t - lista[0].t) / 1000);
        return [
            `BITÁCORA — ${lista.length} hitos en ${Math.floor(dur / 60)}m ${dur % 60}s`,
            `build ${typeof SC_BUILD !== 'undefined' ? SC_BUILD : '?'}`,
            '─'.repeat(70),
            ...filas
        ].join('\n');
    },

    async limpiar() {
        await SafeStorage.remove([this._KEY]);
        log.debug('🧹 Bitácora vaciada.');
    }
};

if (typeof window !== 'undefined') {
    window.sriBitacora = async () => { log.debug(await Bitacora.texto()); };
    window.sriBitacoraTexto = () => Bitacora.texto();
    window.sriBitacoraLimpiar = () => Bitacora.limpiar();
}

const findByText = (text, tag = '*') => {
    const upperText = text.toUpperCase();
    // ELITE 2.0: Buscamos el nodo más profundo que contenga el texto.
    // Usamos normalize-space para limpiar espacios extra y translate para insensibilidad a mayúsculas.
    const xpath = `//${tag}[not(ancestor::div[@id="sri-assistant-panel-root"])][contains(translate(normalize-space(.), 'abcdefghijklmnopqrstuvwxyzáéíóú', 'ABCDEFGHIJKLMNOPQRSTUVWXYZÁÉÍÓÚ'), '${upperText}')]`;
    const result = document.evaluate(xpath, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);

    let candidates = [];
    for (let i = 0; i < result.snapshotLength; i++) {
        const el = result.snapshotItem(i);
        // Filtramos contenedores base y elementos invisibles
        // El XPath excluye el panel, pero no alcanzaba: el HUD del bucle
        // también dibuja texto («⏭️ Pasar al siguiente» del plan de vuelo) y
        // el bot lo encontraba buscando el «Siguiente» del portal.
        if (esVisible(el)
            && !['SCRIPT', 'STYLE', 'HTML', 'BODY', 'SRI-ROOT'].includes(el.tagName)
            && !esDeLaExtension(el)) {
            candidates.push(el);
        }
    }

    if (candidates.length === 0) {
        // Silencioso a propósito: se llama en bucles de escaneo y llenaba la
        // consola. Para verlo: window.sriDebug = true
        if (typeof window !== 'undefined' && window.sriDebug) {
            log.debug(`🔎 findByText("${text}"): 0 candidatos.`);
        }
        return null;
    }

    // El mejor es el nodo que tiene el texto más corto (el más específico)
    const bestMatch = candidates.sort((a, b) => {
        const textA = (a.innerText || a.textContent || '').trim();
        const textB = (b.innerText || b.textContent || '').trim();
        return textA.length - textB.length;
    })[0];

    log.debug(`🎯 findByText("${text}") -> `, bestMatch);
    return bestMatch;
};

// esVisible(el) está declarada como función global en 01_utilidades_y_pdf.js

/** La versión del portal contra la que están calibrados los selectores. */
const SRI_VERSION_CALIBRADA = '4.5.0-20200210';

/**
 * El canario de la Biblia: <body id="sribody" version="…">.
 * Si el SRI cambia de versión, cada id fijo de la Matriz Tatuada pasa a ser
 * una suposición. Mejor enterarse el primer día.
 */
async function revisarVersionDelPortal() {
    const body = document.getElementById('sribody') || document.body;
    const v = body && body.getAttribute && body.getAttribute('version');
    if (!v || v === SRI_VERSION_CALIBRADA) return v || null;

    log.warn(`🐤 [CANARIO] El portal del SRI cambió de versión: ${SRI_VERSION_CALIBRADA} → ${v}. ` +
                 'Los selectores fijos están calibrados contra la anterior: revisá la Biblia antes de confiar en un lote largo.');
    try {
        const k = 'sc_version_portal_avisada';
        const previo = (await SafeStorage.get([k]))[k];
        if (previo !== v) {                       // una sola vez por versión
            await SafeStorage.set({ [k]: v });
            if (typeof anotarBitacora === 'function') {
                await anotarBitacora('🐤 versión del portal cambió', `${SRI_VERSION_CALIBRADA} → ${v}`);
            }
        }
    } catch (e) { /* avisar nunca puede frenar nada */ }
    return v;
}

/**
 * ¿Está arriba el velo que JSF/PrimeFaces levanta durante un AJAX?
 * Mientras esté, cualquier clic se lo come él.
 */
function veloAjaxArriba() {
    const velos = ['disablingDiv', 'noSoportado'];
    for (const id of velos) {
        const el = document.getElementById(id);
        if (!el) continue;
        const cs = getComputedStyle(el);
        if (cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0') return true;
    }
    return false;
}

/**
 * Espera a que baje el velo de AJAX y recién entonces clickea.
 * Para los pasos donde perder el clic cuesta una recarga entera.
 *
 * @returns {Promise<boolean>} false si el velo no bajó y no se clickeó.
 */
async function clickCuandoSePueda(el, name, esperaMs = 8000) {
    const hasta = Date.now() + esperaMs;
    while (veloAjaxArriba() && Date.now() < hasta) await sleep(250);
    if (veloAjaxArriba()) {
        log.warn(`⚠️ [AJAX] El velo siguió arriba ${Math.round(esperaMs / 1000)}s. No clickeo "${name}".`);
        return false;
    }
    return clickElement(el, name);
}

const clickElement = (el, name) => {
    if (!el) {
        GhostBlackBox.add('CLICK_NULL', `Intento de clic fallido: ${name} (element null)`);
        log.warn(`❌ No se pudo clickear: ${name} (Elemento null)`);
        return false;
    }
    // El velo de AJAX se come el clic: pulsar debajo no hace nada. Antes se
    // avisaba y se clickeaba igual, devolviendo true; quien llamaba seguía
    // creyendo que el botón se pulsó. Ahora se dice que no se pudo.
    if (veloAjaxArriba()) {
        GhostBlackBox.add('CLICK_VELADO', `Clic no realizado por overlay AJAX: ${name}`);
        log.warn(`⚠️ [AJAX] El velo de PrimeFaces está arriba: NO clickeo "${name}" porque el clic se perdería. ` +
                     'Usá clickCuandoSePueda() si hay que esperarlo.');
        return false;
    }
    GhostBlackBox.add('CLICK', `Clic en: ${name}`, { tag: el.tagName, id: el.id || 'sin-id', text: (el.innerText || '').trim().substring(0, 30) });
    log.info(`✅ Clickeando: ${name}`, el);
    const events = ['mouseover', 'mousedown', 'mouseup', 'click'];
    events.forEach(evtType => {
        el.dispatchEvent(new MouseEvent(evtType, { bubbles: true, cancelable: true, view: window }));
    });
    if (el.parentElement && (el.parentElement.tagName === 'BUTTON' || el.parentElement.tagName === 'A' || el.parentElement.className.includes('card'))) {
        el.parentElement.click();
    }
    return true;
};

async function waitForRecaptchaReady(timeout = 4000) {
    // Si no existe ningún elemento o iframe de reCAPTCHA en la página, no perder tiempo
    const hasRecaptcha = document.querySelector('iframe[src*="recaptcha"], div.g-recaptcha, [data-sitekey]');
    if (!hasRecaptcha) {
        return true;
    }

    // ELITE v13.1: Detección ultra-rápida. Si ya hay una tabla o el SRI está validado, no esperamos.
    if (document.querySelector('.ui-datatable-data tr') || document.querySelector('.sri-verified')) {
        return true;
    }

    log.debug('🤖 Verificando reCAPTCHA...');
    return await waitFor(() => {
        const recaptchaIframe = document.querySelector('iframe[src*="recaptcha"]');
        return recaptchaIframe !== null;
    }, timeout, 'reCAPTCHA Ready');
}

/**
 * Detecta de forma verídica y fehaciente si el portal del SRI ha emitido
 * un mensaje oficial confirmando que no existen comprobantes para la consulta.
 * Busca tanto en .ui-messages-warn-summary (donde el SRI inyecta el texto)
 * como en -detail, contenedores PrimeFaces, growl y datatable empty message.
 */
function detectarMensajeNoDatosSRI() {
    const selectors = [
        '.ui-messages-warn-summary',
        '.ui-messages-warn-detail',
        '.ui-messages-warn',
        '.ui-messages-info-summary',
        '.ui-messages-info-detail',
        '.ui-messages-info',
        '.ui-messages-error-summary',
        '.ui-messages-error-detail',
        '.ui-growl-title',
        '.ui-growl-message',
        '.ui-datatable-empty-message',
        '#formMessages\\:messages',
        '#idMensajeConsulta'
    ];

    for (const sel of selectors) {
        const elems = document.querySelectorAll(sel);
        for (const el of elems) {
            // Un mensaje viejo se ignora. La marca puede estar en el propio
            // elemento o en el contenedor que lo envuelve: 03_ingreso_y_sesion
            // marca los `.ui-messages-warn/info/error` enteros al preparar una
            // consulta nueva, así que el `.ui-messages-warn-summary` interior
            // no lleva la marca pero cuelga de un contenedor marcado.
            if (el.getAttribute('data-sri-old') === 'true') continue;
            if (el.closest && el.closest('[data-sri-old="true"]')) continue;
            // Y si el elemento envuelve a un mensaje marcado (el banco marca el
            // span interior), su texto no debe contar: se evalúa un clon sin
            // los nodos viejos. La doble dirección cubrió un falso positivo
            // real: un "No existen datos" de una consulta previa volvía a
            // detectarse como nuevo.
            const clon = el.cloneNode(true);
            (clon.querySelectorAll ? clon.querySelectorAll('[data-sri-old="true"]') : []).forEach(n => n.remove());
            const txt = (clon.textContent || '').toUpperCase().trim();
            if (txt.includes('NO EXISTEN DATOS') ||
                txt.includes('NO SE ENCONTRARON') ||
                txt.includes('NO EXISTEN COMPROBANTES') ||
                txt.includes('NO SE ENCONTRARON REGISTROS') ||
                txt.includes('NO SE ENCONTRARON COMPROBANTES')) {
                return { encontrado: true, texto: el.textContent.trim(), selector: sel };
            }
        }
    }
    return { encontrado: false };
}

// ============================================================
// GHOST MEMORY ENGINE (v1.0) - MULTI-USER PROTECTION
// ============================================================
const GhostMemory = {
    async getRuc() {
        const info = window.sriAssistant ? window.sriAssistant.extractClientInfo() : { ruc: null };
        if (info.ruc) return info.ruc;
        try {
            const stored = await SafeStorage.get(['lastRuc']);
            return stored.lastRuc || 'GHOST_USER';
        } catch (e) { return 'GHOST_USER'; }
    },

    async getKeys() {
        const ruc = await this.getRuc();
        return {
            facturas: `data_${ruc}_facturas`,
            retenciones: `data_${ruc}_retenciones`,
            notasCredito: `data_${ruc}_notasCredito`,
            workflowPeriod: `data_${ruc}_period`,
            workflowState: `data_${ruc}_workflowState`
        };
    },

    async getData() {
        const keys = await this.getKeys();
        const storageKeys = Object.values(keys);
        const res = await SafeStorage.get(storageKeys);
        return {
            facturas: res[keys.facturas],
            retenciones: res[keys.retenciones],
            notasCredito: res[keys.notasCredito],
            workflowPeriod: res[keys.workflowPeriod],
            workflowState: res[keys.workflowState]
        };
    },

    async set(key, value) {
        const keys = await this.getKeys();
        const storageKey = keys[key] || key;
        await SafeStorage.set({ [storageKey]: value });
        // ELITE FIX: También guardamos en la clave global para sincronía con el panel
        if (key === 'workflowPeriod') {
            await SafeStorage.set({ 'workflowPeriod': value });
        }
    },

    async remove(key) {
        const keys = await this.getKeys();
        const storageKey = keys[key] || key;
        await SafeStorage.remove([storageKey]);
    },

    async clearCurrent() {
        if (typeof clearCapturedPdf === 'function') clearCapturedPdf('GhostMemory.clearCurrent');
        const keys = await this.getKeys();
        await SafeStorage.remove(Object.values(keys));
    }
};

const checkSessionAlive = async () => {
    const url = window.location.href.toLowerCase();
    const text = document.body.textContent.toLowerCase();

    // Detección de login / auth
    const isLoginPage = url.includes('login.jsf') ||
        url.includes('/auth/realms/') ||
        url.includes('protocol/openid-connect');

    return true;
};

// ELITE v9.6: Detector de Inconsistencia de Sesión (Cross-User Protection)
async function verifySessionConsistency() {
    const info = window.sriAssistant ? window.sriAssistant.extractClientInfo() : { ruc: null };
    if (!info.ruc || !info.highConfidence) return true;

    // Buscar RUC únicamente en la cabecera / barra de usuario autenticado (NUNCA en tablas de comprobantes)
    const headerContainers = Array.from(document.querySelectorAll('.area-usuario, .topbar, #nombreRuc, .nombre-contribuyente, label.titulo-perfil, #id_nombre_razon_social'));
    for (const container of headerContainers) {
        const text = container.textContent || '';
        const match = text.match(/\b\d{13}\b/);
        if (match && match[0] !== info.ruc) {
            log.warn(`🛑 Inconsistencia de cabecera: Header (${match[0]}) != Esperado (${info.ruc})`);
            return false;
        }
    }
    return true;
}

const waitFor = async (checkFn, timeoutMs = 8000, label = 'elemento') => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        if (!(await checkSessionAlive())) return null;

        if (await isPaused()) {
            await sleep(500);
            continue;
        }
        const res = await checkFn();
        if (res) return res;
        await sleep(100);
    }
    log.warn(`⏳ Timeout esperando: ${label}`);
    return null;
};

/**
 * Espera a que el SRI conteste un AJAX, en vez de contar hasta tres.
 *
 * Un `sleep(2500)` es una apuesta a dos puntas: sobra cuando el portal
 * responde en 300 ms —y eso, por 500 contribuyentes, son horas— y falta el día
 * que está cargado, y entonces el paso falla por impaciencia. Esto es al revés:
 * sigue apenas la respuesta llega, y aguanta más que antes si tarda.
 *
 * Tres tramos, en orden:
 *   1. Se le da un momento al velo de PrimeFaces para que aparezca. Si nunca
 *      aparece, no se pierde nada: son 400 ms.
 *   2. Se espera a que el velo se vaya.
 *   3. Se espera a que esté en el DOM lo que se estaba esperando. Sin esto,
 *      «el velo se fue» no quiere decir que lo nuevo ya se haya pintado.
 *
 * @param {Function} condicion Qué tiene que aparecer. Sin ella, solo el velo.
 * @param {string} label Para el registro.
 * @param {number} tope Techo total, en ms.
 * @returns {Promise<boolean>} true si llegó lo esperado.
 */
async function esperarAjaxSri(condicion, label = 'la respuesta del SRI', tope = 9000) {
    const t0 = Date.now();

    // PrimeFaces levanta el velo en el mismo tick del click, pero no siempre.
    // Que NO aparezca es normal, no un problema: se sondea a mano en vez de
    // con waitFor(), que dejaría un aviso de timeout en cada llamada.
    while (Date.now() - t0 < 400 && !veloAjaxArriba()) await sleep(50);
    await waitFor(() => !veloAjaxArriba(), tope, 'que baje el velo');

    let listo = true;
    if (typeof condicion === 'function') {
        const resta = Math.max(600, tope - (Date.now() - t0));
        listo = !!(await waitFor(condicion, resta, label));
    }

    const ms = Date.now() - t0;
    if (listo) log.info(`⏱️ [SRI] ${label}: ${ms} ms`);
    else log.warn(`⏱️ [SRI] ${label}: no apareció en ${ms} ms.`);
    return listo;
}

/**
 * ELITE HELPER: Cierra diálogos obstructores del SRI (ej. Mensajes Personalizados)
 */
async function dismissSridialogs() {
    // ELITE v12.7: Respetar modo manual del asistente
    if (window.sriAssistant && window.sriAssistant.manualMode) return false;

    // Buscar CUALQUIER diálogo de PrimeFaces que esté visible
    // Antes filtraba por offsetParent, que es null en los modales position:fixed
    // de PrimeFaces: esta función nunca llegaba a cerrarlos.
    const modals = Array.from(document.querySelectorAll('.ui-dialog[role="dialog"]'))
        .filter(esVisible);

    for (const modal of modals) {
        log.debug('🛡️ SRI Assistant: Diálogo obstructor detectado. Limpiando...');

        // Multi-estrategia para el botón Aceptar/OK
        // j_idt195 no aparece en ninguna traza real de Burp: era una suposición.
        const btnAceptar = modal.querySelector('button[id*="btnAceptar"], button[id*="btnContinuar"]') ||
            modal.querySelector('button.green-btn') ||
            Array.from(modal.querySelectorAll('button')).find(b => {
                const t = b.textContent.toUpperCase();
                return t.includes('ACEPTAR') || t.includes('OK') || t.includes('CONTINUAR');
            });

        if (btnAceptar) {
            clickElement(btnAceptar, 'Cerrar Diálogo Obstructor');
            await sleep(1000); // Pausa de estabilidad
            return true;
        }
    }

    // Segunda pasada: modales que NO son de PrimeFaces (Angular/Material).
    return await cerrarModalesNoPrimeFaces();
}

/**
 * Cierra overlays genéricos (encuesta de satisfacción, avisos Angular) usando
 * EXCLUSIVAMENTE su control de cierre — la "×", el aria-label o .mat-dialog-close.
 *
 * 🛑 REGLA DE ORO: nunca se pulsa un botón por su texto en esta función.
 * El modal de la encuesta trae "Quiero responder", y pulsarlo enviaría una
 * opinión en nombre del usuario. Solo cerramos, jamás respondemos ni aceptamos.
 */
async function cerrarModalesNoPrimeFaces() {
    if (window.sriAssistant && window.sriAssistant.manualMode) return false;

    const CONTENEDORES = [
        'mat-dialog-container',
        '.mat-dialog-container',
        '.cdk-overlay-pane',
        '[role="dialog"]:not(.ui-dialog)',
        '[class*="modal"][class*="show"]',
        '.modal.in'
    ].join(', ');

    const modales = Array.from(document.querySelectorAll(CONTENEDORES)).filter(esVisible);

    for (const modal of modales) {
        // No tocar nuestro propio HUD
        if (modal.closest('#sri-assistant-panel, #sri-anticipacion-sidebar')) continue;

        const CIERRES = [
            '[aria-label*="cerrar" i]',
            '[aria-label*="close" i]',
            '[mat-dialog-close]',
            '.mat-dialog-close',
            'button.close',
            '.close-button',
            '[class*="cerrar"]',
            '[class*="btn-close"]'
        ].join(', ');

        let btnCerrar = modal.querySelector(CIERRES);

        // Respaldo: un control cuyo texto sea SOLO el símbolo de cerrar.
        if (!btnCerrar) {
            btnCerrar = Array.from(modal.querySelectorAll('button, a, span, i, div')).find((el) => {
                if (!esVisible(el)) return false;
                const t = (el.textContent || '').trim();
                return t === '\u00d7' || t === 'x' || t === 'X' || t === '\u2715' || t === '\u2716' || t === '\u2573';
            });
        }

        if (btnCerrar) {
            const resumen = (modal.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
            log.debug('🛡️ SRI Assistant: cerrando modal no-PrimeFaces:', resumen);
            clickElement(btnCerrar, 'Cerrar Modal Angular');
            await sleep(800);
            return true;
        }

        log.warn('⚠️ Modal visible sin control de cierre reconocible. NO se pulsa nada por texto:',
            (modal.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80));
    }

    return false;
}

/**
 * ELITE HELPER: Espera a que el portal esté libre (sin overlay de carga)
 */
const waitForPortal = async (maxWait = 10000) => {
    await sleep(500);
    const start = Date.now();

    while (Date.now() - start < maxWait) {
        // Detectar y cerrar diálogos obstructores sobre la marcha
        await dismissSridialogs();

        const overlay = document.querySelector('.ui-blockui') || document.querySelector('.ui-widget-overlay');
        const overlayHidden = !overlay || !esVisible(overlay);

        // 2. Verificar splash screen de Angular
        const splash = document.getElementById('id-sri-splash') || document.querySelector('.sri-splash');
        const splashHidden = !splash || !esVisible(splash) || getComputedStyle(splash).display === 'none';

        // 3. Verificar overlay de validación de navegador
        const disablingDiv = document.getElementById('disablingDiv');
        const noDisabling = !disablingDiv || disablingDiv.style.display === 'none';

        // El portal está listo cuando todos los bloqueos están ocultos
        if (overlayHidden && splashHidden && noDisabling) {
            await sleep(300); // Margen de seguridad
            log.info('✅ waitForPortal: Portal listo');
            return true;
        }

        await sleep(400);
    }

    log.warn('⚠️ waitForPortal: Timeout alcanzado');
    return false;
};

// ============================================================
// MENSAJES ESCUCHA (v3.2)
// ============================================================
// ============================================================
// ATS PENDIENTES — el robot "parquea" lo que falta subir
// ============================================================
// Cuando una sociedad ya declaró su IVA mensual, en el SRI queda pendiente
// subir el ATS de ese mismo período. La extensión lo anota para que no se
// pierda entre corridas: popup → "ATS pendientes".
const SC_ATS_KEY = 'sc_ats_pendientes';

async function marcarAtsPendiente(ruc, periodo) {
    try {
        const limpio = String(ruc || '').replace(/\D/g, '');
        if (limpio.length !== 13 || limpio[2] !== '9') return; // solo sociedades
        // La ficha manda: hay sociedades a las que el RUC no les pide ATS
        // (o se lo quitaron). No se anota un pendiente que no existe.
        try {
            const cache = (await SafeStorage.get(['sc_clients_cache'])).sc_clients_cache || [];
            const cli = (Array.isArray(cache) ? cache : []).find((c) => String(c.ruc) === limpio);
            const tp = (cli && (cli.tax_profile || cli.taxProfile)) || {};
            if (tp.requiresAts === false) {
                log.info('📌 [ATS] ' + limpio + ': su ficha dice que NO presenta ATS; no se anota pendiente.');
                return;
            }
        } catch (e) { /* si no hay caché, se mantiene la regla de sociedad */ }
        const st = await SafeStorage.get([SC_ATS_KEY, 'sri_ultimo_arqueo_compras']);
        const mapa = st[SC_ATS_KEY] || {};
        const compras = st.sri_ultimo_arqueo_compras || {};
        const tieneCompras = compras.ruc === limpio && (!compras.periodo || String(compras.periodo) === String(periodo));
        mapa[limpio] = {
            ruc: limpio,
            periodo: String(periodo || ''),
            cuando: Date.now(),
            compras: !!tieneCompras,
        };
        await SafeStorage.set({ [SC_ATS_KEY]: mapa });
        log.info('📌 [ATS] pendiente: ' + limpio + ' ' + periodo + (tieneCompras ? ' · compras listas' : ' · faltan compras'));
        try {
            if (window.sriAssistant && typeof window.sriAssistant.showEliteToast === 'function') {
                window.sriAssistant.showEliteToast({
                    title: '📌 Queda el ATS',
                    msg: 'IVA enviado. Falta subir el ATS de ' + periodo + '. Está en el popup → ATS pendientes.',
                    duration: 10000,
                });
            }
        } catch (e) {}
    } catch (e) {
        log.warn('📌 [ATS] no se pudo anotar el pendiente: ' + (e && e.message));
    }
}

async function limpiarAtsPendiente(ruc, periodo) {
    try {
        const limpio = String(ruc || '').replace(/\D/g, '');
        const st = await SafeStorage.get([SC_ATS_KEY]);
        const mapa = st[SC_ATS_KEY] || {};
        if (!mapa[limpio]) return;
        if (!periodo || String(mapa[limpio].periodo) === String(periodo)) {
            delete mapa[limpio];
            await SafeStorage.set({ [SC_ATS_KEY]: mapa });
            log.info('📌 [ATS] pendiente cerrado: ' + limpio + ' ' + (periodo || ''));
        }
    } catch (e) {}
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    log.debug('📨 Mensaje recibido en Content:', request.action);

    if (request.action === 'diagnosticoLogin') {
    try {
      const d = (typeof window !== "undefined" && typeof window.scDiagnosticoLogin === "function")
        ? window.scDiagnosticoLogin()
        : { error: "diagnóstico no disponible en esta página", url: location.href };
      sendResponse({ ok: true, diagnostico: d });
    } catch (e) { sendResponse({ ok: false, error: e.message }); }
    return true;
  }

  if (request.action === 'cerrarSesionSRI') {
    (async () => {
      try {
        if (typeof cerrarSesionSRI === 'function') { await cerrarSesionSRI(true); sendResponse({ ok: true }); }
        else { try { chrome.runtime.sendMessage({ tipo: 'SC_LIMPIAR_SESION_SRI' }); } catch (e) {} sendResponse({ ok: true }); }
        try { await SafeStorage.set({ sri_master_switch_on: false, sc_sesion_confirmada: null }); } catch (e) {}
      } catch (e) { sendResponse({ ok: false, error: e.message }); }
    })();
    return true;
  }

  if (request.action === 'capturarVentas') {
    (async () => {
      try {
        const fn = (typeof capturarVentasDelFormulario === 'function') ? capturarVentasDelFormulario
          : (typeof window !== 'undefined' && window.scCapturarVentas) || null;
        if (!fn) { sendResponse({ ok: false, error: "captura no disponible en esta página" }); return; }
        const r = await fn({});
        sendResponse({ ok: true, resultado: r });
      } catch (e) { sendResponse({ ok: false, error: e.message }); }
    })();
    return true;
  }

  if (request.action === 'mapearAnexos') {
    (async () => {
      try {
        const mapa = (typeof window !== "undefined" && typeof window.scMapearAnexos === "function")
          ? window.scMapearAnexos()
          : (typeof mapearAnexosSRI === "function" ? mapearAnexosSRI() : null);
        if (!mapa) return sendResponse({ ok: false, error: 'mapper no disponible en esta página' });
        log.info('🧭 [MAPA ANEXOS] ' + mapa.resumen);
        sendResponse({ ok: true, mapa });
      } catch (e) { sendResponse({ ok: false, error: e.message }); }
    })();
    return true;
  }

  if (request.action === 'subirAnexoZip') {
    (async () => {
      try {
        const d = request.data || {};
        if (typeof window !== "undefined" && typeof window.scSubirAnexoZip === "function") {
          const r = await window.scSubirAnexoZip(d.nombre, d.b64, { ruc: d.ruc });
          sendResponse({ ok: !!(r && r.ok), resultado: r });
        } else {
          const r = await subirAnexoDesdeZip(d.nombre, d.b64, { ruc: d.ruc });
          sendResponse({ ok: !!(r && r.ok), resultado: r });
        }
      } catch (e) { sendResponse({ ok: false, error: e.message }); }
    })();
    return true;
  }

  if (request.action === 'mostrarHud' || request.tipo === 'SC_MOSTRAR_HUD') {
    (async () => {
      try {
        await SafeStorage.set({ sri_master_switch_on: true, sriAutomationPaused: false });
        if (typeof SriLoopHUD !== 'undefined' && typeof SriLoopHUD.montar === 'function') {
          await SriLoopHUD.montar();
        }
        const existente = document.getElementById('sri-loop-hud');
        if (existente) { existente.style.display = 'flex'; existente.style.visibility = 'visible'; existente.style.opacity = '1'; }
        if (window.sriAssistant && typeof window.sriAssistant.showEliteToast === 'function') {
          window.sriAssistant.showEliteToast({
            title: '🎛 Barra activada',
            msg: 'La barra flotante está visible abajo a la derecha. Arrastrala desde ⠿.',
            duration: 7000,
          });
        }
        log.info('🎛 [HUD] barra flotante montada a pedido del popup.');
      } catch (e) { log.warn('🎛 [HUD] no se pudo montar: ' + e.message); }
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (request.action === 'autoFillSearch') {
        autoLlenarBusqueda()
            .then(resultado => sendResponse({ success: true, data: resultado }))
            .catch(error => sendResponse({ success: false, error: error.message }));
        return true;
    }

    if (request.action === 'extractFacturas') {
        extraerTodasLasFacturas()
            .then(resultado => sendResponse({ success: true, data: resultado }))
            .catch(error => sendResponse({ success: false, error: error.message }));
        return true;
    }

    if (request.action === 'extractRetenciones') {
        extraerTodasLasRetenciones()
            .then(resultado => sendResponse({ success: true, data: resultado }))
            .catch(error => sendResponse({ success: false, error: error.message }));
        return true;
    }

    if (request.action === 'autoFillForm') {
        autoLlenarFormulario(request.data)
            .then(resultado => sendResponse({ success: true, camposLlenados: resultado }))
            .catch(error => sendResponse({ success: false, error: error.message }));
        return true;
    }

    if (request.action === 'autoFillVentas') {
        llenarVentas(request.data)
            .then(resultado => sendResponse({ success: true, camposLlenados: resultado }))
            .catch(error => sendResponse({ success: false, error: error.message }));
        return true;
    }

    if (request.action === 'autoFillCompras') {
        llenarCompras(request.data)
            .then(resultado => sendResponse({ success: true, camposLlenados: resultado }))
            .catch(error => sendResponse({ success: false, error: error.message }));
        return true;
    }

    if (request.action === 'autoFillRetenciones') {
        llenarRetenciones(request.data)
            .then(resultado => sendResponse({ success: true, camposLlenados: resultado }))
            .catch(error => sendResponse({ success: false, error: error.message }));
        return true;
    }

    if (request.action === 'autoFillResumen') {
        const fields = ['564', '615', '617', '619'];
        const runResumen = async () => {
            let n = 0;
            // Primero Retenciones (609)
            n += await llenarRetenciones(request.data);
            await sleep(600);
            // Luego Sugeridos (564, 615, 617, 619)
            for (const f of fields) {
                if (await procesarCampoConSugerido(f)) n++;
                await sleep(400);
            }
            return n;
        };
        runResumen()
            .then(resultado => sendResponse({ success: true, camposLlenados: resultado }))
            .catch(error => sendResponse({ success: false, error: error.message }));
        return true;
    }

    if (request.action === 'triggerAssistantAction') {
        if (window.sriAssistant) {
            window.sriAssistant.runUnifiedWorkflow(request.type, request.context);
            sendResponse({ success: true });
        } else {
            sendResponse({ success: false, error: 'Asistente no inyectado' });
        }
        return true;
    }

    if (request.action === 'autoFillPeriodo') {
        autoLlenarPeriodoFiscal(request.data)
            .then(resultado => sendResponse({ success: true, camposLlenados: resultado }))
            .catch(error => sendResponse({ success: false, error: error.message }));
        return true;
    }

    if (request.action === 'CLEAR_MEMORY') {
        GhostMemory.clearCurrent().then(() => {
            if (window.sriAssistant) {
                window.sriAssistant.updateSummary();
                window.sriAssistant.showEliteToast({ title: '🧹 Memoria', msg: 'Memoria temporal limpiada.' });
            }
            sendResponse({ success: true });
        });
        return true;
    }

    if (request.action === 'STOP_ACTION') {
        if (window.sriAssistant) {
            window.sriAssistant.stopAutomation();
        }
        sendResponse({ success: true });
        return true;
    }

    if (request.action === 'extractNotasCredito') {
        extraerTodasLasNotasCredito()
            .then(resultado => sendResponse({ success: true, data: resultado }))
            .catch(error => sendResponse({ success: false, error: error.message }));
        return true;
    }

/**
 * 🚀 Inicia el flujo de extracción segura de documentos (Facturas, Retenciones, NC)
 * para un mes, semestre o año completo, sin tocar el formulario ni declarar.
 */
async function iniciarExtractorDocumentos(config = {}) {
    const {
        year = new Date().getFullYear(),
        monthIndex = 0,
        bulkType = 'sem1',
        checkFacturas = true,
        checkRetenciones = true,
        checkNC = true,
        onlyExtract = true
    } = config;

    log.debug('🚀 [EXTRACTOR] Solicitud de extracción segura recibida:', config);
    if (window.sriAssistant) {
        window.sriAssistant.log(`🚀 Extractor solicitado: ${String(bulkType).toUpperCase()} ${year}...`);
        window.sriAssistant.setWorking(true);
    }

    // Caso especial: Tabla actual que ya está en pantalla
    if (bulkType === 'current_table') {
        try {
            if (window.sriAssistant) window.sriAssistant.log('📊 Extrayendo tabla actual en pantalla...');
            let facturas = null;
            if (typeof extraerTodasLasFacturas === 'function') {
                facturas = await extraerTodasLasFacturas();
            } else if (typeof extraerFacturasPaginaActual === 'function') {
                facturas = extraerFacturasPaginaActual();
            }
            const totals = {
                facturasCount: facturas?.totalFacturas || 0,
                iva15: parseDecimal(facturas?.iva15?.baseImponible || 0),
                iva0: parseDecimal(facturas?.iva0?.baseImponible || 0),
                montoIva: parseDecimal(facturas?.iva15?.montoIva || 0),
                totalFacturas: parseDecimal(facturas?.iva15?.total || 0) + parseDecimal(facturas?.iva0?.total || 0),
                retCount: 0, retIva: 0, retIvaBase: 0, retRenta: 0, retRentaBase: 0,
                ncCount: 0, ncIva15: 0, ncIva0: 0, ncIva: 0, ncTotal: 0
            };
            const m = monthIndex !== undefined ? parseInt(monthIndex, 10) : 0;
            const flow = {
                months: [m],
                results: [{ month: m, data: { facturas } }],
                onlyExtract: true
            };
            const per = { year: parseInt(year, 10), monthIndex: m, label: `TABLA_ACTUAL_${year}` };
            if (typeof showBulkEliteToast === 'function') {
                showBulkEliteToast(totals, flow, per);
            }
            if (window.sriAssistant) window.sriAssistant.setWorking(false);
            return { ok: true, totals };
        } catch (eCur) {
            log.error('Error al extraer tabla actual:', eCur);
            if (window.sriAssistant) {
                window.sriAssistant.showEliteToast({ title: 'Error', msg: 'No se pudo extraer la tabla actual: ' + eCur.message });
                window.sriAssistant.setWorking(false);
            }
            return { ok: false, error: eCur.message };
        }
    }

    // Determinar primer paso activo
    let firstStep = 'turbo_step1_facturas';
    if (!checkFacturas) {
        if (checkRetenciones) firstStep = 'turbo_step3_retenciones';
        else if (checkNC) firstStep = 'turbo_step5_notas_credito';
        else firstStep = 'FIN_TURBO';
    }

    if (firstStep === 'FIN_TURBO') {
        if (window.sriAssistant) {
            window.sriAssistant.showEliteToast({ title: 'Atención', msg: 'No seleccionó ningún tipo de documento para extraer.' });
            window.sriAssistant.setWorking(false);
        }
        return { ok: false, error: 'Sin tipos de documento' };
    }

    const storageData = {
        workflowPeriod: { year: parseInt(year, 10), monthIndex: parseInt(monthIndex, 10), source: 'EXTRACTOR_TOOL' },
        bulkType: bulkType || 'monthly',
        checkFacturas: !!checkFacturas,
        checkRetenciones: !!checkRetenciones,
        checkNC: !!checkNC,
        pendingAction: firstStep,
        actionTimestamp: Date.now(),
        skipSafetyCheck: true,
        sriAutomationPaused: false,
        autoDeclaration: false,
        onlyExtract: true,
        sri_auto_mode: false
    };

    // Determinar meses a procesar
    let monthsToProcess = [parseInt(monthIndex, 10)];
    if (bulkType === 'sem1') monthsToProcess = [0, 1, 2, 3, 4, 5];
    else if (bulkType === 'sem2') monthsToProcess = [6, 7, 8, 9, 10, 11];
    else if (bulkType === 'annual') monthsToProcess = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    if (parseInt(year, 10) === currentYear) {
        monthsToProcess = monthsToProcess.filter(m => m < currentMonth);
        if (monthsToProcess.length === 0) {
            if (window.sriAssistant) {
                window.sriAssistant.showEliteToast({ title: 'Aviso', msg: 'No hay meses cerrados disponibles en este año aún.' });
                window.sriAssistant.setWorking(false);
            }
            return { ok: false, error: 'Sin meses cerrados' };
        }
    } else if (parseInt(year, 10) > currentYear) {
        if (window.sriAssistant) {
            window.sriAssistant.showEliteToast({ title: 'Error', msg: 'No se permiten consultas de años futuros.' });
            window.sriAssistant.setWorking(false);
        }
        return { ok: false, error: 'Año futuro' };
    }

    if (bulkType && bulkType !== 'monthly') {
        storageData.bulkFlow = {
            active: true,
            months: monthsToProcess,
            currentIndex: 0,
            results: [],
            onlyExtract: true,
            year: parseInt(year, 10)
        };
        storageData.workflowPeriod.monthIndex = monthsToProcess[0];
        storageData.workflowPeriod.month = monthsToProcess[0] + 1;
    } else {
        storageData.bulkFlow = { active: false, onlyExtract: true };
    }

    await SafeStorage.set(storageData);

    // Navegar a Comprobantes Recibidos o iniciar
    if (!window.location.href.toLowerCase().includes('comprobantesrecibidos.jsf')) {
        await navegarAComprobantes();
    } else {
        if (typeof ejecutarAccionPendiente === 'function') {
            await ejecutarAccionPendiente(storageData);
        } else {
            window.location.reload();
        }
    }

    return { ok: true, storageData };
}

// Exponer en window para integración universal y uso desde consola / HUD
if (typeof window !== 'undefined') {
    window.sriExtractor = {
        iniciar: iniciarExtractorDocumentos,
        async verUltimoReporte() {
            const stor = await SafeStorage.get(['lastBulkReport']);
            if (stor.lastBulkReport && typeof showBulkEliteToast === 'function') {
                showBulkEliteToast(stor.lastBulkReport.totals, stor.lastBulkReport, stor.lastBulkReport.period);
                return true;
            }
            if (window.sriAssistant) {
                window.sriAssistant.showEliteToast({ title: 'Sin Reporte', msg: 'No hay reportes de extracción previos en memoria.' });
            }
            return false;
        },
        async guardarEnPerfil(reportData) {
            if (!reportData) {
                const stor = await SafeStorage.get(['lastBulkReport']);
                reportData = stor.lastBulkReport;
            }
            if (!reportData) {
                if (window.sriAssistant) window.sriAssistant.showEliteToast({ title: 'Sin Reporte', msg: 'No hay reporte para guardar.' });
                return false;
            }
            if (typeof guardarReporteExtraccionEnPerfil === 'function') {
                const res = await guardarReporteExtraccionEnPerfil(reportData);
                if (res.ok && window.sriAssistant) {
                    window.sriAssistant.showEliteToast({
                        title: '💾 Guardado',
                        msg: `Reporte de ${res.ruc} (${res.periodLabel}) guardado en el perfil${res.nube ? ' y sincronizado en la nube.' : ' localmente.'}`
                    });
                }
                return res;
            }
            return false;
        }
    };
}

    // ELITE v12: TRIGGER TURBO MANUAL (Desde Popup o Extractor)
    if (request.action === 'START_TURBO_MANUAL') {
        iniciarExtractorDocumentos(request.data).then(res => {
            sendResponse(res);
        });
        return true;
    }

    // ELITE v12.1: TRIGGER FLUJO MANUAL INDIVIDUAL
    if (request.action === 'START_MANUAL_FLOW') {
        log.debug('🚀 Iniciando FLUJO MANUAL INDIVIDUAL:', request.data.tipo);

        let nextAction = 'turbo_step1_facturas';
        if (request.data.tipo === 'RETENCIONES') nextAction = 'turbo_step3_retenciones';
        if (request.data.tipo === 'NOTAS CRÉDITO') nextAction = 'turbo_step5_notas_credito';

        SafeStorage.set({
            workflowPeriod: {
                year: request.data.year,
                monthIndex: request.data.monthIndex,
                source: 'MANUAL_SINGLE'
            },
            pendingAction: nextAction,
            actionTimestamp: Date.now(),
            skipSafetyCheck: true,
            sriAutomationPaused: false
        }).then(async () => {
            // VOLVER A NAVEGACIÓN ROBUSTA
            await navegarAComprobantes();
        });

        sendResponse({ success: true });
        return true;
    }
});

// ============================================================
// ELITE UTILS: GESTIÓN DE FLUJO SELECTIVO Y MASIVO
// ============================================================

function getNextTurboStep(currentStep, settings) {
    const sequence = [
        { id: 'turbo_step1_facturas', check: settings.checkFacturas },
        { id: 'turbo_step2_extraer_facturas', check: settings.checkFacturas },
        { id: 'turbo_step3_retenciones', check: settings.checkRetenciones },
        { id: 'turbo_step4_extraer_retenciones', check: settings.checkRetenciones },
        { id: 'turbo_step5_notas_credito', check: settings.checkNC },
        { id: 'turbo_step6_extraer_notas_credito', check: settings.checkNC }
    ];

    const currentIndex = currentStep ? sequence.findIndex(s => s.id === currentStep) : -1;
    for (let i = currentIndex + 1; i < sequence.length; i++) {
        if (sequence[i].check) return sequence[i].id;
    }
    return 'FIN_TURBO';
}

// ESCUCHADOR DE MENSAJES DE LA WEB (SantiagoCordova.com Bridge)
window.addEventListener('message', async (event) => {
    if (!event.data || event.data.source !== 'SC_PRO_DASHBOARD') return;
    log.debug('⚡ [SC PRO Bridge] Mensaje de la web recibido en Content Script:', event.data.type);

    if (event.data.type === 'SRI_AUTOFILL_DATA' && event.data.data) {
        const d = event.data.data;
        // La web puede pedir sólo PROBAR el acceso ("probar_clave") en vez de
        // arrancar una declaración. Antes se ignoraba y siempre declaraba.
        const accion = String(d.pendingAction || 'turbo_step1_facturas');
        const esSoloProbar = accion === 'probar_clave' || accion === 'solo_perfil' || d.soloEstarAdentro === true;
        const autofillObj = {
            ruc: d.ruc,
            password: d.password,
            name: d.name,
            timestamp: Date.now(),
            manual: true,
            isBatch: false,
            // Sin esto, el BLINDAJE 2 cancela el login cuando el semáforo está
            // DETENIDO (modo "solo mirar" desde la web).
            soloEstarAdentro: esSoloProbar
        };
        
        const now = new Date();
        let cMonth = now.getMonth() - 1;
        let cYear = now.getFullYear();
        if (cMonth < 0) { cMonth = 11; cYear--; }

        await SafeStorage.set({ 
            pending_sri_autofill: autofillObj,
            pendingAction: accion,
            checkFacturas: !esSoloProbar,
            checkRetenciones: !esSoloProbar,
            checkNC: !esSoloProbar,
            workflowPeriod: { year: cYear, monthIndex: cMonth },
            autoDeclaration: !esSoloProbar,
            solo_perfil_web: accion === 'solo_perfil',
            sri_auto_mode: !esSoloProbar,
            sri_master_switch_on: true,
            sriAutomationPaused: false,
            actionTimestamp: Date.now(),
            skipSafetyCheck: true
        });

        if (isSRILoginPage()) {
            const items = await SafeStorage.get(null);
            renderAnticipationWidget(items);
            executeLogin(d.ruc, d.password);
        }
    }

    if (event.data.type === 'SRI_ABRIR_ANEXO' && event.data.data) {
        const d = event.data.data;
        const tipo = String(d.tipo || 'ATS').toUpperCase();
        const MOD = { ATS: { cod: 'IVA', nombre: 'Anexo Transaccional Simplificado' }, APS: { cod: 'APS', nombre: 'Reporte de Beneficiarios Finales y de Composición Societaria' }, ADI: { cod: 'ADI', nombre: 'Anexo de Dividendos' } };
        const anexo = MOD[tipo] || MOD.ATS;
        // La pestaña nueva del SRI es la que tiene el content script del portal.
        await SafeStorage.set({
            pending_sri_autofill: {
                ruc: d.ruc, password: d.password, name: d.nombre || d.name || '',
                timestamp: Date.now(), manual: true, isBatch: false, soloEstarAdentro: true
            },
            pendingAction: 'solo_perfil',
            autoDeclaration: false,
            sri_auto_mode: false,
            sri_master_switch_on: true,
            sriAutomationPaused: false,
            actionTimestamp: Date.now(),
            sc_anexo_pendiente: { tipo: tipo, cuando: Date.now() }
        });
        const urlAnexo = 'https://srienlinea.sri.gob.ec/rig/pages/menuInicial.xhtml?codOperativo=' + anexo.cod
            + '&contextoMPT=https://srienlinea.sri.gob.ec/tuportal-internet&pathMPT=&actualMPT='
            + encodeURIComponent(anexo.nombre);
        window.open(urlAnexo, '_blank');
        log.info('🗂 [ANEXOS] pedido desde la web: ' + tipo + ' (' + anexo.cod + ')');
    }

    // La web pide declarar el ICE en cero: deja el pendiente y abre el wizard.
    if (event.data.type === 'SRI_DECLARAR_ICE' && event.data.data) {
        const d = event.data.data;
        await SafeStorage.set({
            sc_ice_declarar: { anio: d.anio, mes: d.mes, cuando: Date.now() },
            pending_sri_autofill: {
                ruc: d.ruc, password: d.password, name: d.nombre || d.name || '',
                timestamp: Date.now(), manual: true, isBatch: false, soloEstarAdentro: true
            },
            pendingAction: 'solo_perfil',
            autoDeclaration: false,
            sri_auto_mode: false,
            sri_master_switch_on: true,
            sriAutomationPaused: false,
            actionTimestamp: Date.now()
        });
        log.info('🧾 [ICE] declaración pedida desde la web: ' + d.ruc);
        window.open('https://srienlinea.sri.gob.ec/tuportal-internet/accederAplicacion.jspa?redireccion=1294&idGrupo=232', '_blank');
    }

    // La web pide subir el Anexo ICE: se deja el pendiente y se abre Anexos.
    if (event.data.type === 'SRI_SUBIR_ANEXO' && event.data.data) {
        const a = event.data.data;
        await SafeStorage.set({
            pending_anexo_ice: {
                ruc: a.ruc,
                nombre: a.nombre || a.name || '',
                anio: a.anio,
                mes: a.mes,
                cuando: Date.now()
            },
            pending_sri_autofill: {
                ruc: a.ruc,
                password: a.password,
                name: a.nombre || a.name || '',
                timestamp: Date.now(),
                manual: true,
                isBatch: false,
                soloEstarAdentro: true
            },
            pendingAction: 'solo_perfil',
            workflowPeriod: (typeof a.anio === 'number' && typeof a.mes === 'number')
                ? { year: a.anio, monthIndex: a.mes - 1 }
                : undefined,
            autoDeclaration: false,
            sri_auto_mode: false,
            sri_master_switch_on: true,
            sriAutomationPaused: false,
            skipSafetyCheck: true,
            actionTimestamp: Date.now()
        });
        log.info('📤 [ANEXO ICE] pendiente de subida recibido desde la web: ' + a.ruc + ' ' + a.anio + '-' + a.mes);
        const destino = 'https://srienlinea.sri.gob.ec/rig/pages/menuInicial.xhtml?codOperativo=ICE';
        window.open(destino, '_blank');
    }

    if (event.data.type === 'SRI_START_BATCH_DECLARATION' && event.data.data) {
        const actionType = d.mode === 'recover_pdf_only' ? 'recoverPDF' : 'turbo_step1_facturas';
        let pToUse = d.workflowPeriod;
        if (!pToUse && d.clients && d.clients.length > 0 && d.clients[0].period && /^\d{4}-\d{2}$/.test(d.clients[0].period)) {
            const parts = d.clients[0].period.split('-');
            pToUse = { year: parseInt(parts[0], 10), monthIndex: parseInt(parts[1], 10) - 1 };
        }
        if (!pToUse) {
            pToUse = (typeof SriLoop !== 'undefined' && SriLoop.periodoPorDefecto) ? SriLoop.periodoPorDefecto() : { year: new Date().getFullYear(), monthIndex: new Date().getMonth() - 1 };
        }
        const pStr = `${pToUse.year}-${String(pToUse.monthIndex + 1).padStart(2, '0')}`;

        // 🛡️ Filtro de seguridad: excluir clientes que YA tienen comprobante guardado para este período
        const cacheRes = await SafeStorage.get(['sc_clients_cache', 'sc_declaraciones_locales']);
        const cacheList = Array.isArray(cacheRes.sc_clients_cache) ? cacheRes.sc_clients_cache : [];
        const localRegs = cacheRes.sc_declaraciones_locales || {};

        let queue = (d.clients || []).filter(c => {
            // Si el cliente ya viene marcado con hasPdf === true explícitamente desde la web, omitirlo
            if (c.hasPdf === true) {
                log.debug(`🛡️ [BUCLE] ${c.name || c.ruc} ya tiene comprobante confirmado desde la web (${pStr}). Se omite.`);
                return false;
            }

            // 1. Registro local
            const local = localRegs[`${c.ruc}|${pStr}`];
            if (local && local.pdfSubido) {
                log.debug(`🛡️ [BUCLE] ${c.name || c.ruc} ya tiene comprobante en registro local (${pStr}). Se omite del lote.`);
                return false;
            }

            // 2. Base de datos / Caché del sistema
            const enCache = cacheList.find(x => x && x.ruc === c.ruc);
            const decs = (enCache && (enCache.declarations || enCache.declaration_history)) || (c && (c.declarations || c.declaration_history)) || [];
            const yaTienePdf = decs.some(dec => 
                dec && (dec.proof_file?.url || dec.proof_file || dec.pdfUrl) && String(dec.period || '').includes(pStr)
            );
            if (yaTienePdf) {
                log.debug(`🛡️ [BUCLE] ${c.name || c.ruc} ya tiene comprobante en el sistema (${pStr}). Se omite para no repetir.`);
                return false;
            }
            return true;
        }).map(c => ({
            ruc: c.ruc,
            password: c.sriPassword || c.password,
            name: c.name,
            period: c.period,
            soloRecuperar: d.mode === 'recover_pdf_only' || !!c.soloRecuperar
        }));
        queue = await filtrarColaPorBendita(queue);

        await SafeStorage.set({
            auto_batch_enabled: queue.length > 0,
            auto_batch_queue: queue,
            auto_batch_index: 0,
            auto_batch_mode: actionType,
            auto_batch_period: pToUse,
            workflowPeriod: pToUse,
            sri_master_switch_on: true,
            sri_auto_mode: true,
            autoDeclaration: true,
            sriAutomationPaused: false,
            sc_loop: {
                estado: 'CORRIENDO',
                cola: queue,
                indice: 0,
                periodo: pToUse,
                latido: Date.now(),
                motivo: 'Iniciado desde SRI_START_BATCH_DECLARATION',
                paso: false,
                ultimaFase: ''
            }
        });
        if (queue.length > 0) {
            await SafeStorage.set({ accionDeQuien: queue[0].ruc });
        }
        if (isSRILoginPage()) {
            const items = await SafeStorage.get(null);
            renderAnticipationWidget(items);
        }
    }
});

// WATCHER DE ÉXITO DE DECLARACIÓN (CAPTURA DE COMPROBANTE OFICIAL)
/**
 * El SRI, al final de la declaración, pregunta:
 * «¿Requiere firma de contador para esta declaración?» con Sí / No y Aceptar.
 *
 * Si nadie la contesta, el flujo se queda ahí y parece que la declaración no
 * terminó. Esta función elige la respuesta y pulsa Aceptar.
 *
 * La respuesta por defecto es **No**. Si el cliente está marcado con
 * `requiereFirmaContador: true` en su ficha, se elige **Sí**.
 */
/**
 * ¿La declaración quedó sin movimiento? (todos los casilleros en 0)
 * Criterio confirmado con abogado: una declaración EN CERO de una SAS puede
 * enviarse SIN firma de contador. Basta un valor distinto de 0 para que la
 * regla deje de aplicar.
 */
async function declaracionEnCero() {
    try {
        const casilleros = [
            '401', '411', '402', '403', '404', '405', '413', '414', '415', '419', '421', '422', '424',
            '500', '510', '540', '550', '507', '517', '502', '512', '564', '565', '609', '610',
        ];
        let leidos = 0;
        for (const cas of casilleros) {
            let valor;
            try { valor = await leerCampo(cas); } catch (e) { continue; }
            if (valor === null || valor === undefined || valor === '') continue;
            const numero = Number(String(valor).replace(/[^\d.-]/g, ''));
            if (!Number.isFinite(numero)) continue;
            leidos++;
            if (Math.abs(numero) > 0.004) return false;
        }
        return leidos > 0;
    } catch (e) {
        return false;
    }
}

async function responderFirmaContadorSiAparece() {
    try {
        const bodyText = String((document.body && document.body.textContent) || '').toLowerCase();
        const panel = document.querySelector('[id*="panelContador"]');
        const pregunta = /requiere\s+firma\s+de\s+contador/.test(bodyText);
        if (!pregunta && !panel) return false;

        // ¿Este cliente pide firma de contador? (ficha → flag)
        let respuesta = 'no';
        let modoFirma = 'auto';
        let rucFirma = '';
        let nombreFirma = '';
        try {
            const tpCache = (await SafeStorage.get(['pending_sri_autofill', 'sc_clients_cache']));
            rucFirma = String((tpCache.pending_sri_autofill && tpCache.pending_sri_autofill.ruc) || '').replace(/\D/g, '');
            const cache = Array.isArray(tpCache.sc_clients_cache) ? tpCache.sc_clients_cache : [];
            const cli = cache.find((c) => String(c.ruc) === rucFirma);
            nombreFirma = (cli && (cli.name || cli.razonSocial)) || '';
            const tp = (cli && (cli.tax_profile || cli.taxProfile)) || {};

            // Orden: modo nuevo → legado booleano → deducción automática.
            const modo = String(tp.firmaContadorModo || '').toLowerCase();
            const legado = tp.requiereFirmaContador;
            const esSociedad = rucFirma.length === 13 && rucFirma[2] === '9';
            const obligadoContabilidad = (tp.company && tp.company.keepsAccounting === true) || tp.obligadoContabilidad === true;
            // ¿Declaración en cero? Criterio legal confirmado: se envía sin firma.
            let enCero = false;
            try {
                const stCero = await SafeStorage.get(['sc_declaracion_en_cero']);
                enCero = !!(stCero.sc_declaracion_en_cero && stCero.sc_declaracion_en_cero.enCero);
            } catch (e) { /* si no se sabe, no se asume */ }

            if (modo === 'si') {
                respuesta = 'si';
                modoFirma = 'si';
            } else if (modo === 'no') {
                respuesta = 'no';
                modoFirma = 'no';
            } else if (enCero) {
                respuesta = 'no';
                modoFirma = modo === 'pendiente' ? 'pendiente-en-cero' : 'auto-en-cero';
            } else if (modo === 'pendiente') {
                respuesta = 'si'; // a la SAS no se le pone «no»: se deja para firma
                modoFirma = 'pendiente';
            } else if (modo === 'si' || modo === 'no') {
                respuesta = modo === 'si' ? 'si' : 'no';
                modoFirma = modo;
            } else if (legado === true || legado === false) {
                respuesta = legado === true ? 'si' : 'no';
                modoFirma = 'legado';
            } else {
                respuesta = (esSociedad || obligadoContabilidad) ? 'si' : 'no';
                modoFirma = 'auto';
            }
            log.info('🧾 [FIRMA CONTADOR] modo=' + modoFirma + ' · enCero=' + enCero + ' · respuesta=' + respuesta.toUpperCase() +
                ' · sociedad=' + esSociedad + ' · contabilidad=' + obligadoContabilidad);
            try {
                await SafeStorage.set({ sc_firma_contador_ultima: { ruc: rucFirma, respuesta, modo: modoFirma, enCero, cuando: Date.now() } });
            } catch (e) { /* opcional */ }
        } catch (e) { /* por defecto No */ }

        const scope = panel || document.body;
        const objetivo = respuesta === 'si' ? ['si', 'sí', 'sÃ­'] : ['no'];
        const norm = (s) => String(s || '').trim().toLowerCase().replace(/[^a-záéíóúñ]/g, '');

        // 1) por label: PrimeFaces pinta <div class="ui-radiobutton"><div class="ui-radiobutton-box">…</div></div><label>No</label>
        let marco = false;
        const labels = Array.from(scope.querySelectorAll('label')).filter((el) => objetivo.includes(norm(el.textContent)));
        for (const lab of labels) {
            const cont = lab.closest('td, tr, div');
            let caja = cont && cont.querySelector('.ui-radiobutton-box');
            if (!caja && lab.previousElementSibling) {
                const prev = lab.previousElementSibling;
                caja = prev.classList && prev.classList.contains('ui-radiobutton-box') ? prev : (prev.querySelector ? prev.querySelector('.ui-radiobutton-box') : null);
            }
            if (caja) { caja.click(); marco = true; break; }
        }

        // 2) por estructura: buscar el input radio cuyo texto cercano sea el elegido
        if (!marco) {
            const cajas = Array.from(scope.querySelectorAll('.ui-radiobutton-box'));
            for (const caja of cajas) {
                const cont = caja.closest('td, tr, div');
                const txt = norm(cont && cont.textContent).slice(0, 12);
                if (txt.includes(respuesta === 'si' ? 'si' : 'no')) { caja.click(); marco = true; break; }
            }
        }

        // 3) último recurso: el orden del portal (Sí primero, No segundo)
        if (!marco) {
            const cajas = Array.from(scope.querySelectorAll('.ui-radiobutton-box'));
            const caja = respuesta === 'si' ? cajas[0] : cajas[1];
            if (caja) { caja.click(); marco = true; }
        }

        const btn = document.getElementById('frmFlujoDeclaracion:divBotonContinuarConfirmacion') ||
            Array.from(document.querySelectorAll('button')).find((b) => /^aceptar$/i.test(String((b.innerText || '').trim())));
        if (!btn) return marco;

        log.info(`🧾 [FIRMA CONTADOR] Respuesta: ${respuesta.toUpperCase()}${marco ? '' : ' (no encontré el radio, pulso Aceptar)'}`);
        if (typeof clickElement === 'function') clickElement(btn, 'Aceptar encuesta de firma de contador');
        else btn.click();
        await sleep(1200);

        // En cero: se envía sin firma (criterio legal confirmado); se avisa.
        if (modoFirma === 'auto-en-cero' || modoFirma === 'pendiente-en-cero') {
            log.info('🧾 [FIRMA] declaración en cero → enviada sin firma de contador (criterio confirmado).');
            if (window.sriAssistant && window.sriAssistant.showEliteToast) {
                window.sriAssistant.showEliteToast({
                    title: '🧾 Declaración en cero',
                    msg: 'Se envió sin firma de contador (sin movimiento). Queda registrado así.',
                    duration: 9000,
                });
            }
        }

        // La SAS no se marca «no firmada»: queda PENDIENTE de firma del contador.
        if (modoFirma === 'pendiente' && typeof marcarFirmaPendiente === 'function') {
            try {
                const stPer = await SafeStorage.get(['sri_target_period', 'auto_batch_period', 'workflowPeriod']);
                let perFirma = stPer.sri_target_period || stPer.auto_batch_period || '';
                if (!/^\d{4}-\d{2}$/.test(String(perFirma))) {
                    const wp = stPer.workflowPeriod;
                    if (wp && wp.year) perFirma = wp.year + '-' + String(Number(wp.monthIndex) + 1).padStart(2, '0');
                }
                await marcarFirmaPendiente(rucFirma, perFirma, nombreFirma);
            } catch (e) { /* no frena el flujo */ }
        }
        return true;
    } catch (e) {
        log.warn('🧾 [FIRMA CONTADOR] no se pudo responder: ' + (e && e.message));
        return false;
    }
}

function initDeclarationSuccessWatcher() {
    if (window.__sriDeclarationSuccessWatcherActive) return;
    window.__sriDeclarationSuccessWatcherActive = true;

    setInterval(async () => {
        // 🛑 Blindaje absoluto: Solo actuar si estamos dentro del wizard oficial de Formulario IVA
        if (typeof estaEnFormularioIva === 'function' && !estaEnFormularioIva()) return;

        // Encuesta de firma de contador: si aparece, se contesta y se sigue.
        if (await responderFirmaContadorSiAparece()) return;

        // Si todavía estamos editando casilleros o en selección de periodo, no es pantalla de éxito
        if (document.getElementById('concepto401') || document.getElementById('concepto500') || document.getElementById('frmFlujoDeclaracion:calPeriodo')) {
            return;
        }

        // ⚡ PERF: textContent en vez de innerText
        // ⚡ PERF: textContent en vez de innerText
        const bodyText = (document.body?.textContent || '').toLowerCase();
        const successPanel = document.getElementById('panelSinValorAPagar');
        const printBtn = document.getElementById('frmFlujoDeclaracion:btnDescargarComprobante');
        const hasImprimirBtn = (printBtn && esVisible(printBtn)) || Array.from(document.querySelectorAll('span.ui-button-text, button')).some(span => {
            const txt = (span.textContent || '').trim().toUpperCase();
            return txt === 'IMPRIMIR' || txt.includes('IMPRIMIR COMPROBANTE');
        });

        const isSuccessPage = !!successPanel || (hasImprimirBtn && (
            bodyText.includes('declaración procesada') ||
            bodyText.includes('su declaración ha sido procesada') ||
            bodyText.includes('declaracion enviada con exito') ||
            bodyText.includes('comprobante de declaracion') ||
            bodyText.includes('imprimir comprobante') ||
            bodyText.includes('declaración enviada') ||
            bodyText.includes('cep #')
        ));

        if (isSuccessPage) {
            // 🛡️ Si el cierre automático ya está en curso o ya sincronizó esta
            // declaración, el vigía NO debe repetir descarga, sync ni logout.
            // Antes se duplicaba todo: dos «Descargar comprobante», dos POST y
            // un segundo cierre de sesión sobre la misma declaración.
            const cierreAuto = window.__sriCierreAutomaticoEnCurso;
            const syncEnCurso = window.__sriSyncEnCurso;
            const haceNada = (marca) => typeof marca === 'number' && Date.now() - marca < 90000;

            if (haceNada(cierreAuto) || syncEnCurso) {
                if (!window.__sriWatcherDuplicadoAvisado) {
                    window.__sriWatcherDuplicadoAvisado = true;
                    log.debug('⏭️ [SRI WATCHER] El cierre automático ya tomó esta declaración; no se duplica.');
                }
                return;
            }

            const state = await SafeStorage.get(['declaration_synced_flag']);
            if (!state.declaration_synced_flag) {
                await SafeStorage.set({ declaration_synced_flag: true });
                log.debug('🎉 [SRI WATCHER] ¡Pantalla de confirmación de declaración detectada!');
                // Cierre POST-ENVÍO (la declaración ya fue aceptada por el SRI).
                if (window.sriAssistant && typeof window.sriAssistant.finalizarPostEnvioSRI === 'function') {
                    await window.sriAssistant.finalizarPostEnvioSRI();
                }
            }
        }
    }, 2000);
}
// 💤 El vigía del post-envío sólo corre si la extensión está despierta. Si
// declarás a mano sin despertarla, el 🧾 la baja después igual.
extensionDespierta().then((d) => { if (d) initDeclarationSuccessWatcher(); });

/**
 * Si el SRI ya tiene sesión abierta (aunque el usuario haya entrado a mano),
 * se anota un acceso ✅ en la auditoría y se deja `ultimo_ingreso` en la ficha.
 * Dedupe de 30 min por RUC para no llenar la auditoría.
 */
function initSesionAbiertaWatcher() {
    if (window.__sriSesionAbiertaWatcher) return;
    window.__sriSesionAbiertaWatcher = true;
    const revisar = async () => {
        try {
            if (typeof _sriYaAdentro !== 'function' || !_sriYaAdentro()) return;
            if (typeof _sriEnLogin === 'function' && _sriEnLogin()) return;
            const info = (window.sriAssistant && typeof window.sriAssistant.extractClientInfo === 'function')
                ? window.sriAssistant.extractClientInfo() : {};
            const ruc = String(info.ruc || '').replace(/\D/g, '');
            if (ruc.length !== 13) return;
            const st = await SafeStorage.get(['sc_ultima_sesion_auditada']);
            const prev = st.sc_ultima_sesion_auditada || {};
            if (prev.ruc === ruc && Date.now() - Number(prev.cuando || 0) < 30 * 60 * 1000) return;
            await SafeStorage.set({ sc_ultima_sesion_auditada: { ruc, cuando: Date.now() } });
            await SriLoginAuditoria.registrar('sesion_abierta', { ruc, nombre: info.name || '', motivo: 'Sesión abierta detectada en el portal (entrada manual o previa)', sesionAbierta: true });
            if (typeof marcarSesionDetectada === 'function') await marcarSesionDetectada(ruc, info.name || '');
        } catch (e) { /* no frena nada */ }
    };
    setTimeout(revisar, 4000);
    setInterval(revisar, 60000);
}
extensionDespierta().then((d) => { if (d) initSesionAbiertaWatcher(); });

// HELPER: ENCONTRAR BOTÓN ACEPTAR/ENVIAR PRINCIPAL EN EL RESUMEN (NO DIÁLOGOS OCULTOS)
function findAceptarBtnOnSummary() {
    // Solo relevante dentro del formulario IVA
    if (typeof estaEnFormularioIva === 'function' && !estaEnFormularioIva()) return null;

    // 1. CONFIRMADO DOM REAL (03-sep-2026): id="frmFlujoDeclaracion:divBotonContinuarConfirmacion"
    const confirmedBtn = document.getElementById('frmFlujoDeclaracion:divBotonContinuarConfirmacion');
    if (confirmedBtn && esVisible(confirmedBtn) && !confirmedBtn.closest('.ui-dialog, .ui-helper-hidden')) {
        log.debug('🎯 [SUMMARY SEARCH] Botón oficial Aceptar/Enviar localizado por ID confirmado:', confirmedBtn);
        return confirmedBtn;
    }

    // 2. Buscar botón verde principal 'green-btn' en la página de resumen
    const greenBtn = document.getElementById('frmFlujoDeclaracion:btnAceptar') ||
                     document.getElementById('frmFlujoDeclaracion:btnEnviar') ||
                     document.querySelector('button[id*="btnAceptar"]') ||
                     document.querySelector('button[id*="btnEnviar"]');

    if (greenBtn && esVisible(greenBtn) && !greenBtn.closest('.ui-dialog, .ui-helper-hidden')) {
        const btnTxt = (greenBtn.innerText || greenBtn.textContent || '').toLowerCase();
        if (!btnTxt.includes('borrador')) {
            log.debug('🎯 [SUMMARY SEARCH] Botón principal Aceptar localizado por ID secundario:', greenBtn);
            return greenBtn;
        }
    }

    // 2. Búsqueda por texto "Aceptar" / "Enviar" en botones o spans, ignorando modales/diálogos ocultos
    // soloDelPortal: si no, el «Aceptar» que encuentra puede ser un botón
    // nuestro y el cierre se dispara contra la propia interfaz.
    const elements = soloDelPortal(document.querySelectorAll('button, a.ui-button, div.ui-button, span.ui-button-text, span[class*="ui-button"]'));
    for (const el of elements) {
        if (!esVisible(el)) continue;
        const txtRaw = (el.innerText || el.textContent || '').trim().toLowerCase();
        if (txtRaw.includes('borrador')) continue;
        const btn = el.closest('button, a, div[class*="button"]') || el;

        // Ignorar botones dentro de modales o diálogos ocultos
        if (btn.closest('.ui-dialog, .ui-helper-hidden, [style*="display: none"]')) continue;

        // Ignorar botones cuyo onclick sea esconder un diálogo (ej: PF('...').hide())
        const onclickAttr = btn.getAttribute('onclick') || '';
        if (onclickAttr.includes('.hide()')) continue;

        const txt = (el.innerText || el.textContent || '').trim().toLowerCase();
        if (txt === 'aceptar' || txt === 'enviar' || txt === 'aceptar y enviar' || txt === 'firmar y enviar') {
            if (btn && esVisible(btn)) return btn;
        }
    }
    return null;
}

// El watcher automático del resumen se eliminó el 05-sep-2026.
//
// Era un setInterval que buscaba «Aceptar»/«Enviar» —incluso por texto— y
// lo pulsaba tras 3 segundos, sin mirar saldo, mensajes, ni si la
// declaración era SUSTITUTIVA. Nunca se llegó a llamar, pero el envío tiene
// UN solo camino y es ejecutarCierreMagico(), que sí cumple el contrato de
// la §4: resumen de verdad + saldo leído en cero + mensajes limpios + no
// sustitutiva. Ver .agents/AGENTS.md.

// AUTO-DESMISSER DE DIÁLOGOS DE ADVERTENCIA Y VALIDACIONES NORMALES DEL SRI (SOLO BAJO DEMANDA)
async function autoDismissSriWarnings() {
    // Helper: encuentra el botón Aceptar/Continuar dentro de un contenedor de diálogo
    function findAceptarInContainer(container) {
        // ⚠️ Nada de getElementById global acá: buscaba en TODO el documento e
        // ignoraba el diálogo actual, así que podía devolver el botón de otro
        // modal. Se busca SIEMPRE dentro del contenedor recibido.
        //
        // Y primero los ids semánticos: los j_idt* son autogenerados por JSF y
        // cambian entre corridas (947 en una traza de Burp, 946 en otra), así
        // que valen como pista, nunca como ancla.
        const porIdSemantico = container.querySelector(
            'button[id*="btnAceptar"], button[id*="btnContinuar"], button[id*="btnSi"], button[id*="btnConfirmar"], button[id*="confirm"]'
        );
        if (esVisible(porIdSemantico)) return porIdSemantico;

        // Segundo: buscar por texto en botones y spans (incluye ui-c, ui-button-text)
        const candidates = Array.from(container.querySelectorAll('button, a[class*="ui-button"], span.ui-button-text, span[class*="ui-button-text"]'));
        for (const el of candidates) {
            const txt = (el.innerText || el.textContent || '').trim().toLowerCase();
            if (txt === 'aceptar' || txt === 'continuar' || txt === 'sí' || txt === 'si' || txt === 'aceptar y continuar') {
                const btn = el.closest('button, a, div[class*="button"]') || el;
                if (btn && getComputedStyle(btn).display !== 'none') return btn;
            }
        }
        return null;
    }

    // Buscar SOLO en diálogos modales verdaderamente visibles (NO panelDialogos que es persistente)
    const dialogs = Array.from(document.querySelectorAll(
        'div#dlgConfirmacionEnvioFormulario, div.ui-dialog, div.ui-confirm-dialog, div[id*="dlgAdvertencia"], div[id*="dlgValidacion"]'
    )).filter(d =>
        // ELITE FIX: No usar offsetParent para dialogos, ya que en Chrome position:fixed => offsetParent null
        getComputedStyle(d).display !== 'none' &&
        getComputedStyle(d).visibility !== 'hidden' &&
        !d.classList.contains('ui-helper-hidden')
    );

    for (const dlg of dialogs) {
        // ELITE v13.0: Análisis Inteligente de Advertencias
        const textContent = (dlg.textContent || '').toUpperCase();
        
        // Si hay una lista de mensajes, analizarlos
        const mensajes = Array.from(dlg.querySelectorAll('li.estiloItemsMensajes, .ui-messages-warn-detail, .ui-messages-error-detail'));
        let esSeguro = true;

        if (mensajes.length > 0) {
            // Verificar si todos los mensajes son inofensivos (ej. Casillero 625)
            const todosInofensivos = mensajes.every(m => {
                const txt = m.textContent.toUpperCase();
                return txt.includes('CASILLERO 625') || txt.includes('FACULTAD DETERMINADORA') || txt.includes('CRÉDITO TRIBUTARIO NO HAYA SUPERADO LOS 5 AÑOS');
            });
            if (!todosInofensivos) {
                log.warn('⚠️ [SRI ELITE] Advertencia crítica detectada. Requiere revisión humana:', mensajes.map(m => m.textContent));
                esSeguro = false;
            }
        } else if (textContent.includes('ERROR') || textContent.includes('INCONSISTENCIA')) {
            esSeguro = false;
        }

        if (esSeguro) {
            const confirmBtn = findAceptarInContainer(dlg);
            if (confirmBtn) {
                log.info('✅ [SRI DISMISS] Clickeando "Aceptar" en diálogo SRI seguro:', confirmBtn);
                if (typeof clickElement === 'function') clickElement(confirmBtn, 'Aceptar Advertencia Modal SRI');
                else confirmBtn.click();
                await sleep(500);
            }
        }
    }
}

// AL CARGAR EL SCRIPT (RECARGA DE PAGINA)
