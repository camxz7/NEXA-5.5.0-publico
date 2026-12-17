const fs = require("fs");
const path = require("path");
const { redactar } = require("./redactar");

const LOGS_DIR = path.join(__dirname, "..", "logs");
fs.mkdirSync(LOGS_DIR, { recursive: true });

const ARCHIVOS = {
  acciones: path.join(LOGS_DIR, "acciones.log"),
  errores: path.join(LOGS_DIR, "errores.log"),
  crashes: path.join(LOGS_DIR, "crashes.log"),
  comandos: path.join(LOGS_DIR, "comandos.log"),
  api: path.join(LOGS_DIR, "api.log"),
};

const MAX_SIZE = 2 * 1024 * 1024;

function ts() {
  return new Date().toLocaleString("es-CO", { dateStyle: "short", timeStyle: "medium" });
}

function escribir(archivo, nivel, mensaje, extra = "") {
  try {
    if (fs.existsSync(archivo) && fs.statSync(archivo).size > MAX_SIZE) {
      fs.renameSync(archivo, `${archivo}.old`);
    }
    const linea = extra
      ? `[${ts()}] [${nivel}] ${mensaje}\n${extra}\n---\n`
      : `[${ts()}] [${nivel}] ${mensaje}\n`;
    fs.appendFileSync(archivo, redactar(linea), { mode: 0o600 });
  } catch {}
}

module.exports = {
  accion(groupId, adminId, accion, objetivo, motivo = "") {
    motivo = String(motivo).replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, 300);
    const msg = `G:${String(groupId).slice(-8)} | A:${String(adminId).split("@")[0]} | ${accion} | O:${String(objetivo).split("@")[0]}${motivo ? ` | ${motivo}` : ""}`;
    escribir(ARCHIVOS.acciones, "ACN", msg);
  },
  error(msg, err = null) {
    console.error(`❌ ${redactar(msg)}`, redactar(err?.message));
    escribir(ARCHIVOS.errores, "ERR", msg, err?.stack || "");
  },
  errorLocal(msg, err = null) {
    escribir(ARCHIVOS.errores, "ERR", msg, err?.stack || "");
  },
  crash(msg, err = null) {
    console.error(`💥 ${redactar(msg)}`, redactar(err?.message));
    escribir(ARCHIVOS.crashes, "CRASH", msg, err?.stack || "");
  },
  info(msg) {
    console.log(`ℹ️  ${msg}`);
  },
  command(userId, comando, extra = "") {
    const linea = `${String(userId || "").split("@")[0].slice(-6)} → ${comando}${extra ? ` | ${extra}` : ""}`;
    escribir(ARCHIVOS.comandos, "CMD", linea);
  },
  warn(msg, extra = "") {
    console.warn(`⚠️  ${msg}`, extra || "");
    escribir(ARCHIVOS.errores, "WARN", msg, extra);
  },
  api(proveedor, accion, resultado) {
    escribir(ARCHIVOS.api, "API", `[${proveedor}] ${accion} → ${resultado}`);
  },
};
