const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const preservados = new Map();
const avisos = new Map();
const validadores = new Map();
const esObjeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const utf8 = new TextDecoder("utf-8", { fatal: true });

class DatosCorruptos extends Error {
  constructor(archivo, copia) {
    super("Archivo JSON dañado: " + path.basename(archivo) + ". Copia preservada: " + path.basename(copia));
    this.code = "NEXA_JSON_CORRUPTO";
    this.archivo = archivo;
  }
}

function bytesRegulares(archivo) {
  const stat = fs.lstatSync(archivo);
  if (!stat.isFile()) throw new Error("La ruta de datos no es un archivo regular");
  return fs.readFileSync(archivo);
}

function decodificarUtf8(bytes) { return utf8.decode(bytes); }

function parsear(entrada, validar = () => true) {
  const texto = typeof entrada === "string" ? entrada.replace(/^\uFEFF/u, "") : decodificarUtf8(entrada);
  const datos = JSON.parse(texto);
  if (!validar(datos)) throw new Error("Estructura JSON inesperada");
  return datos;
}

function preservar(archivo, bytes) {
  const hash = crypto.createHash("sha256").update(bytes).digest("hex");
  const anterior = preservados.get(archivo);
  let copia = anterior?.copia;
  if (anterior?.hash !== hash || !copia || !fs.existsSync(copia)) {
    copia = archivo + ".corrupto-" + new Date().toISOString().replace(/[:.]/g, "-") + "-" + crypto.randomUUID();
    const fd = fs.openSync(copia, "wx", 0o600);
    try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    if (!bytes.equals(fs.readFileSync(copia))) throw new Error("No coincide la copia de recuperación");
    preservados.set(archivo, { hash, copia });
    const mensaje = "JSON dañado: " + path.basename(archivo) + ". Copia: " + path.basename(copia) + ".";
    avisos.set(archivo, mensaje);
    try { require("./logger").error(mensaje); } catch { console.error(mensaje); }
  }
  return new DatosCorruptos(archivo, copia);
}

function leerJson(archivo, crearDefecto, validar = esObjeto) {
  validadores.set(path.resolve(archivo), validar);
  let bytes;
  try { bytes = bytesRegulares(archivo); }
  catch (error) { if (error.code === "ENOENT") return crearDefecto(); throw error; }
  try { return parsear(bytes, validar); }
  catch { throw preservar(archivo, bytes); }
}

// Un reemplazo explícito también preserva los bytes corruptos antes de escribir.
function escribirBytesAtomicos(archivo, bytes, { reemplazarCorrupto = false, preservarModo = false } = {}) {
  let existentes, modo;
  try { existentes = bytesRegulares(archivo); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  if (existentes) {
    if (preservarModo) modo = fs.lstatSync(archivo).mode & 0o777;
    try { parsear(existentes, validadores.get(path.resolve(archivo))); }
    catch {
      const error = preservar(archivo, existentes);
      if (!reemplazarCorrupto) throw error;
    }
  }
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  const temporal = archivo + "." + crypto.randomUUID() + ".tmp";
  const fd = fs.openSync(temporal, "wx", 0o600);
  try {
    try {
      fs.writeFileSync(fd, bytes);
      if (modo !== undefined) fs.fchmodSync(fd, modo);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(temporal, archivo);
  } finally {
    try { fs.rmSync(temporal, { force: true }); } catch {}
  }
}

function escribirJsonAtomico(archivo, datos, opciones) {
  const texto = JSON.stringify(datos, null, 2);
  if (texto === undefined) throw new TypeError("Datos JSON no serializables");
  escribirBytesAtomicos(archivo, Buffer.from(texto), opciones);
}

function avisosCorrupcion() { return [...avisos.entries()]; }
function avisoEntregado(archivo, texto) { if (avisos.get(archivo) === texto) avisos.delete(archivo); }

module.exports = {
  leerJson, esObjeto, escribirJsonAtomico, escribirBytesAtomicos, bytesRegulares, decodificarUtf8, parsear, avisosCorrupcion, avisoEntregado,
};
