const fs = require("node:fs");
const path = require("node:path");

const LIMITE = 1024 * 1024;
const SECRETOS_RENDER = "/etc/secrets";

function errorCookies(code, mensaje) {
  return Object.assign(new Error(mensaje), { code });
}

function resolverOrigen(origen) {
  if (!path.isAbsolute(origen)) return null;
  const ruta = path.resolve(origen);
  const destino = fs.realpathSync(ruta);
  if (process.platform !== "linux" || !ruta.startsWith(SECRETOS_RENDER + "/")) {
    return destino === ruta && !fs.lstatSync(ruta).isSymbolicLink() ? ruta : null;
  }
  if (fs.realpathSync(SECRETOS_RENDER) !== SECRETOS_RENDER) return null;
  const relativo = path.relative(SECRETOS_RENDER, destino);
  if (!relativo || relativo === ".." || relativo.startsWith("../") || path.isAbsolute(relativo) ||
      path.basename(destino) !== path.basename(ruta)) return null;
  return destino;
}

function leerCookies(origen) {
  let fd;
  try {
    const ruta = resolverOrigen(origen);
    if (!ruta) throw new Error();
    const previo = fs.lstatSync(ruta);
    if (!previo.isFile() || (process.platform !== "win32" && (previo.mode & 0o027) !== 0)) throw new Error();
    const { O_RDONLY, O_NOFOLLOW = 0, O_NONBLOCK = 0 } = fs.constants;
    fd = fs.openSync(ruta, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    const abierto = fs.fstatSync(fd);
    if (!abierto.isFile() || previo.dev !== abierto.dev || previo.ino !== abierto.ino ||
        previo.mode !== abierto.mode || resolverOrigen(origen) !== ruta) throw new Error();
    if (abierto.size > LIMITE) return null;

    const bytes = Buffer.alloc(abierto.size + 1);
    let total = 0;
    while (total < bytes.length) {
      const leidos = fs.readSync(fd, bytes, total, bytes.length - total, null);
      if (!leidos) break;
      total += leidos;
    }
    return total === abierto.size ? bytes.subarray(0, total) : null;
  } catch {
    throw errorCookies("YTDLP_COOKIES_ARCHIVO", "El archivo de cookies de YouTube no está disponible o no es legible");
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function formatoValido(bytes) {
  if (!bytes) return false;
  let texto;
  try {
    texto = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch { return false; }
  const [cabecera, ...lineas] = texto.split(/\r?\n/);
  if (!/^# (?:Netscape )?HTTP Cookie File$/.test(cabecera)) return false;

  let entradas = 0;
  for (const linea of lineas) {
    if (!linea.trim() || (linea.startsWith("#") && !linea.startsWith("#HttpOnly_"))) continue;
    const campos = linea.replace(/^#HttpOnly_/, "").split("\t");
    const [dominio, subdominios, ruta, seguro, vence] = campos;
    if (campos.length !== 7 || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(linea) ||
        !/^\.?(?:[a-z0-9-]+\.)*youtube\.com$/i.test(dominio) ||
        subdominios !== (dominio.startsWith(".") ? "TRUE" : "FALSE") ||
        !ruta.startsWith("/") || !/^(TRUE|FALSE)$/.test(seguro) || !/^\d*$/.test(vence)) return false;
    entradas++;
  }
  return entradas > 0;
}

function validarArchivoCookies(origen) {
  const leidos = leerCookies(origen);
  // Algunos editores añaden BOM, que el lector Netscape de yt-dlp no admite.
  const bom = Buffer.from([0xef, 0xbb, 0xbf]);
  const bytes = leidos?.subarray(0, bom.length).equals(bom) ? leidos.subarray(bom.length) : leidos;
  if (!formatoValido(bytes)) {
    leidos?.fill(0);
    throw errorCookies("YTDLP_COOKIES_FORMATO", "El archivo de cookies de YouTube no es un archivo Netscape válido de hasta 1 MiB");
  }
  return bytes;
}

function comprobarArchivoCookies(origen) {
  validarArchivoCookies(origen).fill(0);
}

function prepararCookies(origen, trabajo) {
  const bytes = validarArchivoCookies(origen);
  // yt-dlp puede reescribir su cookie jar, incluso al consultar metadata.
  // La copia queda en un subdirectorio que la búsqueda del multimedia ignora.
  try {
    const directorio = fs.mkdtempSync(path.join(trabajo, ".yt-dlp-"));
    const copia = path.join(directorio, "cookies.txt");
    fs.writeFileSync(copia, bytes, { mode: 0o600, flag: "wx" });
    return copia;
  } catch {
    throw errorCookies("YTDLP_COOKIES_TEMPORAL", "No se pudo preparar la copia privada de cookies de YouTube");
  } finally {
    bytes.fill(0);
  }
}

module.exports = { prepararCookies, comprobarArchivoCookies };
