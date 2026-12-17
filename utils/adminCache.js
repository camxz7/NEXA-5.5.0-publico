const cfg = require("../config/config");
const { limpiar, indexarParticipantes, coincideEnLista } = require("./jid");

const cache = new Map();
const MAX_GRUPOS = 2048;

async function consultar(sock, groupId) {
  const previo = cache.get(groupId);
  if (previo && previo.sock === sock) {
    if (previo.pendiente) return previo.pendiente;
    if (Date.now() - previo.ts < cfg.ADMIN_CACHE_TTL) return previo;
  }

  const entrada = { sock };
  cache.delete(groupId);
  cache.set(groupId, entrada);
  if (cache.size > MAX_GRUPOS) cache.delete(cache.keys().next().value);
  entrada.pendiente = Promise.resolve().then(async () => {
    try {
      const { participants } = await sock.groupMetadata(groupId);
      if (cache.get(groupId) !== entrada) return null;
      indexarParticipantes(participants);
      const admins = participants.filter((p) => ["admin", "superadmin"].includes(p?.admin));
      entrada.adminsRaw = admins.flatMap((p) => [p.id, p.phoneNumber, p.lid, p.jid]).filter(Boolean);
      entrada.ts = Date.now();
      return entrada;
    } catch {
      if (cache.get(groupId) === entrada) cache.delete(groupId);
      return null;
    } finally {
      entrada.pendiente = null;
    }
  });
  return entrada.pendiente;
}

async function esAdmin(sock, groupId, userId) {
  const entrada = await consultar(sock, groupId);
  return Boolean(entrada && cache.get(groupId) === entrada && coincideEnLista(userId, entrada.adminsRaw));
}

async function getAdmins(sock, groupId) {
  const entrada = await consultar(sock, groupId);
  return cache.get(groupId) === entrada ? new Set(entrada.adminsRaw.map(limpiar)) : new Set();
}

function invalidar(groupId) {
  cache.delete(groupId);
}

module.exports = { esAdmin, getAdmins, invalidar };
