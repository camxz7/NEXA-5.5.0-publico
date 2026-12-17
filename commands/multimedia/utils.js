const fs = require("fs");
const path = require("path");
const { directorioPuedeTenerProcesos } = require("../../utils/procesosMultimedia");

const DOWNLOADS_DIR = path.join(__dirname, "..", "..", "temp", "downloads");
const NOMBRE_TRABAJO = /^yt-nexa-[a-zA-Z0-9]{6}$/;
const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);
const ALLOWED_HOSTS = new Set([
  "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com",
  "youtu.be", "youtube-nocookie.com", "www.youtube-nocookie.com",
]);
const ID_VIDEO = /^[A-Za-z0-9_-]{11}$/;

function ensureDownloadsDir() {
  fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
  if (!fs.lstatSync(DOWNLOADS_DIR).isDirectory() ||
      fs.realpathSync(DOWNLOADS_DIR) !== path.join(fs.realpathSync(path.join(__dirname, "..", "..")), "temp", "downloads")) {
    throw new Error("La ruta de trabajo multimedia no es un directorio seguro");
  }
  return DOWNLOADS_DIR;
}

function validarUrlMedia(input) {
  if (typeof input !== "string" || !input.trim()) {
    throw new Error("Falta una URL");
  }

  let parsed;
  try {
    parsed = new URL(input.trim());
  } catch {
    throw new Error("La URL no es válida");
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new Error("Solo se permiten URLs HTTP o HTTPS");
  }
  if (parsed.username || parsed.password) {
    throw new Error("No se permiten credenciales dentro de la URL");
  }
  if (parsed.port && !((parsed.protocol === "http:" && parsed.port === "80") ||
                       (parsed.protocol === "https:" && parsed.port === "443"))) {
    throw new Error("No se permiten puertos personalizados");
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!ALLOWED_HOSTS.has(host)) {
    throw new Error("Por ahora solo se admiten URLs públicas de YouTube");
  }
  if ([...parsed.searchParams.keys()].some((key) =>
    ["list", "playlist", "start_radio", "index"].includes(key.toLowerCase()))) {
    throw new Error("Las playlists no están permitidas");
  }

  // Admitir solo rutas conocidas de video. Los parámetros de seguimiento o
  // redirección ajenos al ID no se pasan al cliente de descarga.
  const segmento = parsed.pathname.match(/^\/(?:shorts|live|embed|v)\/([\w-]+)\/?$/)?.[1];
  const valores = parsed.searchParams.getAll("v");
  const id = host === "youtu.be" ? parsed.pathname.match(/^\/([\w-]+)\/?$/)?.[1]
    : parsed.pathname === "/watch" && valores.length === 1 ? valores[0] : segmento;
  if (!ID_VIDEO.test(id || "")) throw new Error("La URL de YouTube no contiene un video individual válido");
  return host === "youtu.be" ? "https://youtu.be/" + id : "https://www.youtube.com/watch?v=" + id;
}

function crearDirectorioTrabajo() {
  ensureDownloadsDir();
  return fs.mkdtempSync(path.join(DOWNLOADS_DIR, "yt-nexa-"));
}

// Se llama bajo el bloqueo de instancia y antes de aceptar solicitudes.
function limpiarDescargasAlArrancar() {
  if (!fs.existsSync(DOWNLOADS_DIR)) return { retiradas: 0, conservadas: 0 };
  const raiz = ensureDownloadsDir();
  let retiradas = 0;
  let conservadas = 0;
  for (const nombre of fs.readdirSync(raiz)) {
    if (!nombre.startsWith("yt-")) continue;
    const ruta = path.join(raiz, nombre);
    try {
      const stat = fs.lstatSync(ruta);
      const propietario = !process.getuid || (stat.uid === process.getuid() && (stat.mode & 0o777) === 0o700);
      if (NOMBRE_TRABAJO.test(nombre) && stat.isDirectory() && propietario &&
          !directorioPuedeTenerProcesos(ruta) && eliminarRuta(ruta)) {
        retiradas++;
        continue;
      }
    } catch { /* Sin evidencia suficiente, conservar el trabajo. */ }
    conservadas++;
  }
  return { retiradas, conservadas };
}

function diagnosticoMultimedia(error) {
  const clases = [TypeError, RangeError, ReferenceError, SyntaxError];
  const clase = clases.find((tipo) => error instanceof tipo)?.name || "Error";
  const sistema = /^(?:EACCES|EPERM|ENOENT|ENOSPC|EROFS|EIO|ENOTDIR|EISDIR)$/.test(error?.code)
    ? ` sistema=${error.code}` : "";
  const frames = String(error?.stack || "").split("\n").slice(1, 12)
    .map((linea) => /[\\/]commands[\\/]multimedia[\\/]([a-z]+\.js:\d+:\d+)\)?$/.exec(linea)?.[1])
    .filter(Boolean).slice(0, 3);
  return `clase=${clase}${sistema}${frames.length ? " origen=" + frames.join(",") : ""}`;
}

function eliminarRuta(target) {
  if (!target) return;
  try {
    fs.rmSync(target, { recursive: true, force: true });
    return true;
  } catch { return false; }
}

function esRutaDescargaSegura(target) {
  if (!target) return false;
  const root = path.resolve(DOWNLOADS_DIR);
  const resolved = path.resolve(target);
  const relative = path.relative(root, resolved);
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function buscarArchivoDescargado(dir) {
  const archivos = fs.readdirSync(dir)
    .filter((name) => !name.endsWith(".part") && !name.endsWith(".ytdl"))
    .map((name) => path.join(dir, name))
    .filter((file) => {
      try {
        return fs.statSync(file).isFile();
      } catch {
        return false;
      }
    });

  if (archivos.length !== 1) {
    throw new Error(archivos.length ? "La descarga produjo un resultado ambiguo" : "yt-dlp no produjo ningún archivo");
  }
  return archivos[0];
}

function limitarTexto(value, max = 120) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

function bytesAFormatoYtdlp(bytes) {
  return `${Math.max(1, Math.floor(bytes / (1024 * 1024)))}M`;
}

module.exports = {
  DOWNLOADS_DIR,
  bytesAFormatoYtdlp,
  buscarArchivoDescargado,
  crearDirectorioTrabajo,
  diagnosticoMultimedia,
  eliminarRuta,
  ensureDownloadsDir,
  esRutaDescargaSegura,
  limitarTexto,
  limpiarDescargasAlArrancar,
  validarUrlMedia,
};
