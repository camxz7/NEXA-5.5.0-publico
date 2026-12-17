// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🟣 PROVEEDOR: GROQ (modelo configurable)
// Endpoint compatible con OpenAI.
// Soporta contexto multi-turno por usuario.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const cfg    = require("../../config/config");
const logger = require("../../utils/logger");

const SYSTEM = `Eres Nexa, un asistente inteligente de WhatsApp. Responde SIEMPRE en español.
Usa emojis con moderación. Adapta la longitud y profundidad al tipo de pregunta:
- Preguntas simples o de datos: respuesta corta y directa.
- Explicaciones, conceptos, comparaciones: respuesta clara con estructura.
- Programación, tecnología, APIs, Linux, ciberseguridad: respuesta extensa con ejemplos funcionales, comentarios en el código, posibles errores y buenas prácticas.
No inventes datos. Si no sabes algo con certeza, dilo claramente.`;

const habilitado = Boolean(cfg.GROQ_KEY);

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
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method:  "POST",
      signal:  controller.signal,
      headers: {
        "Content-Type":  "application/json",
        "Authorization": `Bearer ${cfg.GROQ_KEY}`,
      },
      body: JSON.stringify({
        model:       cfg.GROQ_MODEL,
        max_completion_tokens: maxTokens,
        ...(/^openai\/gpt-oss-(?:20|120)b$/.test(cfg.GROQ_MODEL) ? { reasoning_effort: "low" } : {}),
        temperature: 0.7,
        messages,
      }),
    });

    if (res.status === 401) return { ok: false, http: res.status, mensaje: "❌ GROQ_KEY inválida. Verifica tu .env." };
    if (res.status === 429) return { ok: false, http: res.status, mensaje: "⏳ Groq saturado. Intenta en unos minutos." };
    if (!res.ok) {
      logger.api("Groq", "chat", `Error ${res.status}`);
      return { ok: false, http: res.status, mensaje: "❌ Error en Groq. Intenta de nuevo." };
    }

    const data  = await res.json();
    const texto = data.choices?.[0]?.message?.content?.trim();
    if (!texto) return { ok: false, codigo: "IA_RESPUESTA_VACIA", mensaje: "❌ Groq no devolvió respuesta." };

    logger.api("Groq", cfg.GROQ_MODEL, "OK");
    return { ok: true, texto };

  } catch (e) {
    return { ok: false, codigo: e.name === "AbortError" ? "IA_TIMEOUT" : "IA_RED", mensaje: manejarErrorRed(e) };
  } finally { clearTimeout(timeout); }
}

function mensajeNoConfigurado() {
  return "⚠️ *Groq no está configurado.*\nAgrega `GROQ_KEY` en tu `.env`.\nObtén tu key en: https://console.groq.com";
}

function manejarErrorRed(e) {
  if (e.name === "AbortError")                    return "⏳ Groq tardó demasiado. Intenta de nuevo.";
  if (e.cause?.code === "CERT_NOT_YET_VALID")     return "❌ Error TLS: sincroniza el reloj de tu PC y reinicia el bot.";
  if (e.cause?.code === "ENOTFOUND")              return "❌ Sin conexión a internet.";
  logger.error("Groq error de red", e);
  return "❌ No pude conectarme a Groq.";
}

module.exports = { nombre: "Groq", habilitado, llamar, mensajeNoConfigurado };
