// test_termux.js — adaptación a Termux/Android. SIMULADO: no es Termux real (ver RESULTADOS_TESTS.md).
process.env.OWNER = "999"; delete process.env.TERMUX_VERSION; process.env.PREFIX = "/usr"; delete process.env.NEXA_PAIRING_NUMBER;
const fs = require("fs"), os = require("os"), path = require("path");
const say = (s) => process.stdout.write(s + "\n");
const consola = []; const logOrig = console.log;
for (const m of ["error", "warn", "log", "info"]) console[m] = (...a) => consola.push(a.map(String).join(" "));
let total = 0, fails = 0;
const ok = (c, m, x) => { total++; if (!c) fails++; say((c ? "PASS " : "FAIL ") + m + (c ? "" : "  -> " + (x === undefined ? "" : typeof x === "string" ? x : JSON.stringify(x)))); };
const P = require("./utils/plataforma"), V = require("./utils/vinculacion");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nexa-termux-test-"));

(async () => {
  say("═══ A. utils/plataforma.js");
  ok(P.esTermux({}, "android") && P.esTermux({ TERMUX_VERSION: "0.118" }, "linux") && P.esTermux({ PREFIX: "/data/data/com.termux/files/usr" }, "linux"), "A1 se detecta Termux por plataforma android, TERMUX_VERSION o PREFIX");
  ok(!P.esTermux({ PREFIX: "/usr" }, "linux") && !P.esTermux({}, "win32") && !P.esTermux({}, "darwin"), "A2 Linux/Windows/macOS normales no se confunden con Termux");
  const bin = path.join(tmp, "bin"); fs.mkdirSync(bin); const exe = path.join(bin, "herramienta"), noexe = path.join(bin, "noexec");
  fs.writeFileSync(exe, "#!/bin/sh\n"); fs.chmodSync(exe, 0o755); fs.writeFileSync(noexe, "x"); fs.chmodSync(noexe, 0o644);
  ok(P.buscarEnPath("herramienta", { PATH: `/nada:${bin}` }) === exe, "A3 buscarEnPath encuentra un ejecutable en PATH");
  ok(P.buscarEnPath("noexec", { PATH: bin }) === null && P.buscarEnPath("inexistente", { PATH: bin }) === null && P.buscarEnPath("herramienta", {}) === null, "A4 ignora ficheros sin permiso de ejecución, inexistentes y PATH vacío");
  ok(P.buscarEnPath(exe) === exe && P.buscarEnPath(path.join(bin, "x")) === null, "A5 una ruta explícita se valida directamente");
  for (const q of ["espeak", "ffmpeg", "ytdlp"]) { const t = P.pistaInstalacion(q, true), l = P.pistaInstalacion(q, false);
    ok(/^pkg install/.test(t) && !/sudo|apt|dnf|pacman/.test(t) && l.length > 0 && P.pistaInstalacion(q, true) !== l, `A6 pista de instalación "${q}": Termux usa pkg (sin sudo/apt); Linux, la suya`, { t, l }); }
  ok(/yt-dlp\[default\]/.test(P.pistaInstalacion("ytdlp", true)), "A7 yt-dlp en Termux: pip con yt-dlp[default] (según la wiki oficial de yt-dlp)");

  say("\n═══ B. utils/vinculacion.js (código de emparejamiento opcional)");
  ok(V.normalizarNumero("+57 000-123 4567") === "570001234567" && V.normalizarNumero("12345") === null && V.normalizarNumero("") === null && V.normalizarNumero(undefined) === null && V.normalizarNumero("1".repeat(16)) === null, "B1 normalizarNumero: solo dígitos, 8–15");
  ok(V.formatearCodigo("ABCD1234") === "ABCD-1234" && V.enmascarar("570001234567") === "••••4567", "B2 formato XXXX-XXXX y enmascarado del número");
  const mk = (impl) => ({ llamadas: [], async requestPairingCode(n) { this.llamadas.push(n); return impl(n); } });
  const sal = []; const log = (t) => sal.push(t), err = (t) => sal.push("ERR " + t);
  for (const [nombre, args, esperado] of [["B3 sin número configurado", { numeroCrudo: "" }, "omitido"], ["B4 sesión ya registrada: no se toca", { numeroCrudo: "570001234567", estado: { creds: { registered: true } } }, "omitido"]]) {
    const sock = mk(() => "ABCD1234"); const r = await V.solicitarCodigoSiAplica({ sock, log, error: err, ...args }); ok(r === esperado && sock.llamadas.length === 0, nombre + " → no pide código", { r, n: sock.llamadas.length }); }
  { sal.length = 0; const sock = mk(() => "ABCD1234"); const r = await V.solicitarCodigoSiAplica({ sock, estado: { creds: {} }, numeroCrudo: "+57 000 123 4567", log, error: err });
    ok(r === "codigo" && sock.llamadas.length === 1 && sock.llamadas[0] === "570001234567", "B5 pide el código UNA vez con el número solo en dígitos", sock.llamadas);
    ok(sal.join("\n").includes("ABCD-1234") && !sal.join("\n").includes("570001234567") && sal.join("\n").includes("••••4567"), "B6 muestra el código y NO el número completo", sal.join("|")); }
  { sal.length = 0; const r = await V.solicitarCodigoSiAplica({ sock: mk(() => "X"), estado: {}, numeroCrudo: "abc", log, error: err }); ok(r === "fallo" && /NEXA_PAIRING_NUMBER/.test(sal.join()), "B7 número inválido → aviso y vuelta al QR", { r, sal }); }
  { sal.length = 0; const r = await V.solicitarCodigoSiAplica({ sock: mk(() => { throw new Error("DETALLE_PRIVADO_SINTETICO"); }), estado: {}, numeroCrudo: "570001234567", log, error: err }); ok(r === "fallo" && !/DETALLE_PRIVADO_SINTETICO/.test(sal.join()) && /QR/.test(sal.join()), "B8 si Baileys falla → aviso y vuelta al QR sin divulgar la excepción", { r, sal }); }
  { sal.length = 0; const r = await V.solicitarCodigoSiAplica({ sock: {}, estado: {}, numeroCrudo: "570001234567", log, error: err }); ok(r === "fallo", "B9 sin requestPairingCode en el socket → QR", r); }

  say("\n═══ C. index.js: QR por defecto y código opcional (Baileys FALSO)");
  const b = require("@whiskeysockets/baileys"); const app = require("./index.js");
  const qrVeces = () => consola.filter((l) => /Escanea el QR/.test(l)).length;
  const esperar = () => new Promise((r) => setTimeout(r, 30));
  await app.startBot(); const sock = b.default();
  consola.length = 0; await b.__h["connection.update"]({ qr: "QR1" }); await esperar();
  ok(qrVeces() === 1, "C1 SIN NEXA_PAIRING_NUMBER: se imprime el QR como siempre", consola);
  process.env.NEXA_PAIRING_NUMBER = "+57 000 123 4567"; sock.requestPairingCode = async function (n) { (this.n = this.n || []).push(n); return "ABCD1234"; };
  await app.startBot(); const s2 = b.default(); s2.requestPairingCode = sock.requestPairingCode; s2.n = [];
  consola.length = 0; await b.__h["connection.update"]({ qr: "QR2" }); await esperar(); await b.__h["connection.update"]({ qr: "QR3" }); await esperar();
  ok(s2.n.length === 1 && s2.n[0] === "570001234567" && qrVeces() === 0 && consola.join("\n").includes("ABCD-1234"), "C2 CON NEXA_PAIRING_NUMBER: pide el código una sola vez (aunque lleguen 2 eventos qr), lo muestra y no imprime el QR", { n: s2.n, qr: qrVeces() });
  ok(!consola.join("\n").includes("570001234567"), "C3 el número completo no aparece en la consola");
  s2.requestPairingCode = async () => { throw new Error("sin red"); }; await app.startBot(); const s3 = b.default(); s3.requestPairingCode = async () => { throw new Error("sin red"); };
  consola.length = 0; await b.__h["connection.update"]({ qr: "QR4" }); await esperar(); await b.__h["connection.update"]({ qr: "QR5" }); await esperar();
  ok(qrVeces() === 2, "C4 si el código falla, el QR se imprime en ese y en los siguientes eventos", qrVeces());
  delete process.env.NEXA_PAIRING_NUMBER;
  { const cierre = fs.readFileSync("index.js", "utf8"); ok(/401/.test(cierre) && /440/.test(cierre) && /60000|60_000/.test(cierre), "C5 la política de reconexión sigue en index.js (401/440 y tope de 60 s); la cubre test_reconexion"); }

  say("\n═══ D. scripts/verificar_entorno.js");
  const { diagnosticar } = require("./scripts/verificar_entorno");
  const niv = (R) => R.map((r) => r.nivel);
  { const R = diagnosticar({ env: { PATH: "" }, node: "22.22.2", requireModule: true, plataforma: "linux" }); ok(R[0].texto.includes("Node v22.22.2"), "D1 informa del entorno"); }
  ok(niv(diagnosticar({ env: {}, node: "18.20.0", requireModule: false })).includes("error"), "D2 Node sin require(esm) → error");
  ok(diagnosticar({ env: {}, node: "19.0.0", requireModule: true }).some((r) => r.nivel === "error" && /antiguo/.test(r.texto)), "D3 Node < 20 → error");
  ok(diagnosticar({ env: {}, node: "20.19.0", requireModule: true }).some((r) => r.nivel === "aviso" && /no probada/.test(r.texto)), "D4 Node 20.19 → aviso (no probado)");
  ok(!diagnosticar({ env: {}, node: "24.1.0", requireModule: true }).some((r) => r.nivel === "error"), "D5 Node 24 no produce error (solo el aviso de versión no probada)");
  ok(diagnosticar({ env: {}, node: "22.22.2", requireModule: true, raiz: "/sdcard/Download/nexa" }).some((r) => r.nivel === "error" && /almacenamiento compartido/.test(r.texto)), "D6 proyecto en /sdcard → error con instrucción de moverlo");
  { const raiz = path.join(tmp, "proy"); fs.mkdirSync(raiz); fs.writeFileSync(path.join(raiz, ".env"), "OWNER=SECRETO_NO_MOSTRAR_123\nOWNER_LID=\nGROQ_KEY=gsk_secreto_456\n");
    const R = diagnosticar({ env: { PATH: "" }, node: "22.22.2", requireModule: true, raiz }); const txt = R.map((r) => r.texto).join("\n");
    ok(!/SECRETO_NO_MOSTRAR|gsk_secreto/.test(txt) && /OWNER configurado: sí/.test(txt) && /OWNER_LID: no/.test(txt), "D7 lee .env sin mostrar NINGÚN valor (solo sí/no)", txt.slice(0, 300)); }
  { const R = diagnosticar({ env: { PATH: "", TERMUX_VERSION: "1" }, node: "22.22.2", requireModule: true, plataforma: "android", raiz: path.join(tmp, "proy") }); const t = R.map((r) => r.texto).join("\n");
    ok(/Termux\/Android/.test(t) && /pkg install espeak/.test(t) && /pkg install ffmpeg/.test(t) && /npm ci --ignore-scripts/.test(t) && !/sudo/.test(t), "D8 en Termux las pistas usan pkg / npm ci --ignore-scripts (sin sudo)", t.slice(0, 400)); }

  say("\n═══ E. Descargas y multimedia sin binarios (Baileys FALSO)");
  const cfg = require("./config/config"); let n = 0;
  const send = async (who, text, g = "gt@g.us") => { b.__out.length = 0; await b.__h["messages.upsert"]({ type: "notify", messages: [{ key: { remoteJid: g, participant: who + "@s.whatsapp.net", fromMe: false, id: "T" + (++n) }, message: { conversation: text } }] }); return b.__out.map((o) => o.c.text); };
  cfg.YTDLP_BIN = path.join(tmp, "no-existe-yt-dlp");
  let r = await send("999", "!yt https://youtu.be/dQw4w9WgXcQ");
  ok(r.length === 2 && /Procesando/.test(r[0]) && /no encuentro \*yt-dlp\*/.test(r[1]) && /python3 -m pip install/.test(r[1]), "E1 sin yt-dlp (Linux): aviso claro con la instalación, no el genérico", r);
  process.env.TERMUX_VERSION = "0.118"; r = await send("999", "!audio https://youtu.be/dQw4w9WgXcQ");
  ok(r.length === 2 && /pkg install python python-pip/.test(r[1]) && !/sudo/.test(r[1]), "E2 sin yt-dlp (Termux): aviso con pkg/pip", r); delete process.env.TERMUX_VERSION;
  const ff = require("./commands/multimedia/ffmpeg");
  const anteriorPath = process.env.PATH, anteriorBin = process.env.FFMPEG_BIN;
  try {
    process.env.PATH = tmp;
    process.env.TERMUX_VERSION = "0.118";
    delete process.env.FFMPEG_BIN;
    const sinBinario = ff.resolverFfmpeg();
    ok(sinBinario == null, "E3 PATH sintético sin FFmpeg: resolución devuelve null aunque el anfitrión tenga FFmpeg", sinBinario);
  } finally {
    if (anteriorPath === undefined) delete process.env.PATH; else process.env.PATH = anteriorPath;
    if (anteriorBin === undefined) delete process.env.FFMPEG_BIN; else process.env.FFMPEG_BIN = anteriorBin;
    delete process.env.TERMUX_VERSION;
  }

  say("\n═══ F. Revisión estática: nada de escritorio ni rutas fijas en el código de Nexa");
  const archivos = []; (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (["node_modules", "harness5", "docs", ".git"].includes(e.name) || e.name.startsWith("test_")) continue; const p = path.join(d, e.name); e.isDirectory() ? walk(p) : p.endsWith(".js") && archivos.push(p); } })(".");
  const permitidos = new Set(["commands/multimedia/voz.js", "utils/plataforma.js", "scripts/verificar_entorno.js"]);   // textos de ayuda por plataforma
  const malos = []; for (const f of archivos) { if (permitidos.has(f.replace(/^\.\//, ""))) continue; const src = fs.readFileSync(f, "utf8").replace(/\/\/.*$/gm, ""); if (/\/home\/|\/Users\/|C:\\\\|\bsudo\b|\bpm2\b|systemctl|systemd|\/sdcard|\/storage\/emulated/.test(src)) malos.push(f); }
  ok(malos.length === 0, "F1 ningún archivo (fuera de los textos de ayuda) tiene /home, C:\\, sudo, pm2, systemd ni rutas de /sdcard", malos);
  const voz = require("./commands/multimedia/voz"), utils = require("./commands/multimedia/utils"), raizProy = path.resolve(".");
  ok(voz.TMP_RAIZ.startsWith(raizProy) && utils.DOWNLOADS_DIR.startsWith(raizProy), "F2 los temporales (voz y descargas) están dentro de la carpeta del proyecto (escribible en Termux, no en /sdcard)", { v: voz.TMP_RAIZ, d: utils.DOWNLOADS_DIR });
  ok(/path\.join\(__dirname,\s*"auth"\)/.test(fs.readFileSync("index.js", "utf8")), "F3 la sesión sigue en <proyecto>/auth (index.js sin cambios en ese punto)");
  const ytSrc = fs.readFileSync("commands/multimedia/ytdlp.js", "utf8");
  ok(/"--ignore-config"/.test(ytSrc) && /"--no-playlist"/.test(ytSrc) && cfg.YTDLP_EXTRACTOR_ARGS === "", "F4 yt-dlp ignora configuración global y listas, con selección predeterminada de clientes");
  ok(cfg.YTDLP_COOKIES_FILE === "" && !/"--cookies-from-browser"/.test(ytSrc),
    "F5 Termux funciona sin archivo de cookies ni acceso a perfiles del navegador por defecto");

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log = logOrig;
  say(`\nRESUMEN test_termux: ${total - fails} PASS, ${fails} FAIL (de ${total})`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log = logOrig; say("EXCEPCIÓN EN LA PRUEBA: " + (e && e.stack || e)); process.exit(2); });
