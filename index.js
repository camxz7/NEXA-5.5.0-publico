const dns = require("dns");
dns.setDefaultResultOrder("ipv4first");

const cfg = require("./config/config");

const {
  default: makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  DEFAULT_CONNECTION_CONFIG,
} = require("@whiskeysockets/baileys");

const qrcode = require("qrcode-terminal");
const path   = require("path");
const fs     = require("fs");
const http   = require("http");

if (require.main === module) {
  require("./commands/multimedia/estadoYoutube").informarYoutubeAlArrancar(cfg.YTDLP_COOKIES_FILE);
  try {
    const soltar = require("./utils/bloqueoInstancia").bloquear(path.join(__dirname, "data"));
    process.once("exit", () => {
      try { soltar(); } catch { process.exitCode = 1; }
    });
    if (require("./database/respaldo").pendienteRestauracion()) {
      throw new Error("Hay una restauración interrumpida. Revisa el resguardo antes de iniciar Nexa.");
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

// ── Bases de datos
const { loadDB, saveDB, getGrupo, iniciarBackups, registrarHistorial } = require("./database/db");
const dbm = require("./database/dbManager");

// ── Utilidades
const logger  = require("./utils/logger");
const { jidNumero, formatDuracion, formatoFecha, contieneLink, MAX_TEXTO_ANTILINK, contienePalabraProhibida } = require("./utils/helpers");
const { invalidar } = require("./utils/adminCache");

// ── Middlewares
const { esOwnerAsync, esAdmin2Async, limpiarNumero, destinosOwner } = require("./middlewares/owner");
const { esAdmin } = require("./utils/adminCache");
const { coincide, coincideEnLista, claveCuota } = require("./utils/jid");

// ── Imágenes
const images = require("./config/images");

// ── Módulos de comandos
const cmdMod       = require("./commands/moderacion");
const cmdProt      = require("./commands/proteccion");
const cmdAdmin     = require("./commands/admin");
const cmdAuto      = require("./commands/automatizacion");
const cmdStats     = require("./commands/estadisticas");
const cmdComunidad = require("./commands/comunidad");
const cmdEventos   = require("./commands/eventos");
const cmdMods      = require("./commands/moderadores");
const cmdOwnerSys  = require("./commands/owner");
const cmdAdminAlias= require("./commands/admin_aliases");
const cmdIA         = require("./commands/ia");
const cmdMultimedia = require("./commands/multimedia");
const cmdJuegos      = require("./commands/juegos");
const cmdAcademico   = require("./commands/academico");
const cmdSugerencias = require("./commands/sugerencias");
const { verificarCooldown } = require("./utils/cooldown");
const { envolverLogger } = require("./utils/baileysLogger");
const { participantesEvento, prepararMensaje, prepararEdicion, indexarParticipanteDeMensaje } = require("./utils/mensajeWhatsApp");
const { identidadChatPrivado } = require("./utils/chatPrivado");
const { ownerEnPrivado } = require("./utils/operacionPrivada");
const { informarFalloComando, comandoParaLog, mensajeErrorComando } = require("./utils/errores");
const { respuestaComandoNoResuelto } = require("./utils/comandosNoResueltos");
const { leerMenu, generarMenu: formatearMenu } = require("./utils/menuComandos");
const { solicitarCodigoSiAplica, verificarCredencialesLocales, retirarVinculacionProvisional } = require("./utils/vinculacion");

// Proveedores de IA (solo para mostrar estado en el menú)
const provGroq   = require("./providers/groq");
const provGrok    = require("./providers/grok");
const provGemini  = require("./providers/gemini");
const provGlm     = require("./providers/glm");

// Asegurar carpetas
for (const d of ["data","backups","logs","auth","database",
                  "assets/gestures","assets/profile","assets/system"]) {
  fs.mkdirSync(path.join(__dirname, d), { recursive: true });
}

// Inicializar sistemas
dbm.init();

// Verificar imágenes al arrancar
images.verificarImagenes();

let db        = loadDB();
const startTime = Date.now();
const botActivoRef = cmdOwnerSys.botActivoRef;

// Trackers en memoria
const floodTracker = new Map();
const { crearRegistroAlbumes, ambitoAlbum } = require("./utils/antifloodAlbumes");
const avisosFlood = new Map();
const registroAlbumes = crearRegistroAlbumes(cfg.FLOOD_VENTANA_MS);
const spamTracker  = new Map();
const VENTANA_SPAM = 60000;
const mensajesVistos = new Map();

function esRepetido(tipo, from, sender, id, variante = "") {
  if (!id) return false;
  const clave = JSON.stringify([tipo, from, sender, id, variante]);
  const ahora = Date.now();
  const previo = mensajesVistos.get(clave);
  if (previo !== undefined && ahora - previo < 120000) return true;
  mensajesVistos.delete(clave);
  mensajesVistos.set(clave, ahora);
  if (mensajesVistos.size > 10000) mensajesVistos.delete(mensajesVistos.keys().next().value);
  return false;
}
function contarEnVentana(tracker, clave, limite) {
  const ahora = Date.now();
  const eventos = (tracker.get(clave) || []).filter((ts) => ahora - ts < cfg.FLOOD_VENTANA_MS);
  eventos.push(ahora);
  tracker.set(clave, eventos.slice(-limite));
  return eventos.length > limite;
}

setInterval(() => {
  const ahora = Date.now();
  for (const [k, ts] of mensajesVistos) if (ahora - ts >= 120000) mensajesVistos.delete(k);
  for (const [k, tiempos] of floodTracker) if (ahora - tiempos.at(-1) >= cfg.FLOOD_VENTANA_MS) floodTracker.delete(k);
  for (const [k, ts] of avisosFlood) if (ahora - ts >= cfg.FLOOD_VENTANA_MS) avisosFlood.delete(k);
  registroAlbumes.limpiar(ahora);
  for (const [k, previo] of spamTracker) if (ahora - previo.ts >= VENTANA_SPAM) spamTracker.delete(k);
}, 60000).unref();

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 📋 MENÚ v4
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function generarMenu(seccion = "", opciones = {}) {
  const estado = (p) => p.habilitado ? "🟢" : "🔴";
  const proveedores = seccion === "ia"
    ? `Proveedores: ${estado(provGroq)}Groq ${estado(provGrok)}Grok ${estado(provGemini)}Gemini ${estado(provGlm)}GLM`
    : "";
  return formatearMenu(seccion, { ...opciones, version: cfg.VERSION, proveedores });
}

function comandoVisibleEnGrupoRestringido(texto) {
  const t = String(texto ?? "").trim().toLowerCase();
  return ["!ayuda", "!ping", "!version"].includes(t) || Boolean(leerMenu(t));
}

const AYUDA = `💡 *Ayuda — Nexa Completo v${cfg.VERSION}*

*Primeros pasos:*
1. Agrega tus API keys de IA en el .env (opcional)
2. Usa !preguntas: tu pregunta para hablar con la IA
3. Usa !menu para ver el resumen y !menu grupos para abrir un apartado

*Comandos de diagnóstico:*
• !soyowner — Verificar si eres el creador
• !debug owner — Verificar tu identificación
• !proveedor — Ver qué IAs están activas

*Soporte:*
• !numero admin — contacto público, si está configurado`;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🚀 INICIO
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// ── Reconexión (Fase 2A) ────────────────────────────────────────────────
// Un único reintento activo, cierre del socket anterior, backoff creciente con
// tope (5s → 10s → 20s → 40s → 60s → 60s…), sin reintento tras logout (401) ni
// sesión reemplazada (440), y recuperación si falla el propio reintento.
const RECONEXION        = { BASE_MS: 5000, MAX_MS: 60000 };
const COD_LOGGED_OUT    = DisconnectReason.loggedOut ?? 401;
const COD_REEMPLAZADA   = DisconnectReason.connectionReplaced ?? 440;
const COD_TIEMPO_AGOTADO = DisconnectReason.timedOut ?? 408;
const VINCULACION = { LIMITE: 5, VENTANA_MS: 60_000, PAUSA_RONDA_MS: 30_000 };
const intentosVinculacion = { qr: 0, codigo: 0 };
let esperaVinculacion = null;
let sockActual      = null;   // único socket vigente
let reintentoActivo = null;   // { timer } del único reintento programado
let intentosFallidos = 0;     // se reinicia al abrir conexión
let detenido        = false;  // true tras 401/440: no hay reintentos automáticos
let cerrando = false;
let listo = false;
let algunaVezListo = false;
let fallarArranque = null;
const operaciones = new Set();
const guardadosCredenciales = new Set();
let arrancando      = false;  // guardia de reentrada de la creación del socket

function esperaReintento(intento) {
  return Math.min(RECONEXION.BASE_MS * 2 ** (intento - 1), RECONEXION.MAX_MS);
}

function cancelarReintento() {
  if (reintentoActivo) { clearTimeout(reintentoActivo.timer); reintentoActivo = null; }
}

function cancelarEsperaVinculacion() {
  if (esperaVinculacion !== null) clearTimeout(esperaVinculacion);
  esperaVinculacion = null;
}

function reiniciarContadoresVinculacion() {
  intentosVinculacion.qr = 0;
  intentosVinculacion.codigo = 0;
}

// Quita los listeners del socket y lo cierra. Tolerante: nunca lanza.
let notificandoCorrupcion = false;
async function avisarCorrupcion(sock) {
  if (!listo || sock !== sockActual || notificandoCorrupcion) return;
  const { avisosCorrupcion, avisoEntregado } = require("./utils/jsonSeguro");
  const avisos = avisosCorrupcion();
  if (!avisos.length) return;
  notificandoCorrupcion = true;
  try {
    const owners = destinosOwner();
    if (!owners.length) return;
    for (const [archivo, aviso] of avisos) {
      if (!listo || sock !== sockActual) break;
      await sock.sendMessage(owners[0], { text: "⚠️ " + aviso + " Revisa el almacenamiento de Nexa." });
      avisoEntregado(archivo, aviso);
    }
  } catch (error) { logger.error("No se pudo notificar corrupción al Owner", error); }
  finally { notificandoCorrupcion = false; }
}

function cerrarSocket(sock) {
  if (!sock) return;
  try { sock.ev?.removeAllListeners?.(); } catch (e) { logger.error("cerrarSocket: removeAllListeners", e); }
  try { sock.end?.(undefined); }          catch (e) { logger.error("cerrarSocket: end", e); }
}

function programarReintento(motivo, pausaVinculacion = null) {
  if (cerrando || detenido || reintentoActivo) return;           // un único reintento activo
  if (pausaVinculacion === null && !algunaVezListo && fallarArranque && intentosFallidos >= cfg.ARRANQUE_MAX_REINTENTOS) {
    logger.error("Agotado el límite de reintentos del arranque inicial");
    fallarArranque();
    return;
  }
  if (pausaVinculacion === null) intentosFallidos++;
  const espera = pausaVinculacion ?? esperaReintento(intentosFallidos);
  const detalle = pausaVinculacion === null ? `intento ${intentosFallidos}, ` : "";
  logger.info(`🔄 Reconectando en ${espera / 1000}s (${detalle}${motivo || "conexión"})...`);
  const token = {};
  token.timer = setTimeout(async () => {
    if (reintentoActivo !== token) return;           // temporizador cancelado u obsoleto
    reintentoActivo = null;
    try { await iniciarConexion(); }
    catch (e) {
      logger.crash("Falló el reintento de conexión", e);
      if (e.code === "NEXA_AUTH_INVALIDA") { detenido = true; fallarArranque?.(); return; }
      programarReintento("falló el reintento");
    }
  }, espera);
  reintentoActivo = token;
}

function manejarCierre(code) {
  listo = false;
  if (code === COD_LOGGED_OUT || code === COD_REEMPLAZADA) {
    detenido = true;
    cancelarReintento();
    cerrarSocket(sockActual);
    sockActual = null;
    if (code === COD_LOGGED_OUT) {
      logger.info("🚪 Sesión cerrada (401): no se reintenta.");
      console.log("🚪 Sesión cerrada. Borra 'auth' y reinicia.");
    } else {
      logger.info("⛔ Sesión reemplazada (440): no se reintenta.");
      console.log("⛔ Sesión reemplazada (440): otra instancia está usando esta sesión de WhatsApp. " +
                  "Nexa NO reintentará. Cierra la otra instancia y reinicia Nexa.");
    }
    if (!algunaVezListo && fallarArranque) fallarArranque();
    return;
  }
  programarReintento(`código ${code ?? "desconocido"}`);
}

async function iniciarConexion() {
  if (arrancando || cerrando) return;
  arrancando = true;
  try { await crearSocket(); }
  finally { arrancando = false; }
}

// Arranque explícito (reinicia el estado de reconexión).
async function startBot() {
  detenido = false; intentosFallidos = 0;
  cancelarReintento();
  reiniciarContadoresVinculacion();
  return iniciarConexion();
}

function escucharOperacion(sock, evento, ejecutar, escriturasCredenciales = null) {
  sock.ev.on(evento, async (datos) => {
    if (cerrando || sock !== sockActual) return;
    const tarea = Promise.resolve().then(() => ejecutar(datos));
    operaciones.add(tarea);
    escriturasCredenciales?.add(tarea);
    try { await tarea; }
    catch (error) { logger.error("Error en " + evento, error); }
    finally { operaciones.delete(tarea); escriturasCredenciales?.delete(tarea); void avisarCorrupcion(sock); }
  });
}

async function crearSocket() {
  cancelarReintento();
  cancelarEsperaVinculacion();
  const previo = sockActual; sockActual = null; listo = false;
  cerrarSocket(previo);                                // nunca dos sockets vivos

  if (guardadosCredenciales.size) await Promise.allSettled([...guardadosCredenciales]);
  if (cerrando) return;
  const directorioAuth = path.join(__dirname, "auth");
  verificarCredencialesLocales(directorioAuth);
  const { state, saveCreds } = await useMultiFileAuthState(directorioAuth);
  if (retirarVinculacionProvisional(state.creds)) await saveCreds();
  const { version }          = await fetchLatestBaileysVersion();
  if (cerrando) return;

  // Logger por defecto de Baileys, pero con los Error serializados con mensaje y pila (ver utils/baileysLogger.js).
  const loggerBaileys = DEFAULT_CONNECTION_CONFIG?.logger ? envolverLogger(DEFAULT_CONNECTION_CONFIG.logger) : null;
  const sock = makeWASocket({
    auth: state, version,
    browser: ["Windows", "Chrome", "120.0.0"],
    syncFullHistory: false, printQRInTerminal: false, qrTimeout: VINCULACION.VENTANA_MS,
    ...(loggerBaileys ? { logger: loggerBaileys } : {}),
  });
  sockActual = sock;
  let codigoIntentado = false, codigoPendiente = false, codigoMostrado = false;
  let vinculacionAceptada = false, conexionCerrada = false;
  let qrReciente = null, ultimoQRMostrado = null, metodoMostrado = null;

  escucharOperacion(sock, "creds.update", saveCreds, guardadosCredenciales);

  const puedeVincular = () => !cerrando && !detenido && sock === sockActual && !listo &&
    !conexionCerrada && !vinculacionAceptada && !state.creds?.registered && !state.creds?.account;
  function renovarVinculacion() {
    if (!puedeVincular() || !metodoMostrado) return;
    cancelarEsperaVinculacion();
    const agoto = intentosVinculacion[metodoMostrado] >= VINCULACION.LIMITE;
    if (agoto) {
      logger.info(`Vinculación: se agotaron ${VINCULACION.LIMITE} ${metodoMostrado === "qr" ? "QR" : "códigos"}. Reiniciando el ciclo.`);
      reiniciarContadoresVinculacion();
    }
    sockActual = null;
    cerrarSocket(sock);
    programarReintento("vinculación sin completar", agoto ? VINCULACION.PAUSA_RONDA_MS : RECONEXION.BASE_MS);
  }
  function registrarVinculacion(metodo) {
    if (!puedeVincular() || intentosVinculacion[metodo] >= VINCULACION.LIMITE) return false;
    const n = ++intentosVinculacion[metodo];
    metodoMostrado = metodo;
    logger.info(`Vinculación ${metodo === "qr" ? "QR" : "por código"}: intento ${n}/${VINCULACION.LIMITE}`);
    if (metodo === "codigo" || n === VINCULACION.LIMITE) {
      cancelarEsperaVinculacion();
      esperaVinculacion = setTimeout(renovarVinculacion, VINCULACION.VENTANA_MS);
    }
    return true;
  }
  function mostrarQR() {
    if (!qrReciente || qrReciente === ultimoQRMostrado || codigoPendiente || codigoMostrado ||
        !registrarVinculacion("qr")) return;
    ultimoQRMostrado = qrReciente;
    console.log("\n📱 Escanea el QR:\n");
    qrcode.generate(qrReciente, { small: true });
  }
  async function pedirCodigo(numero) {
    codigoIntentado = codigoPendiente = true;
    let mensajeCodigo;
    const resultado = await solicitarCodigoSiAplica({ sock, estado: state, numeroCrudo: numero,
      log: (mensaje) => { mensajeCodigo = mensaje; },
      error: (mensaje) => { if (puedeVincular()) console.error(mensaje); } });
    codigoPendiente = false;
    if (!puedeVincular()) return;
    if (resultado === "codigo") {
      if (registrarVinculacion("codigo")) {
        codigoMostrado = true;
        console.log(mensajeCodigo);
      }
    } else mostrarQR();
  }
  sock.ev.on("connection.update", ({ connection, qr, lastDisconnect, isNewLogin }) => {
    if (cerrando || sock !== sockActual) return;
    if (isNewLogin || connection === "open") {
      vinculacionAceptada = true;
      cancelarEsperaVinculacion();
      reiniciarContadoresVinculacion();
      intentosFallidos = 0;
    }
    if (qr && puedeVincular()) {
      qrReciente = qr;
      const numero = process.env.NEXA_PAIRING_NUMBER;
      if (numero && !codigoIntentado && intentosVinculacion.codigo < VINCULACION.LIMITE) {
        void pedirCodigo(numero).catch(() => {
          codigoPendiente = false;
          if (!puedeVincular()) return;
          logger.warn("Error inesperado al solicitar el código de vinculación. Se usará el QR.");
          mostrarQR();
        });
      } else mostrarQR();
    }
    if (connection === "open") {
      listo = true;
      void avisarCorrupcion(sock);
      algunaVezListo = true;
      cancelarReintento();
      logger.info(`✅ Nexa Completo v${cfg.VERSION} activa 👑`);
      console.log(`✅ Nexa Completo v${cfg.VERSION} activa 👑`);
    }
    if (connection === "close") {
      const codigo = lastDisconnect?.error?.output?.statusCode;
      cancelarEsperaVinculacion();
      if (puedeVincular() && metodoMostrado && codigo !== COD_LOGGED_OUT && codigo !== COD_REEMPLAZADA &&
          (codigo === COD_TIEMPO_AGOTADO || intentosVinculacion[metodoMostrado] >= VINCULACION.LIMITE)) {
        renovarVinculacion();
      } else {
        conexionCerrada = true;
        manejarCierre(codigo);
      }
    }
  });

  // ── Participantes (bienvenida / despedida / antiraid) ─────────────────
  escucharOperacion(sock, "group-participants.update", async ({ id, participants, action }) => {
    if (sock !== sockActual || typeof id !== "string" || !id.endsWith("@g.us")) return;
    try {
      invalidar(id);
      try { dbm.registrarGrupoObservado(id); } catch (error) { logger.error("Registro de grupo", error); }
      const ids = participantesEvento(participants).filter((p) => ![sock.user?.id, sock.user?.lid].some((bot) => coincide(bot, p)));
      if (!ids.length) return;
      const cfg2 = dbm.getGrupo(id);
      if (action === "add" && cfg2.antiraid) {
        const grupo = getGrupo(db, id);
        const hasta = Date.now() + cfg.ANTIRAID_DURACION_S * 1000;
        let silenciados = 0;
        for (const p of ids) {
          if (await esOwnerAsync(sock, p, id) || await esAdmin2Async(sock, p, id) ||
              await cmdMods.esModAsync(sock, p, id) || await esAdmin(sock, id, p)) continue;
          if (Object.entries(grupo.silenciados).some(([id, silencio]) => coincide(id, p) &&
              (silencio.hasta === null || silencio.hasta > Date.now()))) continue;
          grupo.silenciados[p] = { hasta, origen: "antiraid" };
          silenciados++;
        }
        if (silenciados) {
          saveDB(db, true);
          await sock.sendMessage(id, { text: `🛡️ *Antiraid activo.* Nuevos miembros silenciados por ${Math.round(cfg.ANTIRAID_DURACION_S/60)} min.` });
        }
      }
      await cmdEventos.manejarParticipantes(id, ids, action, sock, false);
    } catch (e) { logger.error("Error participantes", e); }
  });

  // Las ediciones aplican moderación, sin volver a despachar comandos.
  escucharOperacion(sock, "messages.update", async (cambios) => {
    for (const { key, update } of Array.isArray(cambios) ? cambios : []) {
      if (!botActivoRef.activo) return;
      const from = key?.remoteJid, sender = key?.participant;
      if (sock !== sockActual || !from?.endsWith("@g.us") || !key.id || key.fromMe ||
          !identidadChatPrivado(sender, sender)) continue;
      const recibido = prepararEdicion(update?.message);
      if (!recibido) continue;
      indexarParticipanteDeMensaje(key);
      if (esRepetido("edicion", from, claveCuota(sender), key.id,
        JSON.stringify([recibido.textoProteccion, recibido.enlaceNativo, recibido.incompleto]))) continue;
      const isOwner = await esOwnerAsync(sock, sender, from);
      const exento = isOwner || await esAdmin2Async(sock, sender, from) || await cmdMods.esModAsync(sock, sender, from);
      if (!botActivoRef.activo) return;
      await aplicarProteccion({ sock, msg: { key, message: recibido.contenido }, from, sender, recibido,
        send: (text, opts = {}) => sock.sendMessage(from, { text, ...opts }), isOwner, exento, edicion: true });
    }
  });

  // ── Mensajes ──────────────────────────────────────────────────────────
  escucharOperacion(sock, "messages.upsert", async ({ messages, type }) => {
    if (sock !== sockActual || type !== "notify") return;

    for (const original of messages || []) {
      if (cerrando || sock !== sockActual) return;
      try {
      if (!original?.message || !original.key || original.key.fromMe) continue;
      const recibido = prepararMensaje(original.message);
      if (!recibido) continue;
      const msg = { ...original, message: recibido.contenido };
      const text = recibido.texto;
      const from = msg.key.remoteJid;
      if (typeof from !== "string" || !from) continue;
      const esGrupo = from.endsWith("@g.us");
      const sender = msg.key.participant || (esGrupo ? null : from);
      if (!sender || (esGrupo ? !identidadChatPrivado(sender, sender) : !identidadChatPrivado(from, sender))) continue;

      if (esGrupo) indexarParticipanteDeMensaje(msg.key);
      if (esRepetido("mensaje", from, claveCuota(sender), msg.key.id)) continue;

      // ── Detección de owner con limpieza de número ─────────────────────
      // BUG RESUELTO: antes solo comparaba contra cfg.ADMIN2 (un número),
      // ignorando que ADMIN2 también puede escribir desde un LID. esAdmin2
      // (en middlewares/owner.js) ya revisa admin2_phones Y admin2_lids.
      const isOwner  = await esOwnerAsync(sock, sender, from);
      const isAdmin2 = await esAdmin2Async(sock, sender, from);
      const esModGlobal = !isOwner && !isAdmin2 && await cmdMods.esModAsync(sock, sender, from);
      const exento = isOwner || isAdmin2 || esModGlobal;

      const baneado = !isOwner && await cmdMod.estaBaneado(db, sock, from, sender);
      if (!botActivoRef.activo && !isOwner) continue;

      const send = (txt, opts = {}) => sock.sendMessage(from, { text: txt, ...opts });

      // ── Estadísticas y protección ─────────────────────────────────────
      // Nota: se ejecuta incluso sin `text` (ej: una nota de voz no tiene
      // texto) porque !antiaudio necesita revisar mensajes de audio.
      if (esGrupo) {
        try { dbm.registrarGrupoObservado(from); } catch (error) { logger.error("Registro de grupo", error); }
        if (text && !baneado) dbm.registrarMensaje(from, sender);
        try {
          const moderado = await aplicarProteccion({ sock, msg, from, sender, recibido, send, isOwner, exento });
          if (moderado) continue;
        } catch (e) { logger.error("Error protección", e); if (e.code === "NEXA_JSON_CORRUPTO") continue; }
        if (baneado) continue;
        if (text) registrarActividadLocal(from, sender);
      }

      if (baneado || !text) continue;
      const t = text.toLowerCase().trim();

      // ── Permisos ──────────────────────────────────────────────────────
      const esAdminGrupo = esGrupo && await esAdmin(sock, from, sender);
      if (cerrando || sock !== sockActual) return;
      const tienePermisoAdmin = isOwner || isAdmin2 || esAdminGrupo || esModGlobal;

      // ── Modo mantenimiento: solo el creador puede usar el bot ──────────
      if (cmdOwnerSys.getMantenimiento() && !isOwner) {
        if (t.startsWith("!")) await send("🟡 *Nexa está en mantenimiento.* Vuelve más tarde.");
        continue;
      }

      // En grupos, verificar si el bot puede responder
      if (esGrupo && !exento) {
        const cfg2 = dbm.getGrupo(from);
        if (cfg2.adminsOnly && !esAdminGrupo && !esModGlobal) {
          if (t.startsWith("!") && !comandoVisibleEnGrupoRestringido(t)) continue;
        }
      }

      try {
        // Todos los comandos comparten la cuota. Los diagnósticos de identidad
        // conservan su propio límite y el Owner mantiene la exención histórica.
        if (!isOwner && (t.startsWith("!") || t === "nexa") && !/^!(?:soyowner|debug\s+(?:owner|permisos))$/.test(t)) {
          const cd = verificarCooldown(sender);
          if (!cd.ok) { await send(cd.mensaje); continue; }
        }

        // ── MENÚ Y AYUDA ──────────────────────────────────────────────
        const menu = leerMenu(t);
        if (menu) {
          const ownerPrivado = !esGrupo && isOwner && await ownerEnPrivado(sock, from, sender, isOwner);
          await send(generarMenu(menu.seccion, { ownerPrivado }));
          continue;
        }
        if (t === "!ayuda") { await send(AYUDA); continue; }

        // ── UTILIDADES ─────────────────────────────────────────────────
        if (t === "!ping") {
          const ini = Date.now(); await send("🏓 Calculando...");
          await send(`🏓 *Pong!* ${Date.now() - ini}ms`); continue;
        }
        if (t === "!uptime") { await send(`⏱️ Activo: *${formatDuracion(Date.now() - startTime)}*`); continue; }
        if (t === "!cache" || t === "!caché") {
          const s = require("./cache/cache").stats();
          await send(`💾 *Estadísticas de caché:*\n\n📦 Entradas activas: ${s.entradas}/${s.max}\n_El caché reduce llamadas repetidas a las APIs de IA._`);
          continue;
        }
        if (t === "!version") { await send(`👑 *Nexa Completo v${cfg.VERSION}*`); continue; }
        if (t === "!estado")  { await send(`🤖 ${botActivoRef.activo ? "🟢 Activo" : "🔴 Apagado"}`); continue; }
        if (t === "!idgrupo") { if (esGrupo) await send(`🆔 \`${from}\``); continue; }
        if (t === "!creador") { await send("👑 El Owner administra Nexa. Usa !numero admin para consultar un contacto público si está configurado."); continue; }
        if (t === "!informacion") {
          await send(`ℹ️ *Nexa Completo v${cfg.VERSION}*\n\nAdministración + Juegos + IA + Herramientas avanzadas.\n⏱️ Uptime: ${formatDuracion(Date.now()-startTime)}`);
          continue;
        }

        // ── OWNER ──────────────────────────────────────────────────────
        if (t === "!onbot") {
          if (!isOwner) { await send("❌ Solo el creador."); continue; }
          botActivoRef.activo = true; await send("🟢 *Nexa Completo* activada."); continue;
        }
        if (t === "!offbot") {
          if (!isOwner) { await send("❌ Solo el creador."); continue; }
          botActivoRef.activo = false; await send("🔴 *Nexa Completo* desactivada."); continue;
        }
        if (t.startsWith("!anuncio ") && !/^!anuncio\s+(?:grupos|registro)(?:\s|$)/.test(t)) {
          if (!isOwner) { await send("❌ No tienes permisos."); continue; }
          const texto = text.replace(/^!anuncio\s+/i, "").trim();
          await images.enviarImagen(sock, from, "gestures", "announcement",
            `📢 *ANUNCIO*\n\n${texto}\n\n— _Nexa Completo 👑_`);
          continue;
        }

        // ── DESPACHO A MÓDULOS ─────────────────────────────────────────
        const baseArgs = [t, text, msg, from, sender, sock, db, tienePermisoAdmin, esGrupo];

        const fueMods = await cmdMods.manejar(t, text, from, sender, sock, isOwner);
        if (fueMods !== false) { dbm.registrarComando(from); continue; }

        const fueOwnerSys = await cmdOwnerSys.manejar(t, text, from, sender, sock, isOwner);
        if (fueOwnerSys !== false) { dbm.registrarComando(from); continue; }

        const fueAdminAlias = await cmdAdminAlias.manejar(t, text, msg, from, sender, sock, db, tienePermisoAdmin, esGrupo);
        if (fueAdminAlias !== false) { dbm.registrarComando(from); continue; }

        const fueJuegos = await cmdJuegos.manejar(t, text, msg, from, sender, sock, tienePermisoAdmin, isOwner);
        if (fueJuegos !== false) { dbm.registrarComando(from); continue; }

        const fueIA = await cmdIA.manejar(t, text, msg, from, sender, sock, isOwner);
        if (fueIA !== false) { dbm.registrarComando(from); continue; }

        const fueMM = await cmdMultimedia.manejar(t, text, msg, from, sender, sock, isOwner);
        if (fueMM !== false) { dbm.registrarComando(from); continue; }

        const fueComunidad = await cmdComunidad.manejar(t, text, msg, from, sender, sock, db, tienePermisoAdmin, isOwner);
        if (fueComunidad !== false) { dbm.registrarComando(from); continue; }

        const fueAcademico = await cmdAcademico.manejar(t, text, from, sender, sock, isOwner);
        if (fueAcademico !== false) { dbm.registrarComando(from); continue; }

        const fueSugerencias = await cmdSugerencias.manejar(t, text, from, sender, sock, isOwner);
        if (fueSugerencias !== false) { dbm.registrarComando(from); continue; }

        const fueMod = await cmdMod.manejar(...baseArgs);
        if (fueMod !== false) { dbm.registrarComando(from); continue; }

        const fueProt = await cmdProt.manejar(...baseArgs);
        if (fueProt !== false) { dbm.registrarComando(from); continue; }

        const fueAdmin = await cmdAdmin.manejar(t, text, msg, from, sender, sock, db, tienePermisoAdmin, esGrupo, isOwner);
        if (fueAdmin !== false) { dbm.registrarComando(from); continue; }

        const fueAuto = await cmdAuto.manejar(t, text, msg, from, sender, sock, db, tienePermisoAdmin);
        if (fueAuto !== false) { dbm.registrarComando(from); continue; }

        const fueEventos = await cmdEventos.manejar(t, text, msg, from, sender, sock, tienePermisoAdmin);
        if (fueEventos !== false) { dbm.registrarComando(from); continue; }

        const fueStats = await cmdStats.manejar(t, text, msg, from, sender, sock, db, tienePermisoAdmin, esGrupo, startTime);
        if (fueStats === false) {
          const aviso = respuestaComandoNoResuelto(t, { chatId: from, esOwner: isOwner });
          if (aviso) await send(aviso);
        }

      } catch (err) {
        // El log guarda comando (sin argumentos), referencia y pila; el chat muestra la referencia
        // (y la causa breve solo al Owner) para poder localizar el fallo sin exponer datos a los usuarios.
        const ref = informarFalloComando(t, "ejecucion", err);
        logger.errorLocal(`Error procesando comando ${comandoParaLog(t)} [ref ${ref}]`, err);
        try { await send(mensajeErrorComando(ref, err, await ownerEnPrivado(sock, from, sender, isOwner))); } catch {}
      }
      } catch (err) {
        logger.error("Error procesando mensaje", err);
      }
    }
  });
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🧰 FUNCIONES AUXILIARES
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function registrarActividadLocal(groupId, userId) {
  const grupo = getGrupo(db, groupId);
  if (!grupo.actividad[userId]) grupo.actividad[userId] = { mensajes: 0, ultimo: 0 };
  grupo.actividad[userId].mensajes++;
  grupo.actividad[userId].ultimo = Date.now();
  saveDB(db); // Agrupa escrituras sin esperar a que lleguen más mensajes.
}

async function aplicarProteccion({ sock, msg, from, sender, recibido = prepararMensaje(msg.message), send, exento, isOwner, edicion = false }) {
  if (!recibido || isOwner) return false;
  const { contenido, textoProteccion: text, enlaceNativo } = recibido;
  const cfg2 = dbm.getGrupo(from);
  const grupo = getGrupo(db, from);

  if (coincideEnLista(sender, cfg2.silencedUsers || [])) { await borrar(sock, from, msg); return true; }
  const ahora = Date.now();
  let restantes = false, manual = false, expirados = false;
  for (const [id, silencio] of Object.entries(grupo.silenciados || {})) {
    if (!coincide(sender, id)) continue;
    if (silencio.hasta !== null && silencio.hasta <= ahora) {
      delete grupo.silenciados[id];
      expirados = true;
    // Los silencios antiguos sin origen y con plazo podían venir del antiraid.
    // Solo los permanentes sin origen se reconocen como manuales con certeza.
    } else if (silencio.origen === "manual" || (!silencio.origen && silencio.hasta === null)) manual = true;
    else restantes = true;
  }
  if (expirados) saveDB(db, true);
  if (manual) { await borrar(sock, from, msg); return true; }
  if (exento || await esAdmin(sock, from, sender)) return false;
  if (restantes) { await borrar(sock, from, msg); return true; }

  const palabras = cfg2.palabrasProhibidas || grupo.config?.palabrasProhibidas || [];
  const filtrarPalabras = (cfg2.antipalabras || grupo.config?.antipalabras) && palabras.length > 0;
  if (recibido.incompleto && (cfg2.antilink || filtrarPalabras ||
      (!edicion && (cfg2.antiaudio || cfg2.antibot || cfg2.antispam)))) {
    // Sin contenido verificable puede retirarse el mensaje, sin advertencia ni expulsión.
    await borrar(sock, from, msg);
    return true;
  }
  const antilink = cfg2.antilink && (enlaceNativo || contieneLink(text));
  if (cfg2.antilink && !antilink && text.length > MAX_TEXTO_ANTILINK) {
    // El presupuesto de inspección se agotó. Se aplica el tratamiento de contenido incompleto.
    await borrar(sock, from, msg);
    return true;
  }
  const antipalabras = filtrarPalabras && contienePalabraProhibida(text, palabras);
  if (edicion) {
    if (!antilink && !antipalabras) return false;
    await borrar(sock, from, msg);
    await autoAdvertir(sock, from, sender, send,
      antilink ? "Editar para incluir un enlace no permitido" : "Editar para incluir una palabra prohibida");
    return true;
  }

  if (cfg2.antibot && (text.match(/[\u{1F000}-\u{1FFFF}]/gu) || []).length > 10) {
    await borrar(sock, from, msg);
    return true;
  }
  if (cfg2.antiaudio && contenido.audioMessage) {
    await borrar(sock, from, msg);
    return true;
  }

  const comandoPublico = comandoVisibleEnGrupoRestringido(recibido.texto);
  if (cfg2.adminsOnly && !comandoPublico) { await borrar(sock, from, msg); return true; }

  if (antilink || antipalabras) {
    await borrar(sock, from, msg);
    await autoAdvertir(sock, from, sender, send, antilink ? "Enviar enlaces no permitidos" : "Uso de palabra prohibida");
    return true;
  }

  if (cfg2.antiflood) {
    const clave = ambitoAlbum(from, sender);
    const instante = Date.now();
    const asociado = registroAlbumes.consumir(clave, msg.key, from, sender, recibido, instante);
    const superaCupo = !asociado && contarEnVentana(floodTracker, clave, cfg.FLOOD_MAX_MENSAJES);
    if (superaCupo) {
      const avisar = instante - (avisosFlood.get(clave) ?? -Infinity) >= cfg.FLOOD_VENTANA_MS;
      if (avisar) avisosFlood.set(clave, instante);
      await borrar(sock, from, msg);
      if (avisar) await autoAdvertir(sock, from, sender, send, "Flood de mensajes");
      return true;
    }
    if (recibido.album) registroAlbumes.registrar(clave, msg.key.id, recibido.album, instante);
  }

  if (cfg2.antispam && text) {
    const key = `${from}:${claveCuota(sender)}`;
    const previo = spamTracker.get(key);
    const ts = Date.now();
    const repeticiones = previo?.ultimo === text && ts - previo.ts < VENTANA_SPAM ? previo.repeticiones + 1 : 1;
    spamTracker.set(key, { ultimo: text, repeticiones, ts });
    if (repeticiones >= 4) {
      spamTracker.delete(key);
      await borrar(sock, from, msg);
      await autoAdvertir(sock, from, sender, send, "Spam (mensajes repetidos)");
      return true;
    }
  }

  return false;
}

async function borrar(sock, from, msg) {
  try { await sock.sendMessage(from, { delete: msg.key }); } catch {}
}

// Expulsiones en curso (grupo|usuario) para no disparar dos "remove" a la vez.
const expulsionesEnCurso = new Set();

async function autoAdvertir(sock, from, sender, send, motivo) {
  const grupo = getGrupo(db, from);
  const claveAdvertencia = Object.keys(grupo.advertencias).find((id) => coincide(sender, id)) || sender;
  if (!grupo.advertencias[claveAdvertencia]) grupo.advertencias[claveAdvertencia] = [];
  grupo.advertencias[claveAdvertencia].push({ motivo, fecha: formatoFecha(), auto: true });
  // registrarHistorial(db, groupId, admin, accion, objetivo, motivo)
  if (registrarHistorial) registrarHistorial(db, from, "BOT", "ADVERTIR", sender, motivo);
  saveDB(db, true);
  const total  = grupo.advertencias[claveAdvertencia].length;
  const limite = cfg.LIMITE_ADVERTENCIAS;
  let aviso = `⚠️ @${jidNumero(sender)} advertencia automática\n📝 *Motivo:* ${motivo}\n📊 ${total}/${limite}`;
  const opts = { mentions: [sender] };

  if (total < limite) return send(aviso, opts);

  // ── Límite alcanzado: expulsar (mismo criterio que !advertir manual) ──
  aviso += "\n\n🚨 *Límite de advertencias alcanzado.*";

  // Exenciones: Owner, Admin2, moderadores globales y administradores del grupo
  const exento =
    (await esOwnerAsync(sock, sender, from)) ||
    (await esAdmin2Async(sock, sender, from)) ||
    (await cmdMods.esModAsync(sock, sender, from)) ||
    (await esAdmin(sock, from, sender));
  if (exento) return send(aviso + "\n🛡️ Usuario exento: no se expulsa.", opts);

  // La marca "en curso" se pone de forma síncrona justo tras comprobarla (sin await entre ambas)
  const clave = `${from}|${limpiarNumero(sender)}`;
  if (expulsionesEnCurso.has(clave)) return send(aviso + "\n⏳ Expulsión ya en curso.", opts);
  expulsionesEnCurso.add(clave);
  try {
    // Permisos del bot: debe ser admin del grupo
    let botAdmin = false;
    for (const id of [sock.user?.id, sock.user?.lid].filter(Boolean)) {
      if (await esAdmin(sock, from, id)) { botAdmin = true; break; }
    }
    if (!botAdmin) {
      logger.error(`autoAdvertir: no se expulsó a ${jidNumero(sender)} en ${String(from).slice(-8)}: el bot no es admin`);
      aviso += "\n⚠️ No pude expulsar: el bot no es administrador del grupo.";
    } else {
      const r = await sock.groupParticipantsUpdate(from, [sender], "remove");
      // Baileys puede devolver estados != 200 sin lanzar excepción
      if (Array.isArray(r) && r.some(x => x && x.status && String(x.status) !== "200")) {
        throw new Error("groupParticipantsUpdate status " + r.map(x => x.status).join(","));
      }
      invalidar(from);
      if (registrarHistorial) registrarHistorial(db, from, "BOT", "AUTO-EXPULSAR", sender, "Límite advertencias");
      delete grupo.advertencias[claveAdvertencia];
      saveDB(db, true);
      aviso += " Expulsado ✅";
    }
  } catch (e) {
    logger.error(`autoAdvertir: falló la expulsión de ${jidNumero(sender)}`, e);
    aviso += "\n⚠️ No pude completar la expulsión automática.";
  } finally {
    expulsionesEnCurso.delete(clave);
  }
  return send(aviso, opts);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🌐 HTTP keep-alive
// ━━━━━━━━━━━━━━━━━━━━━━━━━━
if (require.main === module) {
  try {
    const { retiradas, conservadas } = require("./commands/multimedia/utils").limpiarDescargasAlArrancar();
    if (retiradas || conservadas) logger.info(`Temporales de descarga al arrancar. Retirados=${retiradas} conservados=${conservadas}`);
  } catch {
    logger.warn("No se pudo verificar la carpeta de temporales de descarga al arrancar");
  }
  const backups = iniciarBackups(() => {
    try {
      dbm.flushStats();
      const snapshot = require("./database/respaldo").crearRespaldo();
      require("./utils/jsonSeguro").escribirBytesAtomicos(path.join(__dirname, "backups", "nexa.operativo.json"),
        Buffer.from(snapshot), { reemplazarCorrupto: true });
    } catch (error) {
      logger.error("No se pudo crear la copia operativa periódica", error);
    }
  });
  const servidor = http.createServer((req, res) => {
    if ((req.method === "GET" || req.method === "HEAD") &&
        req.url?.split("?", 1)[0] === "/healthz") {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
      res.end(req.method === "GET" ? "ok\n" : undefined);
      return;
    }
    res.writeHead(listo ? 200 : 503, { "Content-Type": "text/plain" });
    res.end(listo ? "Nexa Completo v" + cfg.VERSION + " activa" : "Nexa aún no está conectada a WhatsApp");
  });

  async function cerrar(codigo) {
    if (cerrando) return;
    cerrando = true;
    require("./commands/comunidad/difusion").detenerDifusiones();
    listo = false;
    cancelarReintento();
    cancelarEsperaVinculacion();
    clearInterval(backups);
    const sock = sockActual;
    sockActual = null;
    servidor.close();
    servidor.closeAllConnections?.();
    const finalizarMultimedia = require("./utils/procesosMultimedia").detenerProcesosMultimedia();
    let multimediaDrenada = false;
    finalizarMultimedia.then(() => { multimediaDrenada = true; },
      (error) => { logger.error("No se pudo detener multimedia", error); });
    let espera;
    const drenadas = await Promise.race([
      Promise.allSettled([...operaciones, finalizarMultimedia]).then(() => true),
      new Promise((res) => { espera = setTimeout(() => res(false), 15000); }),
    ]);
    clearTimeout(espera);
    cerrarSocket(sock);
    if (!multimediaDrenada || !require("./commands/multimedia/downloader").limpiarDescargasEnCierre()) {
      logger.error("No se pudo cerrar multimedia o retirar todos sus temporales");
      codigo = 1;
    }
    if (!drenadas) {
      logger.error("Quedaron operaciones en curso al vencer el plazo de cierre");
      codigo = 1;
    }
    try { saveDB(db, true); }
    catch (error) { logger.error("No se pudo guardar la base al cerrar", error); codigo = 1; }
    try { dbm.flushStats(); }
    catch (error) { logger.error("No se pudieron guardar estadísticas al cerrar", error); codigo = 1; }
    process.exit(codigo);
  }

  fallarArranque = () => { void cerrar(1); };
  const señales = ["SIGTERM", "SIGINT", process.platform === "win32" ? "SIGBREAK" : "SIGHUP"];
  for (const senal of señales) process.on(senal, () => { void cerrar(0); });
  servidor.on("error", (error) => {
    logger.error("HTTP en puerto " + cfg.PORT + " no disponible", error);
    void cerrar(1);
  });
  servidor.listen(cfg.PORT, () => {
    logger.info("HTTP en puerto " + cfg.PORT);
    startBot().catch((error) => {
      if (cerrando) return;
      logger.error("Falló la primera conexión", error);
      if (["EACCES", "EPERM", "ENOSPC", "EROFS", "EIO", "ENOTDIR", "NEXA_AUTH_INVALIDA"].includes(error.code)) void cerrar(1);
      else programarReintento("falló el arranque");
    });
  });

  process.on("uncaughtException", (error) => { logger.crash("uncaughtException", error); void cerrar(1); });
  process.on("unhandledRejection", (error) => { logger.crash("unhandledRejection", error); void cerrar(1); });
}

module.exports = { startBot, generarMenu, aplicarProteccion };
