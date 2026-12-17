// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🧠 CLIENTE IA para comandos de amor — Nexa Completo V5
// Usado por: !iaamorosa, !consejoamistad, !mensajecrush, !reconciliar
//
// Estos comandos necesitan un systemPrompt propio por petición (tono de
// "consejera de relaciones"), distinto al SYSTEM fijo de
// commands/ia/index.js. Por eso usan su propio cliente en vez de
// ejecutarIA() — pero reutilizan los MISMOS proveedores ya configurados
// en Nexa-Completo (Groq → Grok → Gemini → GLM) en cascada, en vez de
// depender solo de Groq como en la versión original de Nexa-Juegos.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const { verificarLimiteIA } = require("../../utils/cooldown");
const cfg = require("../../config/config");
const gemini = require("../../providers/gemini");

const TIMEOUT_IA = 20000;

async function llamarGroq(pregunta, systemPrompt) {
  const controller = new AbortController();
  const timeout    = setTimeout(() => controller.abort(), TIMEOUT_IA);
  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${cfg.GROQ_KEY}` },
      body: JSON.stringify({
        model: cfg.GROQ_MODEL || "llama-3.3-70b-versatile",
        max_tokens: 300,
        messages: [{ role: "system", content: systemPrompt }, { role: "user", content: pregunta }],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || null;
  } catch { return null; }
  finally { clearTimeout(timeout); }
}

async function llamarGrok(pregunta, systemPrompt) {
  const controller = new AbortController();
  const timeout    = setTimeout(() => controller.abort(), TIMEOUT_IA);
  try {
    const res = await fetch("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${cfg.GROK_KEY}` },
      body: JSON.stringify({
        model: cfg.GROK_MODEL || "grok-3-mini",
        max_tokens: 300,
        messages: [{ role: "system", content: systemPrompt }, { role: "user", content: pregunta }],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || null;
  } catch { return null; }
  finally { clearTimeout(timeout); }
}

async function llamarGlm(pregunta, systemPrompt) {
  const controller = new AbortController();
  const timeout    = setTimeout(() => controller.abort(), TIMEOUT_IA);
  try {
    const res = await fetch("https://open.bigmodel.cn/api/paas/v4/chat/completions", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${cfg.GLM_KEY}` },
      body: JSON.stringify({
        model: cfg.GLM_MODEL || "glm-4-flash",
        max_tokens: 300,
        messages: [{ role: "system", content: systemPrompt }, { role: "user", content: pregunta }],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || null;
  } catch { return null; }
  finally { clearTimeout(timeout); }
}

async function consultarIA(pregunta, systemPrompt, usuario, isOwner = false) {
  if (!cfg.GROQ_KEY && !cfg.GROK_KEY && !cfg.GEMINI_KEY && !cfg.GLM_KEY) {
    return "⚠️ La IA no está configurada. Pide al creador del bot que agregue una API key de Groq, Grok, Gemini o GLM en el .env.";
  }

  if (!isOwner) {
    const limite = verificarLimiteIA(usuario);
    if (!limite.ok) return limite.mensaje;
  }

  if (cfg.GROQ_KEY) {
    const r = await llamarGroq(pregunta, systemPrompt);
    if (r) return r;
  }
  if (cfg.GROK_KEY) {
    const r = await llamarGrok(pregunta, systemPrompt);
    if (r) return r;
  }
  if (cfg.GEMINI_KEY) {
    const resultado = await gemini.llamar(pregunta, 300, [], systemPrompt);
    if (resultado.ok && resultado.texto) return resultado.texto;
  }
  if (cfg.GLM_KEY) {
    const r = await llamarGlm(pregunta, systemPrompt);
    if (r) return r;
  }
  return "❌ No pude conectarme a ningún proveedor de IA. Intenta de nuevo en unos minutos.";
}

module.exports = { consultarIA };
