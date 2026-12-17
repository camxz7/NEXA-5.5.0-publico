// test_voz.js — Fase 4: comando !voz (texto a voz local, sin IA).
// NIVELES (se imprimen etiquetados):
//   [UNIT]  parser, límites y errores con un spawn FALSO (sin motor ni ffmpeg).
//   [INTEG] tubería completa con el MOTOR SIMULADO harness5/bin/espeak-ng-sim + ffmpeg REAL (si hay ffmpeg con libopus; si no, SKIP explícito).
//   [DISP]  despacho real por index.js con Baileys FALSO (stub).
// Nada de esto prueba espeak-ng real ni WhatsApp real.
process.env.OWNER = "999"; delete process.env.VOZ_PREDETERMINADA; delete process.env.TERMUX_VERSION; process.env.PREFIX = "/usr";   // resultados iguales aunque se ejecute dentro de Termux
const fs = require("fs"), os = require("os"), path = require("path"), { EventEmitter } = require("events"), { spawnSync } = require("child_process");
const say = (s) => process.stdout.write(s + "\n");
for (const m of ["error", "warn", "log", "info"]) console[m] = () => {};
let total = 0, fails = 0, skips = 0;
const ok = (c, m, extra) => { total++; if (!c) fails++; say((c ? "PASS " : "FAIL ") + m + (c ? "" : "  -> " + (extra === undefined ? "" : typeof extra === "string" ? extra : JSON.stringify(extra)))); };
const skip = (m) => { skips++; say("SKIP " + m); };
const voz = require("./commands/multimedia/voz");
const cfgBase = require("./config/config");
// El motor simulado se copia a un temporal con shebang = ruta ABSOLUTA de este node (Termux no tiene /usr/bin/env).
const SIM = path.resolve(__dirname === process.cwd() ? "." : __dirname, "harness5/bin/espeak-ng-sim");
const simOrigen = fs.existsSync(SIM) ? SIM : path.resolve("harness5/bin/espeak-ng-sim");
const simPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nexa-sim-")), "espeak-ng-sim");
fs.writeFileSync(simPath, `#!${process.execPath}\n` + fs.readFileSync(simOrigen, "utf8").replace(/^#!.*\n/, "")); fs.chmodSync(simPath, 0o755);
const CANARIO = path.join(os.tmpdir(), "nexa-pwned-" + process.pid);
const nuevoTmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "nexa-voz-test-"));
const restos = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir) : [];
const WAV_OK = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(200, 1)]);

function fakeSpawn(planes) {
  const llamadas = [];
  const fn = (bin, args, opts) => {
    const plan = planes[llamadas.length] || {};
    const reg = { bin, args, opts, stdin: null, killed: null }; llamadas.push(reg);
    const child = new EventEmitter();
    child.stdin = { on() {}, end(d) { reg.stdin = d === undefined ? "" : d; } };
    child.stderr = new EventEmitter();
    child.kill = (s) => { reg.killed = s; setImmediate(() => child.emit("close", null, s)); };
    setImmediate(() => {
      if (plan.error) return child.emit("error", Object.assign(new Error(plan.error), { code: plan.error }));
      if (plan.hang) return;
      const salida = bin === "ffmpeg-fake" ? args[args.length - 1] : args[args.indexOf(bin === "piper-fake" ? "--output_file" : "-w") + 1];
      if (plan.write) fs.writeFileSync(salida, plan.write);
      if (plan.stderr) child.stderr.emit("data", plan.stderr);
      child.emit("close", plan.code ?? 0, null);
    });
    return child;
  };
  fn.llamadas = llamadas; return fn;
}
const mkSock = (falloAudio = false) => { const out = []; return { out, sendMessage: async (j, c) => { if (falloAudio && c.audio) throw new Error("fallo de red simulado"); out.push({ j, c }); } }; };

(async () => {
  say("═══ A. [UNIT] Parser de !voz");
  const P = voz.parsearComandoVoz;
  ok(P("!voz Hola, ¿cómo estás?")?.texto === "Hola, ¿cómo estás?", "A1 '!voz Hola, ¿cómo estás?'");
  ok(P("!voz: Hola, ¿cómo estás?")?.texto === "Hola, ¿cómo estás?", "A2 '!voz: Hola, ¿cómo estás?'");
  ok(P("!voz:Hola")?.texto === "Hola" && P("!voz : Hola")?.texto === "Hola" && P("!VOZ: Hola")?.texto === "Hola", "A3 sin espacio tras ':', espacio antes de ':' y mayúsculas");
  ok(P("!voz hola: mundo")?.texto === "hola: mundo", "A4 los ':' posteriores se conservan en el texto");
  ok(P("!voz")?.texto === "" && P("!voz:")?.texto === "" && P("!voz   ")?.texto === "", "A5 sin texto → texto vacío");
  ok(P("!vozfoo") === null && P("!vozz hola") === null && P("hola !voz") === null && P("!vo hola") === null && P("") === null && P(undefined) === null, "A6 no coincide con !vozfoo, '!vozz', texto previo, '!vo', vacío ni undefined");
  ok(P("!voz línea1\nlínea2")?.texto === "línea1\nlínea2", "A7 texto multilínea");

  say("\n═══ B. [UNIT] Normalización y límites");
  const N = voz.normalizarTextoVoz;
  ok(N("  a \t b\n\n c  ") === "a b c", "B1 colapsa espacios/tabs/saltos");
  ok(N("hola\u0000\u0007mundo\u202Eabc\u200B!") === "hola mundo abc !", "B2 quita controles, bidi y ancho cero", N("hola\u0000\u0007mundo\u202Eabc\u200B!"));
  ok(N("Árbol ñandú ¿qué? 😀") === "Árbol ñandú ¿qué? 😀", "B3 conserva tildes, ñ, signos y emoji");
  { const tmp = nuevoTmp(); const sp = fakeSpawn([]);
    for (const [txt, cod] of [["", "TEXTO_VACIO"], ["  \n\t ", "TEXTO_VACIO"], ["\u0000\u0001", "TEXTO_VACIO"], ["x".repeat(301), "TEXTO_LARGO"]]) {
      const e = await voz.generarNotaDeVoz(txt, { spawn: sp, tmpRaiz: tmp }).catch(e => e);
      ok(e instanceof voz.ErrorVoz && e.codigo === cod && sp.llamadas.length === 0, `B4 texto ${JSON.stringify(txt.slice(0, 6))}…(${txt.length}) → ${cod} sin lanzar procesos`, e.codigo);
    }
    ok(restos(tmp).length === 0, "B5 los rechazos de validación no dejan temporales"); fs.rmSync(tmp, { recursive: true, force: true }); }
  { const tmp = nuevoTmp(); const sp = fakeSpawn([{ write: WAV_OK }, { write: Buffer.from("OggS-fake") }]);
    const r = await voz.generarNotaDeVoz("x".repeat(300), { spawn: sp, tmpRaiz: tmp, ffmpegBin: "ffmpeg-fake" });
    ok(r.caracteres === 300, "B6 exactamente 300 caracteres (el límite) sí se acepta", r.caracteres); fs.rmSync(tmp, { recursive: true, force: true }); }

  say("\n═══ C. [UNIT] Seguridad de la invocación, errores del motor y limpieza (spawn FALSO)");
  { const tmp = nuevoTmp(); const sp = fakeSpawn([{ write: WAV_OK }, { write: Buffer.from("OggS-fake") }]);
    const malicioso = `$(touch ${CANARIO}) \`id\` ; rm -rf / && echo "x" | --version -w /etc/passwd`;
    const r = await voz.generarNotaDeVoz(malicioso, { spawn: sp, tmpRaiz: tmp, ffmpegBin: "ffmpeg-fake" });
    const [m, f] = sp.llamadas;
    ok(sp.llamadas.length === 2 && m.opts.shell === false && f.opts.shell === false, "C1 ambos procesos con shell:false", sp.llamadas.map(x => x.opts.shell));
    ok(Array.isArray(m.args) && !m.args.some(a => a.includes("pwned") || a.includes(CANARIO) || a.includes("rm -rf") || a.includes("--version")), "C2 el texto del usuario NO aparece en ningún argumento del motor", m.args);
    ok(m.stdin === voz.normalizarTextoVoz(malicioso), "C3 el texto viaja intacto por stdin", m.stdin);
    ok(m.args.includes("--stdin") && m.args[m.args.indexOf("-w") + 1].endsWith("voz.wav") && m.args.slice(0, 2).join() === "-v,es", "C4 argumentos esperados: -v es … -w <tmp>/voz.wav --stdin", m.args);
    ok(!fs.existsSync(CANARIO), "C5 el texto no se ejecutó como comando (el archivo canario no existe)");
    ok(Buffer.isBuffer(r.audio) && restos(tmp).length === 0, "C6 éxito: devuelve Buffer y borra el temporal", restos(tmp)); fs.rmSync(tmp, { recursive: true, force: true }); }
  const casos = [
    ["C7 motor ausente (ENOENT en espeak-ng y en el respaldo espeak)", [{ error: "ENOENT" }, { error: "ENOENT" }], "SIN_MOTOR", /espeak-ng/, /sudo apt install espeak-ng/],
    ["C8 motor sale con código ≠ 0", [{ code: 3, stderr: "boom" }], "MOTOR_FALLO", /falló/],
    ["C9 motor colgado → timeout y SIGKILL", [{ hang: true }], "TIMEOUT", /tardó demasiado/],
    ["C10 motor produce WAV vacío", [{ write: Buffer.alloc(10) }], "WAV_INVALIDO", /audio válido/],
    ["C11 ffmpeg ausente (ENOENT)", [{ write: WAV_OK }, { error: "ENOENT" }], "SIN_CONVERSOR", /ffmpeg/],
    ["C12 ffmpeg sale con código ≠ 0 con libopus y con el codificador de respaldo", [{ write: WAV_OK }, { code: 1, stderr: "x" }, { code: 1, stderr: "y" }], "CONVERSION_FALLO", /convertir/],
    ["C13 ffmpeg no produce salida", [{ write: WAV_OK }, { write: Buffer.alloc(0) }], "OGG_INVALIDO", /válido/],
  ];
  for (const [nombre, plan, cod, re, re2] of casos) {
    const tmp = nuevoTmp(); const sp = fakeSpawn(plan);
    const e = await voz.generarNotaDeVoz("hola mundo", { spawn: sp, tmpRaiz: tmp, ffmpegBin: "ffmpeg-fake", cfg: { VOZ_TIMEOUT_MS: 60 } }).catch(e => e);
    const kill = nombre.includes("timeout") ? sp.llamadas[0].killed === "SIGKILL" : true;
    ok(e instanceof voz.ErrorVoz && e.codigo === cod && re.test(e.mensajeUsuario) && (!re2 || re2.test(e.mensajeUsuario)) && kill && restos(tmp).length === 0 && voz._activas() === 0,
       `${nombre} → ${cod}, mensaje claro, temporales borrados y contador de concurrencia a 0`, { cod: e.codigo, m: e.mensajeUsuario?.slice(0, 50), restos: restos(tmp), kill, act: voz._activas() });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  { const tmp = nuevoTmp(); const sp = fakeSpawn([{ hang: true }, { hang: true }, { hang: true }]);
    const largas = [1, 2].map(i => voz.generarNotaDeVoz("t" + i, { spawn: sp, tmpRaiz: tmp, cfg: { VOZ_TIMEOUT_MS: 150, VOZ_MAX_CONCURRENT: 2 } }).catch(e => e));
    await new Promise(r => setTimeout(r, 20));
    const e3 = await voz.generarNotaDeVoz("t3", { spawn: sp, tmpRaiz: tmp, cfg: { VOZ_MAX_CONCURRENT: 2 } }).catch(e => e);
    ok(e3.codigo === "OCUPADO" && sp.llamadas.length === 2, "C14 con 2 en proceso, la 3.ª solicitud se rechaza (OCUPADO) sin lanzar procesos", { c: e3.codigo, n: sp.llamadas.length });
    await Promise.all(largas); ok(voz._activas() === 0 && restos(tmp).length === 0, "C15 al terminar, contador 0 y sin temporales"); fs.rmSync(tmp, { recursive: true, force: true }); }

  say("\n═══ D. [UNIT] Handler: envío del audio con un sock FALSO");
  { const tmp = nuevoTmp(); const sock = mkSock(); const sp = fakeSpawn([{ write: WAV_OK }, { write: Buffer.from("OggS-fake") }]);
    const r = await voz.manejarVoz({ text: "!voz: Hola", from: "g@g.us", sock }, { spawn: sp, tmpRaiz: tmp, ffmpegBin: "ffmpeg-fake" });
    const a = sock.out.find(o => o.c.audio);
    ok(r === true && sock.out.length === 1 && a && a.j === "g@g.us" && Buffer.isBuffer(a.c.audio) && a.c.audio.toString() === "OggS-fake" && a.c.ptt === true && a.c.mimetype === "audio/ogg; codecs=opus",
       "D1 envía UN audio al chat solicitante: Buffer OGG, ptt:true, mimetype audio/ogg; codecs=opus", sock.out.map(o => Object.keys(o.c)));
    ok(restos(tmp).length === 0, "D2 sin temporales tras el envío"); fs.rmSync(tmp, { recursive: true, force: true }); }
  { const sock = mkSock(); const r = await voz.manejarVoz({ text: "!voz", from: "c@s.whatsapp.net", sock }, { spawn: fakeSpawn([]) });
    ok(r === true && sock.out.length === 1 && /Uso: \*!voz/.test(sock.out[0].c.text) && !sock.out[0].c.audio, "D3 '!voz' sin texto → mensaje de uso, sin audio", sock.out); }
  { const sock = mkSock(); const r = await voz.manejarVoz({ text: "!ayuda", from: "c", sock }); ok(r === false && sock.out.length === 0, "D4 un mensaje que no es !voz devuelve false y no envía nada"); }
  { const tmp = nuevoTmp(); const sock = mkSock(true); const sp = fakeSpawn([{ write: WAV_OK }, { write: Buffer.from("OggS-fake") }]);
    await voz.manejarVoz({ text: "!voz hola", from: "g", sock }, { spawn: sp, tmpRaiz: tmp, ffmpegBin: "ffmpeg-fake" });
    ok(sock.out.length === 1 && /no pude enviarla/.test(sock.out[0].c.text) && restos(tmp).length === 0, "D5 si falla el envío: aviso claro y temporales borrados", { out: sock.out.map(o => o.c.text), restos: restos(tmp) }); fs.rmSync(tmp, { recursive: true, force: true }); }
  { const sock = mkSock(); await voz.manejarVoz({ text: "!voz hola", from: "g", sock }, { spawn: fakeSpawn([{ error: "ENOENT" }, { error: "ENOENT" }]), tmpRaiz: nuevoTmp() });
    ok(sock.out.length === 1 && /sudo apt install espeak-ng/.test(sock.out[0].c.text) && /el resto de comandos no se ve afectado/.test(sock.out[0].c.text) && !sock.out[0].c.audio, "D6 motor ausente: explica cómo instalarlo en Linux y qué hace Nexa mientras falte", sock.out[0]?.c.text?.slice(0, 80)); }


  say("\n═══ H. [UNIT] Catálogo, selección y aislamiento de Piper");
  {
    const tmp = nuevoTmp(), modelos = path.join(tmp, "modelos"), trabajos = path.join(tmp, "trabajos");
    fs.mkdirSync(modelos);
    try {
      const casos = [["CarlFM", "carlfm", null], ["David", "davefx", null], ["Bruno", "sharvard", "0"], ["Luna", "sharvard", "1"]];
      for (const m of ["carlfm", "davefx", "sharvard"]) {
        fs.writeFileSync(path.join(modelos, m + ".onnx"), "fake");
        fs.writeFileSync(path.join(modelos, m + ".onnx.json"), "{}");
      }
      const opciones = { cfg: { PIPER_BIN: "piper-fake", PIPER_MODEL_DIR: modelos }, tmpRaiz: trabajos, ffmpegBin: "ffmpeg-fake" };
      for (const [nombre, modelo, hablante] of casos) {
        const sp = fakeSpawn([{ write: WAV_OK }, { write: Buffer.from("OggS-fake") }]), sock = mkSock();
        const entrada = "Hola, prueba $(touch archivo)";
        await voz.manejarVoz({ text: "!voz " + nombre + ": " + entrada, from: "grupo", sock }, { ...opciones, spawn: sp });
        const proc = sp.llamadas[0], args = proc?.args ?? [];
        ok(proc?.bin === "piper-fake" && proc.opts.shell === false && proc.stdin === entrada + "\n" &&
          !args.includes(entrada) && args[args.indexOf("--model") + 1] === path.join(modelos, modelo + ".onnx") &&
          (hablante === null ? !args.includes("--speaker") : args[args.indexOf("--speaker") + 1] === hablante) &&
          sock.out[0]?.c.ptt && restos(trabajos).length === 0, "H selección de " + nombre + " aislada del texto y con nota ptt");
      }
      const porDefecto = { ...opciones, cfg: { ...opciones.cfg, VOZ_PREDETERMINADA: "carlfm" } };
      for (const [entrada, motor] of [["!voz Hola", "piper-fake"], ["!voz: Hola", "espeak-ng"]]) {
        const sp = fakeSpawn([{ write: WAV_OK }, { write: Buffer.from("OggS-fake") }]), sock = mkSock();
        await voz.manejarVoz({ text: entrada, from: "g", sock }, { ...porDefecto, spawn: sp });
        ok(sp.llamadas[0]?.bin === motor && sock.out[0]?.c.ptt, "H corresponde el motor predeterminado o clásico: " + entrada);
      }
      fs.unlinkSync(path.join(modelos, "carlfm.onnx.json"));
      {
        const sp = fakeSpawn([{ write: WAV_OK }, { write: Buffer.from("OggS-fake") }]), sock = mkSock();
        await voz.manejarVoz({ text: "!voz Hola", from: "g", sock }, { ...porDefecto, spawn: sp });
        ok(sp.llamadas[0]?.bin === "espeak-ng" && sock.out[0]?.c.ptt, "H si falta la voz predeterminada vuelve a la clásica");
      }
      {
        const sp = fakeSpawn([]), sock = mkSock();
        await voz.manejarVoz({ text: "!voz CarlFM Hola", from: "g", sock }, { ...porDefecto, spawn: sp });
        ok(sp.llamadas.length === 0 && /no está instalada/.test(sock.out[0]?.c.text), "H si falta una voz explícita, avisa y no la sustituye");
      }
      const pDemo = P("!VOZ DAVID"), pClasica = P("!voz: David dijo hola");
      ok(pDemo.voz === "david" && pDemo.texto.includes("prueba") && !pClasica.voz && pClasica.texto === "David dijo hola",
        "H muestra por nombre y sintaxis clásica literal");
      const sock = mkSock(), sp = fakeSpawn([]);
      await voz.manejarVoz({ text: "!voces", from: "g", sock }, { ...opciones, spawn: sp });
      ok(casos.every(([nombre]) => sock.out[0]?.c.text.includes("!voz " + nombre)) && sp.llamadas.length === 0, "H lista sin ejecutar el motor");
      const spLento = fakeSpawn([{ hang: true }]);
      const primera = voz.generarNotaDeVoz("uno", { ...opciones, voz: "david", spawn: spLento, cfg: { ...opciones.cfg, VOZ_TIMEOUT_MS: 70 } }).catch(e => e);
      const solapada = await voz.generarNotaDeVoz("dos", { ...opciones, voz: "luna", spawn: sp }).catch(e => e);
      ok(solapada.codigo === "OCUPADO" && sp.llamadas.length === 0 && (await primera).codigo === "TIMEOUT" &&
        restos(trabajos).length === 0 && voz._activas() === 0, "H una sola Piper a la vez y recuperación tras timeout");
      fs.unlinkSync(path.join(modelos, "davefx.onnx.json"));
      const fallo = await voz.generarNotaDeVoz("tres", { ...opciones, voz: "david", spawn: sp }).catch(e => e);
      ok(fallo.codigo === "PIPER_MODELO_FALTA" && sp.llamadas.length === 0 && restos(trabajos).length === 0,
        "H modelo incompleto no ejecuta procesos ni cambia a otra voz");
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }

  say("\n═══ G. [UNIT] Termux y respaldos (spawn FALSO)");
  { ok(JSON.stringify(voz.candidatosMotor({ ESPEAK_BIN: "espeak-ng" })) === '["espeak-ng","espeak"]' && JSON.stringify(voz.candidatosMotor({ ESPEAK_BIN: "/opt/x/espeak" })) === '["/opt/x/espeak"]', "G1 candidatos: espeak-ng→espeak por defecto; un ESPEAK_BIN propio se respeta sin respaldo"); }
  { const tmp = nuevoTmp(); const sp = fakeSpawn([{ error: "ENOENT" }, { write: WAV_OK }, { write: Buffer.from("OggS-fake") }]);
    const r = await voz.generarNotaDeVoz("hola", { spawn: sp, tmpRaiz: tmp, ffmpegBin: "ffmpeg-fake" });
    ok(sp.llamadas[0].bin === "espeak-ng" && sp.llamadas[1].bin === "espeak" && sp.llamadas[1].stdin === "hola" && sp.llamadas[1].opts.shell === false && Buffer.isBuffer(r.audio),
       "G2 si falta espeak-ng se prueba `espeak` (mismo método: stdin, sin shell) y funciona", sp.llamadas.map(x => x.bin)); fs.rmSync(tmp, { recursive: true, force: true }); }
  { const tmp = nuevoTmp(); const sp = fakeSpawn([{ error: "ENOENT" }]);
    const e = await voz.generarNotaDeVoz("hola", { spawn: sp, tmpRaiz: tmp, cfg: { ESPEAK_BIN: "/opt/propio/espeak" } }).catch(e => e);
    ok(e.codigo === "SIN_MOTOR" && sp.llamadas.length === 1, "G3 con ESPEAK_BIN propio ausente: un solo intento y SIN_MOTOR", { c: e.codigo, n: sp.llamadas.length }); fs.rmSync(tmp, { recursive: true, force: true }); }
  { const tmp = nuevoTmp(); const sp = fakeSpawn([{ code: 3, stderr: "boom" }]);
    const e = await voz.generarNotaDeVoz("hola", { spawn: sp, tmpRaiz: tmp }).catch(e => e);
    ok(e.codigo === "MOTOR_FALLO" && sp.llamadas.length === 1, "G4 un fallo real del motor (código ≠ 0) NO prueba el respaldo", { c: e.codigo, n: sp.llamadas.length }); fs.rmSync(tmp, { recursive: true, force: true }); }
  { const tmp = nuevoTmp(); const e = await voz.generarNotaDeVoz("hola", { spawn: fakeSpawn([{ error: "ENOENT" }, { error: "ENOENT" }]), tmpRaiz: tmp, termux: true }).catch(e => e);
    ok(e.codigo === "SIN_MOTOR" && /pkg install espeak/.test(e.mensajeUsuario) && /pkg install ffmpeg/.test(e.mensajeUsuario) && !/sudo|apt/.test(e.mensajeUsuario), "G5 en Termux el aviso usa `pkg install` (sin sudo ni apt)", e.mensajeUsuario);
    const e2 = await voz.generarNotaDeVoz("hola", { spawn: fakeSpawn([{ write: WAV_OK }, { error: "ENOENT" }]), tmpRaiz: tmp, termux: true, ffmpegBin: "ffmpeg-fake" }).catch(e => e);
    ok(e2.codigo === "SIN_CONVERSOR" && /pkg install ffmpeg/.test(e2.mensajeUsuario) && !/npm ci|sudo/.test(e2.mensajeUsuario), "G6 en Termux, sin ffmpeg: indica `pkg install ffmpeg`", e2.mensajeUsuario);
    ok(restos(tmp).length === 0, "G7 sin temporales tras los avisos de Termux"); fs.rmSync(tmp, { recursive: true, force: true }); }
  { const tmp = nuevoTmp(); const sp = fakeSpawn([{ write: WAV_OK }, { code: 1, stderr: "Unknown encoder 'libopus'" }, { write: Buffer.from("OggS-fake") }]);
    const r = await voz.generarNotaDeVoz("hola", { spawn: sp, tmpRaiz: tmp, ffmpegBin: "ffmpeg-fake" });
    const a1 = sp.llamadas[1].args, a2 = sp.llamadas[2].args;
    ok(a1.includes("libopus") && a2.includes("opus") && a2.join(" ").includes("-strict -2") && r.audio.toString() === "OggS-fake", "G8 si libopus no está, reintenta con el codificador Opus nativo (-strict -2)", { a1, a2 }); fs.rmSync(tmp, { recursive: true, force: true }); }

  say("\n═══ E. [INTEG] Tubería completa: MOTOR SIMULADO + ffmpeg REAL");
  const ff = process.env.FFMPEG_BIN || "ffmpeg";
  const enc = spawnSync(ff, ["-hide_banner", "-encoders"], { encoding: "utf8" });
  const hayOpus = enc.status === 0 && /libopus/.test(enc.stdout);
  if (!hayOpus) { skip("E* ffmpeg con libopus no disponible: se omite la integración real de conversión (instala ffmpeg o define FFMPEG_BIN)"); }
  else {
    const tmp = nuevoTmp(), log = path.join(tmp, "sim.json"); process.env.ESPEAK_SIM_LOG = log; process.env.FFMPEG_BIN = ff;
    const cfgSim = { ESPEAK_BIN: simPath };
    const texto = "Hola, ¿cómo estás? $(echo inyeccion) `id`";
    const r = await voz.generarNotaDeVoz(texto, { cfg: cfgSim, tmpRaiz: path.join(tmp, "t") });
    const reg = JSON.parse(fs.readFileSync(log, "utf8"));
    ok(reg.texto === voz.normalizarTextoVoz(texto) && !reg.args.some(a => a.includes("inyeccion")), "E1 el motor (simulado) recibió el texto exacto por stdin y ninguno en argv", reg.args);
    ok(r.audio.subarray(0, 4).toString() === "OggS" && r.audio.includes(Buffer.from("OpusHead")), "E2 ffmpeg REAL produjo un OGG con códec Opus (cabeceras OggS + OpusHead)", r.audio.subarray(0, 8));
    const probe = spawnSync(ff.replace(/ffmpeg$/, "ffprobe"), ["-v", "error", "-show_entries", "stream=codec_name,sample_rate,channels", "-of", "csv=p=0", "-"], { input: r.audio, encoding: "utf8" });
    if (probe.status === 0) ok(probe.stdout.trim() === "opus,48000,1", "E3 ffprobe: opus, 48000 Hz, mono", probe.stdout); else skip("E3 ffprobe no disponible");
    ok(restos(path.join(tmp, "t")).length === 0, "E4 sin temporales tras la tubería completa");
    const e = await voz.generarNotaDeVoz("FALLA_MOTOR", { cfg: cfgSim, tmpRaiz: path.join(tmp, "t") }).catch(e => e);
    ok(e.codigo === "MOTOR_FALLO" && restos(path.join(tmp, "t")).length === 0, "E5 motor que falla (código 3): error claro y sin temporales", e.codigo);
    const e2 = await voz.generarNotaDeVoz("COLGAR", { cfg: { ...cfgSim, VOZ_TIMEOUT_MS: 400 }, tmpRaiz: path.join(tmp, "t") }).catch(e => e);
    ok(e2.codigo === "TIMEOUT" && restos(path.join(tmp, "t")).length === 0, "E6 motor colgado: se cancela por timeout y no quedan temporales", e2.codigo);
    const e3 = await voz.generarNotaDeVoz("hola", { cfg: { ESPEAK_BIN: path.join(tmp, "no-existe") }, tmpRaiz: path.join(tmp, "t") }).catch(e => e);
    ok(e3.codigo === "SIN_MOTOR", "E7 binario inexistente (spawn real) → SIN_MOTOR", e3.codigo);
    const nativo = spawnSync(ff, ["-hide_banner", "-encoders"], { encoding: "utf8" }).stdout.match(/^\s*A\S*\s+opus\s/m);
    if (!nativo) skip("E8 este ffmpeg no trae el codificador Opus nativo");
    else {
      const wav = path.join(tmp, "n.wav"), ogg = path.join(tmp, "n.ogg");
      spawnSync(simPath, ["-w", wav, "--stdin"], { input: "prueba nativa" });
      const rr = spawnSync(ff, ["-y", "-hide_banner", "-loglevel", "error", "-i", wav, "-vn", "-t", "60", ...voz.CODIFICADORES_OPUS[1], "-b:a", "32k", "-ar", "48000", "-ac", "1", "-f", "ogg", ogg], { encoding: "utf8" });
      const buf = rr.status === 0 && fs.existsSync(ogg) ? fs.readFileSync(ogg) : Buffer.alloc(0);
      ok(buf.subarray(0, 4).toString() === "OggS" && buf.includes(Buffer.from("OpusHead")), "E8 REAL: el codificador Opus nativo de ffmpeg (respaldo) también produce OGG/Opus válido", rr.stderr);
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  say("\n═══ F. [DISP] Despacho real por index.js (Baileys FALSO)");
  {
    const b = require("@whiskeysockets/baileys"); const app = require("./index.js"); await app.startBot();
    let n = 0; const G = "gv@g.us";
    const send = async (who, text, g = G) => { b.__out.length = 0; await b.__h["messages.upsert"]({ type: "notify", messages: [{ key: { remoteJid: g, participant: who + "@s.whatsapp.net", fromMe: false, id: "V" + (++n) }, message: { conversation: text } }] }); return b.__out.map(o => o.c); };
    cfgBase.ESPEAK_BIN = path.join(os.tmpdir(), "nexa-no-existe-espeak");
    let r = await send("999", "!voz hola mundo");
    ok(r.length === 1 && /sudo apt install espeak-ng/.test(r[0].text) && !/Ocurrió un error/.test(r[0].text), "F1 sin motor instalado: la respuesta explica la instalación (no el error genérico, no silencio)", r.map(x => x.text?.slice(0, 60)));
    r = await send("999", "!voz"); ok(r.length === 1 && /Uso: \*!voz/.test(r[0].text), "F2 '!voz' sin texto desde el despachador → uso", r);
    r = await send("999", "!voces"); ok(r.length === 1 && /!voz Luna/.test(r[0].text), "F catálogo accesible desde el despachador", r);
    r = await send("999", "!voz:"); ok(r.length === 1 && /Uso: \*!voz/.test(r[0].text), "F3 '!voz:' sin texto → uso", r);
    r = await send("999", "!voz " + "a".repeat(400)); ok(r.length === 1 && /demasiado largo/.test(r[0].text), "F4 texto de 400 caracteres → rechazo claro", r.map(x => x.text?.slice(0, 60)));
    if (!hayOpus) skip("F5/F6 envío de audio por el despachador (requiere ffmpeg con libopus)");
    else {
      process.env.ESPEAK_SIM_LOG = path.join(os.tmpdir(), "nexa-sim-disp.json"); cfgBase.ESPEAK_BIN = simPath;
      r = await send("999", "!voz: Hola desde el despachador");
      ok(r.length === 1 && r[0].audio && r[0].ptt === true && r[0].audio.subarray(0, 4).toString() === "OggS", "F5 con motor simulado: el despachador envía UNA nota de voz OGG/Opus (ptt) al mismo chat", r.map(x => Object.keys(x)));
      const ses = await send("999", "!voz: otra", "gv2@g.us"); ok(ses.length === 1 && ses[0].audio, "F6 también en otro chat (se responde al chat de origen)");
      const tmpVoz = path.join(__dirname === process.cwd() ? "." : process.cwd(), "temp/voz");
      ok(restos(tmpVoz).filter(x => x.startsWith("voz-")).length === 0, "F7 temp/voz sin carpetas residuales tras el despacho", restos(tmpVoz));
    }
    r = await send("999", "!vozfoo hola"); ok(!r.some(x => x.audio) && !r.some(x => /sudo apt/.test(x.text || "")), "F8 '!vozfoo' no activa la voz (cae en comando no reconocido)", r.map(x => x.text?.slice(0, 50)));
  }

  say(`\nRESUMEN test_voz: ${total - fails} PASS, ${fails} FAIL, ${skips} SKIP (de ${total} comprobaciones)`);
  process.exit(fails ? 1 : 0);
})().catch(e => { say("EXCEPCIÓN EN LA PRUEBA: " + (e && e.stack || e)); process.exit(2); });
