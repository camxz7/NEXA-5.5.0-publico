// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🔵 PROVEEDOR: GROK (xAI)
// Para activar: agrega GROK_KEY en .env
// Obtener en: console.x.ai
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const cfg    = require("../../config/config");
const logger = require("../../utils/logger");

const SYSTEM = `Eres Nexa usando Grok de xAI. Responde SIEMPRE en español con precisión y claridad.
Para temas técnicos: respuestas detalladas con ejemplos. Para preguntas simples: respuestas directas.`;

const habilitado = Boolean(cfg.GROK_KEY);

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
    const res = await fetch("https://api.x.ai/v1/chat/completions", {
      method:  "POST",
      signal:  controller.signal,
      headers: {
        "Content-Type":  "application/json",
        "Authorization": `Bearer ${cfg.GROK_KEY}`,
      },
      body: JSON.stringify({
        model:       cfg.GROK_MODEL,
        max_tokens:  maxTokens,
        temperature: 0.7,
        messages,
      }),
    });

    if (res.status === 401) return { ok: false, http: res.status, mensaje: "❌ GROK_KEY inválida. Verifica tu .env." };
    if (res.status === 429) return { ok: false, http: res.status, mensaje: "⏳ Grok saturado. Intenta en unos minutos." };
    if (!res.ok) {
      logger.api("Grok", "chat", `Error ${res.status}`);
      return { ok: false, http: res.status, mensaje: "❌ Error en Grok. Intenta de nuevo." };
    }

    const data  = await res.json();
    const texto = data.choices?.[0]?.message?.content?.trim();
    if (!texto) return { ok: false, codigo: "IA_RESPUESTA_VACIA", mensaje: "❌ Grok no devolvió respuesta." };

    logger.api("Grok", cfg.GROK_MODEL, "OK");
    return { ok: true, texto };

  } catch (e) {
    // Error de reloj de sistema (Windows frecuente)
    if (e.cause?.code === "CERT_NOT_YET_VALID" || e.cause?.code === "CERT_HAS_EXPIRED") {
      return {
        ok: false,
        mensaje: "❌ *Error de certificado TLS con Grok*\n\nEl reloj de tu PC está desincronizado.\n\n*Solución en Windows:*\n1. Configuración → Hora e idioma → Fecha y hora\n2. Activa _\"Establecer hora automáticamente\"_\n3. Haz clic en _\"Sincronizar ahora\"_\n4. Reinicia el bot",
      };
    }
    return { ok: false, codigo: e.name === "AbortError" ? "IA_TIMEOUT" : "IA_RED", mensaje: manejarErrorRed(e) };
  } finally { clearTimeout(timeout); }
}

function mensajeNoConfigurado() {
  return "⚠️ *Grok no está configurado.*\nAgrega `GROK_KEY` en tu `.env`.\nObtén tu key en: https://console.x.ai";
}

function manejarErrorRed(e) {
  if (e.name === "AbortError")   return "⏳ Grok tardó demasiado. Intenta de nuevo.";
  if (e.cause?.code === "ENOTFOUND") return "❌ Sin conexión a internet.";
  logger.error("Grok error", e);
  return "❌ No pude conectarme a Grok.";
}

module.exports = { nombre: "Grok", habilitado, llamar, mensajeNoConfigurado };
