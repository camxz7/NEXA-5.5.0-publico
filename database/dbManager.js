const fs = require("fs");
const path = require("path");
const logger = require("../utils/logger");
const { esObjeto, leerJson, escribirJsonAtomico, parsear } = require("../utils/jsonSeguro");
const cfg = require("../config/config");
const DB_DIR = __dirname;
const ARCHIVOS = {
  groups: path.join(DB_DIR, "groups.json"),
  stats: path.join(DB_DIR, "stats.json"),
  birthdays: path.join(DB_DIR, "birthdays.json"),
  birthdaysPorChat: path.join(DB_DIR, "birthdays_por_chat.json"),
  announcements: path.join(DB_DIR, "announcements.json"),
  settings: path.join(DB_DIR, "settings.json"),
};

// Estructura por defecto de configuración de grupo
function grupoDefault(groupId) {
  return {
    groupId,
    antilink:      false,
    antispam:      false,
    antiflood:     false,
    antibot:       false,
    antiaudio:     false,
    antipalabras:  false,
    welcome:       true,
    goodbye:       true,
    cerrado:       false,
    silencedUsers: [],
    palabrasProhibidas: [],
    adminsOnly:    false,
    welcomeText:   "👋 ¡Bienvenido/a @usuario al grupo!",
    goodbyeText:   "👋 @usuario ha salido del grupo.",
    rules:         "📜 Sin reglas configuradas aún.",
    notes:         [],
    antiraid:      false,
  };
}

function estructuraValida(clave, datos) {
  if (clave === "announcements") return Array.isArray(datos);
  if (!esObjeto(datos)) return false;
  if (clave === "birthdaysPorChat") return Object.values(datos).every(esObjeto);
  if (clave === "groups") return Object.values(datos).every((grupo) => esObjeto(grupo) &&
    (grupo.silencedUsers === undefined || Array.isArray(grupo.silencedUsers)) &&
    (grupo.palabrasProhibidas === undefined || Array.isArray(grupo.palabrasProhibidas)));
  if (clave === "stats") return (datos.global === undefined || esObjeto(datos.global)) &&
    (datos.grupos === undefined || (esObjeto(datos.grupos) && Object.values(datos.grupos).every((grupo) =>
      esObjeto(grupo) && (grupo.usuarios === undefined || esObjeto(grupo.usuarios)))));
  return true;
}

function leerArchivo(clave, defecto = {}) {
  return leerJson(ARCHIVOS[clave], () => defecto, (datos) => estructuraValida(clave, datos));
}

function init() {
  try {
    fs.mkdirSync(DB_DIR, { recursive: true });

    const defaults = {
      groups:        {},
      stats:         { global: { mensajes: 0, comandos: 0, anuncios: 0 }, grupos: {} },
      birthdays:     {},
      birthdaysPorChat: {},
      announcements: [],
      settings:      {},
    };

    for (const [key, archivo] of Object.entries(ARCHIVOS)) {
      if (!fs.existsSync(archivo)) escribirJsonAtomico(archivo, defaults[key]);
    }
  } catch (error) {
    logger.error("dbManager: error inicializando la base de datos", error);
    throw error;
  }
}

// ── Escritura atómica ──────────────────────────────────────────────────────
function guardar(clave, datos) { escribirJsonAtomico(ARCHIVOS[clave], datos); }

// ── Groups ─────────────────────────────────────────────────────────────────
function getGrupo(groupId) {
  const groups = leerArchivo("groups", {});
  return { ...grupoDefault(groupId), ...(Object.hasOwn(groups, groupId) ? groups[groupId] : {}) };
}

function saveGrupo(groupId, config) {
  try {
    const groups = leerArchivo("groups", {});
    groups[groupId] = config;
    guardar("groups", groups);
  } catch (error) {
    logger.error("dbManager: error guardando grupo", error);
    throw error;
  }
}

function todosLosGrupos() {
  try {
    return leerArchivo("groups", {});
  } catch (error) {
    logger.error("dbManager: error obteniendo todos los grupos", error);
    return {};
  }
}

// Las estadísticas de alto volumen se agrupan. Lecturas y backups ven los cambios pendientes.
let statsPendientes = null;
let timerStats = null;
function leerStats() { return statsPendientes || leerArchivo("stats", {}); }
function programarStats(datos) {
  statsPendientes = datos;
  if (!timerStats) {
    timerStats = setTimeout(() => {
      try { flushStats(); }
      catch (error) { logger.error("dbManager: error guardando estadísticas", error); }
    }, cfg.FLUSH_INTERVALO).unref();
  }
}

function flushStats() {
  if (timerStats) clearTimeout(timerStats);
  timerStats = null;
  if (!statsPendientes) return;
  try {
    guardar("stats", statsPendientes);
    statsPendientes = null;
  } catch (error) {
    programarStats(statsPendientes);
    throw error;
  }
}

function registrarMensaje(groupId, userId) {
  try {
    const stats = leerStats();
    stats.global ||= { mensajes: 0, comandos: 0, anuncios: 0 };
    stats.grupos ||= {};
    const grupo = stats.grupos[groupId] ||= { mensajes: 0, usuarios: {} };
    grupo.usuarios ||= {};
    stats.global.mensajes = (stats.global.mensajes || 0) + 1;
    grupo.mensajes = (grupo.mensajes || 0) + 1;
    grupo.usuarios[userId] = (grupo.usuarios[userId] || 0) + 1;
    programarStats(stats);
  } catch (error) { logger.error("dbManager: error registrando mensaje", error); }
}

function registrarComando(groupId) {
  try {
    const stats = leerStats();
    stats.global ||= { mensajes: 0, comandos: 0, anuncios: 0 };
    stats.global.comandos = (stats.global.comandos || 0) + 1;
    if (groupId && stats.grupos?.[groupId]) stats.grupos[groupId].comandos = (stats.grupos[groupId].comandos || 0) + 1;
    programarStats(stats);
  } catch (error) { logger.error("dbManager: error registrando comando", error); }
}

function getStats(groupId) {
  try {
    const stats = leerStats();
    return groupId ? stats.grupos?.[groupId] || {} : stats.global || {};
  } catch (error) {
    logger.error("dbManager: error obteniendo estadísticas", error);
    return groupId ? {} : { mensajes: 0, comandos: 0, anuncios: 0 };
  }
}

function resetStats(groupId) {
  try {
    const stats = structuredClone(leerStats());
    if (groupId) {
      if (stats.grupos) delete stats.grupos[groupId];
    } else {
      stats.global = { mensajes: 0, comandos: 0, anuncios: 0 };
      stats.grupos = {};
    }
    guardar("stats", stats);
    statsPendientes = null;
    if (timerStats) clearTimeout(timerStats);
    timerStats = null;
  } catch (error) { logger.error("dbManager: error reiniciando estadísticas", error); }
}

function leerAjustes() { return leerArchivo("settings", {}); }
function editarAjustes(editar) {
  const datos = leerAjustes();
  const respuesta = editar(datos);
  guardar("settings", datos);
  return respuesta;
}

// El descubrimiento de grupos no cambia el registro que autoriza anuncios.
const vistos = new Set();
function registrarGrupoObservado(id) {
  if (typeof id !== "string" || !id.endsWith("@g.us") || vistos.has(id)) return;
  const ajustes = leerArchivo("settings", {});
  if (!esObjeto(ajustes.gruposObservados)) ajustes.gruposObservados = {};
  if (!Object.hasOwn(ajustes.gruposObservados, id)) {
    ajustes.gruposObservados[id] = new Date().toISOString();
    guardar("settings", ajustes);
  }
  vistos.add(id);
}

function idsGruposObservados() {
  const ajustes = leerArchivo("settings", {});
  return [...new Set([...Object.keys(todosLosGrupos()), ...Object.keys(ajustes.gruposObservados || {})])]
    .filter((id) => id.endsWith("@g.us"));
}

function setBirthday(chat, nombre, fecha) {
  const bd = leerArchivo("birthdaysPorChat", {});
  if (!Object.hasOwn(bd, chat)) bd[chat] = {};
  Object.defineProperty(bd[chat], nombre.toLowerCase(), { value: fecha, enumerable: true, configurable: true, writable: true });
  guardar("birthdaysPorChat", bd);
}

function getBirthdays(chat) {
  const bd = leerArchivo("birthdaysPorChat", {});
  return Object.hasOwn(bd, chat) && esObjeto(bd[chat]) ? bd[chat] : {};
}

// ── Announcements ──────────────────────────────────────────────────────────
function addAnnouncement(entry) {
  try {
    const list = leerArchivo("announcements", []);
    if (!Array.isArray(list)) {
      guardar("announcements", [entry]);
      return;
    }
    list.unshift(entry);
    if (list.length > 100) list.splice(100);
    guardar("announcements", list);
  } catch (error) {
    logger.error("dbManager: error agregando anuncio", error);
    throw error;
  }
}

function getAnnouncements(n = 10) {
  try {
    const list = leerArchivo("announcements", []);
    return Array.isArray(list) ? list.slice(0, n) : [];
  } catch (error) {
    logger.error("dbManager: error obteniendo anuncios", error);
    return [];
  }
}

// ── Backup / Restore ───────────────────────────────────────────────────────
function backup() {
  const snap = {};
  for (const clave of Object.keys(ARCHIVOS)) {
    snap[clave] = clave === "stats" ? leerStats() : leerArchivo(clave, clave === "announcements" ? [] : {});
  }
  return JSON.stringify(snap, null, 2);
}

function restaurar(jsonStr) {
  const snap = parsear(jsonStr);
  if (!esObjeto(snap) || Object.entries(snap).some(([clave, datos]) =>
    !Object.hasOwn(ARCHIVOS, clave) || !estructuraValida(clave, datos))) {
    throw new Error("Estructura de respaldo inválida");
  }
  if (Object.hasOwn(snap, "stats")) flushStats();
  for (const [clave, datos] of Object.entries(snap)) guardar(clave, datos);
}

module.exports = {
  init,
  getGrupo, saveGrupo, todosLosGrupos, registrarGrupoObservado, idsGruposObservados,
  registrarMensaje, registrarComando, getStats, resetStats, flushStats,
  setBirthday, getBirthdays,
  addAnnouncement, getAnnouncements,
  backup, restaurar, leerAjustes, editarAjustes, estructuraValida,
};


