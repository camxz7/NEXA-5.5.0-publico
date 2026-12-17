// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🧠 COMANDOS DE IA
// Maneja: !preguntas, !resumir, !traducir,
//         !codigo, !explicar, !analizar,
//         !contexto, !limpiarcontexto
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const crypto  = require("crypto");
const groq    = require("../../providers/groq");
const grok    = require("../../providers/grok");
const gemini  = require("../../providers/gemini");
const glm     = require("../../providers/glm");
const cache   = require("../../cache/cache");
const logger  = require("../../utils/logger");
const cfg     = require("../../config/config");
const { agregarMensajes, limpiarContexto, getContexto, iniciarConsulta, limpiarHistoricoExacto } = require("../../database/contextos");
const { identidadChatPrivado } = require("../../utils/chatPrivado");
const { esConsultaTecnica } = require("../../utils/helpers");
const { verificarLimiteIA } = require("../../utils/cooldown");
const { informarFalloComando } = require("../../utils/errores");

// Prioridad de proveedores de texto: Groq → Grok → Gemini → GLM
function proveedorTextoActivo() {
  if (groq.habilitado)   return groq;
  if (grok.habilitado)   return grok;
  if (gemini.habilitado) return gemini;
  if (glm.habilitado)    return glm;
  return null;
}

function elegirProveedor(nombre) {
  const mapa = { groq, grok, gemini, glm };
  return mapa[nombre?.toLowerCase()] || null;
}

function calcularTokens(texto) {
  if (esConsultaTecnica(texto)) return cfg.TOKENS.tecnica;
  if (texto.length > 300)       return cfg.TOKENS.normal;
  return cfg.TOKENS.simple;
}

// Clave de caché: distingue tipo de comando, proveedor, override, historial
// del usuario (la respuesta depende de él) y la pregunta normalizada.
function _hash(txt) { return crypto.createHash("sha1").update(String(txt)).digest("hex").slice(0, 16); }
function claveCacheIA(tipo, proveedor, pregunta, systemOverride, historial) {
  const norm = String(pregunta).toLowerCase().trim();
  const ctx  = historial.length
    ? _hash(JSON.stringify(historial.map(m => [m.role, m.content])))
    : "sin-contexto";
  const ov   = systemOverride ? _hash(systemOverride) : "sin-override";
  return `${tipo}|${proveedor.nombre}|${ov}|${ctx}|${norm}`;
}

async function ejecutarIA(chatId, userId, isOwner, pregunta, maxTokens, proveedor, systemOverride = null, tipo = "preguntas") {
  // Verificar límite de uso
  if (!isOwner) {
    const limite = verificarLimiteIA(userId);
    if (!limite.ok) return limite.mensaje;
  }

  const consulta = iniciarConsulta(chatId, userId);
  if (!consulta) return "❌ No pude verificar la conversación.";
  try {
    const historial = getContexto(chatId, userId);
    const clave = claveCacheIA(tipo, proveedor, pregunta, systemOverride, historial);
    const cachedResp = cache.getIA(clave);
    const resultado = cachedResp ? { ok: true, texto: cachedResp } :
      await proveedor.llamar(pregunta, maxTokens, historial, systemOverride);
    if (!resultado.ok) {
      if (resultado.esperado) return resultado.mensaje;
      const ref = informarFalloComando(`!${tipo}`, "proveedor", null, {
        proveedor: proveedor.nombre, http: resultado.http,
        codigo: resultado.codigo ?? "IA_RESPUESTA_FALLIDA",
      });
      return `${resultado.mensaje} (ref ${ref})`;
    }
    if (!consulta.vigente()) return "La consulta se descartó porque limpiaste el contexto.";
    agregarMensajes(chatId, userId, [{ role: "user", content: pregunta }, { role: "assistant", content: resultado.texto }]);
    if (!cachedResp) {
      cache.setIA(clave, resultado.texto);
      logger.command(userId, "IA:" + proveedor.nombre);
    }
    return resultado.texto;
  } finally {
    consulta.terminar();
  }
}

// ── Handler principal de comandos IA ──────────────────────────────────────
async function manejar(t, text, msg, from, sender, sock, isOwner = false) {
  const send = (txt) => sock.sendMessage(from, { text: txt });

  if (/^!(?:(?:preguntas|resumir|traducir|codigo|explicar|analizar):|(?:contexto|limpiarcontexto)(?:\s|$))/.test(t) &&
    !from.endsWith("@g.us") && !identidadChatPrivado(from, sender)) return send("❌ No pude verificar la conversación.");

  // !preguntas: [pregunta]
  if (t.startsWith("!preguntas:")) {
    const pregunta = text.replace(/^!preguntas:/i, "").trim();
    if (!pregunta) return send("❌ Uso: *!preguntas: tu pregunta*\nEjemplo: !preguntas: ¿Cómo funciona una API REST?");
    const prov = proveedorTextoActivo();
    if (!prov) return send("⚠️ Ningún proveedor de IA está configurado. Agrega al menos GROQ_KEY, GROK_KEY o GEMINI_KEY en tu .env");
    await send(`⏳ Consultando ${prov.nombre}...`);
    const resp = await ejecutarIA(
      from, sender, isOwner, pregunta, calcularTokens(pregunta), prov);
    await send(`🧠 *${prov.nombre}:*\n\n${resp}`);
    return;
  }

  // !resumir: [texto]
  if (t.startsWith("!resumir:")) {
    const contenido = text.replace(/^!resumir:/i, "").trim();
    if (!contenido) return send("❌ Uso: *!resumir: texto a resumir*");
    const prov = proveedorTextoActivo();
    if (!prov) return send("⚠️ Ningún proveedor de IA configurado.");
    await send("⏳ Resumiendo...");
    const resp = await ejecutarIA(
      from, sender, isOwner,
      `Resume el siguiente texto de forma clara y concisa en español, manteniendo los puntos clave:\n\n${contenido}`,
      cfg.TOKENS.normal, prov,
      "Eres un asistente que resume textos. Devuelve solo el resumen, claro y estructurado.",
      "resumir"
    );
    await send(`📋 *Resumen:*\n\n${resp}`);
    return;
  }

  // !traducir: [texto]
  if (t.startsWith("!traducir:")) {
    const contenido = text.replace(/^!traducir:/i, "").trim();
    if (!contenido) return send("❌ Uso: *!traducir: texto*\n(Detecta el idioma y traduce automáticamente)");
    const prov = proveedorTextoActivo();
    if (!prov) return send("⚠️ Ningún proveedor de IA configurado.");
    await send("⏳ Traduciendo...");
    const resp = await ejecutarIA(
      from, sender, isOwner,
      `Detecta el idioma del siguiente texto y tradúcelo: si está en español tradúcelo al inglés, si está en otro idioma tradúcelo al español. Devuelve SOLO la traducción:\n\n${contenido}`,
      cfg.TOKENS.normal, prov,
      "Eres un traductor preciso. Devuelve únicamente el texto traducido, sin comentarios.",
      "traducir"
    );
    await send(`🌐 *Traducción:*\n\n${resp}`);
    return;
  }

  // !codigo: [descripción o código]
  if (t.startsWith("!codigo:")) {
    const consulta = text.replace(/^!codigo:/i, "").trim();
    if (!consulta) return send("❌ Uso: *!codigo: descripción del código que necesitas*\nEjemplo: !codigo: función en Python que ordena una lista de diccionarios por fecha");
    const prov = proveedorTextoActivo();
    if (!prov) return send("⚠️ Ningún proveedor de IA configurado.");
    await send("⏳ Generando código...");
    const resp = await ejecutarIA(
      from, sender, isOwner, consulta, cfg.TOKENS.codigo, prov,
      `Eres un experto programador. Al responder:
1. Entrega el código completo y funcional.
2. Comenta las partes importantes.
3. Explica brevemente cómo funciona.
4. Menciona dependencias o instalaciones necesarias.
5. Señala posibles errores comunes y cómo evitarlos.
Responde siempre en español.`,
      "codigo"
    );
    await send(`💻 *Código:*\n\n${resp}`);
    return;
  }

  // !explicar: [concepto o código]
  if (t.startsWith("!explicar:")) {
    const consulta = text.replace(/^!explicar:/i, "").trim();
    if (!consulta) return send("❌ Uso: *!explicar: concepto o código*\nEjemplo: !explicar: ¿Qué es una promesa en JavaScript?");
    const prov = proveedorTextoActivo();
    if (!prov) return send("⚠️ Ningún proveedor de IA configurado.");
    await send("⏳ Explicando...");
    const resp = await ejecutarIA(
      from, sender, isOwner, consulta, cfg.TOKENS.tecnica, prov,
      "Eres un profesor experto. Explica el concepto de forma clara, con ejemplos prácticos y analogías cuando ayuden. Responde en español.",
      "explicar"
    );
    await send(`📖 *Explicación:*\n\n${resp}`);
    return;
  }

  // !analizar: [texto o situación]
  if (t.startsWith("!analizar:")) {
    const consulta = text.replace(/^!analizar:/i, "").trim();
    if (!consulta) return send("❌ Uso: *!analizar: texto, situación o problema*");
    const prov = proveedorTextoActivo();
    if (!prov) return send("⚠️ Ningún proveedor de IA configurado.");
    await send("⏳ Analizando...");
    const resp = await ejecutarIA(
      from, sender, isOwner, consulta, cfg.TOKENS.normal, prov,
      "Eres un analista experto. Analiza objetivamente lo que se te presenta, identifica puntos clave, pros/contras o factores relevantes. Responde en español.",
      "analizar"
    );
    await send(`🔍 *Análisis:*\n\n${resp}`);
    return;
  }

  // !contexto — ver historial de conversación
  if (t === "!contexto") {
    const historial = getContexto(from, sender);
    if (!historial.length) return send("📭 No tienes conversación guardada. Empieza con !preguntas:");
    let txt = `💬 *Tu contexto de conversación (${historial.length} mensajes):*\n\n`;
    historial.slice(-6).forEach((m, i) => {
      const rol = m.role === "user" ? "👤 Tú" : "🤖 IA";
      txt += `${rol}: ${m.content.slice(0, 100)}${m.content.length > 100 ? "..." : ""}\n\n`;
    });
    return send(txt);
  }

  if (t === "!limpiarcontexto antiguo") {
    if (!identidadChatPrivado(from, sender)) return send("Usa este comando en tu chat privado con Nexa.");
    return send(limpiarHistoricoExacto(sender)
      ? "✅ Eliminé únicamente tu entrada histórica exacta."
      : "No encontré una entrada histórica exacta para este remitente.");
  }

  // !limpiarcontexto — resetear historial
  if (t === "!limpiarcontexto") {
    if (!limpiarContexto(from, sender)) return send("❌ No pude verificar la conversación.");
    return send("🔄 Contexto de conversación limpiado. La IA empezará desde cero.");
  }

  // !proveedor — ver cuál IA está activa
  if (t === "!proveedor") {
    const prov = proveedorTextoActivo();
    const estado = (p, nombre) => p.habilitado ? `✅ ${nombre}` : `❌ ${nombre} (sin key)`;
    return send(
`🔌 *Estado de proveedores de IA:*

${estado(groq,   "Groq   (LLaMA 3.3)")}
${estado(grok,   "Grok   (xAI)")}
${estado(gemini, "Gemini (Google)")}
${estado(glm,    "GLM    (Zhipu AI)")}

🎯 *Proveedor activo:* ${prov ? prov.nombre : "⚠️ Ninguno configurado"}`
    );
  }

  return false; // no fue un comando de IA
}

module.exports = { manejar };
