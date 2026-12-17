const dbm = require("../database/dbManager");
const { coincide, indexarParticipantes } = require("./jid");

async function grupoDisponible(sock, id, sender, esOwner, { exigeRegistro = true } = {}) {
  if (typeof id !== "string" || !id.endsWith("@g.us") || (exigeRegistro && !Object.hasOwn(dbm.todosLosGrupos(), id))) return null;
  try {
    const meta = await sock.groupMetadata(id);
    if (!Array.isArray(meta.participants)) return null;
    indexarParticipantes(meta.participants);
    const tieneId = (p, user) => [p.id, p.jid, p.phoneNumber, p.lid].some((id) => coincide(id, user));
    const bot = [sock.user?.id, sock.user?.lid].filter(Boolean);
    if (!meta.participants.some((p) => bot.some((id) => tieneId(p, id)))) return null;
    if (!esOwner && !meta.participants.some((p) => ["admin", "superadmin"].includes(p.admin) && tieneId(p, sender))) return null;
    return { id, nombre: meta.subject || id };
  } catch { return null; }
}

function idsRegistrados() {
  return Object.keys(dbm.todosLosGrupos()).filter((id) => id.endsWith("@g.us"));
}

module.exports = { grupoDisponible, idsRegistrados };
