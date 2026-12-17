// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🎮 SESIONES DE JUEGO (en memoria) — Nexa Juegos V5
// Estructura por chat:
//   { tipo, respuesta, pista, apuesta, apostador, intentos, maxIntentos,
//     liquidada, resultado, alExpirar, expira, timer }
// Apuestas: la cantidad se descuenta al aceptarla (en juegos/index.js).
// Si la sesión termina sin resolverse (vence, la reemplaza otro juego o se
// cierra sin liquidar) la apuesta se PIERDE: no hay reembolso. Como el
// importe ya se descontó, perderla solo consiste en marcarla como liquidada.
// `liquidada` garantiza que cualquier ruta (temporizador, mensaje, reemplazo,
// cierre, !rendirse, !responder) liquide la apuesta UNA sola vez; la primera
// ruta que llega fija `resultado` y las demás no hacen nada.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const SESION_TTL = 90000; // 90s antes de que expire una sesión

const sesiones = {};

// Liquida como pérdida una apuesta pendiente (idempotente). true si la liquidó ahora.
function _perderApuesta(s, motivo) {
  if (!s || !s.apuesta || s.liquidada) return false;
  s.liquidada = true;
  s.resultado = { tipo: "perdida", motivo };
  return true;
}

function crear(chatId, datos) {
  const previa = sesiones[chatId];
  if (previa?.timer) clearTimeout(previa.timer);
  _perderApuesta(previa, "reemplazada");
  const nueva = { ...datos, expira: Date.now() + SESION_TTL };
  nueva.timer = setTimeout(() => {
    if (sesiones[chatId] === nueva) {
      const liquidadaAhora = _perderApuesta(nueva, "expirada");
      delete sesiones[chatId];
      // Aviso opcional: esta capa no conoce Baileys. Quien crea la apuesta deja en la
      // sesión un callback `alExpirar` (usa su propia función de envío). Solo se invoca
      // si ESTA ruta fue la que liquidó la apuesta, así no puede duplicarse con otra.
      if (liquidadaAhora && typeof nueva.alExpirar === "function") {
        try {
          Promise.resolve(nueva.alExpirar())
            .catch((e) => console.error("[sesiones] no se pudo avisar la expiración:", e.message));
        } catch (e) {
          console.error("[sesiones] no se pudo avisar la expiración:", e.message);
        }
      }
    }
  }, SESION_TTL);
  sesiones[chatId] = nueva;
  return nueva;
}

function obtener(chatId) {
  return sesiones[chatId] || null;
}

function cerrar(chatId) {
  const s = sesiones[chatId];
  if (s?.timer) clearTimeout(s.timer);
  _perderApuesta(s, "cerrada"); // no-op si ya fue liquidada por quien la resolvió
  delete sesiones[chatId];
}

function haExpirado(chatId) {
  const s = sesiones[chatId];
  return s ? Date.now() > s.expira : false;
}

module.exports = { crear, obtener, cerrar, haExpirado };
