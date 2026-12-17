// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🧩 NORMALIZADOR CENTRAL DE JIDs — Nexa v5
//
// Normalización central para owner y administradores:
// WhatsApp identifica a un mismo usuario con DOS IDs distintos según el
// contexto:
//   • PN  (phone number)  -> <número>@s.whatsapp.net
//   • LID (linked id)     -> 000000000000000@lid (ejemplo ficticio)
//
// El bot recibía a veces uno, a veces el otro, y cada módulo comparaba
// strings crudos sin saber que podían referirse a la MISMA persona.
// Este módulo centraliza:
//   1. limpiar()   -> solo dígitos de un JID, sin importar el sufijo.
//   2. esLid()     -> detecta si un JID es de tipo LID.
//   3. resolverPN()-> dado un sender (LID o PN), intenta obtener el
//      número de teléfono real usando groupMetadata (en grupos) o
//      sock.onWhatsApp/sock.signalRepository (en privado).
//   4. coincide()  -> compara dos JIDs (de cualquier tipo) considerando
//      ambos formatos, usando un mapa de equivalencias cacheado.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const logger = require("./logger");

// Cache de equivalencias LID <-> PN, alimentado desde groupMetadata.
// Se llena de forma perezosa la primera vez que se ve un grupo.
const mapaLidAPn = new Map(); // lid (solo dígitos) -> pn (solo dígitos)
const mapaPnALid = new Map(); // pn (solo dígitos)  -> lid (solo dígitos)

// ── Diagnóstico de resolución (solo observabilidad; no cambia ninguna decisión) ──
// Se guarda, por LID (solo en memoria), la última causa por la que no se pudo
// resolver su PN. Nunca se escribe el identificador en logs.
const fallosResolucion = new Map(); // lid (dígitos) -> causa
const logVisto = new Map();         // causa|contexto -> marca de tiempo del último log
const MAX_FALLOS = 500;
const LOG_INTERVALO_MS = 60000;

// Quita de un mensaje de error todo lo que parezca un JID o un número largo.
function sanitizarMensaje(m) {
  return String(m ?? "")
    .replace(/\S+@(?:g\.us|lid|s\.whatsapp\.net|c\.us)\S*/gi, "<jid>")
    .replace(/\d{5,}/g, "#")
    .slice(0, 120);
}

function registrarFallo(sender, causa, contexto, err) {
  const lid = limpiar(sender);
  if (lid) {
    fallosResolucion.delete(lid);
    fallosResolucion.set(lid, causa);
    if (fallosResolucion.size > MAX_FALLOS) fallosResolucion.delete(fallosResolucion.keys().next().value);
  }
  const clave = `${causa}|${contexto}`;
  const ahora = Date.now();
  if (ahora - (logVisto.get(clave) || 0) < LOG_INTERVALO_MS) return; // anti-spam
  logVisto.set(clave, ahora);
  try {
    logger.warn(`PN/LID: ${causa} (tipo=LID, contexto=${contexto})` +
      (err ? ` — ${err.name || "Error"}: ${sanitizarMensaje(err.message)}` : ""));
  } catch { /* el diagnóstico nunca debe romper la resolución */ }
}

function limpiar(jid) {
  if (!jid) return "";
  return String(jid).split("@")[0].split(":")[0].replace(/\D/g, "");
}

function esLid(jid) {
  return typeof jid === "string" && /^\d+(?::\d+)?@lid$/.test(jid);
}

// Registra una equivalencia conocida LID<->PN (p.ej. al leer groupMetadata).
function registrarEquivalencia(lidJid, pnJid) {
  if (!esLid(lidJid) || typeof pnJid !== "string" ||
    !/^\d+(?::\d+)?(?:@(?:s\.whatsapp\.net|c\.us))?$/.test(pnJid)) return;
  const lid = limpiar(lidJid);
  const pn = limpiar(pnJid);
  const antesPn = mapaLidAPn.get(lid), antesLid = mapaPnALid.get(pn);
  if (antesPn && antesPn !== pn) mapaPnALid.delete(antesPn);
  if (antesLid && antesLid !== lid) mapaLidAPn.delete(antesLid);
  mapaLidAPn.set(lid, pn);
  mapaPnALid.set(pn, lid);
}

// Alimenta el cache de equivalencias a partir de los participantes de un
// grupo. Baileys >=6.7 incluye, según versión, tanto `id` (puede ser LID)
// como `jid`/`phoneNumber` (PN) en cada participante cuando el grupo usa
// LIDs. Si la versión no expone ambos, esta función simplemente no agrega
// nada (no rompe nada) y se sigue dependiendo del fallback por sock.
function indexarParticipantes(participantes = []) {
  if (!Array.isArray(participantes)) return;
  for (const p of participantes) {
    if (!p || typeof p !== "object") continue;
    const candidatos = [p.id, p.jid, p.lid, p.phoneNumber];
    const lids = new Set(candidatos.filter(esLid).map((id) => limpiar(id) + "@lid"));
    const numeros = new Set(candidatos.filter((id) => typeof id === "string" &&
      (/^\d+(?::\d+)?@(?:s\.whatsapp\.net|c\.us)$/.test(id) || (id === p.phoneNumber && /^\d+$/.test(id))))
      .map(limpiar));
    if (lids.size === 1 && numeros.size === 1) registrarEquivalencia([...lids][0], [...numeros][0]);
  }
}

// Intenta resolver el número de teléfono real (solo dígitos) de un sender.
// Orden de intentos:
//   1. Si ya NO es LID, es directamente un número -> se devuelve limpio.
//   2. Si está en el cache de equivalencias -> se devuelve el PN mapeado.
//   3. Si hay groupId, se refresca groupMetadata para indexar y reintenta.
//   4. Si hay sock.onWhatsApp/signalRepository disponible, se intenta ahí.
//   5. Si todo falla, se devuelve null (no se debe asumir que el LID "es"
//      el número, porque NO lo es).
async function resolverPN(sock, sender, groupId) {
  if (!esLid(sender)) return typeof sender === "string" &&
    /^\d+(?::\d+)?(?:@(?:s\.whatsapp\.net|c\.us))?$/.test(sender) ? limpiar(sender) : null;

  const lid = limpiar(sender);
  if (mapaLidAPn.has(lid)) return mapaLidAPn.get(lid);
  const contexto = groupId ? "grupo" : "privado";

  if (groupId && sock?.groupMetadata) {
    try {
      const meta = await sock.groupMetadata(groupId);
      indexarParticipantes(meta.participants);
      if (mapaLidAPn.has(lid)) { fallosResolucion.delete(lid); return mapaLidAPn.get(lid); }
      registrarFallo(sender, "groupMetadata_sin_mapeo_del_remitente", contexto);
    } catch (e) {
      registrarFallo(sender, "groupMetadata_error", contexto, e);
    }
  }

  // Fallback: algunas versiones de Baileys exponen el repositorio de
  // señal con el mapeo LID->PN ya resuelto internamente.
  try {
    if (sock?.signalRepository?.lidMapping?.getPNForLID) {
      const pn = await sock.signalRepository.lidMapping.getPNForLID(`${lid}@lid`);
      if (typeof pn === "string" && /^\d+(?::\d+)?(?:@(?:s\.whatsapp\.net|c\.us))?$/.test(pn)) {
        registrarEquivalencia(sender, pn);
        fallosResolucion.delete(lid);
        return limpiar(pn);
      }
      registrarFallo(sender, "lidMapping_sin_resultado", contexto);
    } else {
      registrarFallo(sender, "lidMapping_no_disponible", contexto);
    }
  } catch (e) {
    registrarFallo(sender, "lidMapping_error", contexto, e);
  }

  return null; // No se pudo resolver. NUNCA usar el LID como si fuera PN.
}

// Estado NO sensible de un identificador, para diagnóstico (no devuelve el identificador).
function estadoResolucion(jid) {
  const l = limpiar(jid);
  if (!l) return { tipo: "desconocido", mapeo: "no aplica", causa: null };
  if (esLid(jid)) {
    return { tipo: "LID", mapeo: mapaLidAPn.has(l) ? "sí" : "no", causa: fallosResolucion.get(l) || null };
  }
  const s = String(jid);
  const esPN = /^\d+(?::\d+)?@(?:s\.whatsapp\.net|c\.us)$/.test(s) || /^\d+$/.test(s);
  return { tipo: esPN ? "PN" : "desconocido", mapeo: "no aplica", causa: null };
}

// Compara dos JIDs (sender vs un valor guardado) considerando que pueden
// venir en formatos distintos. Usa el cache de equivalencias si existe.
function coincide(jidA, jidB) {
  const a = limpiar(jidA);
  const b = limpiar(jidB);
  if (!a || !b) return false;
  const tipo = (jid) => {
    const s = String(jid);
    if (esLid(s)) return "lid";
    if (/^\d+(?::\d+)?@(?:s\.whatsapp\.net|c\.us)$/.test(s) || /^\d+$/.test(s) ||
        /^\+?[\d\s()-]+$/.test(s)) return "pn";
    return null;
  };
  const tipoA = tipo(jidA), tipoB = tipo(jidB);
  if (!tipoA || !tipoB) return false;
  if (a === b && tipoA === tipoB) return true;
  if (tipoA === tipoB) return false;
  // Si uno es LID conocido del otro (en cualquier dirección)
  const lid = tipoA === "lid" ? a : b;
  const pn = tipoA === "pn" ? a : b;
  return mapaLidAPn.get(lid) === pn && mapaPnALid.get(pn) === lid;
}

// Compara un sender contra una lista de valores (números o LIDs mezclados).
function coincideEnLista(jid, lista = []) {
  return lista.some(v => coincide(jid, v));
}

// Para cuotas en memoria. Solo un mapeo bidireccional verificado unifica el LID con el PN.
function claveCuota(jid) {
  const id = String(jid || "").replace(/:\d+(?=@)/, "");
  const lid = /^(\d+)@lid$/.exec(id)?.[1];
  if (lid) {
    const pn = mapaLidAPn.get(lid);
    return pn && mapaPnALid.get(pn) === lid ? pn + "@s.whatsapp.net" : id;
  }
  return id.replace(/^(\d+)@c\.us$/, "$1@s.whatsapp.net");
}

function aliasCuota(pnJid) {
  const pn = /^(\d+)@s\.whatsapp\.net$/.exec(pnJid)?.[1];
  const lid = pn && mapaPnALid.get(pn);
  return lid && mapaLidAPn.get(lid) === pn ? lid + "@lid" : null;
}

module.exports = {
  limpiar, esLid, resolverPN, coincide, coincideEnLista, claveCuota, aliasCuota,
  registrarEquivalencia, indexarParticipantes,
  estadoResolucion, sanitizarMensaje,
};
