// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🎨 PROVEEDOR: HUGGING FACE
// Usa fetch directo a la REST API — sin SDK.
// El SDK (@huggingface/inference) cambia su API entre versiones
// y causa el error "InferenceClient is not a constructor".
// Para activar: agrega HF_KEY en .env
// Obtener en: https://huggingface.co/settings/tokens
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const cfg    = require("../../config/config");
const logger = require("../../utils/logger");

const habilitado = Boolean(cfg.HF_KEY);

async function generarImagen(descripcion) {
  if (!habilitado) return { ok: false, error: "nokey" };

  const url        = `https://api-inference.huggingface.co/models/${cfg.HF_MODEL}`;
  const controller = new AbortController();
  const timeout    = setTimeout(() => controller.abort(), cfg.TIMEOUT_IMAGEN);

  try {
    const res = await fetch(url, {
      method:  "POST",
      signal:  controller.signal,
      headers: {
        "Content-Type":  "application/json",
        "Authorization": `Bearer ${cfg.HF_KEY}`,
      },
      body: JSON.stringify({ inputs: descripcion }),
    });

    // 503 = modelo cargando (cold start, especialmente en free tier)
    if (res.status === 503) {
      let espera = "";
      try {
        const j = await res.json();
        espera = j.estimated_time ? ` (aprox. ${Math.ceil(j.estimated_time)}s)` : "";
      } catch (error) { if (error.name === "AbortError") throw error; }
      return { ok: false, error: "cargando", espera };
    }
    if (res.status === 401 || res.status === 403) return { ok: false, error: "keyinvalida" };
    if (res.status === 429) return { ok: false, error: "ratelimit" };
    if (!res.ok) {
      logger.api("HuggingFace", "textToImage", `Error ${res.status}`);
      return { ok: false, error: "apierror" };
    }

    const ab = await res.arrayBuffer();
    if (ab.byteLength < 1000) {
      logger.error("HuggingFace respuesta inválida");
      return { ok: false, error: "invalida" };
    }

    logger.api("HuggingFace", cfg.HF_MODEL, "OK");
    return { ok: true, buffer: Buffer.from(ab) };

  } catch (e) {
    if (e.name === "AbortError")                return { ok: false, error: "timeout" };
    if (e.cause?.code === "CERT_NOT_YET_VALID") return { ok: false, error: "tls" };
    logger.error("HuggingFace error", e);
    return { ok: false, error: "red" };
  } finally { clearTimeout(timeout); }
}

const ERRORES = {
  nokey:      "⚠️ *Hugging Face no configurado.*\nAgrega `HF_KEY` en tu `.env`.\nObtén token en: https://huggingface.co/settings/tokens",
  keyinvalida:"❌ HF_KEY inválida. Verifica tu token en huggingface.co/settings/tokens.",
  cargando:   (e) => `⏳ El modelo está iniciando${e || ""}. Espera un momento e intenta de nuevo.`,
  ratelimit:  "⏳ Límite de Hugging Face alcanzado. Intenta en unos minutos.",
  timeout:    "⏳ Hugging Face tardó demasiado. Intenta de nuevo.",
  tls:        "❌ Error de certificado TLS. Sincroniza el reloj de tu PC y reinicia el bot.",
  invalida:   "❌ Respuesta inválida del modelo. Intenta con otra descripción.",
  apierror:   "❌ Error en Hugging Face. Intenta de nuevo.",
  red:        "❌ Sin conexión a internet.",
};

function mensajeError(resultado) {
  const fn = ERRORES[resultado.error];
  if (typeof fn === "function") return fn(resultado.espera);
  return fn || "❌ Error desconocido en Hugging Face.";
}

function mensajeNoConfigurado() { return ERRORES.nokey; }

module.exports = { nombre: "HuggingFace", habilitado, generarImagen, mensajeError, mensajeNoConfigurado };
