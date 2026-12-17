// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 👑 GESTOR DE MODERADORES GLOBALES — Nexa V5
//
// Un moderador global puede usar el bot en cualquier grupo.
// Solo el Owner puede agregar o quitar moderadores.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const path = require("path");
const { coincideEnLista, coincide, resolverPN, esLid, claveCuota } = require("../../utils/jid");
const { identidadChatPrivado } = require("../../utils/chatPrivado");
const logger = require("../../utils/logger");
const { leerJson, escribirJsonAtomico } = require("../../utils/jsonSeguro");

const ARCH = path.join(__dirname, "..", "..", "database", "mods.json");

function normalizarMod(entrada) {
  if (Number.isSafeInteger(entrada) && entrada > 0) return String(entrada);
  if (typeof entrada !== "string") return null;
  const valor = entrada.trim().toLowerCase();
  const jid = identidadChatPrivado(valor, valor);
  if (jid) return jid.endsWith("@lid") ? jid : jid.split("@")[0];
  if (!/^\+?(?:\d+|\d*[ -]?\(\d+\)[ -]?\d+)(?:[ -]\d+)*$/u.test(valor)) return null;
  return valor.replace(/[+() -]/gu, "");
}

function validarMods(lista) {
  return Array.isArray(lista) && lista.every((m) => normalizarMod(m) !== null);
}

function leer() { return leerJson(ARCH, () => [], validarMods); }
function guardar(lista) { escribirJsonAtomico(ARCH, lista); }

function addMod(numero) {
  const id = normalizarMod(numero);
  if (!id) return "❌ Número inválido.";
  const mods = leer();
  if (mods.some((m) => coincide(id, normalizarMod(m)))) return "⚠️ *" + id + "* ya es moderador global.";
  mods.push(id);
  guardar(mods);
  return "✅ *" + id + "* agregado como moderador global.";
}

function delMod(numero) {
  const id = normalizarMod(numero);
  if (!id) return "❌ Número inválido.";
  const mods = leer();
  const restantes = mods.filter((m) => !coincide(id, normalizarMod(m)));
  if (restantes.length === mods.length) return "⚠️ *" + id + "* no es moderador global.";
  guardar(restantes);
  return "✅ *" + id + "* eliminado de moderadores globales.";
}

function listaMods() {
  const mods = leer().map(normalizarMod);
  if (!mods.length) return "📭 No hay moderadores globales registrados.\n\nAgrega uno con: !addmod número";
  return "👑 *Moderadores globales (" + mods.length + "):*\n\n" +
    mods.map((m, i) => (i + 1) + ". " + m).join("\n");
}

// El despacho sigue funcionando con los demás roles cuando este almacén falla.
let ultimoAviso = -Infinity;
function leerParaPermisos() {
  try { return leer().map(normalizarMod); }
  catch (error) {
    if (error.code !== "NEXA_JSON_CORRUPTO" && Date.now() - ultimoAviso >= 60000) {
      ultimoAviso = Date.now();
      logger.error("No se pudo verificar el rol de moderador global", error);
    }
    return null;
  }
}

function esMod(sender) {
  return coincideEnLista(identidadChatPrivado(sender, sender) || sender, leerParaPermisos() || []);
}

async function esModAsync(sock, sender, from) {
  const identidad = identidadChatPrivado(sender, sender) || sender;
  const mods = leerParaPermisos();
  if (!mods?.length) return false;
  if (coincideEnLista(identidad, mods)) return true;
  // Los PN y los alias ya indexados ya quedaron comprobados en la primera lectura.
  if (!esLid(identidad) || claveCuota(identidad) !== identidad) return false;
  const groupId = String(from || "").endsWith("@g.us") ? from : null;
  const pn = await resolverPN(sock, identidad, groupId);
  return pn ? coincideEnLista(pn, leerParaPermisos() || []) : false;
}

module.exports = { addMod, delMod, listaMods, esMod, esModAsync, validarMods, leerParaPermisos };
