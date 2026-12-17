const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const activos = new Set();
const gruposPosix = process.platform !== "win32";
let cerrando = false;
const PENDIENTE = ".nexa-proceso-iniciando";
const PREFIJO_GRUPO = ".nexa-grupo-";

function directorioPuedeTenerProcesos(ruta) {
  for (const nombre of fs.readdirSync(ruta)) {
    if (nombre === PENDIENTE) return true;
    if (!nombre.startsWith(PREFIJO_GRUPO)) continue;
    const pid = Number(nombre.slice(PREFIJO_GRUPO.length));
    if (!gruposPosix || !Number.isSafeInteger(pid) || pid <= 1) return true;
    try { process.kill(-pid, 0); return true; }
    catch (error) { if (error.code !== "ESRCH") return true; }
  }
  return false;
}

function errorCierre() {
  return Object.assign(new Error("La tarea multimedia se canceló por cierre"), { code: "NEXA_MULTIMEDIA_CIERRE" });
}

function comprobarAbierto() {
  if (cerrando) throw errorCierre();
}

function terminarArbol(child) {
  const matarHijo = () => { try { child.kill("SIGKILL"); } catch {} };
  if (!child.pid) return matarHijo();
  if (gruposPosix) {
    try { process.kill(-child.pid, "SIGKILL"); } catch { matarHijo(); }
    return;
  }
  // En Windows child.kill() solo detiene el líder. taskkill cierra el árbol de
  // yt-dlp, incluidas las conversiones que ejecuta en procesos propios.
  const sistema = process.env.SystemRoot;
  const binario = sistema ? path.join(sistema, "System32", "taskkill.exe") : "taskkill.exe";
  return new Promise((resolve) => {
    let tarea;
    try {
      tarea = spawn(binario, ["/PID", String(child.pid), "/T", "/F"], {
        shell: false, windowsHide: true, stdio: "ignore",
      });
    } catch { matarHijo(); resolve(); return; }
    tarea.once("error", () => { matarHijo(); resolve(); });
    tarea.once("close", (codigo) => { if (codigo !== 0) matarHijo(); resolve(); });
  });
}

function iniciarProceso(spawnFn, bin, args, opciones, directorioTrabajo) {
  comprobarAbierto();
  // Si el padre muere entre spawn y rename, el arranque siguiente conserva el trabajo.
  const reserva = directorioTrabajo && path.join(directorioTrabajo, PENDIENTE);
  if (reserva) fs.mkdirSync(reserva, { mode: 0o700 });
  let child;
  try { child = spawnFn(bin, args, { ...opciones, detached: gruposPosix }); }
  catch (error) {
    if (reserva) fs.rmdirSync(reserva);
    throw error;
  }
  let salir, motivo, terminacion;
  const entrada = {
    child,
    get motivo() { return motivo; },
    get terminacion() { return terminacion; },
    fin: new Promise((resolve) => { salir = resolve; }),
    cancelar(error) {
      if (!motivo) {
        motivo = error;
        terminacion = terminarArbol(child);
      }
      return terminacion;
    },
  };
  activos.add(entrada);
  const retirar = () => { activos.delete(entrada); salir(); };
  child.once("close", retirar);
  child.once("error", () => { if (!child.pid) retirar(); });
  if (reserva) {
    try {
      if (child.pid) fs.renameSync(reserva, path.join(directorioTrabajo, PREFIJO_GRUPO + child.pid));
      else fs.rmdirSync(reserva);
    } catch {
      entrada.cancelar(Object.assign(new Error("No se pudo registrar el proceso de descarga"), { code: "YTDLP_PROCESO_REGISTRO" }));
    }
  }
  return entrada;
}

async function detenerProcesosMultimedia() {
  cerrando = true;
  await Promise.all([...activos].map(async (p) => {
    await p.cancelar(errorCierre());
    await p.fin;
  }));
}

module.exports = { iniciarProceso, comprobarAbierto, detenerProcesosMultimedia, directorioPuedeTenerProcesos };
