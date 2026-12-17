const handlers = {}; const out = []; const removes = [];
const cfg = { botAdmin: {}, failRemove: {}, statusRemove: {} };   // por grupo
const sock = {
  ev: { on(n, f){ handlers[n] = f; } },
  user: { id: "888:1@s.whatsapp.net" },
  async sendMessage(jid, c){ out.push({jid, c}); return { key: { remoteJid: jid, id: "OUT" + out.length, fromMe: true } }; },
  async groupMetadata(jid){
    const botAdmin = cfg.botAdmin[jid] !== false;           // por defecto el bot es admin
    return { subject: "G", participants: [
      { id: "111@s.whatsapp.net", admin: "admin" }, { id: "222@s.whatsapp.net" },
      { id: "777@s.whatsapp.net" }, { id: "888@s.whatsapp.net", admin: botAdmin ? "admin" : null } ] };
  },
  async groupParticipantsUpdate(jid, ids, action){
    removes.push({ jid, ids, action });
    if (cfg.failRemove[jid]) throw new Error("not-authorized");
    if (cfg.statusRemove[jid]) return [{ status: cfg.statusRemove[jid], jid: ids[0] }];
    return [{ status: "200", jid: ids[0] }];
  },
};
module.exports = { default: () => sock, useMultiFileAuthState: async()=>({state:{},saveCreds(){}}),
  fetchLatestBaileysVersion: async()=>({version:[2,3000,1]}), DisconnectReason:{loggedOut:401},
  __h: handlers, __out: out, __removes: removes, __cfg: cfg };
