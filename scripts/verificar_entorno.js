#!/usr/bin/env node
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🔎 verificar_entorno.js — comprueba si este equipo (Termux/Android o Linux) puede ejecutar Nexa.
//
//   node scripts/verificar_entorno.js
//
// Solo LEE: no instala, no descarga, no escribe fuera de una prueba temporal en las carpetas de trabajo,
// no toca auth/ ni .env y NUNCA imprime valores de .env (solo "configurado: sí/no").
// Código de salida: 0 = puede arrancar (puede haber avisos) · 1 = hay un bloqueo.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { esTermux, buscarEnPath, pistaInstalacion } = require("../utils/plataforma");

const RAIZ = path.resolve(__dirname, "..");

function leerClavesEnv(ruta) {                          // devuelve {CLAVE: true/false (tiene valor)}; sin valores
  const r = {};
  try {
    for (const l of fs.readFileSync(ruta, "utf8").split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(l);
      if (m && !l.trim().startsWith("#")) r[m[1]] = m[2].replace(/^["']|["']$/g, "") !== "";
    }
  } catch {}
  return r;
}

function ejecutar(bin, args) {
  const r = spawnSync(bin, args, { encoding: "utf8", timeout: 8000, shell: false });
  return { ok: r.status === 0, salida: `${r.stdout || ""}${r.stderr || ""}` };
}

function diagnosticar({ env = process.env, node = process.versions.node, plataforma = process.platform, raiz = RAIZ, requireModule = process.features.require_module } = {}) {
  const termux = esTermux(env, plataforma);
  const R = [];                                          // {nivel: ok|aviso|error, texto}
  const add = (nivel, texto) => R.push({ nivel, texto });
  const [maj, min] = node.split(".").map(Number);

  add("ok", `Entorno: ${termux ? "Termux/Android" : plataforma} · ${process.arch} · Node v${node}`);
  if (!requireModule) add("error", "Este Node no permite require() de módulos ESM (Baileys 7 lo necesita): usa Node 20.19+ o 22.12+ (en Termux: pkg install nodejs-lts).");
  else if (maj < 20) add("error", `Node v${node} es demasiado antiguo (Baileys exige 20+).`);
  else if (maj === 22 && min >= 12 || maj > 22) add("ok", "Versión de Node adecuada (la rama 22.x es la probada por el proyecto; otras ≥ 22.12 / ≥ 20.19 no se han probado).");
  else add("aviso", "Versión de Node compatible según la documentación pero no probada por el proyecto (probado: 22.22.2).");

  if (/^\/(sdcard|storage)\b/.test(raiz)) add("error", `El proyecto está en almacenamiento compartido (${raiz}). Muévelo a ~/nexa: ahí npm y Node funcionan; en /sdcard no.`);
  else add("ok", "Carpeta del proyecto en almacenamiento privado de la aplicación/usuario.");

  for (const mod of ["@whiskeysockets/baileys", "dotenv", "qrcode-terminal"]) {
    try { require.resolve(mod, { paths: [raiz] }); add("ok", `Dependencia instalada: ${mod}`); }
    catch { add("error", `Falta la dependencia ${mod}: ejecuta ${termux ? "npm ci --ignore-scripts" : "npm ci"}.`); }
  }

  // ffmpeg: FFMPEG_BIN → (no Termux) ffmpeg-static → PATH
  let ff = env.FFMPEG_BIN ? buscarEnPath(env.FFMPEG_BIN, env, fs, plataforma) : null;
  if (!ff && !termux) {
    try {
      const estatico = require(require.resolve("ffmpeg-static", { paths: [raiz] }));
      ff = estatico ? buscarEnPath(estatico, env, fs, plataforma) : null;
    } catch {}
  }
  ff = ff || buscarEnPath("ffmpeg", env);
  if (!ff) add("aviso", `No se encuentra ffmpeg (descargas de audio y !voz no funcionarán). Instálalo: ${pistaInstalacion("ffmpeg", termux)}`);
  else {
    const v = ejecutar(ff, ["-hide_banner", "-encoders"]);
    if (!v.ok) add("aviso", "ffmpeg está pero no se pudo ejecutar.");
    else add(/libopus|\bopus\b/.test(v.salida) ? "ok" : "aviso", /libopus/.test(v.salida) ? "ffmpeg con libopus (notas de voz Opus)." : /\bopus\b/.test(v.salida) ? "ffmpeg sin libopus; !voz usará el codificador Opus nativo (respaldo)." : "ffmpeg sin codificador Opus: !voz no podrá generar notas de voz.");
  }
  const esp = (env.ESPEAK_BIN ? [env.ESPEAK_BIN] : ["espeak-ng", "espeak"]).map((b) => buscarEnPath(b, env)).find(Boolean);
  add(esp ? "ok" : "aviso", esp ? "Motor de voz local encontrado (!voz disponible)." : `No se encuentra espeak-ng/espeak: !voz mostrará un aviso. Instálalo: ${pistaInstalacion("espeak", termux)}`);
  const yt = buscarEnPath(env.YTDLP_BIN || "yt-dlp", env);
  add(yt ? "ok" : "aviso", yt ? "yt-dlp encontrado." : `No se encuentra yt-dlp (!yt/!video/!audio avisarán). Instálalo: ${pistaInstalacion("ytdlp", termux)}`);

  const claves = leerClavesEnv(path.join(raiz, ".env"));
  if (!fs.existsSync(path.join(raiz, ".env"))) add("aviso", "No hay archivo .env: cópialo desde .env.example y configura OWNER.");
  else add(claves.OWNER ? "ok" : "aviso", `.env presente · OWNER configurado: ${claves.OWNER ? "sí" : "no"} · OWNER_LID: ${claves.OWNER_LID ? "sí" : "no"} (los valores no se muestran)`);
  add("ok", fs.existsSync(path.join(raiz, "auth")) && fs.readdirSync(path.join(raiz, "auth")).length ? "Existe una sesión de WhatsApp en auth/ (no se toca)." : "Sin sesión de WhatsApp todavía: se vinculará al iniciar (QR o código).");

  for (const d of ["data", "logs", "backups", "temp", "database"]) {
    const dir = path.join(raiz, d);
    try { fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, `.escritura_${process.pid}`); fs.writeFileSync(f, "x"); fs.unlinkSync(f); }
    catch (e) { add("error", `No se puede escribir en ${d}/ (${e.code}).`); }
  }
  return R;
}

if (require.main === module) {
  const R = diagnosticar();
  const icono = { ok: "✅", aviso: "⚠️ ", error: "❌" };
  for (const r of R) console.log(`${icono[r.nivel]} ${r.texto}`);
  const err = R.filter((r) => r.nivel === "error").length, av = R.filter((r) => r.nivel === "aviso").length;
  console.log(`\nResultado: ${err ? `BLOQUEADO (${err} error(es))` : "se puede iniciar"}${av ? ` · ${av} aviso(s) (funciones opcionales)` : ""}`);
  process.exit(err ? 1 : 0);
}
module.exports = { diagnosticar, leerClavesEnv };
