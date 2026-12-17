// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🧰 UTILIDADES COMUNES — Nexa
//
// Restaurado sobre código existente y verificado (sin implementaciones nuevas):
// • funciones históricas de la versión modular anterior:
//   formatDuracion, formatoFecha, normalizar, mencionados,
//   contieneLink, contienePalabraProhibida, esConsultaTecnica;
// • jidNumero delega en utils/jid.js::limpiar (limpieza robusta de JIDs:
//   soporta LID y sufijos de dispositivo "número:dev@dominio");
// • sanitizarExpresion conserva el cuerpo endurecido de Fase 3.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { isIP } = require("node:net");
const { limpiar } = require("./jid");

// Extrae solo la parte numérica de un JID (compatible con los usos de Nexa)
function jidNumero(jid) {
  return limpiar(jid);
}

function formatDuracion(ms) {
  const s  = Math.floor(ms / 1000);
  const h  = Math.floor(s / 3600);
  const m  = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const p  = [];
  if (h)  p.push(`${h}h`);
  if (m)  p.push(`${m}m`);
  p.push(`${ss}s`);
  return p.join(" ");
}

function formatoFecha() {
  return new Date().toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short" });
}

function normalizar(s) {
  return (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

const TLD = new Set(readFileSync(join(__dirname, "tlds-iana.txt"), "ascii")
  .split(/\r?\n/).filter((linea) => linea && !linea.startsWith("#")).map((linea) => linea.toLowerCase()));
// Algunas terminaciones forman palabras o nombres de archivo al escribir sin espacio.
const AMBIGUOS = new Set(["es", "us", "in", "me", "de", "io", "zip", "mov", "py", "go", "rs", "md", "se", "si", "no", "to", "va"]);
const TEXTO_TECNICO = new Set(["asp.net", "socket.io"]);
const ARCHIVO_SHELL = /^(?:script|install|setup|build|deploy|start|stop|run|test|configure|bootstrap)\.sh$/iu;
const ACORTADORES = new Set(["wa.me", "t.me", "bit.ly", "goo.gl", "ow.ly", "is.gd", "buff.ly"]);

const MAX_TEXTO_ANTILINK = 256 * 1024; // unidades UTF-16
const MAX_TOKEN_ENLACE = 4096;
// Cada intento ocupa al menos dos unidades propias ("](" o una etiqueta con ":").
const MAX_MARCADORES_ANTILINK = MAX_TEXTO_ANTILINK / 2;

function hostValido(host) {
  if (isIP(host.replace(/^\[|\]$/g, ""))) return true;
  return host.length <= 253 && host.replace(/\.$/, "").split(".").every(
    (etiqueta) => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(etiqueta));
}

function esEnlace(token, contextoExplicito = false) {
  const recortado = token.length > MAX_TOKEN_ENLACE;
  let inicio = 0, fin = Math.min(token.length, MAX_TOKEN_ENLACE);
  while (inicio < fin && "#*~¡¿".includes(token[inicio])) inicio++;
  while (fin > inicio && "*~.,;!?".includes(token[fin - 1])) fin--;
  let pieza = token.slice(inicio, fin);
  if (pieza.startsWith("[") && !/^\[[a-f\d]*:/iu.test(pieza)) pieza = pieza.slice(1);

  const esquema = /(?:^|[.:=])(https?:\/\/)/iu.exec(pieza);
  if (esquema) pieza = pieza.slice(esquema.index + esquema[0].length - esquema[1].length);
  else pieza = pieza.replace(/^[\p{L}][\p{L}\p{M}_-]*[:=](?=[\p{L}\[/])/u, "");
  const relativo = pieza.startsWith("//");
  const destino = relativo ? pieza.slice(2) : pieza;
  if (!/^(?:https?:\/\/)?\[/iu.test(destino)) {
    let cierre = pieza.length;
    while (cierre > 0 && pieza[cierre - 1] === "]") cierre--;
    pieza = pieza.slice(0, cierre);
  }
  const candidato = relativo ? pieza.slice(2) : pieza;

  const sinEsquema = esquema ? candidato.slice(esquema[1].length) : candidato;
  if (recortado && !/[/?#]/u.test(sinEsquema)) return false;
  const autoridad = sinEsquema.split(/[/?#]/u, 1)[0];
  if (!esquema && (!autoridad || autoridad.includes("@"))) return false;
  const ipOriginal = autoridad.startsWith("[")
    ? /^\[([a-f\d:.]+)\](?::\d+)?$/iu.exec(autoridad)?.[1]
    : autoridad.replace(/:\d+$/u, "");
  if (!esquema && !autoridad.includes(".") && !isIP(ipOriginal || "")) return false;

  let url;
  try { url = new URL(esquema ? candidato : "https://" + candidato); } catch { return false; }
  if (!hostValido(url.hostname)) return false;
  if (esquema) return true;
  const familia = isIP(ipOriginal || "");
  const contextoUrl = contextoExplicito || relativo || /[/?#]/u.test(candidato) || /:\d+$/u.test(autoridad);
  if (familia) {
    if (familia === 6 || contextoUrl) return true;
    return false;
  }

  const ascii = url.hostname.replace(/\.$/, "");
  const etiquetas = ascii.split(".");
  const tld = etiquetas.at(-1);
  if (etiquetas.length < 2 || !/[a-z]/iu.test(tld)) return false;
  const www = etiquetas.length >= 3 && ascii.startsWith("www.");
  if (ACORTADORES.has(ascii)) return true;
  // Los nombres de bibliotecas y los anclajes de Markdown local son habituales en texto técnico.
  if (!contextoUrl && /^lib[a-z\d_-]+\.so$/u.test(ascii)) return false;
  if (!contextoExplicito && /^(?:readme|changelog|contributing|license)\.md#/iu.test(candidato)) return false;

  if (!contextoUrl && !www) {
    if (TEXTO_TECNICO.has(ascii) || ARCHIVO_SHELL.test(ascii)) return false;
    if (etiquetas.length === 2 && AMBIGUOS.has(tld)) {
      // Una etiqueta DNS compuesta orienta la detección sin relajar archivos y expresiones de los demás TLD.
      const compuesto = /^(?:[a-z]{2,}-[a-z\d]{2,}|[a-z]{4,}\d{2,})$/u.test(etiquetas[0]);
      if (!["io", "me", "to", "es"].includes(tld) || !compuesto) return false;
    }
  }
  if (TLD.has(tld)) return true;
  return false;
}

function contieneLink(texto) {
  if (typeof texto !== "string") return false;
  const recortado = texto.length > MAX_TEXTO_ANTILINK;
  const normal = texto.slice(0, MAX_TEXTO_ANTILINK)
    .replace(/[\u200B-\u200D\u2060\uFEFF]/gu, "").replace(/[\u3002\uFF0E\uFF61]/gu, ".");
  const marcadores = /\[+|\]+|[\r\n]+|(?<![\p{L}\p{M}\p{N}_.@/-])(?:url|enlace|link|(?:sitio|página)\s{1,16}web)\s{0,16}:/giu;
  const espacios = /\s*/uy;
  const destino = /[^\s<>(){}«»“”‘’"'\x60,;|•–—…]+/uy;
  const indicios = /[.\[]|https?:\/\//giu;
  let apertura = -1;
  let finDestino = 0;
  let proximoIndicio = -1;
  let procesados = 0;
  for (const marca of normal.matchAll(marcadores)) {
    const literal = marca[0];
    let desde = marca.index + literal.length;
    if (literal[0] === "[") {
      apertura = desde - 1;
      continue;
    }
    if (literal[0] === "]") {
      const valido = literal.length === 1 && apertura !== -1 && marca.index > apertura + 1 && normal[desde] === "(";
      apertura = -1;
      if (!valido) continue;
      desde++;
    } else if (literal[0] === "\r" || literal[0] === "\n") {
      apertura = -1;
      continue;
    }
    if (++procesados > MAX_MARCADORES_ANTILINK) break;

    // Los destinos pueden solaparse cuando varios marcadores aparecen en un token.
    // Se busca su borde una vez y se reutiliza para los demás marcadores del tramo.
    if (desde >= finDestino) {
      espacios.lastIndex = desde;
      espacios.test(normal);
      desde = espacios.lastIndex;
      destino.lastIndex = desde;
      if (!destino.test(normal)) continue;
      finDestino = destino.lastIndex;
    }
    if (recortado && finDestino === normal.length) continue;

    // Un host candidato necesita un punto, corchetes IPv6 o un esquema.
    if (desde > proximoIndicio) {
      indicios.lastIndex = desde;
      proximoIndicio = indicios.exec(normal)?.index ?? Infinity;
    }
    const hasta = Math.min(finDestino, desde + MAX_TOKEN_ENLACE);
    if (proximoIndicio >= hasta) continue;
    // La unidad extra permite que esEnlace sepa si está analizando un prefijo.
    if (esEnlace(normal.slice(desde, Math.min(finDestino, hasta + 1)), true)) return true;
  }
  const tokens = /[^\s<>(){}«»“”‘’"'\x60,;|•–—…\uFE0F\p{Extended_Pictographic}]+/gu;
  for (const { 0: token, index } of normal.matchAll(tokens)) {
    if (recortado && index + token.length === normal.length) break;
    if ((token.includes(".") || (token.includes(":") && /[\/\[]/u.test(token))) && esEnlace(token)) return true;
  }
  return false;
}

function contienePalabraProhibida(texto, lista) {
  if (!lista?.length || !texto) return null;
  const t = normalizar(texto);
  for (const p of lista) {
    if (t.includes(normalizar(p))) return p;
  }
  return null;
}

function mencionados(msg) {
  return msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
}

// ── Agregadas para Nexa Plus (comandos de IA/multimedia) ──────────────────

// Detecta si la consulta es técnica/programación para aumentar max_tokens
function esConsultaTecnica(texto) {
  const keywords = [
    "codigo", "code", "python", "javascript", "js", "html", "css",
    "node", "api", "linux", "bash", "sql", "database", "ciberseguridad",
    "hack", "error", "bug", "función", "class", "npm",
    "git", "docker", "servidor", "server", "deploy", "variable",
  ];
  const t = texto.toLowerCase();
  return keywords.some(k => t.includes(k));
}

// Sanitiza expresiones matemáticas para evaluación segura (!calcular:)
function sanitizarExpresion(expr) {
  // Eliminar todo excepto números, operadores básicos, paréntesis, espacios y %
  let limpia = expr.replace(/[^0-9+\-*/().%, ]/g, "");

  // Convertir porcentajes formato "X% de Y" o "X%" a formato matemático
  limpia = limpia.replace(/(\d+(?:\.\d+)?)\s*%\s*(?:de\s*)?(\d+(?:\.\d+)?)/gi, "($1/100)*$2");
  limpia = limpia.replace(/(\d+(?:\.\d+)?)\s*%\s*/gi, "($1/100)");

  // Eliminar espacios múltiples
  limpia = limpia.replace(/\s+/g, " ").trim();

  // Limitar longitud para prevenir DoS por expresiones excesivamente largas
  if (limpia.length > 100) {
    return null;
  }

  // Limitar cantidad de operadores para prevenir expresiones excesivamente complejas
  const operadores = (limpia.match(/[+\-*/]/g) || []).length;
  if (operadores > 10) {
    return null;
  }

  // Verificar que no haya patrones peligrosos (aunque el filtro inicial debería haberlos eliminado)
  const patronesPeligrosos = [
    /[^\d\s+\-*/().%]/, // Cualquier caracter no permitido
    /\/{2,}/,           // División múltipla que podría indicar intento de comentario
    /\(\s*\)/,          // Paréntesis vacíos
    /[\+\-*/]{2,}/,     // Operadores múltiples consecutivos
  ];

  for (const patron of patronesPeligrosos) {
    if (patron.test(limpia)) {
      return null;
    }
  }

  return limpia;
}

module.exports = {
  jidNumero, formatDuracion, formatoFecha,
  normalizar, contieneLink, MAX_TEXTO_ANTILINK, contienePalabraProhibida, mencionados,
  esConsultaTecnica, sanitizarExpresion,
};
