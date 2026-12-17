// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🟢 PROVEEDOR: GLM (Zhipu AI — ChatGLM)
//
// Estado: PREPARADO — desactivado por defecto.
// Para activar: agrega GLM_KEY en tu .env
// Obtener key (gratuita): https://open.bigmodel.cn
// Modelo recomendado: glm-4-flash (gratuito)
//
// La API es compatible con el formato OpenAI,
// por lo que la integración es casi idéntica a Groq/Grok.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const cfg    = require("../../config/config");
const logger = require("../../utils/logger");

// Se activa automáticamente cuando el usuario agrega GLM_KEY al .env
const habilitado = Boolean(cfg.GLM_KEY);

const SYSTEM = `Eres Nexa usando GLM de Zhipu AI. Responde SIEMPRE en español con claridad y precisión.
Para preguntas técnicas: respuestas detalladas con ejemplos prácticos.
Para preguntas simples: respuestas directas y concisas.`;

async function llamar(pregunta, maxTokens, historial = [], systemExtra = null) {
  if (!habilitado) return { ok: false, mensaje: mensajeNoConfigurado() };

  const messages = [
    { role: "system", content: systemExtra ? `${SYSTEM}\n\n${systemExtra}` : SYSTEM },
    ...historial,
    { role: "user", content: pregunta },
  ];

  const controller = new AbortController();
  const timeout    = setTimeout(() => controller.abort(), cfg.TIMEOUT_IA);

  try {
    const res = await fetch("https://open.bigmodel.cn/api/paas/v4/chat/completions", {
      method:  "POST",
      signal:  controller.signal,
      headers: {
        "Content-Type":  "application/json",
        "Authorization": `Bearer ${cfg.GLM_KEY}`,
      },
      body: JSON.stringify({
        model:       cfg.GLM_MODEL,
        max_tokens:  maxTokens,
        temperature: 0.7,
        messages,
      }),
    });

    if (res.status === 401) return { ok: false, http: res.status, mensaje: "❌ GLM_KEY inválida. Verifica tu .env." };
    if (res.status === 429) return { ok: false, http: res.status, mensaje: "⏳ GLM saturado. Intenta en unos minutos." };
    if (!res.ok) {
      logger.api("GLM", "chat", `Error ${res.status}`);
      return { ok: false, http: res.status, mensaje: "❌ Error en GLM. Intenta de nuevo." };
    }

    const data  = await res.json();
    const texto = data.choices?.[0]?.message?.content?.trim();
    if (!texto) return { ok: false, codigo: "IA_RESPUESTA_VACIA", mensaje: "❌ GLM no devolvió respuesta." };

    logger.api("GLM", cfg.GLM_MODEL, "OK");
    return { ok: true, texto };

  } catch (e) {
    if (e.name === "AbortError")        return { ok: false, codigo: "IA_TIMEOUT", mensaje: "⏳ GLM tardó demasiado. Intenta de nuevo." };
    if (e.cause?.code === "ENOTFOUND")  return { ok: false, codigo: "IA_RED", mensaje: "❌ Sin conexión a internet." };
    logger.error("GLM error", e);
    return { ok: false, codigo: "IA_RED", mensaje: "❌ No pude conectarme a GLM." };
  } finally { clearTimeout(timeout); }
}

function mensajeNoConfigurado() {
  return "⚠️ *GLM no está activado aún.*\n\nPara activarlo, agrega en tu `.env`:\n```\nGLM_KEY=tu_api_key_aqui\nGLM_MODEL=glm-4-flash\n```\n\nObtén tu key gratuita en: https://open.bigmodel.cn";
}

module.exports = { nombre: "GLM", habilitado, llamar, mensajeNoConfigurado };
