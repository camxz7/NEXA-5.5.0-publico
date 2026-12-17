// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// ⏱️ SISTEMA DE COOLDOWN Y ANTISPAM
// Evita spam de comandos y saturación de APIs.
// Todo en memoria — se reinicia con el bot (intencional).
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const { claveCuota, aliasCuota } = require("./jid");
const cfg = require("../config/config");
const COOLDOWN_DEFAULT_MS = cfg.COOLDOWN_MS;
const LIMITE_POR_MINUTO   = cfg.LIMITE_MIN;
const LIMITE_IA_POR_HORA  = cfg.LIMITE_IA_H;
const LIMITE_IMG_POR_HORA = cfg.LIMITE_IMG_H;

// Mapas en memoria
const ultimoUso   = new Map(); // userId → timestamp último comando
const contMinuto  = new Map(); // userId → { ts, count }
const contIAHora  = new Map(); // userId → { ts, count }
const contImgHora = new Map(); // userId → { ts, count }

// Limpia mapas cada 10 minutos para evitar fuga de memoria
setInterval(() => {
  const ahora = Date.now();
  for (const [k, v] of ultimoUso)   if (ahora - v > 60000)         ultimoUso.delete(k);
  for (const [k, v] of contMinuto)  if (ahora - v.ts > 60000)      contMinuto.delete(k);
  for (const [k, v] of contIAHora)  if (ahora - v.ts > 3600000)    contIAHora.delete(k);
  for (const [k, v] of contImgHora) if (ahora - v.ts > 3600000)    contImgHora.delete(k);
}, 600000).unref();

function claveConCuotas(userId) {
  const clave = claveCuota(userId);
  const lid = aliasCuota(clave);
  if (!lid) return clave;
  const ultimo = ultimoUso.get(lid);
  if (ultimo !== undefined) {
    ultimoUso.set(clave, Math.max(ultimo, ultimoUso.get(clave) || 0));
    ultimoUso.delete(lid);
  }
  const ahora = Date.now();
  for (const [contadores, ventana] of [[contMinuto, 60000], [contIAHora, 3600000], [contImgHora, 3600000]]) {
    const alterno = contadores.get(lid);
    if (!alterno) continue;
    const actual = contadores.get(clave);
    if (ahora - alterno.ts < ventana) {
      contadores.set(clave, actual && ahora - actual.ts < ventana
        ? { ts: Math.max(actual.ts, alterno.ts), count: actual.count + alterno.count }
        : alterno);
    }
    contadores.delete(lid);
  }
  return clave;
}

/**
 * Verifica si el usuario puede ejecutar un comando.
 * @returns {{ ok: boolean, mensaje?: string }}
 */
function verificarCooldown(userId, cooldownMs = COOLDOWN_DEFAULT_MS) {
  userId = claveConCuotas(userId);
  const ahora = Date.now();

  // Cooldown por usuario
  const ultimo = ultimoUso.get(userId);
  if (ultimo && ahora - ultimo < cooldownMs) {
    const restante = Math.ceil((cooldownMs - (ahora - ultimo)) / 1000);
    return { ok: false, mensaje: `⏱️ Espera *${restante}s* antes de usar otro comando.` };
  }

  // Límite de comandos por minuto
  const min = contMinuto.get(userId);
  if (min && ahora - min.ts < 60000) {
    if (min.count >= LIMITE_POR_MINUTO) {
      return { ok: false, mensaje: `🚫 Demasiados comandos seguidos. Espera un minuto.` };
    }
    min.count++;
  } else {
    contMinuto.set(userId, { ts: ahora, count: 1 });
  }

  ultimoUso.set(userId, ahora);
  return { ok: true };
}

/**
 * Verifica límite de uso de IA por hora.
 */
function verificarLimiteIA(userId) {
  userId = claveConCuotas(userId);
  const ahora = Date.now();
  const h = contIAHora.get(userId);
  if (h && ahora - h.ts < 3600000) {
    if (h.count >= LIMITE_IA_POR_HORA) {
      return { ok: false, mensaje: `🧠 Alcanzaste el límite de consultas IA (${LIMITE_IA_POR_HORA}/hora). Intenta en un rato.` };
    }
    h.count++;
  } else {
    contIAHora.set(userId, { ts: ahora, count: 1 });
  }
  return { ok: true };
}

/**
 * Verifica límite de generación de imágenes por hora.
 */
function verificarLimiteImagen(userId) {
  userId = claveConCuotas(userId);
  const ahora = Date.now();
  const h = contImgHora.get(userId);
  if (h && ahora - h.ts < 3600000) {
    if (h.count >= LIMITE_IMG_POR_HORA) {
      return { ok: false, mensaje: `🎨 Alcanzaste el límite de imágenes (${LIMITE_IMG_POR_HORA}/hora). Intenta más tarde.` };
    }
    h.count++;
  } else {
    contImgHora.set(userId, { ts: ahora, count: 1 });
  }
  return { ok: true };
}

module.exports = { verificarCooldown, verificarLimiteIA, verificarLimiteImagen };
