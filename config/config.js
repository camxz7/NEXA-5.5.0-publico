require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const extractorArgs = process.env.YTDLP_EXTRACTOR_ARGS?.trim() || "";

function enteroPositivo(value, fallback) {
  const numero = Number(value);
  return Number.isSafeInteger(numero) && numero > 0 ? numero : fallback;
}

function puertoValido(value) {
  const puerto = enteroPositivo(value, 3000);
  return puerto <= 65535 ? puerto : 3000;
}

module.exports = {
  // ── Bot
  NOMBRE:    "Nexa Completo",
  // P1.2: sin fallback real. Sin .env no hay Owner/Admin2 configurado
  // (comportamiento seguro y explícito; la identificación es por variables de entorno).
  OWNER:     process.env.OWNER     || "",
  ADMIN2:    process.env.ADMIN2    || "",
  OWNER_LID: process.env.OWNER_LID || "",
  ADMIN2_LID:process.env.ADMIN2_LID|| "",
  VERSION:   "5.0.0",
  PORT:      puertoValido(process.env.PORT),
  NUMERO_SOPORTE_PUBLICO: /^\d{8,15}$/.test(process.env.NUMERO_SOPORTE_PUBLICO || "")
    ? process.env.NUMERO_SOPORTE_PUBLICO : "",

  // ── Moderación
  LIMITE_ADVERTENCIAS: enteroPositivo(process.env.LIMITE_ADVERTENCIAS, 3),

  // ── Antiflood
  FLOOD_VENTANA_MS:   enteroPositivo(process.env.FLOOD_VENTANA_MS, 10000),
  FLOOD_MAX_MENSAJES: enteroPositivo(process.env.FLOOD_MAX_MENSAJES, 6),

  // ── Caché de admins
  ADMIN_CACHE_TTL: enteroPositivo(process.env.ADMIN_CACHE_TTL, 60000),

  // ── Antiraid: silencia nuevos miembros por X segundos cuando está activo
  ANTIRAID_DURACION_S: enteroPositivo(process.env.ANTIRAID_DURACION_S, 300),

  // ── Actividad: limpiar registros de usuarios inactivos > X días
  INACTIVOS_DIAS: enteroPositivo(process.env.INACTIVOS_DIAS, 30),

  // ── DB: intervalo de flush diferido (ms)
  FLUSH_INTERVALO: enteroPositivo(process.env.FLUSH_INTERVALO, 5000),

  // ── Backups automáticos
  BACKUP_INTERVALO: enteroPositivo(process.env.BACKUP_INTERVALO, 1800000), // 30 min

  // ━━━ IA — Proveedores de texto ━━━
  GROQ_KEY:   process.env.GROQ_KEY   || "",
  GROQ_MODEL: process.env.GROQ_MODEL || "openai/gpt-oss-20b",

  GROK_KEY:   process.env.GROK_KEY   || "",
  GROK_MODEL: process.env.GROK_MODEL || "grok-3-mini",

  GEMINI_KEY:          process.env.GEMINI_KEY          || "",
  GEMINI_MODEL:        process.env.GEMINI_MODEL        || "gemini-2.5-flash",
  GEMINI_MODEL_IMAGEN: process.env.GEMINI_MODEL_IMAGEN || "gemini-2.0-flash-preview-image-generation",

  GLM_KEY:   process.env.GLM_KEY   || "",
  GLM_MODEL: process.env.GLM_MODEL || "glm-4-flash",

  // ── Imágenes
  HF_KEY:   process.env.HF_KEY   || "",
  HF_MODEL: process.env.HF_MODEL || "black-forest-labs/FLUX.1-schnell",

  // ── Canciones (solo metadata, nunca letras completas)
  GENIUS_KEY: process.env.GENIUS_KEY || "",

  // ── Timeouts IA/multimedia (ms)
  TIMEOUT_IA:     enteroPositivo(process.env.TIMEOUT_IA, 28000),
  TIMEOUT_IMAGEN: enteroPositivo(process.env.TIMEOUT_IMAGEN, 50000),
  TIMEOUT_API:    enteroPositivo(process.env.TIMEOUT_API, 12000),

  // ── Cooldown y cuota de IA de texto para usuarios distintos del Owner
  COOLDOWN_MS:  enteroPositivo(process.env.COOLDOWN_MS, 4000),
  LIMITE_MIN:   enteroPositivo(process.env.LIMITE_MIN, 10),
  LIMITE_IA_H:  enteroPositivo(process.env.LIMITE_IA_H, 25),
  LIMITE_IMG_H: enteroPositivo(process.env.LIMITE_IMG_H, 10),

  // Cuotas locales de difusión y arranque.
  DIFUSION_MAX_GRUPOS: Math.min(enteroPositivo(process.env.DIFUSION_MAX_GRUPOS, 10), 100),
  DIFUSION_MAX_HORA: Math.min(enteroPositivo(process.env.DIFUSION_MAX_HORA, 2), 30),
  DIFUSION_MAX_USUARIO_HORA: Math.min(enteroPositivo(process.env.DIFUSION_MAX_USUARIO_HORA, 1), 30),
  DIFUSION_PAUSA_MS: Math.max(1000, Math.min(enteroPositivo(process.env.DIFUSION_PAUSA_MS, 1500), 30000)),
  ARRANQUE_MAX_REINTENTOS: Math.min(enteroPositivo(process.env.ARRANQUE_MAX_REINTENTOS, 5), 25),

  // ── Contexto de conversación IA
  MAX_CONTEXTO: enteroPositivo(process.env.MAX_CONTEXTO, 10),

  // ── Descargas yt-dlp
  YTDLP_BIN:              process.env.YTDLP_BIN || "yt-dlp",
  // La plantilla anterior pedía formatos que pueden fallar al faltar un PO Token.
  YTDLP_EXTRACTOR_ARGS:   extractorArgs === "youtube:player_client=android,formats=missing_pot" ? "" : extractorArgs,
  YTDLP_COOKIES_FILE:     process.env.YTDLP_COOKIES_FILE?.trim() || "",
  YTDLP_TIMEOUT_MS:       enteroPositivo(process.env.YTDLP_TIMEOUT_MS, 120000),
  YTDLP_MAX_BYTES:        enteroPositivo(process.env.YTDLP_MAX_BYTES, 50 * 1024 * 1024),
  YTDLP_MAX_DURATION_S:   enteroPositivo(process.env.YTDLP_MAX_DURATION_S, 600),
  YTDLP_MAX_CONCURRENT:   enteroPositivo(process.env.YTDLP_MAX_CONCURRENT, 2),

  // ── Voz local (!voz): clásica con eSpeak NG, voces nombradas con Piper
  PIPER_BIN:          process.env.PIPER_BIN || "piper",
  PIPER_MODEL_DIR:  process.env.PIPER_MODEL_DIR || "/opt/nexa/piper",
  ESPEAK_BIN:         process.env.ESPEAK_BIN || "espeak-ng",
  VOZ_PREDETERMINADA: process.env.VOZ_PREDETERMINADA?.trim().toLowerCase() || "clasica",
  VOZ_VOZ:            process.env.VOZ_VOZ || "es",
  VOZ_VELOCIDAD:      enteroPositivo(process.env.VOZ_VELOCIDAD, 150),
  VOZ_MAX_CHARS:      enteroPositivo(process.env.VOZ_MAX_CHARS, 300),
  VOZ_TIMEOUT_MS:     enteroPositivo(process.env.VOZ_TIMEOUT_MS, 20000),
  VOZ_MAX_CONCURRENT: enteroPositivo(process.env.VOZ_MAX_CONCURRENT, 2),

  // ── Tokens por tipo de consulta
  TOKENS: {
    simple:   600,
    normal:   900,
    tecnica: 1500,
    codigo:  2000,
  },
};
