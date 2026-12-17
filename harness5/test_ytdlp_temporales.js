const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { spawn } = require("node:child_process");
const { setTimeout: esperar } = require("node:timers/promises");
const cfg = require("./config/config");
const { DOWNLOADS_DIR, crearDirectorioTrabajo, limpiarDescargasAlArrancar } = require("./commands/multimedia/utils");
const { ejecutarYtDlp } = require("./commands/multimedia/ytdlp");
const { descargarMedia, estadoDescargas, limpiarDescarga } = require("./commands/multimedia/downloader");

async function hasta(condicion) {
  const limite = Date.now() + 8000;
  while (!condicion()) {
    if (Date.now() >= limite) throw new Error("No se alcanzó el estado esperado del proceso sintético");
    await esperar(25);
  }
}

function estaActivo(pid) {
  try { process.kill(pid, 0); }
  catch (error) { if (error.code === "ESRCH") return false; throw error; }
  if (process.platform !== "linux") return true;
  try { return !/\) Z /.test(fs.readFileSync("/proc/" + pid + "/stat", "utf8")); }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
}

function prepararCookiesSinteticas(carpeta) {
  const jar = path.join(carpeta, "cookies.txt");
  fs.writeFileSync(jar, "# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tTEST\tsintetico\n", { mode: 0o600 });
  return jar;
}

async function probarLimpieza() {
  const desconocido = fs.mkdtempSync(path.join(DOWNLOADS_DIR, "yt-"));
  const incompleto = crearDirectorioTrabajo();
  const retirado = crearDirectorioTrabajo();
  const externo = fs.mkdtempSync(path.join(os.tmpdir(), "nexa-no-tocar-"));
  const link = path.join(DOWNLOADS_DIR, "yt-nexa-123ABC");
  try {
    fs.mkdirSync(path.join(incompleto, ".nexa-proceso-iniciando"), { mode: 0o700 });
    prepararCookiesSinteticas(retirado);
    if (process.platform !== "win32") {
      const concluido = spawn(process.execPath, ["-e", ""], { detached: true, stdio: "ignore" });
      fs.mkdirSync(path.join(retirado, ".nexa-grupo-" + concluido.pid), { mode: 0o700 });
      await once(concluido, "exit");
      fs.symlinkSync(externo, link, "dir");
    }
    const resultado = limpiarDescargasAlArrancar();
    assert.equal(resultado.retiradas, 1);
    assert.equal(resultado.conservadas, process.platform === "win32" ? 2 : 3);
    assert.ok(!fs.existsSync(retirado) && fs.existsSync(incompleto) && fs.existsSync(desconocido));
    assert.ok(fs.statSync(externo).isDirectory());
    if (process.platform !== "win32") assert.ok(fs.lstatSync(link).isSymbolicLink());
  } finally {
    for (const ruta of [desconocido, incompleto, retirado, link, externo]) fs.rmSync(ruta, { recursive: true, force: true });
  }
}

async function probarHuerfano() {
  if (process.platform !== "linux") return "requiere grupos de proceso de Linux";
  const trabajo = crearDirectorioTrabajo();
  const listo = path.join(trabajo, "pid");
  const salir = path.join(trabajo, "terminar");
  const jar = prepararCookiesSinteticas(trabajo);
  // El nieto vive de forma acotada y puede salir por un archivo de control.
  const nieto = `
    const fs = require("node:fs");
    fs.writeFileSync("pid", String(process.pid));
    const fin = Date.now() + 12000;
    setInterval(() => { if (Date.now() >= fin || fs.existsSync("terminar")) process.exit(0); }, 25);
  `;
  const padre = `
    const cfg = require("./config/config");
    cfg.YTDLP_BIN = process.execPath;
    require("./commands/multimedia/ytdlp").ejecutarYtDlp(["-e", ${JSON.stringify(nieto)}], {
      cwd: process.argv[1], trabajo: process.argv[1], timeoutMs: 15000
    }).catch(() => { process.exitCode = 1; });
  `;
  const hijo = spawn(process.execPath, ["-e", padre, trabajo], { stdio: "ignore" });
  const fin = once(hijo, "exit");
  let pid;
  try {
    await hasta(() => fs.existsSync(listo) && /^\d+$/.test(fs.readFileSync(listo, "utf8")));
    pid = Number(fs.readFileSync(listo, "utf8"));
    assert.ok(estaActivo(pid));
    assert.ok(hijo.kill("SIGKILL"));
    assert.deepEqual(await fin, [null, "SIGKILL"]);
    assert.ok(estaActivo(pid));
    assert.deepEqual(limpiarDescargasAlArrancar(), { retiradas: 0, conservadas: 1 });
    assert.ok(fs.existsSync(jar));
  } finally {
    if (hijo.exitCode === null && hijo.signalCode === null) hijo.kill("SIGKILL");
    await fin;
    if (fs.existsSync(trabajo)) {
      fs.writeFileSync(salir, "");
      if (pid) await hasta(() => !estaActivo(pid));
      fs.rmSync(trabajo, { recursive: true, force: true });
    }
  }
}

async function probarTimeout() {
  const fuente = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "nexa-timeout-"));
  const jar = prepararCookiesSinteticas(fuente);
  const original = fs.readFileSync(jar);
  cfg.YTDLP_COOKIES_FILE = jar;
  cfg.YTDLP_BIN = process.execPath;
  let directorio;
  try {
    const descarga = descargarMedia("https://youtu.be/aaaaaaaaaaa", {
      usarCookies: true,
      obtenerMetadata: () => ({ duration: 2 }),
      descargar: (_url, trabajo) => {
        directorio = trabajo;
        return ejecutarYtDlp(["-e", "setInterval(() => {}, 1000)"], { cwd: trabajo, trabajo, timeoutMs: 1500 });
      },
    });
    const rechazo = assert.rejects(descarga, { code: "YTDLP_TIMEOUT" });
    await hasta(() => Boolean(directorio));
    const marca = fs.readdirSync(directorio).find((f) => f.startsWith(".nexa-grupo-"));
    assert.ok(marca);
    const pid = Number(marca.slice(".nexa-grupo-".length));
    assert.ok(estaActivo(pid));
    await rechazo;
    await hasta(() => !estaActivo(pid));
    assert.equal(fs.existsSync(directorio), false);
    assert.deepEqual(fs.readFileSync(jar), original);
    assert.equal(estadoDescargas().activas, 0);
  } finally {
    fs.rmSync(fuente, { recursive: true, force: true });
  }
}

async function probarLimiteDuranteEntrega() {
  const anterior = cfg.YTDLP_MAX_CONCURRENT;
  cfg.YTDLP_MAX_CONCURRENT = 1;
  const opciones = {
    obtenerMetadata: () => ({ duration: 2 }),
    descargar: (_url, trabajo) => {
      const archivo = path.join(trabajo, "audio.mp3");
      fs.writeFileSync(archivo, "contenido simulado");
      return archivo;
    },
  };
  let primera, segunda;
  try {
    primera = await descargarMedia("https://youtu.be/aaaaaaaaaaa", opciones);
    assert.equal(estadoDescargas().activas, 1);
    await assert.rejects(descargarMedia("https://youtu.be/bbbbbbbbbbb", opciones), /simultáneas/);
    assert.ok(fs.existsSync(primera.filePath));
    cfg.YTDLP_MAX_CONCURRENT = 2;
    await assert.rejects(descargarMedia("https://www.youtube.com/watch?v=aaaaaaaaaaa", opciones), /ya se está procesando/);
    assert.equal(estadoDescargas().activas, 1);
    limpiarDescarga(primera);
    assert.equal(estadoDescargas().activas, 0);
    segunda = await descargarMedia("https://youtu.be/bbbbbbbbbbb", opciones);
    assert.ok(fs.existsSync(segunda.filePath));
  } finally {
    limpiarDescarga(primera);
    limpiarDescarga(segunda);
    cfg.YTDLP_MAX_CONCURRENT = anterior;
  }
}

(async () => {
  fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
  const pruebas = [
    ["inicio retira trabajos con grupo concluido y conserva enlaces, directorios antiguos y arranques ambiguos", probarLimpieza],
    ["SIGKILL del padre conserva el trabajo de un proceso huérfano todavía activo", probarHuerfano],
    ["timeout termina el proceso real y retira los temporales sin alterar las cookies de origen", probarTimeout],
    ["el límite de descargas sigue vigente mientras el archivo espera la entrega", probarLimiteDuranteEntrega],
  ];
  for (const [nombre, prueba] of pruebas) {
    try {
      const motivo = await prueba();
      console.log(motivo ? `SKIP ${nombre}: ${motivo}` : `PASS ${nombre}`);
    } catch (error) {
      console.error(`FAIL ${nombre}: ${error.stack}`);
      process.exitCode = 1;
    }
  }
})();
