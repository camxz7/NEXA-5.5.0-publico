const fs = require("fs");
const path = require("path");
const cfg = require("../config/config");
const { leerJson, esObjeto, escribirJsonAtomico } = require("../utils/jsonSeguro");

const BASE_DIR = path.join(__dirname, "..");
const DB_FILE = path.join(BASE_DIR, "data", "db.json");
const BACKUP_FILE = path.join(BASE_DIR, "backups", "db.backup.json");

function estructuraBase() {
  return { grupos: {}, baneados: {} };
}

function estructuraGrupo() {
  return {
    config: {
      antilink: false,
      antispam: false,
      antiflood: false,
      antipalabras: false,
      soloadmins: false,
      cerrado: false,
      bienvenida: false,
      despedida: false,
      antiraid: false,
      textoBienvenida: "👋 ¡Bienvenido/a @usuario al grupo! 🎉",
      textoDespedida: "👋 @usuario ha salido del grupo.",
      reglas: "📜 Aún no se han configurado reglas para este grupo.",
      palabrasProhibidas: [],
    },
    advertencias: {},
    silenciados: {},
    actividad: {},
    historial: [],
    notas: [],
  };
}

function validarDB(data) {
  return esObjeto(data) &&
    (data.grupos === undefined || esObjeto(data.grupos)) &&
    (data.baneados === undefined || esObjeto(data.baneados)) &&
    Object.values(data.grupos || {}).every((grupo) => esObjeto(grupo) &&
      (grupo.config === undefined || esObjeto(grupo.config)) &&
      (grupo.silenciados === undefined || (esObjeto(grupo.silenciados) && Object.values(grupo.silenciados).every(esObjeto))) &&
      (grupo.advertencias === undefined || (esObjeto(grupo.advertencias) && Object.values(grupo.advertencias).every(Array.isArray))) &&
      (grupo.actividad === undefined || (esObjeto(grupo.actividad) && Object.values(grupo.actividad).every(esObjeto))) &&
      (grupo.historial === undefined || Array.isArray(grupo.historial)) &&
      (grupo.notas === undefined || Array.isArray(grupo.notas)));
}

function loadDB() {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  fs.mkdirSync(path.dirname(BACKUP_FILE), { recursive: true });

  let principal, dañado;
  try { principal = leerJson(DB_FILE, () => null, validarDB); }
  catch (error) {
    if (error.code !== "NEXA_JSON_CORRUPTO") throw error;
    dañado = error;
  }
  const recuperado = principal || leerJson(BACKUP_FILE, () => null, validarDB);
  if (!recuperado && dañado) throw dañado;
  const estado = recuperado || estructuraBase();
  estado.grupos ||= {};
  estado.baneados ||= {};
  if (!principal) escribirJsonAtomico(DB_FILE, estado, { reemplazarCorrupto: Boolean(dañado) });
  return estado;
}

let dbPendiente = null;
let flushTimer = null;

function flushPendiente() {
  flushTimer = null;
  if (!dbPendiente) return;
  try {
    if (!validarDB(dbPendiente)) throw new TypeError("La base de Nexa en memoria tiene una estructura inválida");
    escribirJsonAtomico(DB_FILE, dbPendiente);
    dbPendiente = null;
  } catch (error) {
    console.error("Error guardando DB:", error.message);
    flushTimer = setTimeout(() => { try { flushPendiente(); } catch {} }, cfg.FLUSH_INTERVALO);
    flushTimer.unref?.();
    throw error;
  }
}

function saveDB(db, inmediato = false) {
  dbPendiente = db;
  if (inmediato) {
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = null;
    flushPendiente();
    return;
  }

  if (!flushTimer) {
    flushTimer = setTimeout(() => {
      try { flushPendiente(); } catch {}
    }, cfg.FLUSH_INTERVALO);
  }
}

function iniciarBackups(luego) {
  return setInterval(() => {
    try {
      // Persiste primero: saltar este tick puede encadenar copias omitidas bajo carga.
      if (dbPendiente) saveDB(dbPendiente, true);
      const actual = leerJson(DB_FILE, () => null, validarDB);
      if (actual) escribirJsonAtomico(BACKUP_FILE, actual, { reemplazarCorrupto: true });
      luego?.();
    } catch (error) {
      console.error("Error creando backup:", error.message);
    }
  }, cfg.BACKUP_INTERVALO);
}

function getGrupo(db, groupId) {
  if (!db.grupos[groupId]) db.grupos[groupId] = estructuraGrupo();
  const base = estructuraGrupo();
  for (const key of Object.keys(base)) {
    if (!(key in db.grupos[groupId])) db.grupos[groupId][key] = base[key];
  }
  for (const key of Object.keys(base.config)) {
    if (!(key in db.grupos[groupId].config)) db.grupos[groupId].config[key] = base.config[key];
  }
  return db.grupos[groupId];
}

function registrarHistorial(db, groupId, admin, accion, objetivo, motivo = "") {
  const grupo = getGrupo(db, groupId);
  grupo.historial.unshift({
    fecha: new Date().toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short" }),
    admin: String(admin || "").split("@")[0],
    accion,
    objetivo: String(objetivo || "").split("@")[0],
    motivo,
  });
  if (grupo.historial.length > 50) grupo.historial = grupo.historial.slice(0, 50);
}

module.exports = { loadDB, saveDB, iniciarBackups, getGrupo, registrarHistorial, validarDB };
