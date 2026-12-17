// Cada operación usa una sola lectura y una sola escritura síncrona.
const path = require("node:path");
const { leerJson, esObjeto, escribirJsonAtomico } = require("../../utils/jsonSeguro");
const { claveCuota, aliasCuota } = require("../../utils/jid");
const { identidadChatPrivado } = require("../../utils/chatPrivado");

const ARCH = path.join(__dirname, "..", "..", "database", "economia.json");
const META = "__nexa_identidades_v1";
const campos = ["monedas", "xp", "partidas", "aciertos"];
const pn = (id) => /^\d+@s\.whatsapp\.net$/.test(id);
const lid = (id) => /^\d+@lid$/.test(id);
const okPerfil = (p) => esObjeto(p) && [...campos, "ultimoDaily", "racha"].every((k) =>
  p[k] === undefined || (typeof p[k] === "number" && Number.isFinite(p[k]) && p[k] >= 0));

function validarEconomia(db) {
  return esObjeto(db) && Object.entries(db).every(([k, v]) => k === META
    ? esObjeto(v) && esObjeto(v.alias) && Array.isArray(v.fusiones) &&
      Object.entries(v.alias).every(([l, p]) => lid(l) && typeof p === "string" && pn(p))
    : okPerfil(v));
}

function leer() { return leerJson(ARCH, () => ({}), validarEconomia); }
function guardar(db) { escribirJsonAtomico(ARCH, db); }
const base = () => ({ monedas: 0, xp: 0, partidas: 0, aciertos: 0, ultimoDaily: 0, racha: 0, inventario: {} });

function normalId(id) {
  if (typeof id !== "string") return null;
  const normal = identidadChatPrivado(id, id);
  return normal || (/^\d+$/.test(id) ? id + "@s.whatsapp.net" : null);
}

function combinarPerfil(p, otro) {
  for (const campo of campos) {
    p[campo] += otro[campo] || 0;
    if (!Number.isSafeInteger(p[campo])) throw new Error("Saldo histórico fuera del rango seguro");
  }
  if ((otro.ultimoDaily || 0) > p.ultimoDaily) {
    p.ultimoDaily = otro.ultimoDaily;
    p.racha = otro.racha || 0;
  }
  p.inventario = { ...(esObjeto(otro.inventario) ? otro.inventario : {}), ...p.inventario };
}

function perfilEn(db, userId) {
  const entrada = normalId(userId);
  if (!entrada) throw new Error("Identidad económica inválida");
  const verificada = claveCuota(entrada);
  const meta = db[META] || { alias: {}, fusiones: [] };
  if (lid(entrada) && claveCuota(entrada) !== entrada && meta.alias[entrada] && meta.alias[entrada] !== verificada) {
    throw new Error("Equivalencias económicas en conflicto");
  }
  const id = meta.alias[entrada] || verificada;
  const alterno = aliasCuota(id);
  if (alterno && meta.alias[alterno] && meta.alias[alterno] !== id) throw new Error("Equivalencias económicas en conflicto");
  const guardados = Object.keys(meta.alias).filter((l) => meta.alias[l] === id);
  const conocidos = new Set([id, ...guardados, ...(alterno ? [alterno] : [])]);
  const candidatos = Object.keys(db).filter((k) => conocidos.has(normalId(k)));
  let cambio = !Object.hasOwn(db, id);
  if (alterno && !meta.alias[alterno]) {
    meta.alias[alterno] = id;
    db[META] = meta;
    cambio = true;
  }
  let p = { ...base(), ...(db[id] || {}) };
  const extra = candidatos.filter((k) => k !== id);
  if (extra.length) {
    // Guardar las filas originales conserva campos históricos e inventarios
    // incompatibles. No se atribuyen inventarios ajenos por simple similitud.
    meta.fusiones.push({ destino: id, originales: Object.fromEntries(
      candidatos.map((k) => [k, structuredClone(db[k])])) });
    db[META] = meta;
    for (const k of extra) {
      combinarPerfil(p, db[k]);
      delete db[k];
    }
    cambio = true;
  }
  db[id] = p;
  return { id, p, cambio };
}

function getPerfil(userId) {
  const db = leer();
  const { p, cambio } = perfilEn(db, userId);
  if (cambio) guardar(db);
  return p;
}

const calcularNivel = (xp) => Math.floor(0.1 * Math.sqrt(Math.max(0, xp))) + 1;
const xpParaNivel = (nivel) => Math.pow((nivel - 1) / 0.1, 2);

function sumar(userId, { monedas = 0, xp = 0, partida = false, acierto = false } = {}) {
  const db = leer();
  const { p } = perfilEn(db, userId);
  const nivelAntes = calcularNivel(p.xp);
  p.monedas = Math.max(0, p.monedas + monedas);
  p.xp = Math.max(0, p.xp + xp);
  if (!Number.isSafeInteger(p.monedas) || !Number.isSafeInteger(p.xp)) throw new Error("Saldo fuera del rango seguro");
  if (partida) p.partidas++;
  if (acierto) p.aciertos++;
  const nivel = calcularNivel(p.xp);
  guardar(db);
  return { perfil: p, subioNivel: nivel > nivelAntes, nivel };
}

function quitar(userId, monedas) {
  if (!Number.isSafeInteger(monedas) || monedas <= 0) return false;
  const db = leer();
  const { p, cambio } = perfilEn(db, userId);
  if (p.monedas < monedas) {
    if (cambio) guardar(db);
    return false;
  }
  p.monedas -= monedas;
  guardar(db);
  return true;
}

function ranking(top = 10, criterio = "monedas", participantes = []) {
  const db = leer(), meta = db[META]?.alias || {};
  const participantesPorId = new Map();
  const resolver = (jid) => {
    const verificada = claveCuota(jid), guardada = meta[jid];
    if (guardada && verificada !== jid && guardada !== verificada) throw new Error("Equivalencias económicas en conflicto");
    return guardada || verificada;
  };
  for (const jid of participantes) {
    const entrada = normalId(jid);
    if (!entrada) continue;
    const id = resolver(entrada), alterno = aliasCuota(id);
    if (alterno && meta[alterno] && meta[alterno] !== id) throw new Error("Equivalencias económicas en conflicto");
    if (!participantesPorId.has(id)) participantesPorId.set(id, { jid, perfil: { ...base(), ...db[id] } });
  }
  if (!participantesPorId.size) return [];
  // Indexar cada fila una sola vez. El ranking nunca crea perfiles ni copia el historial de fusiones.
  for (const k of Object.keys(db)) {
    const canon = normalId(k);
    if (!canon) continue;
    const id = meta[canon] || claveCuota(canon);
    const entrada = participantesPorId.get(id);
    if (entrada && k !== id) combinarPerfil(entrada.perfil, db[k]);
  }
  const lista = [...participantesPorId.values()].filter(({ perfil }) => perfil[criterio] > 0)
    .map(({ jid, perfil }) => [jid, perfil]);
  return lista.sort((a, b) => b[1][criterio] - a[1][criterio]).slice(0, top);
}

function reclamarDaily(userId) {
  const db = leer();
  const { p, cambio } = perfilEn(db, userId);
  const ahora = Date.now();
  const horas = (ahora - p.ultimoDaily) / 3600000;
  if (p.ultimoDaily && horas < 24) {
    if (cambio) guardar(db);
    return { ok: false,	msg: "⏳ Ya reclamaste tu daily. Vuelve en ~" + Math.ceil(24 - horas) + "h." };
  }
  const racha = p.ultimoDaily && horas < 48 ? p.racha + 1 : 1;
  const total = 50 + Math.min(racha * 10, 200);
  p.ultimoDaily = ahora;
  p.racha = racha;
  p.monedas += total;
  if (!Number.isSafeInteger(p.monedas)) throw new Error("Saldo fuera del rango seguro");
  guardar(db);
  return { ok: true, monedas: total, racha,
    msg: "🎁 *Daily reclamado:* +" + total + " monedas (racha: " + racha + " día" + (racha > 1 ? "s" : "") + ")" };
}

module.exports = { getPerfil, sumar, quitar, ranking, reclamarDaily, calcularNivel, xpParaNivel, validarEconomia };
