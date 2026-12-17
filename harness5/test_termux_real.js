// test_termux_real.js — Comprobaciones con los paquetes REALES de node_modules (NO los stubs) bajo una plataforma
// Android SIMULADA (os.platform()='android', arch 'arm64'). No es Termux real: solo prueba cómo reaccionan esos paquetes.
// Ejecutar en la raíz del proyecto, tras `npm ci --ignore-scripts`:  node harness5/test_termux_real.js
const path = require("path"), fs = require("fs"), { spawnSync } = require("child_process");
const raiz = path.resolve(__dirname, "..");
const say = (s) => process.stdout.write(s + "\n");
let fails = 0, total = 0, skips = 0;
const ok = (c, m, x) => { total++; if (!c) fails++; say((c ? "PASS " : "FAIL ") + m + (c ? "" : "  -> " + String(x).slice(0, 200))); };
const dirFF = path.join(raiz, "node_modules", "ffmpeg-static"), dirSharp = path.join(raiz, "node_modules", "sharp");
const stub = fs.existsSync(dirFF) && !fs.existsSync(path.join(dirFF, "install.js"));
if (!fs.existsSync(path.join(dirFF, "install.js"))) { say("SKIP ffmpeg-static real no disponible (¿falta npm ci --ignore-scripts, o hay stubs?)"); skips++; }
else {
  const sistemaFF = [process.env.FFMPEG_BIN, require(path.join(raiz, "utils/plataforma")).buscarEnPath("ffmpeg")].find((p) => p && fs.existsSync(p));
  const node = (code, env = {}) => spawnSync(process.execPath, ["-e", code], { cwd: raiz, encoding: "utf8", env: { ...process.env, ...env } });
  const r1 = node("const os=require('os');os.platform=()=>'android';os.arch=()=>'arm64';process.stdout.write(JSON.stringify(require('ffmpeg-static')))", { FFMPEG_BIN: "" });
  ok(r1.stdout === "null", "R1 ffmpeg-static real, plataforma android: require() devuelve null (Nexa ya protege `if (ffmpegPath)`)", r1.stdout + r1.stderr);
  const inst = (env) => spawnSync(process.execPath, ["install.js"], { cwd: dirFF, encoding: "utf8", timeout: 20000, env: { ...process.env, FFMPEG_BIN: "", npm_config_platform: "android", npm_config_arch: "arm64", ...env } });
  const r2 = inst({});
  ok(r2.status === 1 && /No binary found for architecture/.test(r2.stderr + r2.stdout), "R2 su script `install` real sale con código 1 en android (por eso `npm ci` falla en Termux si no se omiten scripts)", r2.status + " " + r2.stderr);
  if (!sistemaFF) { say("SKIP R3 no hay un ffmpeg del sistema para usar como FFMPEG_BIN"); skips++; }
  else { const r3 = inst({ FFMPEG_BIN: sistemaFF });
    ok(r3.status === 0 && /installed already/.test(r3.stdout + r3.stderr), "R3 con FFMPEG_BIN apuntando a un ffmpeg existente, el mismo script sale con 0 (alternativa a --ignore-scripts)", r3.status + " " + r3.stderr); }
}
if (!fs.existsSync(path.join(dirSharp, "package.json")) || !fs.existsSync(path.join(dirSharp, "dist"))) { say("SKIP sharp real no disponible"); skips++; }
else {
  const r = spawnSync(process.execPath, ["-e", "Object.defineProperty(process,'platform',{value:'android'});Object.defineProperty(process,'arch',{value:'arm64'});try{require('sharp');console.log('CARGO')}catch(e){console.log('ERR:'+e.message.split('\\n')[0])}"], { cwd: raiz, encoding: "utf8" });
  ok(/^ERR:Could not load the "sharp" module using the android-arm64 runtime/.test(r.stdout.trim()), "R4 sharp real no carga en android-arm64 (es opcional para Baileys: la miniatura falla en un try/catch y el mensaje se envía igual)", r.stdout + r.stderr);
}
const bail = path.join(raiz, "node_modules/@whiskeysockets/baileys/lib/Utils/messages.js");
if (!fs.existsSync(bail)) { say("SKIP Baileys real no disponible"); skips++; }
else { const src = fs.readFileSync(bail, "utf8");
  const i = src.indexOf("if (requiresThumbnailComputation) {"), j = src.indexOf("failed to obtain extra info", i);
  ok(i > 0 && j > i && /catch \(error\)/.test(src.slice(i, j)), "R5 Baileys real: el cálculo de miniatura está dentro de un try/catch que solo registra un aviso (código revisado, no ejecutado contra WhatsApp)", "estructura no encontrada"); }
say(`RESUMEN test_termux_real: ${total - fails} PASS, ${fails} FAIL, ${skips} SKIP`);
process.exit(fails ? 1 : 0);
