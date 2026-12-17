// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 📊 COMANDOS DE ESTADÍSTICAS — Nexa Simple v4
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const dbm = require("../../database/dbManager");
const { jidNumero, formatDuracion } = require("../../utils/helpers");

async function manejar(t, text, msg, from, sender, sock, db, tienePermiso, esGrupo, startTime) {
  const send = (txt) => sock.sendMessage(from, { text: txt });

  // ── !stats — estadísticas globales del bot ─────────────────────────────
  if (t === "!stats") {
    const global = dbm.getStats(null);
    const totalGrupos = Object.keys(dbm.todosLosGrupos()).length;
    return send(
`📊 *Estadísticas Nexa Plus v5*

🌐 Grupos registrados: *${totalGrupos}*
📨 Mensajes procesados: *${global.mensajes || 0}*
⚡ Comandos ejecutados: *${global.comandos || 0}*
📢 Anuncios enviados: *${global.anuncios || 0}*
⏱️ Uptime: *${formatDuracion(Date.now() - startTime)}*`
    );
  }

  // ── !actividad — actividad del grupo actual ────────────────────────────
  if (t === "!actividad") {
    if (!esGrupo) return send("❌ Solo disponible en grupos.");
    const stats = dbm.getStats(from);
    const usuarios = Object.keys(stats.usuarios || {}).length;
    return send(
`📊 *Actividad de este grupo:*

📨 Mensajes registrados: *${stats.mensajes || 0}*
⚡ Comandos usados: *${stats.comandos || 0}*
👥 Usuarios activos: *${usuarios}*`
    );
  }

  // ── !topmensajes — top 10 usuarios más activos del grupo ───────────────
  if (t === "!topmensajes") {
    if (!esGrupo) return send("❌ Solo disponible en grupos.");
    const stats = dbm.getStats(from);
    const usuarios = Object.entries(stats.usuarios || {})
      .sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (!usuarios.length) return send("📭 Sin actividad registrada aún.");
    const medallas = ["🥇","🥈","🥉","4️⃣","5️⃣","6️⃣","7️⃣","8️⃣","9️⃣","🔟"];
    let txt = "📊 *Top 10 más activos:*\n\n";
    usuarios.forEach(([id, msgs], i) => {
      txt += `${medallas[i]} *${jidNumero(id)}* — ${msgs} mensajes\n`;
    });
    return send(txt);
  }

  // ── !miinfo — información del usuario en el grupo ─────────────────────
  if (t === "!miinfo") {
    if (!esGrupo) return send("❌ Solo disponible en grupos.");
    const stats    = dbm.getStats(from);
    const propios  = stats.usuarios?.[sender] || 0;
    const ranking  = Object.entries(stats.usuarios || {})
      .sort((a, b) => b[1] - a[1])
      .findIndex(([id]) => id === sender) + 1;
    return send(
`👤 *Tu información en este grupo:*

📨 Mensajes: *${propios}*
🏆 Posición: *${ranking > 0 ? `#${ranking}` : "—"}*
🔢 Número: *${jidNumero(sender)}*`
    );
  }

  // ── !grupoinfo — información del grupo ────────────────────────────────
  if (t === "!grupoinfo") {
    if (!esGrupo) return send("❌ Solo disponible en grupos.");
    try {
      const meta   = await sock.groupMetadata(from);
      const admins = meta.participants.filter(p => p.admin).length;
      const cfg    = dbm.getGrupo(from);
      return send(
`ℹ️ *Información del grupo:*

📛 Nombre: *${meta.subject}*
👥 Miembros: *${meta.participants.length}*
👑 Admins: *${admins}*
🆔 ID: \`${from}\`

🛡️ *Configuración:*
Antilink: ${cfg.antilink ? "🟢" : "🔴"} | Antispam: ${cfg.antispam ? "🟢" : "🔴"}
Antiflood: ${cfg.antiflood ? "🟢" : "🔴"} | Antibot: ${cfg.antibot ? "🟢" : "🔴"}
Solo admins: ${cfg.adminsOnly ? "🟢" : "🔴"}
Bienvenida: ${cfg.welcome ? "🟢" : "🔴"} | Despedida: ${cfg.goodbye ? "🟢" : "🔴"}`
      );
    } catch { return send("❌ No pude obtener la información del grupo."); }
  }

  // ── Delegación a módulo anterior para comandos que ya existían ─────────
  if (t === "!actividad" || t === "!topactivos" || t === "!mensajes" || t === "!usuarios" || t === "!admins") {
    // Ya manejados arriba o en comandos anteriores
  }

  if (t === "!usuarios") {
    if (!esGrupo) return send("❌ Solo en grupos.");
    try {
      const meta   = await sock.groupMetadata(from);
      const admins = meta.participants.filter(p => p.admin).length;
      return send(`👥 Total: *${meta.participants.length}* | Admins: *${admins}* | Participantes: *${meta.participants.length - admins}*`);
    } catch { return send("❌ No pude obtener los datos del grupo."); }
  }

  if (t === "!admins") {
    if (!esGrupo) return send("❌ Solo en grupos.");
    try {
      const meta   = await sock.groupMetadata(from);
      const admins = meta.participants.filter(p => p.admin);
      let txt = `👑 *Administradores (${admins.length}):*\n\n`;
      admins.forEach((a, i) => { txt += `${i+1}. ${jidNumero(a.id)}\n`; });
      return send(txt);
    } catch { return send("❌ No pude obtener los datos del grupo."); }
  }

  return false;
}

module.exports = { manejar };
