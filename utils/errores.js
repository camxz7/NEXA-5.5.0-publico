// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🧯 Errores de comandos: el usuario ve una referencia corta y el log guarda la causa real
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const crypto = require("crypto");
const path = require("node:path");
const { redactar } = require("./redactar");

const RAIZ = path.resolve(__dirname, "..");
const ETAPAS = new Set(["ejecucion", "extraccion", "entrega", "generacion", "limpieza", "grupo", "respaldo", "historial", "proveedor"]);
const PROVEEDORES = new Set(["Groq", "Grok", "Gemini", "GLM"]);
const CLASES = new Set(["Error", "TypeError", "ReferenceError", "SyntaxError", "RangeError", "AbortError", "ErrorVoz"]);
const CODIGOS = new Set([
  "ENOENT", "EACCES", "EPERM", "ENOSPC", "EROFS", "EIO", "ENOTDIR", "ENOTFOUND", "ECONNRESET",
  "ETIMEDOUT", "ERR_INVALID_ARG_TYPE", "NEXA_JSON_CORRUPTO", "NEXA_AUTH_INVALIDA",
  "YTDLP_LIMITE", "YTDLP_TAMANO_ESTIMADO", "YTDLP_DURACION_MAX", "YTDLP_DURACION_DESCONOCIDA",
  "YTDLP_METADATA", "YTDLP_AUTENTICACION", "YTDLP_COOKIES_SESION", "YTDLP_COOKIES_ARCHIVO",
  "YTDLP_COOKIES_FORMATO", "YTDLP_COOKIES_TEMPORAL", "YTDLP_HTTP_403", "YTDLP_HTTP_429", "YTDLP_RED",
  "YTDLP_TIMEOUT", "YTDLP_BIN_AUSENTE", "YTDLP_PROCESO", "YTDLP_PROCESO_SENAL", "YTDLP_FALLO",
  "TIMEOUT", "MOTOR_FALLO", "SIN_MOTOR", "WAV_INVALIDO", "SIN_CONVERSOR", "CONVERSION_FALLO", "OGG_INVALIDO",
  "PIPER_MODELO_FALTA", "PIPER_BIN_FALTA", "PIPER_FALLO",
  "IA_SIN_PROVEEDOR", "IA_RESPUESTA_FALLIDA", "IA_RED", "IA_TIMEOUT", "IA_RESPUESTA_VACIA",
]);

// Código corto para cruzar el mensaje del chat con la línea de logs/errores.log.
function referenciaError() { return crypto.randomBytes(3).toString("hex"); }

// Nombre del comando para el log. NUNCA incluye argumentos (podrían ser texto privado).
function comandoParaLog(t) {
  const m = /^!([a-záéíóúñ][a-z0-9áéíóúñ_-]{0,29})/i.exec(String(t ?? "").trim());
  return m ? `!${m[1].toLowerCase()}` : "(mensaje sin comando)";
}

function origenesError(err) {
  if (!(err instanceof Error)) return [];
  const origenes = [];
  for (const linea of String(err.stack ?? "").split("\n").slice(1, 13)) {
    const marco = /^\s+at (?:.* \((.+)\)|(.+))$/.exec(linea);
    const ubicacion = marco && /^(.+\.js):(\d{1,7}):(\d{1,5})$/.exec(marco[1] || marco[2]);
    if (!ubicacion || !path.isAbsolute(ubicacion[1])) continue;
    const rel = path.relative(RAIZ, ubicacion[1]).split(path.sep).join("/");
    if (!/^(?:index\.js|(?:commands|database|providers|utils|middlewares)\/(?:[a-zA-Z][\w-]*\/)*[a-zA-Z][\w-]*\.js)$/.test(rel)) continue;
    origenes.push(`${rel}:${ubicacion[2]}:${ubicacion[3]}`);
    if (origenes.length === 3) break;
  }
  return origenes;
}

// Línea compartible en stderr. Nunca se imprime err.message, stderr de un hijo,
// texto del comando, identidades, URLs, argumentos ni rutas absolutas.
function informarFalloComando(comando, etapa, err, datos = {}) {
  const ref = referenciaError();
  const codigo = datos.codigo ?? err?.code ?? err?.cause?.code;
  const log = {
    ref,
    comando: comandoParaLog(comando),
    etapa: ETAPAS.has(etapa) ? etapa : "ejecucion",
    clase: CLASES.has(err?.name) ? err.name : "Error",
    codigo: CODIGOS.has(codigo) ? codigo : "FALLO",
  };
  if (PROVEEDORES.has(datos.proveedor)) log.proveedor = datos.proveedor;
  const http = datos.http ?? err?.output?.statusCode;
  if (Number.isInteger(http) && http >= 400 && http <= 599) log.http = http;
  const origenes = origenesError(err);
  if (origenes.length) log.origen = origenes;
  console.error("NEXA_ERROR " + JSON.stringify(log));
  return ref;
}

// Texto breve de la causa, solo para el Owner.
function detalleParaOwner(err) {
  const nombre = (err && err.name) || "Error";
  const msg = redactar((err && err.message) ?? err ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
  return `${nombre}: ${msg}`;
}

// Mensaje del chat. Usuarios: genérico + referencia. Owner: además la causa breve.
function mensajeErrorComando(ref, err, esOwner) {
  return esOwner
    ? `❌ Ocurrió un error (ref ${ref}).\n🔎 ${detalleParaOwner(err)}`
    : `❌ Ocurrió un error (ref ${ref}). Intenta de nuevo.`;
}

module.exports = { referenciaError, comandoParaLog, detalleParaOwner, mensajeErrorComando, informarFalloComando };
