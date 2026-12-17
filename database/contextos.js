const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { leerJson, esObjeto, escribirJsonAtomico, bytesRegulares, parsear } = require("../utils/jsonSeguro");
const cfg = require("../config/config");

const DATA_DIR = path.join(__dirname, "..", "data");
const ARCH = path.join(DATA_DIR, "contextos_v2.json");
const HISTORICO = path.join(DATA_DIR, "contextos.json");
const consultas = new Map();

const normalizar = (id) => typeof id === "string" ? id.replace(/:\d+(?=@)/, "") : "";
const esChat = (id) => /^[\w-]+@g\.us$/.test(id) || esUsuario(id);
const esUsuario = (id) => /^\d+@(?:s\.whatsapp\.net|c\.us|lid|hosted|hosted\.lid)$/.test(id);
const esMensaje = (m) => esObjeto(m) && ["user", "assistant"].includes(m.role) && typeof m.content === "string";
const historialValido = (mensajes) => Array.isArray(mensajes) && mensajes.every(esMensaje);

function identidad(chat, usuario) {
  const ids = [normalizar(chat), normalizar(usuario)];
  return esChat(ids[0]) && esUsuario(ids[1]) ? ids : null;
}

const validarContextos = (d) => esObjeto(d) && d.version === 2 && esObjeto(d.conversaciones) &&
  Object.entries(d.conversaciones).every(([chat, usuarios]) => esChat(chat) && esObjeto(usuarios) &&
    Object.entries(usuarios).every(([usuario, mensajes]) => esUsuario(usuario) && historialValido(mensajes)));

// El esquema antiguo solo valida la entrada que se va a eliminar. El resto
// se preserva literalmente en el respaldo, incluido cualquier dato legado.
const validarContextoHistorico = esObjeto;

function leer() { return leerJson(ARCH, () => ({ version: 2, conversaciones: {} }), validarContextos); }

function obtener(db, chat, usuario) {
  if (!Object.hasOwn(db.conversaciones, chat)) return [];
  const usuarios = db.conversaciones[chat];
  return Object.hasOwn(usuarios, usuario) ? usuarios[usuario] : [];
}

function getContexto(chat, usuario) {
  const ids = identidad(chat, usuario);
  return ids ? obtener(leer(), ...ids) : [];
}

function agregarMensajes(chat, usuario, mensajes) {
  const ids = identidad(chat, usuario);
  if (!ids || !historialValido(mensajes)) return false;
  const [c, u] = ids;
  const db = leer();
  if (!Object.hasOwn(db.conversaciones, c)) db.conversaciones[c] = {};
  db.conversaciones[c][u] = [...obtener(db, c, u), ...mensajes].slice(-cfg.MAX_CONTEXTO);
  escribirJsonAtomico(ARCH, db);
  return true;
}

function agregarAlContexto(chat, usuario, role, content) {
  return agregarMensajes(chat, usuario, [{ role, content }]);
}

function limpiarContexto(chat, usuario) {
  const ids = identidad(chat, usuario);
  if (!ids) return false;
  const [c, u] = ids;
  const db = leer();
  if (Object.hasOwn(db.conversaciones, c) && Object.hasOwn(db.conversaciones[c], u)) {
    delete db.conversaciones[c][u];
    if (!Object.keys(db.conversaciones[c]).length) delete db.conversaciones[c];
    escribirJsonAtomico(ARCH, db);
  }
  consultas.delete(JSON.stringify(ids));
  return true;
}

function iniciarConsulta(chat, usuario) {
  const ids = identidad(chat, usuario);
  if (!ids) return null;
  const clave = JSON.stringify(ids);
  if (!consultas.has(clave)) consultas.set(clave, new Set());
  const activas = consultas.get(clave);
  const token = {};
  activas.add(token);
  return {
    vigente: () => consultas.get(clave) === activas,
    terminar() {
      activas.delete(token);
      if (!activas.size && consultas.get(clave) === activas) consultas.delete(clave);
    },
  };
}

// No se interpreta ni migra el ámbito de los historiales v1.
function limpiarHistoricoExacto(usuario) {
  if (typeof usuario !== "string" || !esUsuario(normalizar(usuario))) return false;
  let bytes;
  try { bytes = bytesRegulares(HISTORICO); }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
  const datos = parsear(bytes, validarContextoHistorico);
  if (!Object.hasOwn(datos, usuario)) return false;
  if (!historialValido(datos[usuario])) throw new Error("Entrada histórica con estructura desconocida");
  fs.writeFileSync(HISTORICO + ".resguardo-" + randomUUID(), bytes, { flag: "wx", mode: 0o600 });
  delete datos[usuario];
  if (!bytes.equals(bytesRegulares(HISTORICO))) throw new Error("El archivo histórico cambió durante la operación");
  escribirJsonAtomico(HISTORICO, datos);
  return true;
}

module.exports = { getContexto, agregarAlContexto, agregarMensajes, limpiarContexto, iniciarConsulta, limpiarHistoricoExacto, validarContextos, validarContextoHistorico };
