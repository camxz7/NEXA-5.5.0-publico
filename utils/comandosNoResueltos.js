// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// ❓ Comandos que ningún módulo atendió: respuesta breve en vez de silencio
//
// Solo se evalúa DESPUÉS de que todos los módulos devolvieron `false`. Los mensajes normales
// (sin "!" inicial) nunca producen respuesta. No revela datos sensibles: solo repite el nombre
// del comando saneado (letras, números, "_" y "-", máx. 20).
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const ESPERA_POR_CHAT_MS = 5000;           // como máximo 1 respuesta de este tipo cada 5 s por chat
const ultimoAviso = new Map();

// Anunciados en !menu pero SIN implementación en esta versión (auditoría Fase 5).
const NO_DISPONIBLES = new Set([
  "sticker", "imagenes", "gemini-imagen", "letra", "hoy", "reiniciar",
  "buscararchivo", "buscartexto", "unirme",
]);

// Comandos reales que solo se atienden CON argumentos (p. ej. "!tarea materia descripción"). Sin ellos ningún módulo
// responde; decir "no reconozco" sería falso, así que se indica que faltan datos.
const REQUIEREN_ARGUMENTOS = new Set([
  "add", "advertir", "agregar", "anuncio", "cambiar", "cumple", "encuesta", "examen", "mejorar", "nota", "numero", "sugerencia", "tarea",
]);

// Comandos que solo atiende el Owner (commands/owner/index.js y index.js). Una prueba comprueba que sigan siendo reales.
const SOLO_OWNER = new Set([
  "panel", "apagar", "encender", "mantenimiento", "rendimiento", "diagnostico", "apis",
  "errores", "eventos", "infogrupo", "salirdelgrupo", "entrar", "anuncioall", "debug",
  "archivos", "tree", "verarchivo", "onbot", "offbot",
]);

function nombreComando(t) {
  const m = /^!([a-záéíóúñ][a-z0-9áéíóúñ_-]*)/i.exec(String(t ?? "").trim());
  return m ? m[1].toLowerCase().slice(0, 20) : null;
}

// Devuelve el texto a enviar o null (no responder).
function respuestaComandoNoResuelto(t, { chatId = "", esOwner = false, ahora = Date.now() } = {}) {
  const cmd = nombreComando(t);
  if (!cmd) return null;                                   // no es un comando: charla normal
  const previo = ultimoAviso.get(chatId);
  if (previo !== undefined && ahora - previo < ESPERA_POR_CHAT_MS) return null;
  ultimoAviso.set(chatId, ahora);
  if (ultimoAviso.size > 500) for (const [k, v] of ultimoAviso) if (ahora - v > 60000) ultimoAviso.delete(k);

  if (NO_DISPONIBLES.has(cmd)) {
    return `🚧 *!${cmd}* aparece en el menú, pero todavía no está implementado en esta versión de Nexa.`;
  }
  if (REQUIEREN_ARGUMENTOS.has(cmd)) {
    return `ℹ️ *!${cmd}* necesita más datos (o su formato no es el esperado). Mira cómo se usa en *!menu*.`;
  }
  if (SOLO_OWNER.has(cmd) && !esOwner) {
    return `🔒 *!${cmd}* es un comando exclusivo del creador (Owner).\nSi eres el creador y no te reconoce, escribe *!soyowner* para diagnosticarlo.`;
  }
  return `❓ No reconozco el comando *!${cmd}*. Escribe *!menu* para ver los comandos disponibles.`;
}

function reiniciarEstado() { ultimoAviso.clear(); }

module.exports = { respuestaComandoNoResuelto, nombreComando, NO_DISPONIBLES, SOLO_OWNER, REQUIEREN_ARGUMENTOS, reiniciarEstado, ESPERA_POR_CHAT_MS };
