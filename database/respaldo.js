const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const { parsear, bytesRegulares, escribirBytesAtomicos, escribirJsonAtomico, esObjeto } = require("../utils/jsonSeguro");
const { validarDB } = require("./db");
const { estructuraValida } = require("./dbManager");
const { validarEconomia } = require("../commands/juegos/economia");
const { validarGaming } = require("../commands/juegos/gaming");
const { validarMods } = require("../commands/moderadores/modManager");
const { validarAcademicoPorChat } = require("../commands/academico/almacen");
const { validarSugerencias } = require("../commands/sugerencias/almacen");
const { validarContextos, validarContextoHistorico } = require("./contextos");

const RAIZ = path.resolve(__dirname, "..");
const FORMATO = "nexa-5-operativo";
const MAX = 32 * 1024 * 1024;
const MARCADOR = "data/nexa.restauracion.json";
// El almacén académico antiguo se conserva sin atribuirlo a un chat.
const academico = (v) => esObjeto(v) && Array.isArray(v.tareas) && Array.isArray(v.examenes);
const tablas = {
  "data/db.json": validarDB,
  "backups/db.backup.json": validarDB,
  "data/contextos.json": validarContextoHistorico,
  "data/contextos_v2.json": validarContextos,
  "database/economia.json": validarEconomia,
  "database/gaming.json": validarGaming,
  "database/mods.json": validarMods,
  "database/sugerencias.json": validarSugerencias,
  "database/academico.json": academico,
  "database/academico_por_chat.json": validarAcademicoPorChat,
};
for (const [nombre, clave] of Object.entries({ groups: "groups", stats: "stats", birthdays: "birthdays",
  birthdays_por_chat: "birthdaysPorChat", settings: "settings", announcements: "announcements" })) {
  tablas["database/" + nombre + ".json"] = (datos) => estructuraValida(clave, datos);
}

// Las copias de emergencia no son parte imprescindible de un respaldo lógico.
const rutas = Object.keys(tablas).sort();
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

function rutaSegura(raiz, relativa) {
  const partes = relativa.split("/");
  const dir = path.join(raiz, partes[0]);
  try { if (!fs.lstatSync(dir).isDirectory()) throw new Error("Directorio de datos inválido"); }
  catch (e) { if (e.code !== "ENOENT") throw e; }
  return path.join(raiz, ...partes);
}

function leerOpcional(archivo) {
  try { return bytesRegulares(archivo); }
  catch (e) { if (e.code === "ENOENT") return null; throw e; }
}

function crearRespaldo(raiz = RAIZ) {
  const archivos = rutas.map((ruta) => {
    const archivo = rutaSegura(raiz, ruta);
    const bytes = leerOpcional(archivo);
    if (!bytes) return { ruta, estado: "ausente" };
    try { parsear(bytes, tablas[ruta]); }
    catch {
      // Registra la corrupción y conserva sus bytes fuera del respaldo válido.
      require("../utils/jsonSeguro").leerJson(archivo, () => null, tablas[ruta]);
      throw new Error("Datos cambiaron mientras se generaba la copia");
    }
    return { ruta, estado: "presente", sha256: hash(bytes), datos: bytes.toString("base64") };
  });
  const texto = JSON.stringify({ formato: FORMATO, version: 1, fecha: new Date().toISOString(), archivos });
  validarRespaldo(texto);
  return texto;
}

function validarRespaldo(entrada) {
  if ((!Buffer.isBuffer(entrada) && typeof entrada !== "string") || Buffer.byteLength(entrada) > MAX) {
    throw new Error("Respaldo fuera del límite");
  }
  let doc;
  try { doc = parsear(entrada); }
  catch { throw new Error("El respaldo no es JSON UTF-8 válido"); }
  if (doc?.formato !== FORMATO || doc.version !== 1 || !Array.isArray(doc.archivos) || doc.archivos.length !== rutas.length) {
    throw new Error("Formato de respaldo incompleto o incompatible");
  }
  const revisados = new Map();
  for (const item of doc.archivos) {
    const ruta = item?.ruta;
    if (!Object.hasOwn(tablas, ruta) || revisados.has(ruta)) throw new Error("Ruta de respaldo desconocida o repetida");
    if (item.estado === "ausente") {
      if (ruta === "data/db.json" || item.datos !== undefined || item.sha256 !== undefined) throw new Error("Entrada de respaldo incompleta");
      revisados.set(ruta, null);
      continue;
    }
    if (item.estado !== "presente" || typeof item.datos !== "string") throw new Error("Entrada de respaldo inválida");
    const bytes = Buffer.from(item.datos, "base64");
    if (bytes.toString("base64") !== item.datos || hash(bytes) !== item.sha256) throw new Error("Hash de respaldo incorrecto: " + ruta);
    parsear(bytes, tablas[ruta]);
    revisados.set(ruta, bytes);
  }
  return revisados;
}

function pendienteRestauracion(raiz = RAIZ) {
  return fs.existsSync(rutaSegura(raiz, MARCADOR));
}

function restaurarFueraDeLinea(texto, raiz = RAIZ, deps = {}) {
  const revisados = validarRespaldo(texto);
  if (pendienteRestauracion(raiz)) throw new Error("Hay una restauración interrumpida. Conserva su copia previa.");
  const originales = new Map();
  for (const ruta of rutas) originales.set(ruta, leerOpcional(rutaSegura(raiz, ruta)));
  const carpeta = "resguardo-restauracion-" + randomUUID();
  const base = path.join(raiz, "backups", carpeta);
  fs.mkdirSync(base, { recursive: true, mode: 0o700 });
  const inventario = [];
  for (const [ruta, bytes] of originales) {
    inventario.push({ ruta, estado: bytes ? "presente" : "ausente", ...(bytes ? { sha256: hash(bytes) } : {}) });
    if (bytes) {
      const archivo = path.join(base, ...ruta.split("/"));
      fs.mkdirSync(path.dirname(archivo), { recursive: true, mode: 0o700 });
      fs.writeFileSync(archivo, bytes, { flag: "wx", mode: 0o600 });
      if (hash(fs.readFileSync(archivo)) !== hash(bytes)) throw new Error("No coincide el resguardo previo");
    }
  }
  escribirJsonAtomico(path.join(base, "inventario.json"), inventario);
  const marcador = rutaSegura(raiz, MARCADOR);
  escribirJsonAtomico(marcador, { carpeta, inicio: new Date().toISOString() });
  const grabar = (archivo, bytes) => escribirBytesAtomicos(archivo, bytes, { reemplazarCorrupto: true });
  const cambiados = [];
  try {
    for (const [ruta, bytes] of revisados) {
      const archivo = rutaSegura(raiz, ruta);
      // Un almacén ausente en el respaldo no autoriza borrar un archivo local.
      if (!bytes) continue;
      cambiados.push(ruta);
      (deps.grabar || grabar)(archivo, bytes);
    }
  } catch (error) {
    try {
      for (const ruta of cambiados.reverse()) {
        const archivo = rutaSegura(raiz, ruta);
        const anterior = originales.get(ruta);
        if (anterior) grabar(archivo, anterior);
        else fs.rmSync(archivo, { force: true });
      }
      fs.unlinkSync(marcador);
    } catch { throw new Error("Restauración interrumpida: conserva el resguardo previo " + carpeta); }
    throw error;
  }
  fs.unlinkSync(marcador);
  return { carpeta, aplicados: cambiados.length, ausentesConservados: rutas.length - cambiados.length };
}

module.exports = { crearRespaldo, validarRespaldo, restaurarFueraDeLinea, pendienteRestauracion, rutas, MAX };
