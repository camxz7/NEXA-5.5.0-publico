// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🗣️ !voz — texto a voz local (eSpeak NG y Piper, sin APIs externas)
//
// Flujo: texto → eSpeak NG o Piper (WAV) → ffmpeg (OGG/Opus, formato de nota de voz de WhatsApp) → sendMessage(ptt).
// Seguridad:
//  • spawn con argumentos separados y shell:false; el texto del usuario viaja por STDIN, nunca como argumento
//    (así tampoco puede inyectar opciones del motor) ni pasa por un shell.
//  • límites: longitud del texto, tamaño del WAV/OGG, timeout por proceso y concurrencia máxima.
//  • los temporales viven en temp/voz/voz-XXXX y se borran SIEMPRE (finally), también si hay errores.
// Requisitos: espeak-ng (Linux: `sudo apt install espeak-ng`; Termux: `pkg install espeak`) y ffmpeg
// (ffmpeg-static en Linux/Windows/macOS; en Termux se usa el ffmpeg del sistema: `pkg install ffmpeg`).
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const { iniciarProceso, comprobarAbierto } = require("../../utils/procesosMultimedia");
const fs = require("fs");
const path = require("path");
const { spawn: spawnReal } = require("child_process");
const cfg = require("../../config/config");
const { informarFalloComando } = require("../../utils/errores");
const { esTermux } = require("../../utils/plataforma");

const TMP_RAIZ = path.join(__dirname, "..", "..", "temp", "voz");
const MAX_WAV_BYTES = 12 * 1024 * 1024;
const MAX_OGG_BYTES = 3 * 1024 * 1024;
const MAX_SEGUNDOS_AUDIO = 60;
const EDAD_MAX_TEMP_MS = 60 * 60 * 1000;
const RE_VOZ = /^!voz(?=$|[\s:])\s*:?\s*([\s\S]*)$/i;     // "!voz texto", "!voz: texto", "!voz:texto"

const VOCES_PIPER = Object.freeze({
  carlfm: Object.freeze({ nombre: "CarlFM", archivo: "carlfm.onnx" }),
  david: Object.freeze({ nombre: "David", archivo: "davefx.onnx" }),
  bruno: Object.freeze({ nombre: "Bruno", archivo: "sharvard.onnx", hablante: 0 }),
  luna: Object.freeze({ nombre: "Luna", archivo: "sharvard.onnx", hablante: 1 }),
});
const DEMO_VOZ = "Hola, esta es una prueba de voz de Nexa. ¿Cómo te suena?";
const LISTA = "🗣️ *Voces locales de Nexa*\n" +
  Object.values(VOCES_PIPER).map(({ nombre }) => "• !voz " + nombre).join("\n") +
  "\n\nEscribe solo el nombre para oír una muestra. Para leer tu texto: *!voz David Hola, ¿cómo estás?*.\nSin nombre se usa la voz predeterminada del servicio. Para usar la clásica, escribe *!voz: tu texto*.";
const USO = "🗣️ Uso: *!voz texto* o *!voz: texto*\nEjemplo: !voz Hola, ¿cómo estás?\nEscribe *!voces* para ver las voces y probarlas.";
const MSG_SIN_MOTOR =
  "❌ *!voz* no está disponible: el motor de voz local (espeak-ng) no está instalado en el equipo donde corre Nexa.\n\n" +
  "Instálalo en Linux:\n• Debian/Ubuntu: sudo apt install espeak-ng\n• Fedora: sudo dnf install espeak-ng\n• Arch: sudo pacman -S espeak-ng\n" +
  "Después reinicia Nexa. Mientras falte, *!voz* solo mostrará este aviso; el resto de comandos no se ve afectado.";
const MSG_SIN_CONVERSOR =
  "❌ *!voz* no pudo convertir el audio: no se encontró ffmpeg. Ejecuta *npm ci* (instala ffmpeg-static) o instala ffmpeg en el sistema.";
const MSG_SIN_MOTOR_TERMUX =
  "❌ *!voz* no está disponible: falta el motor de voz local en Termux.\n\nInstálalo en Termux:\n• pkg install espeak\n• pkg install ffmpeg\n" +
  "Después reinicia Nexa. Mientras falte, *!voz* solo mostrará este aviso; el resto de comandos no se ve afectado.";
const MSG_SIN_CONVERSOR_TERMUX =
  "❌ *!voz* no pudo convertir el audio: no se encontró ffmpeg. Instálalo en Termux con: pkg install ffmpeg";

// Orden de codificadores Opus: libopus (preferido) y el codificador nativo de ffmpeg como respaldo.
const CODIFICADORES_OPUS = [["-c:a", "libopus"], ["-c:a", "opus", "-strict", "-2"]];

// Con el valor predeterminado "espeak-ng" se prueba también el nombre clásico `espeak` (en algunos entornos, p. ej. el
// paquete `espeak` de Termux, el ejecutable puede llamarse así). Un ESPEAK_BIN distinto se respeta tal cual (sin respaldo).
function candidatosMotor(c) {
  return c.ESPEAK_BIN === "espeak-ng" ? ["espeak-ng", "espeak"] : [c.ESPEAK_BIN];
}

class ErrorVoz extends Error {
  constructor(codigo, mensajeUsuario, causa) { super(mensajeUsuario); this.name = "ErrorVoz"; this.codigo = codigo; this.mensajeUsuario = mensajeUsuario; this.causa = causa; }
}

let activas = 0;
let piperActiva = false;

function parsearComandoVoz(text) {
  const comando = String(text ?? "").trim();
  if (/^(?:!voces|!voz\s+lista)$/i.test(comando)) return { lista: true };
  const m = RE_VOZ.exec(comando);
  if (!m) return null;
  // El separador inmediatamente después de !voz fuerza lectura literal (compatibilidad).
  if (/^!voz\s*:/i.test(comando)) return { texto: m[1], clasica: true };
  const seleccion = /^([A-Za-z]+)(?=$|[\s:])\s*:?\s*([\s\S]*)$/.exec(m[1]);
  const nombre = seleccion?.[1].toLowerCase();
  if (!nombre || !Object.hasOwn(VOCES_PIPER, nombre)) return { texto: m[1] };
  return { voz: nombre, texto: seleccion[2] || DEMO_VOZ };
}

// Quita caracteres de control/bidi/ancho cero y colapsa espacios. No cambia letras, tildes, signos ni emojis.
function normalizarTextoVoz(crudo) {
  return String(crudo ?? "")
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, " ")
    .replace(/\s+/g, " ").trim();
}

function resolverFfmpeg() {
  try { const { resolverFfmpeg: resolver } = require("./ffmpeg"); const ruta = resolver(); if (ruta) return ruta; } catch {}
  return "ffmpeg";
}

// Ejecuta un binario SIN shell. `entrada` se escribe en stdin. Rechaza con {code:"ENOENT"|"TIMEOUT_VOZ"|"EXIT"}.
function ejecutar(spawnFn, bin, args, { entrada = null, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const proceso = iniciarProceso(spawnFn, bin, args, { shell: false, windowsHide: true, stdio: ["pipe", "ignore", "pipe"] });
    const { child } = proceso;
    let stderr = "", terminado = false;
    const fin = (fn, v) => { if (terminado) return; terminado = true; clearTimeout(timer); fn(v); };
    const timer = setTimeout(() => {
      proceso.cancelar(Object.assign(new Error("tiempo agotado"), { code: "TIMEOUT_VOZ" }));
    }, timeoutMs);
    child.on("error", (e) => fin(reject, proceso.motivo || e));
    child.stderr?.on("data", (d) => { if (stderr.length < 2000) stderr += d.toString(); });
    child.on("close", (code, senal) => {
      if (proceso.motivo) fin(reject, proceso.motivo);
      else if (code === 0) fin(resolve, { stderr });
      else fin(reject, Object.assign(new Error(`salió con código ${code}${senal ? ` (${senal})` : ""}`), { code: "EXIT", exitCode: code, stderr }));
    });
    if (child.stdin) {
      child.stdin.on?.("error", () => {});               // EPIPE si el proceso termina antes de leer
      if (entrada !== null) child.stdin.end(entrada, "utf8"); else child.stdin.end();
    }
  });
}

function limpiarTemporalesAntiguos() {
  try {
    for (const nombre of fs.readdirSync(TMP_RAIZ)) {
      const ruta = path.join(TMP_RAIZ, nombre);
      if (nombre.startsWith("voz-") && Date.now() - fs.statSync(ruta).mtimeMs > EDAD_MAX_TEMP_MS) fs.rmSync(ruta, { recursive: true, force: true });
    }
  } catch {}
}

function tamano(ruta) { try { return fs.statSync(ruta).size; } catch { return 0; } }

// Devuelve { audio: Buffer OGG/Opus, caracteres }. Lanza ErrorVoz con mensaje apto para el chat.
async function generarNotaDeVoz(textoCrudo, deps = {}) {
  comprobarAbierto();
  const spawnFn = deps.spawn || spawnReal;
  const c = { ...cfg, ...(deps.cfg || {}) };
  const raiz = deps.tmpRaiz || TMP_RAIZ;
  const texto = normalizarTextoVoz(textoCrudo);
  if (!texto) throw new ErrorVoz("TEXTO_VACIO", USO);
  if (texto.length > c.VOZ_MAX_CHARS) throw new ErrorVoz("TEXTO_LARGO", `❌ El texto es demasiado largo (${texto.length} caracteres). El máximo es ${c.VOZ_MAX_CHARS}.`);
  const modelo = Object.hasOwn(VOCES_PIPER, deps.voz) ? VOCES_PIPER[deps.voz] : null;
  if (modelo && piperActiva) throw new ErrorVoz("OCUPADO", "⏳ Ya hay una voz Piper en proceso. Intenta de nuevo en unos segundos.");
  if (activas >= c.VOZ_MAX_CONCURRENT) throw new ErrorVoz("OCUPADO", "⏳ Hay demasiadas notas de voz en proceso. Intenta de nuevo en unos segundos.");

  activas++;
  if (modelo) piperActiva = true;
  let dir = null;
  try {
    fs.mkdirSync(raiz, { recursive: true });
    limpiarTemporalesAntiguos();
    dir = fs.mkdtempSync(path.join(raiz, "voz-"));
    const wav = path.join(dir, "voz.wav"), ogg = path.join(dir, "voz.ogg");
    const voz = /^[A-Za-z0-9_+-]{2,20}$/.test(String(c.VOZ_VOZ)) ? String(c.VOZ_VOZ) : "es";

    const termux = deps.termux ?? esTermux();
    if (modelo) {
      const rutaModelo = path.join(c.PIPER_MODEL_DIR, modelo.archivo);
      const rutaConfig = rutaModelo + ".json";
      const noDisponible = "❌ La voz " + modelo.nombre + " no está instalada en este Nexa. Puedes usar la clásica con *!voz: texto*.";
      if (!(tamano(rutaModelo) && tamano(rutaConfig))) throw new ErrorVoz("PIPER_MODELO_FALTA", noDisponible);
      const args = ["--model", rutaModelo, "--config", rutaConfig, "--output_file", wav];
      if (modelo.hablante !== undefined) args.push("--speaker", String(modelo.hablante));
      try {
        await ejecutar(spawnFn, c.PIPER_BIN, args, { entrada: texto + "\n", timeoutMs: c.VOZ_TIMEOUT_MS });
      } catch (e) {
        if (e.code === "NEXA_MULTIMEDIA_CIERRE") throw e;
        if (e.code === "ENOENT") throw new ErrorVoz("PIPER_BIN_FALTA", noDisponible, e);
        if (e.code === "TIMEOUT_VOZ") throw new ErrorVoz("TIMEOUT", "⏱️ La síntesis de voz tardó demasiado y se canceló.", e);
        throw new ErrorVoz("PIPER_FALLO", "❌ No se pudo generar la voz " + modelo.nombre + ".", e);
      }
    } else {
      let motorListo = false, ultimoEnoent = null;
      for (const bin of candidatosMotor(c)) {
        try {
          await ejecutar(spawnFn, bin, ["-v", voz, "-s", String(c.VOZ_VELOCIDAD), "-w", wav, "--stdin"], { entrada: texto, timeoutMs: c.VOZ_TIMEOUT_MS });
          motorListo = true; break;
        } catch (e) {
          if (e.code === "NEXA_MULTIMEDIA_CIERRE") throw e;
          if (e.code === "ENOENT") { ultimoEnoent = e; continue; }          // probar el siguiente candidato
          if (e.code === "TIMEOUT_VOZ") throw new ErrorVoz("TIMEOUT", "⏱️ La síntesis de voz tardó demasiado y se canceló.", e);
          throw new ErrorVoz("MOTOR_FALLO", "❌ El motor de voz falló al generar el audio.", e);
        }
      }
      if (!motorListo) throw new ErrorVoz("SIN_MOTOR", termux ? MSG_SIN_MOTOR_TERMUX : MSG_SIN_MOTOR, ultimoEnoent);
    }
    const bytesWav = tamano(wav);
    if (bytesWav <= 44 || bytesWav > MAX_WAV_BYTES) throw new ErrorVoz("WAV_INVALIDO", "❌ El motor de voz no produjo un audio válido.");

    const ffmpegBin = deps.ffmpegBin || resolverFfmpeg();
    let convertido = false, errorConv = null;
    for (const codec of CODIFICADORES_OPUS) {
      try {
        await ejecutar(spawnFn, ffmpegBin,
          ["-y", "-hide_banner", "-loglevel", "error", "-i", wav, "-vn", "-t", String(MAX_SEGUNDOS_AUDIO),
           ...codec, "-b:a", "32k", "-ar", "48000", "-ac", "1", "-f", "ogg", ogg], { timeoutMs: c.VOZ_TIMEOUT_MS });
        convertido = true; break;
      } catch (e) {
        errorConv = e;
        if (e.code === "NEXA_MULTIMEDIA_CIERRE") throw e;
        if (e.code === "ENOENT") throw new ErrorVoz("SIN_CONVERSOR", termux ? MSG_SIN_CONVERSOR_TERMUX : MSG_SIN_CONVERSOR, e);
        if (e.code === "TIMEOUT_VOZ") throw new ErrorVoz("TIMEOUT", "⏱️ La conversión del audio tardó demasiado y se canceló.", e);
      }
    }
    if (!convertido) throw new ErrorVoz("CONVERSION_FALLO", "❌ No pude convertir el audio al formato de WhatsApp.", errorConv);
    const bytesOgg = tamano(ogg);
    if (bytesOgg <= 0 || bytesOgg > MAX_OGG_BYTES) throw new ErrorVoz("OGG_INVALIDO", "❌ La conversión no produjo un audio válido.");
    return { audio: fs.readFileSync(ogg), caracteres: texto.length };
  } finally {
    activas--;
    if (modelo) piperActiva = false;
    if (dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { informarFalloComando("!voz", "limpieza", e); } }
  }
}

// Handler del comando. Devuelve true si atendió el mensaje (false si no es !voz).
async function manejarVoz({ text, from, sock }, deps = {}) {
  const p = parsearComandoVoz(text);
  if (!p) return false;
  const decir = (t) => sock.sendMessage(from, { text: t });
  if (p.lista) { await decir(LISTA); return true; }
  const preferida = (deps.cfg || {}).VOZ_PREDETERMINADA ?? cfg.VOZ_PREDETERMINADA;
  const vozPredeterminada = !p.voz && !p.clasica && Object.hasOwn(VOCES_PIPER, preferida)
    ? preferida : undefined;
  let resultado;
  try {
    try {
      resultado = await generarNotaDeVoz(p.texto, { ...deps, voz: p.voz || vozPredeterminada });
    } catch (error) {
      // Solo una voz predeterminada ausente puede volver a eSpeak. Una selección
      // explícita nunca cambia de voz en silencio, ni se repiten timeouts.
      if (!vozPredeterminada || !(error instanceof ErrorVoz) ||
          !["PIPER_MODELO_FALTA", "PIPER_BIN_FALTA"].includes(error.codigo)) throw error;
      informarFalloComando("!voz", "generacion", error, { codigo: error.codigo });
      resultado = await generarNotaDeVoz(p.texto, { ...deps, voz: undefined });
    }
  } catch (e) {
    if (e.code === "NEXA_MULTIMEDIA_CIERRE") return true;
    if (e instanceof ErrorVoz && ["TEXTO_VACIO", "TEXTO_LARGO", "OCUPADO"].includes(e.codigo)) {
      await decir(e.mensajeUsuario);
      return true;
    }
    const ref = informarFalloComando("!voz", "generacion", e, { codigo: e instanceof ErrorVoz ? e.codigo : undefined });
    await decir(`${e instanceof ErrorVoz ? e.mensajeUsuario : "❌ No pude generar la nota de voz."} (ref ${ref})`);
    return true;
  }
  try {
    comprobarAbierto();
    await sock.sendMessage(from, { audio: resultado.audio, mimetype: "audio/ogg; codecs=opus", ptt: true });
  } catch (e) {
    if (e.code === "NEXA_MULTIMEDIA_CIERRE") return true;
    const ref = informarFalloComando("!voz", "entrega", e);
    try { await decir(`❌ Generé la nota de voz, pero no pude enviarla. (ref ${ref})`); } catch {}
  }
  return true;
}

module.exports = { candidatosMotor, CODIFICADORES_OPUS, MSG_SIN_MOTOR_TERMUX, manejarVoz, generarNotaDeVoz, parsearComandoVoz, normalizarTextoVoz, ErrorVoz, TMP_RAIZ, USO, MSG_SIN_MOTOR, _activas: () => activas };
