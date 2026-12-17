// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 👑 MIDDLEWARE DE OWNER — Nexa v5
//
// BUG RESUELTO: En grupos WhatsApp envía el sender como LID
// (ejemplo ficticio: 000000000000000@lid) en lugar del número normal.
// Este módulo verifica AMBOS: número y LID.
//
// La PROTECCIÓN ABSOLUTA DEL OWNER (nunca debe perder permisos) ahora
// depende de utils/jid.js, el mismo módulo que usan adminCache y
// Así los sistemas de identificación hablan el mismo idioma de JIDs.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const logger = require("../utils/logger");
const { bytesRegulares, parsear, esObjeto, escribirJsonAtomico } = require("../utils/jsonSeguro");
const path = require("path");
const { limpiar: limpiarNumero, coincideEnLista, resolverPN } = require("../utils/jid");

const OWNERS_FILE = path.join(__dirname, "..", "config", "owners.json");

let avisoConfig = false;
function cargarConfig({ escritura = false } = {}) {
  try {
    const cfg = parsear(bytesRegulares(OWNERS_FILE), (v) => esObjeto(v) &&
      ["owners", "owner_lids", "admin2_phones", "admin2_lids"].every((k) => v[k] == null || Array.isArray(v[k])));
    avisoConfig = false;
    return cfg;
  } catch (error) {
    if (error.code !== "ENOENT" && !avisoConfig) {
      avisoConfig = true;
      logger.warn("No se pudo validar owners.json. Se mantienen solo los roles configurados por entorno.");
    }
    return escritura && error.code !== "ENOENT" ? null : {};
  }
}

function valoresUnicos(lista, lid = false) {
  return [...new Set(lista.map((valor) => {
    const id = limpiarNumero(valor);
    return id ? (lid ? `${id}@lid` : id) : null;
  }).filter(Boolean))];
}

function listaOwners(cfg) {
  // P1.2.1: la lista se construye ÚNICAMENTE desde variables de entorno y
  // config/owners.json. No existe ningún Owner implícito/hardcodeado.
  return [
    ...valoresUnicos([
    process.env.OWNER,
    ...(cfg.owners || []),
    ]),
    ...valoresUnicos([process.env.OWNER_LID, ...(cfg.owner_lids || [])], true),
  ];
}

function listaAdmin2(cfg) {
  return [
    ...valoresUnicos([
    process.env.ADMIN2,
    ...(cfg.admin2_phones || []),
    ]),
    ...valoresUnicos([process.env.ADMIN2_LID, ...(cfg.admin2_lids || [])], true),
  ];
}

function esOwner(sender, from) {
  const cfg = cargarConfig();
  const todos = listaOwners(cfg);
  // coincideEnLista revisa tanto igualdad directa como equivalencias
  // LID<->PN ya indexadas (p.ej. desde groupMetadata en otro módulo),
  // así que un owner registrado solo por número también se reconoce si
  // ese grupo ya permitió mapear su LID, y viceversa.
  return coincideEnLista(sender, todos) || coincideEnLista(from, todos);
}

function esAdmin2(sender, from) {
  const cfg = cargarConfig();
  const todos = listaAdmin2(cfg);
  return coincideEnLista(sender, todos) || coincideEnLista(from, todos);
}

async function esOwnerAsync(sock, sender, from) {
  if (esOwner(sender, from)) return true;
  const cfg = cargarConfig();
  const todos = listaOwners(cfg);
  const groupId = String(from || "").endsWith("@g.us") ? from : null;
  const pn = await resolverPN(sock, sender, groupId);
  return pn ? coincideEnLista(pn, todos) : false;
}

async function esAdmin2Async(sock, sender, from) {
  if (esAdmin2(sender, from)) return true;
  const cfg = cargarConfig();
  const todos = listaAdmin2(cfg);
  const groupId = String(from || "").endsWith("@g.us") ? from : null;
  const pn = await resolverPN(sock, sender, groupId);
  return pn ? coincideEnLista(pn, todos) : false;
}

// Estado de configuración SOLO como booleanos (sin valores). Lectura; no cambia permisos.
function estadoConfig() {
  const cfg = cargarConfig();
  const hayLid = (v, lista) => valoresUnicos([v, ...(lista || [])], true).length > 0;
  return {
    owner:     listaOwners(cfg).length > 0,
    ownerLid:  hayLid(process.env.OWNER_LID,  cfg.owner_lids),
    admin2:    listaAdmin2(cfg).length > 0,
  };
}

function agregarOwner(jid) {
  const id  = limpiarNumero(jid);
  if (!id) return false;
  const cfg = cargarConfig({ escritura: true });
  if (!cfg) return false;
  const esLid = jid?.includes("@lid");
  if (esLid) {
    if (!cfg.owner_lids) cfg.owner_lids = [];
    if (!cfg.owner_lids.includes(id)) cfg.owner_lids.push(id);
  } else {
    if (!cfg.owners) cfg.owners = [];
    if (!cfg.owners.includes(id)) cfg.owners.push(id);
  }
  escribirJsonAtomico(OWNERS_FILE, cfg, { preservarModo: true });
  return true;
}

function destinosOwner() { return listaOwners(cargarConfig()).map((id) => id.endsWith("@lid") ? id : id + "@s.whatsapp.net"); }

module.exports = { destinosOwner, esOwner, esOwnerAsync, esAdmin2, esAdmin2Async, limpiarNumero, agregarOwner, estadoConfig };
