const fs = require("node:fs");
const path = require("path");

const logger = require("../../utils/logger");
const cfg = require("../../config/config");
const { comprobarAbierto } = require("../../utils/procesosMultimedia");
const { obtenerMetadata, descargar } = require("./ytdlp");
const { prepararCookies } = require("./cookies");
const {
  crearDirectorioTrabajo,
  diagnosticoMultimedia,
  eliminarRuta,
  esRutaDescargaSegura,
  limitarTexto,
  validarUrlMedia,
} = require("./utils");

const activas = new Set();
const temporales = new Set();
const entregas = new Map();

async function descargarMedia(inputUrl, options = {}) {
  comprobarAbierto();
  const url = validarUrlMedia(inputUrl);
  const normalizada = new URL(url);
  const idVideo = normalizada.hostname === "youtu.be" ? normalizada.pathname.slice(1) : normalizada.searchParams.get("v");
  const tipo = options.tipo || "video";
  if (!["video", "audio"].includes(tipo)) {
    throw new Error("Tipo de descarga no soportado");
  }
  const maxConcurrent = Math.max(1, cfg.YTDLP_MAX_CONCURRENT);
  if (activas.size >= maxConcurrent) {
    throw new Error("Límite de descargas simultáneas alcanzado");
  }
  if (activas.has(idVideo)) {
    throw new Error("Esta URL ya se está procesando");
  }

  activas.add(idVideo);
  const inicio = Date.now();
  const usarCookies = options.usarCookies === true && Boolean(cfg.YTDLP_COOKIES_FILE);
  let etapa = "preparar_temporal";
  let trabajo;
  let entregando = false;

  try {
    trabajo = crearDirectorioTrabajo();
    temporales.add(trabajo);
    if (usarCookies) etapa = "preparar_cookies";
    const cookiesFile = usarCookies ? prepararCookies(cfg.YTDLP_COOKIES_FILE, trabajo) : undefined;
    const extraccion = { cookiesFile, trabajo, tipo };
    etapa = "metadata";
    const metadata = await (options.obtenerMetadata || obtenerMetadata)(url, extraccion);
    comprobarAbierto();
    etapa = "descarga";
    const filePath = await (options.descargar || descargar)(url, trabajo, tipo, extraccion);
    comprobarAbierto();
    if (cookiesFile) {
      etapa = "limpiar_cookies";
      fs.rmSync(path.dirname(cookiesFile), { recursive: true, force: true });
    }
    const resultado = {
      filePath,
      metadata: {
        id: limitarTexto(metadata.id, 80),
        title: limitarTexto(metadata.title || "Contenido descargado"),
        duration: metadata.duration,
        ext: path.extname(filePath).slice(1).toLowerCase(),
      },
      trabajo,
    };
    // El temporal ocupa espacio hasta que WhatsApp termina de enviar el archivo.
    entregas.set(trabajo, idVideo);
    entregando = true;
    return resultado;
  } catch (error) {
    limpiarDescarga({ trabajo });
    if (error?.code === "NEXA_MULTIMEDIA_CIERRE") throw error;
    const codigo = /^YTDLP_[A-Z0-9_]+$/.test(error?.code || "") ? error.code : "NEXA_MULTIMEDIA_INTERNO";
    const salida = Number.isInteger(error?.exitCode) ? ` salida=${error.exitCode}` : "";
    const senal = /^SIG[A-Z0-9]+$/.test(error?.signal || "") ? ` señal=${error.signal}` : "";
    const diagnostico = codigo === "NEXA_MULTIMEDIA_INTERNO" ? ` ${diagnosticoMultimedia(error)}` : "";
    logger.error(
      `Error de yt-dlp (${tipo}) etapa=${etapa} host=${new URL(url).hostname} ` +
      `modo=${usarCookies ? "cookies" : "anonimo"} código=${codigo}${salida}${senal} duración=${Date.now() - inicio}ms${diagnostico}`
    );
    throw error;
  } finally {
    if (!entregando) activas.delete(idVideo);
  }
}

function limpiarDescarga(descarga) {
  const trabajo = descarga?.trabajo;
  const idVideo = entregas.get(trabajo);
  if (idVideo !== undefined) {
    entregas.delete(trabajo);
    activas.delete(idVideo);
  }
  if (temporales.has(trabajo) && esRutaDescargaSegura(trabajo)) {
    if (eliminarRuta(trabajo)) temporales.delete(trabajo);
  }
}

function limpiarDescargasEnCierre() {
  for (const trabajo of temporales) limpiarDescarga({ trabajo });
  return temporales.size === 0;
}

function estadoDescargas() {
  return { activas: activas.size, máximo: Math.max(1, cfg.YTDLP_MAX_CONCURRENT) };
}

module.exports = { descargarMedia, limpiarDescarga, estadoDescargas, limpiarDescargasEnCierre };
