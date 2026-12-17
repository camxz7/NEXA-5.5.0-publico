// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 📱 Plataforma: detección de Termux/Android y pistas de instalación
//
// En Termux, Node reporta process.platform === "android" y no existen sudo/apt de escritorio.
// Este módulo SOLO decide qué texto de ayuda mostrar y localiza ejecutables en PATH;
// no cambia el comportamiento en Linux/Windows.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const fs = require("fs");
const path = require("path");

function esTermux(env = process.env, plataforma = process.platform) {
  return plataforma === "android" || Boolean(env.TERMUX_VERSION) || String(env.PREFIX || "").includes("com.termux");
}

// Ruta completa del ejecutable `nombre` según PATH, o null. No ejecuta nada.
function buscarEnPath(nombre, env = process.env, fsMod = fs, plataforma = process.platform) {
  if (!nombre || /[\\/]/.test(nombre)) {                 // ya es una ruta
    try { fsMod.accessSync(nombre, fsMod.constants.X_OK); return nombre; } catch { return null; }
  }
  const sep = plataforma === "win32" ? ";" : ":";
  const exts = plataforma === "win32" ? ["", ...(env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";")] : [""];
  for (const dir of String(env.PATH || "").split(sep).filter(Boolean)) {
    for (const ext of exts) {
      const candidato = path.join(dir, nombre + ext);
      try { if (fsMod.statSync(candidato).isFile()) { fsMod.accessSync(candidato, fsMod.constants.X_OK); return candidato; } } catch {}
    }
  }
  return null;
}

// Comando de instalación adecuado a la plataforma (texto para el chat/terminal).
function pistaInstalacion(que, termux = esTermux()) {
  const t = {
    espeak: ["pkg install espeak", "sudo apt install espeak-ng  (Fedora: sudo dnf install espeak-ng · Arch: sudo pacman -S espeak-ng)"],
    ffmpeg: ["pkg install ffmpeg", "sudo apt install ffmpeg  (o `npm ci`, que instala ffmpeg-static)"],
    ytdlp: ['pkg install python python-pip && pip install -U "yt-dlp[default]"', 'python3 -m pip install -U "yt-dlp[default]"  (ver github.com/yt-dlp/yt-dlp/wiki/Installation)'],
  }[que];
  return t ? t[termux ? 0 : 1] : "";
}

module.exports = { esTermux, buscarEnPath, pistaInstalacion };
