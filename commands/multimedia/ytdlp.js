const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { iniciarProceso } = require("../../utils/procesosMultimedia");

const cfg = require("../../config/config");
const { ffmpegPath } = require("./ffmpeg");
const {
  bytesAFormatoYtdlp,
  buscarArchivoDescargado,
  validarUrlMedia,
} = require("./utils");

const MAX_OUTPUT = 1024 * 1024;
const ENTORNO_HIJO = /^(?:PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|TMP|TEMP|TMPDIR|XDG_CACHE_HOME|XDG_CONFIG_HOME|LANG|LANGUAGE|LC_[A-Z_]+|TZ|SSL_CERT_FILE|SSL_CERT_DIR|REQUESTS_CA_BUNDLE|CURL_CA_BUNDLE|PREFIX|TERMUX_VERSION)$/i;

function añadirOpcionesExtraccion(args, cookiesFile) {
  if (cookiesFile) {
    // La selección automática usa clientes compatibles con cookies si reconoce la sesión.
    args.push("--cookies", cookiesFile, "--no-cache-dir", "--no-plugin-dirs");
    return;
  }
  args.push("--no-warnings");
  if (cfg.YTDLP_EXTRACTOR_ARGS) {
    args.push("--extractor-args", cfg.YTDLP_EXTRACTOR_ARGS);
  }
}

function errorYtDlp(code, mensaje, exitCode) {
  return Object.assign(new Error(mensaje), { code, exitCode });
}

function formatoDescarga(tipo) {
  if (tipo === "audio") return "bestaudio/best";
  if (tipo === "video") return "best[ext=mp4][height<=720]/best[height<=720]/best";
  throw new Error("Tipo de descarga no soportado");
}

function clasificarSalida(code, signal, stderr, conCookies) {
  if (conCookies && /youtube account cookies are no longer valid/i.test(stderr)) {
    return errorYtDlp("YTDLP_COOKIES_SESION", "yt-dlp informó que las cookies de YouTube dejaron de ser válidas", code);
  }
  if (code === 0) return null;
  if (signal) {
    const error = errorYtDlp("YTDLP_PROCESO_SENAL", "El proceso yt-dlp fue interrumpido por el sistema", code);
    error.signal = signal;
    return error;
  }
  if (/\bHTTP Error 429\b/i.test(stderr)) {
    return errorYtDlp("YTDLP_HTTP_429", "YouTube limitó las solicitudes", code);
  }
  if (/\bHTTP Error 403\b/i.test(stderr)) {
    return errorYtDlp("YTDLP_HTTP_403", "YouTube rechazó la solicitud", code);
  }
  if (/sign in to confirm|youtube is requiring a captcha challenge|use --cookies-from-browser or --cookies for the authentication/i.test(stderr)) {
    return errorYtDlp("YTDLP_AUTENTICACION", "YouTube solicitó autenticación o verificación", code);
  }
  if (/\bHTTP Error 5\d\d\b|timed out|connection (?:refused|reset|aborted)|failure in name resolution|name or service not known|remote end closed connection|certificate verify failed/i.test(stderr)) {
    return errorYtDlp("YTDLP_RED", "No se pudo comunicar con el servicio de descarga", code);
  }
  return errorYtDlp("YTDLP_FALLO", "yt-dlp finalizó con un error de extracción o descarga", code);
}

function ejecutarYtDlp(args, options = {}) {
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs
    : cfg.YTDLP_TIMEOUT_MS;

  return new Promise((resolve, reject) => {
    const proceso = iniciarProceso(spawn, cfg.YTDLP_BIN, args, {
      cwd: options.cwd,
      shell: false,
      windowsHide: true,
      env: Object.fromEntries(Object.entries(process.env).filter(([clave]) => ENTORNO_HIJO.test(clave))),
    }, options.trabajo);

    const { child } = proceso;
    let stdout = "";
    let stderr = "";
    let monitor = null;
    let errorProceso;

    const acumular = (target, chunk) => {
      const texto = chunk.toString();
      return target.length >= MAX_OUTPUT
        ? target
        : `${target}${texto}`.slice(0, MAX_OUTPUT);
    };

    const limpiarControl = () => {
      clearTimeout(timer);
      if (monitor) clearInterval(monitor);
    };

    const timer = setTimeout(() => {
      proceso.cancelar(errorYtDlp("YTDLP_TIMEOUT", `yt-dlp excedió el tiempo máximo de ${timeoutMs} ms`));
    }, timeoutMs);

    if (options.watchDir && Number.isFinite(options.maxBytes)) {
      monitor = setInterval(() => {
        try {
          const total = fs.readdirSync(options.watchDir)
            .map((name) => path.join(options.watchDir, name))
            .filter((file) => fs.statSync(file).isFile())
            .reduce((sum, file) => sum + fs.statSync(file).size, 0);
          if (total > options.maxBytes) {
            proceso.cancelar(errorYtDlp("YTDLP_LIMITE", `La descarga superó el límite de ${options.maxBytes} bytes`));
          }
        } catch {}
      }, 250);
    }

    child.stdout.on("data", (chunk) => { stdout = acumular(stdout, chunk); });
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString()).slice(-MAX_OUTPUT); });

    child.on("error", (error) => {
      errorProceso = error.code === "ENOENT"
        ? errorYtDlp("YTDLP_BIN_AUSENTE", "No se encontró el ejecutable de yt-dlp")
        : errorYtDlp("YTDLP_PROCESO", "No se pudo ejecutar yt-dlp");
      if (!child.pid) {
        limpiarControl();
        reject(proceso.motivo || errorProceso);
      }
    });

    child.on("close", async (code, signal) => {
      limpiarControl();
      await proceso.terminacion;
      if (proceso.motivo) return reject(proceso.motivo);
      const error = errorProceso || clasificarSalida(code, signal, stderr, options.conCookies);
      if (error) return reject(error);
      resolve({ stdout });
    });
  });
}

function parsearJson(texto) {
  const lineas = String(texto).trim().split(/\r?\n/).filter(Boolean);
  for (let i = lineas.length - 1; i >= 0; i--) {
    try {
      return JSON.parse(lineas[i]);
    } catch {}
  }
  throw errorYtDlp("YTDLP_METADATA", "yt-dlp no devolvió metadata JSON válida");
}

async function obtenerMetadata(inputUrl, { cookiesFile, trabajo, tipo = "video" } = {}) {
  const url = validarUrlMedia(inputUrl);
  const args = [
    "--ignore-config",
    "--dump-single-json",
    "--skip-download",
    "--no-playlist",
    "-f", formatoDescarga(tipo),
  ];
  añadirOpcionesExtraccion(args, cookiesFile);
  args.push(url);
  const { stdout } = await ejecutarYtDlp(args, { cwd: trabajo, trabajo, conCookies: Boolean(cookiesFile) });
  const info = parsearJson(stdout);
  validarUrlMedia(info.webpage_url || info.original_url || url);

  if (!Number.isFinite(info.duration) || info.duration < 0) {
    throw errorYtDlp("YTDLP_DURACION_DESCONOCIDA", "No se pudo determinar la duración del contenido");
  }
  if (info.duration > cfg.YTDLP_MAX_DURATION_S) {
    throw errorYtDlp("YTDLP_DURACION_MAX", "El contenido supera la duración máxima");
  }

  const exacto = Number(info.filesize);
  if (exacto > cfg.YTDLP_MAX_BYTES) {
    throw errorYtDlp("YTDLP_LIMITE", "El contenido supera el tamaño máximo");
  }
  if (!(exacto > 0) && Number(info.filesize_approx) > cfg.YTDLP_MAX_BYTES) {
    throw errorYtDlp("YTDLP_TAMANO_ESTIMADO", "El tamaño estimado supera el tamaño máximo");
  }

  return info;
}

async function descargar(inputUrl, outputDir, tipo = "video", { cookiesFile, trabajo } = {}) {
  const url = validarUrlMedia(inputUrl);
  const args = [
    "--ignore-config",
    "--no-playlist",
    "--restrict-filenames",
    "--no-mtime",
    "--newline",
    "--max-filesize", bytesAFormatoYtdlp(cfg.YTDLP_MAX_BYTES),
    "--match-filter", `duration <= ${cfg.YTDLP_MAX_DURATION_S}`,
    "-f", formatoDescarga(tipo),
    "-o", path.join(outputDir, "%(id)s.%(ext)s"),
  ];
  añadirOpcionesExtraccion(args, cookiesFile);

  if (tipo === "video") args.push("--merge-output-format", "mp4");
  if (tipo === "audio") {
    args.push("-x", "--audio-format", "mp3", "--audio-quality", "128K");
  }
  if (ffmpegPath) args.push("--ffmpeg-location", ffmpegPath);
  args.push(url);

  await ejecutarYtDlp(args, {
    cwd: outputDir,
    trabajo,
    watchDir: outputDir,
    maxBytes: cfg.YTDLP_MAX_BYTES,
    conCookies: Boolean(cookiesFile),
  });
  const filePath = buscarArchivoDescargado(outputDir);
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size <= 0) {
    throw new Error("El archivo descargado está vacío o no es válido");
  }
  if (stat.size > cfg.YTDLP_MAX_BYTES) {
    throw errorYtDlp("YTDLP_LIMITE", "El archivo supera el tamaño máximo");
  }

  return filePath;
}

module.exports = {
  descargar,
  ejecutarYtDlp,
  obtenerMetadata,
};
