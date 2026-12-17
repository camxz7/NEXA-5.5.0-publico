// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🔍 DIAGNÓSTICO SEGURO DE IDENTIDAD — Nexa v5
//
// Solo informa. NO concede permisos, NO modifica roles ni configuración y
// NO ejecuta operaciones administrativas. Responde únicamente sobre el propio
// remitente y con estados no sensibles (sí/no, tipo de identificador, causa
// genérica). Nunca devuelve JID, números, longitudes ni datos de otros usuarios.
//
// Este módulo no imprime ni registra identificadores completos en ningún canal
// (ni chat, ni logs, ni consola). No hay modo "detallado".
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const { esAdmin2Async, estadoConfig } = require("../middlewares/owner");
const { estadoResolucion } = require("./jid");

const INTERVALO_MS = 10000;   // máximo 1 diagnóstico cada 10 s por remitente
const MAX_REGISTROS = 500;
const ultimoUso = new Map();

const CAUSAS = {
  groupMetadata_error:                   "no se pudo leer el grupo",
  groupMetadata_sin_mapeo_del_remitente: "el grupo no expone el número de este remitente",
  lidMapping_no_disponible:              "el repositorio de mapeo LID no está disponible",
  lidMapping_error:                      "error al consultar el mapeo LID",
  lidMapping_sin_resultado:              "el mapeo LID no devolvió resultado",
};

function limitado(sender) {
  const clave = String(sender || "");
  const ahora = Date.now();
  if (ahora - (ultimoUso.get(clave) || 0) < INTERVALO_MS) return true;
  ultimoUso.delete(clave);
  ultimoUso.set(clave, ahora);
  if (ultimoUso.size > MAX_REGISTROS) ultimoUso.delete(ultimoUso.keys().next().value);
  return false;
}

const sn = (b) => (b ? "sí" : "no");

// Devuelve el texto a enviar, o null si el remitente está limitado por frecuencia.
async function diagnosticar(sock, sender, from, isOwner) {
  if (limitado(sender)) return null;

  let isAdmin2 = false;
  try { isAdmin2 = !isOwner && await esAdmin2Async(sock, sender, from); } catch { /* informativo */ }

  const cfg = estadoConfig();
  const est = estadoResolucion(sender);
  const reconocido = isOwner ? "sí (Owner)" : isAdmin2 ? "sí (Admin2)" : "no";

  const l = [
    "🔍 *Diagnóstico de identidad*",
    "",
    `• Remitente reconocido: ${reconocido}`,
    `• Tipo de identificador detectado: ${est.tipo}`,
    `• Mapeo PN/LID disponible: ${est.mapeo}`,
    `• OWNER configurado: ${sn(cfg.owner)}`,
    `• OWNER_LID configurado: ${sn(cfg.ownerLid)}`,
  ];
  // Datos de configuración de Admin2 solo para quien ya está reconocido (Owner/Admin2).
  if (isOwner || isAdmin2) l.push(`• ADMIN2 configurado: ${sn(cfg.admin2)}`);
  if (!isOwner && !isAdmin2 && est.tipo === "LID" && est.mapeo === "no" && est.causa) {
    l.push(`• Último fallo de resolución: ${CAUSAS[est.causa] || "desconocido"}`);
  }
  l.push("", "_Este comando solo informa; no concede ni cambia permisos._");

  if (!isOwner && !isAdmin2) {
    l.push("Si eres el creador, revisa la configuración en tu equipo: `node scripts/diagnostico_owner.js`");
  }
  return l.join("\n");
}

module.exports = { diagnosticar, CAUSAS };
