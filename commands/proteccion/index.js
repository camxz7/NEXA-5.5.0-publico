// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🛡️ COMANDOS DE PROTECCIÓN — Nexa Simple v4
// Incluye: antilink, antispam, antiflood, antibot, silenciar
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const dbm = require("../../database/dbManager");
const { normalizar } = require("../../utils/helpers");

const TOGGLES = [
  ["!antilink",     "antilink",   "🔗", "Antilink"],
  ["!antispam",     "antispam",   "🚫", "Antispam"],
  ["!antiflood",    "antiflood",  "🌊", "Antiflood"],
  ["!antibot",      "antibot",    "🤖", "Antibot"],
  ["!bienvenida",   "welcome",    "👋", "Bienvenida auto"],
  ["!despedida",    "goodbye",    "🚪", "Despedida auto"],
  ["!soloadmins",   "adminsOnly", "👑", "Solo admins"],
  ["!antiraid",     "antiraid",   "🛡️","Antiraid"],
  ["!antipalabras", "antipalabras", "🚫", "Antipalabras"],
];

async function manejar(t, text, msg, from, sender, sock, db, tienePermiso, esGrupo) {
  const send = (txt) => sock.sendMessage(from, { text: txt });

  // ── Toggles on/off ────────────────────────────────────────────────────
  for (const [cmd, campo, emoji, nombre] of TOGGLES) {
    if (t !== cmd && !t.startsWith(cmd + " ")) continue;
    if (!esGrupo)        return send("❌ Solo disponible en grupos.");
    if (!tienePermiso)   return send("❌ No tienes permisos.");
    const cfg  = dbm.getGrupo(from);
    const resto = t.slice(cmd.length).trim();
    if      (resto === "on")  cfg[campo] = true;
    else if (resto === "off") cfg[campo] = false;
    else return send(`❌ Uso: ${cmd} on/off`);
    dbm.saveGrupo(from, cfg);
    return send(`${emoji} *${nombre}:* ${cfg[campo] ? "🟢 Activado" : "🔴 Desactivado"}`);
  }

  // Ruta de compatibilidad para consumidores directos del módulo.
  if (/^!(?:silenciar|quitarsilencio)(?:\s|$)/u.test(t)) {
    return require("../moderacion").manejar(t, text, msg, from, sender, sock, db, tienePermiso, esGrupo);
  }

  // ── !palabra agregar/quitar ────────────────────────────────────────────
  if (t.startsWith("!palabra agregar ")) {
    if (!esGrupo) return send("❌ Solo disponible en grupos.");
    if (!tienePermiso) return send("❌ No tienes permisos.");
    const palabra = normalizar(text.replace(/^!palabra agregar\s+/i, "").trim());
    if (!palabra)  return send("❌ Uso: !palabra agregar [texto]");
    const cfg = dbm.getGrupo(from);
    if (!cfg.palabrasProhibidas) cfg.palabrasProhibidas = [];
    if (!cfg.palabrasProhibidas.includes(palabra)) {
      cfg.palabrasProhibidas.push(palabra);
      dbm.saveGrupo(from, cfg);
      return send(`✅ Palabra *"${palabra}"* agregada.`);
    }
    return send(`⚠️ *"${palabra}"* ya estaba en la lista.`);
  }

  if (t.startsWith("!palabra quitar ")) {
    if (!esGrupo) return send("❌ Solo disponible en grupos.");
    if (!tienePermiso) return send("❌ No tienes permisos.");
    const palabra = normalizar(text.replace(/^!palabra quitar\s+/i, "").trim());
    const cfg     = dbm.getGrupo(from);
    const antes   = (cfg.palabrasProhibidas || []).length;
    cfg.palabrasProhibidas = (cfg.palabrasProhibidas || []).filter(p => p !== palabra);
    dbm.saveGrupo(from, cfg);
    return send(cfg.palabrasProhibidas.length < antes
      ? `✅ Palabra *"${palabra}"* eliminada.`
      : `⚠️ *"${palabra}"* no estaba en la lista.`
    );
  }

  if (t === "!palabras") {
    if (!esGrupo) return send("❌ Solo disponible en grupos.");
    const cfg  = dbm.getGrupo(from);
    const lista = cfg.palabrasProhibidas || [];
    if (!lista.length) return send("📭 No hay palabras prohibidas configuradas.");
    return send(`🚫 *Palabras prohibidas (${lista.length}):*\n\n${lista.map((p,i)=>`${i+1}. ${p}`).join("\n")}`);
  }

  return false;
}

module.exports = { manejar };
