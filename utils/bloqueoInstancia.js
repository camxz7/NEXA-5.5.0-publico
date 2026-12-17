const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { randomUUID } = require("node:crypto");
const { bytesRegulares, decodificarUtf8, parsear } = require("./jsonSeguro");

function bootId() {
  try { return fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim(); }
  catch { return null; }
}

function inicioProceso(pid) {
  try {
    const datos = fs.readFileSync("/proc/" + pid + "/stat", "utf8");
    return datos.slice(datos.lastIndexOf(")") + 2).split(" ")[19] || null;
  } catch { return null; }
}

function registro(ruta) {
  const datos = parsear(bytesRegulares(ruta));
  if (!Number.isInteger(datos?.pid) || datos.pid <= 0 || !/^[a-f0-9-]{36}$/i.test(datos.id)) return null;
  return datos;
}

function huerfano(datos) {
  // Los bloqueos antiguos o de otro equipo no aportan procedencia suficiente.
  if (!datos || datos.host !== os.hostname() || datos.plataforma !== process.platform) return false;
  const boot = bootId();
  if (boot && datos.boot && boot !== datos.boot) return true;
  try { process.kill(datos.pid, 0); }
  catch (error) { return error.code === "ESRCH"; }
  const nacimiento = inicioProceso(datos.pid);
  return Boolean(boot && datos.boot === boot && nacimiento && datos.inicio && nacimiento !== datos.inicio);
}

function intentarRecuperar(ruta) {
  // Solo un recuperador puede desvincular un bloqueo viejo. La exclusión
  // definitiva sigue siendo la creación exclusiva del bloqueo principal.
  const guardia = ruta + ".recuperando";
  let fd;
  try { fd = fs.openSync(guardia, "wx", 0o600); }
  catch { return false; }
  try {
    fs.closeSync(fd);
    const datos = registro(ruta);
    if (!huerfano(datos)) return false;
    fs.unlinkSync(ruta);
    return true;
  } catch { return false; }
  finally { fs.rmSync(guardia, { force: true }); }
}

function bloquear(directorio) {
  fs.mkdirSync(directorio, { recursive: true });
  const ruta = path.join(directorio, "nexa.instancia.lock");
  const contenido = JSON.stringify({ pid: process.pid, id: randomUUID(), host: os.hostname(),
    plataforma: process.platform, boot: bootId(), inicio: inicioProceso(process.pid) });
  let fd;
  for (let intento = 0; fd === undefined; intento++) {
    try { fd = fs.openSync(ruta, "wx", 0o600); }
    catch (error) {
      if (error.code !== "EEXIST") throw error;
      if (intento > 0 || !intentarRecuperar(ruta)) throw new Error("El almacén de Nexa ya está bloqueado. Verifica la instancia anterior.");
    }
  }
  try {
    try { fs.writeFileSync(fd, contenido); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
  } catch (error) { fs.rmSync(ruta, { force: true }); throw error; }
  return () => {
    try { if (decodificarUtf8(bytesRegulares(ruta)) === contenido) fs.unlinkSync(ruta); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  };
}

module.exports = { bloquear };
