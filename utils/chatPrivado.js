// Baileys normaliza c.us y las variantes hosted al dominio PN o LID
// correspondiente. Un PN nunca se compara con un LID.
function normalizarJidPrivado(jid) {
  if (typeof jid !== "string") return null;
  const partes = /^(\d+)(?::\d+)?@(s\.whatsapp\.net|c\.us|lid|hosted|hosted\.lid)$/.exec(jid);
  if (!partes) return null;
  const [, usuario, dominio] = partes;
  const servidor = dominio === "lid" || dominio === "hosted.lid" ? "lid" : "s.whatsapp.net";
  return `${usuario}@${servidor}`;
}

function identidadChatPrivado(chatId, remitente) {
  const origen = normalizarJidPrivado(chatId);
  const identidad = normalizarJidPrivado(remitente);
  return origen === identidad ? identidad : null;
}

module.exports = { identidadChatPrivado };
