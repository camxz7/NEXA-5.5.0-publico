// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// ✨ PROVEEDOR: GEMINI (Google)
// Para activar: agrega GEMINI_KEY en .env
// Obtener en: https://aistudio.google.com/apikey
// Modelos de texto: gemini-2.5-flash (default)
// Modelos de imagen: gemini-2.0-flash-preview-image-generation
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const cfg    = require("../../config/config");
const logger = require("../../utils/logger");

const habilitado = Boolean(cfg.GEMINI_KEY);

// ── Texto ─────────────────────────────────────────────────────────────────
async function llamar(pregunta, maxTokens, historial = [], systemExtra = null) {
  if (!habilitado) return { ok: false, mensaje: mensajeNoConfigurado() };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.GEMINI_MODEL}:generateContent?key=${cfg.GEMINI_KEY}`;

  // Convertir historial al formato de Gemini
  const contents = [
    ...historial.map(h => ({
      role: h.role === "assistant" ? "model" : "user",
      parts: [{ text: h.content }],
    })),
    { role: "user", parts: [{ text: pregunta }] },
  ];

  const controller = new AbortController();
  const timeout    = setTimeout(() => controller.abort(), cfg.TIMEOUT_IA);

  try {
    const res = await fetch(url, {
      method:  "POST",
      signal:  controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: {
          parts: [{ text: "Eres Nexa, un asistente inteligente. Responde SIEMPRE en español, de forma clara y estructurada. Para temas técnicos da respuestas detalladas con ejemplos." }, ...(systemExtra ? [{ text: systemExtra }] : [])],
        },
        contents,
        generationConfig: { maxOutputTokens: maxTokens, temperature: 0.7 },
      }),
    });

    if (res.status === 400) {
      const err = await res.text();
      if (err.includes("not found") || err.includes("NOT_FOUND")) {
        return { ok: false, http: res.status, mensaje: `❌ Modelo Gemini '${cfg.GEMINI_MODEL}' no disponible. Actualiza GEMINI_MODEL en tu .env.` };
      }
      return { ok: false, http: res.status, mensaje: "❌ GEMINI_KEY inválida o solicitud mal formada." };
    }
    if (res.status === 404) return { ok: false, http: res.status, mensaje: `❌ Modelo '${cfg.GEMINI_MODEL}' no encontrado. Actualiza GEMINI_MODEL en tu .env.` };
    if (res.status === 429) return { ok: false, http: res.status, mensaje: "⏳ Gemini saturado. Intenta en unos minutos." };
    if (!res.ok) {
      logger.api("Gemini", "chat", `Error ${res.status}`);
      return { ok: false, http: res.status, mensaje: "❌ Error en Gemini. Intenta de nuevo." };
    }

    const data         = await res.json();
    const finishReason = data.candidates?.[0]?.finishReason;
    if (finishReason === "SAFETY")     return { ok: false, esperado: true, mensaje: "⚠️ Gemini bloqueó la respuesta por filtros de seguridad. Reformula la pregunta." };
    if (finishReason === "RECITATION") return { ok: false, esperado: true, mensaje: "⚠️ Gemini no pudo responder por políticas de contenido." };

    const texto = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!texto) return { ok: false, codigo: "IA_RESPUESTA_VACIA", mensaje: "❌ Gemini no devolvió texto." };

    logger.api("Gemini", cfg.GEMINI_MODEL, "OK");
    return { ok: true, texto };

  } catch (e) {
    return { ok: false, codigo: e.name === "AbortError" ? "IA_TIMEOUT" : "IA_RED", mensaje: manejarErrorRed(e) };
  } finally { clearTimeout(timeout); }
}

// ── Imagen nativa (responseModalities IMAGE) ─────────────────────────────
async function generarImagen(descripcion) {
  if (!habilitado) return { ok: false, mensaje: mensajeNoConfigurado() };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.GEMINI_MODEL_IMAGEN}:generateContent?key=${cfg.GEMINI_KEY}`;
  const controller = new AbortController();
  const timeout    = setTimeout(() => controller.abort(), cfg.TIMEOUT_IMAGEN);

  try {
    const res = await fetch(url, {
      method:  "POST",
      signal:  controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: descripcion }] }],
        generationConfig: { responseModalities: ["IMAGE"] },
      }),
    });

    if (res.status === 404) return { ok: false, mensaje: `❌ Modelo de imagen '${cfg.GEMINI_MODEL_IMAGEN}' no disponible. Actualiza GEMINI_MODEL_IMAGEN en tu .env.` };
    if (res.status === 429) return { ok: false, mensaje: "⏳ Gemini saturado. Intenta en unos minutos." };
    if (!res.ok) return { ok: false, mensaje: "❌ Gemini no pudo generar la imagen." };

    const data     = await res.json();
    const partes   = data.candidates?.[0]?.content?.parts || [];
    const partImg  = partes.find(p => p.inlineData?.mimeType?.startsWith("image/"));

    if (!partImg) return { ok: false, mensaje: "❌ Gemini no devolvió imagen. Intenta con otra descripción." };

    return {
      ok:       true,
      buffer:   Buffer.from(partImg.inlineData.data, "base64"),
      mimeType: partImg.inlineData.mimeType,
    };

  } catch (e) {
    return { ok: false, mensaje: manejarErrorRed(e) };
  } finally { clearTimeout(timeout); }
}

function mensajeNoConfigurado() {
  return "⚠️ *Gemini no está configurado.*\nAgrega `GEMINI_KEY` en tu `.env`.\nObtén tu key en: https://aistudio.google.com/apikey";
}

function manejarErrorRed(e) {
  if (e.name === "AbortError")            return "⏳ Gemini tardó demasiado. Intenta de nuevo.";
  if (e.cause?.code === "ENOTFOUND")      return "❌ Sin conexión a internet.";
  logger.error("Gemini error", e);
  return "❌ No pude conectarme a Gemini.";
}

module.exports = { nombre: "Gemini", habilitado, llamar, generarImagen, mensajeNoConfigurado };
