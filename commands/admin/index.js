// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// ⚙️ COMANDOS DE ADMINISTRACIÓN — Nexa Simple v4
// Incluye: backup, restaurar, config, resetstats, resetall, notas, exportar
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const { ownerEnPrivado, AVISO_PRIVADO } = require("../../utils/operacionPrivada");
const dbm = require("../../database/dbManager");
const { jidNumero, formatoFecha } = require("../../utils/helpers");
const { informarFalloComando } = require("../../utils/errores");

async function manejar(t, text, msg, from, sender, sock, db, tienePermiso, esGrupo, isOwner = false) {
  const send = (txt) => sock.sendMessage(from, { text: txt });

  if (!esGrupo && /^!(?:nota|notas|borrarnota|setbienvenida|setdespedida|reglas|setreglas)(?:\s|$)/.test(t)) {
    return send("❌ Solo en grupos.");
  }

  // ── !config — ver configuración del grupo ─────────────────────────────
  if (t === "!config") {
    if (!esGrupo) return send("❌ Solo en grupos.");
    const cfg = dbm.getGrupo(from);
    return send(
`⚙️ *Configuración de este grupo:*

🔗 Antilink:    ${cfg.antilink   ? "🟢" : "🔴"}
🚫 Antispam:    ${cfg.antispam   ? "🟢" : "🔴"}
🌊 Antiflood:   ${cfg.antiflood  ? "🟢" : "🔴"}
🤖 Antibot:     ${cfg.antibot    ? "🟢" : "🔴"}
🛡️ Antiraid:   ${cfg.antiraid   ? "🟢" : "🔴"}
👑 Solo admins: ${cfg.adminsOnly ? "🟢" : "🔴"}
👋 Bienvenida:  ${cfg.welcome    ? "🟢" : "🔴"}
🚪 Despedida:   ${cfg.goodbye    ? "🟢" : "🔴"}
🚫 Palabras:    ${(cfg.palabrasProhibidas||[]).length}`
    );
  }

  // ── !cerrargrupo / !abrirgrupo ────────────────────────────────────────
  if (t === "!cerrargrupo") {
    if (!esGrupo)      return send("❌ Solo en grupos.");
    if (!tienePermiso) return send("❌ No tienes permisos.");
    try {
      await sock.groupSettingUpdate(from, "announcement");
      const cfg = dbm.getGrupo(from); cfg.cerrado = true; dbm.saveGrupo(from, cfg);
      return send("🔒 Grupo cerrado. Solo admins pueden escribir.");
    } catch (error) {
      const ref = informarFalloComando(t, "grupo", error);
      return send(`❌ No pude cerrar el grupo. Verifica los permisos del bot. (ref ${ref})`);
    }
  }

  if (t === "!abrirgrupo") {
    if (!esGrupo)      return send("❌ Solo en grupos.");
    if (!tienePermiso) return send("❌ No tienes permisos.");
    try {
      await sock.groupSettingUpdate(from, "not_announcement");
      const cfg = dbm.getGrupo(from); cfg.cerrado = false; dbm.saveGrupo(from, cfg);
      return send("🔓 Grupo abierto. Todos pueden escribir.");
    } catch (error) {
      const ref = informarFalloComando(t, "grupo", error);
      return send(`❌ No pude abrir el grupo. Verifica los permisos del bot. (ref ${ref})`);
    }
  }

  // ── !resetstats — resetear estadísticas ──────────────────────────────
  if (t === "!resetstats") {
    if (!tienePermiso) return send("❌ No tienes permisos.");
    if (!esGrupo && !await ownerEnPrivado(sock, from, sender, isOwner)) return send("❌ Solo el Owner puede resetear estadísticas globales en privado.");
    dbm.resetStats(esGrupo ? from : null);
    return send(`🔄 Estadísticas reseteadas ${esGrupo ? "de este grupo" : "globalmente"}.`);
  }

  // ── !resetall — resetear todo en el grupo ─────────────────────────────
  if (t === "!resetall") {
    if (!tienePermiso) return send("❌ No tienes permisos.");
    if (!esGrupo) return send("❌ Solo en grupos.");
    const { validarSilencios } = require("../moderacion");
    const { error, vigente } = await validarSilencios(sock, from, sender, [], db, { quitar: true, todos: true });
    if (error) return send(error);
    if (!vigente()) return send("⚠️ Los silencios cambiaron durante la consulta. Repite el comando.");
    if (esGrupo) {
      const cfg = dbm.getGrupo(from);
      cfg.silencedUsers = [];
      dbm.saveGrupo(from, cfg);
      dbm.resetStats(from);
    }
    // También resetear db.js (advertencias/actividad del grupo anterior)
    if (db && from) {
      const { getGrupo, saveDB } = require("../../database/db");
      const grupo = getGrupo(db, from);
      grupo.advertencias = {}; grupo.actividad = {}; grupo.silenciados = {}; grupo.historial = [];
      saveDB(db, true);
    }
    return send("🔄 Todo reseteado en este grupo.");
  }

  // ── !backup — exportar configuración completa ─────────────────────────
  if (t === "!backup") {
    if (!isOwner) return send("❌ Solo el creador puede exportar el backup.");
    if (!await ownerEnPrivado(sock, from, sender, isOwner)) return send(AVISO_PRIVADO);
    try {
      require("../../database/db").saveDB(db, true);
      dbm.flushStats();
      const snap = require("../../database/respaldo").crearRespaldo();
      await sock.sendMessage(from, {
        document: Buffer.from(snap),
        mimetype: "application/json",
        fileName: `nexa-backup-${new Date().toISOString().slice(0,10)}.json`,
        caption:  "💾 *Backup de Nexa*\nCopia operativa confidencial. La restauración se valida y aplica fuera de línea con el script de Nexa.",
      });
      return;
    } catch (error) {
      const ref = informarFalloComando(t, "respaldo", error);
      return send(`❌ No pude generar o enviar el respaldo. (ref ${ref})`);
    }
  }

  // ── !restaurar — solo informa; no acepta ni aplica datos por chat
  if (t === "!restaurar") {
    return send(
`📥 *Restaurar configuración*

La restauración por WhatsApp todavía no está implementada. Valida la copia con node scripts/restaurar_nexa.js archivo.json. El script permite aplicar fuera de línea con Nexa detenida y crea un resguardo previo.`
    );
  }

  // ── !nota [texto] ──────────────────────────────────────────────────────
  if (t.startsWith("!nota ")) {
    if (!tienePermiso) return send("❌ No tienes permisos.");
    const texto = text.replace(/^!nota\s+/i, "").trim();
    if (!texto) return send("❌ Uso: !nota [texto]");
    const cfg = dbm.getGrupo(from);
    if (!cfg.notes) cfg.notes = [];
    cfg.notes.push({ texto, autor: jidNumero(sender), fecha: formatoFecha() });
    if (cfg.notes.length > 20) cfg.notes = cfg.notes.slice(-20);
    dbm.saveGrupo(from, cfg);
    return send(`📝 Nota #${cfg.notes.length} agregada.`);
  }

  if (t === "!notas") {
    const cfg = dbm.getGrupo(from);
    const notas = cfg.notes || [];
    if (!notas.length) return send("📭 No hay notas. Usa !nota [texto]");
    let txt = `📝 *Notas (${notas.length}):*\n\n`;
    notas.forEach((n, i) => { txt += `${i+1}. ${n.texto}\n   _${n.autor} — ${n.fecha}_\n\n`; });
    return send(txt);
  }

  if (t.startsWith("!borrarnota ")) {
    if (!tienePermiso) return send("❌ No tienes permisos.");
    const num  = parseInt(t.replace("!borrarnota ", ""));
    const cfg  = dbm.getGrupo(from);
    const notas= cfg.notes || [];
    if (isNaN(num) || num < 1 || num > notas.length) return send(`❌ Número inválido. Tienes ${notas.length} nota(s).`);
    const borrada = notas.splice(num - 1, 1)[0];
    dbm.saveGrupo(from, cfg);
    return send(`🗑️ Nota eliminada: _${borrada.texto}_`);
  }

  // ── !setbienvenida / !setdespedida / !setreglas ────────────────────────
  if (t.startsWith("!setbienvenida ")) {
    if (!tienePermiso) return send("❌ No tienes permisos.");
    const texto = text.replace(/^!setbienvenida\s+/i, "").trim();
    if (!texto) return send("❌ Uso: !setbienvenida [texto] (usa @usuario)");
    const cfg = dbm.getGrupo(from); cfg.welcomeText = texto; dbm.saveGrupo(from, cfg);
    return send(`✅ Bienvenida actualizada.\n_Vista previa: ${texto.replace(/@usuario/g,"@ti")}_`);
  }

  if (t.startsWith("!setdespedida ")) {
    if (!tienePermiso) return send("❌ No tienes permisos.");
    const texto = text.replace(/^!setdespedida\s+/i, "").trim();
    if (!texto) return send("❌ Uso: !setdespedida [texto] (usa @usuario)");
    const cfg = dbm.getGrupo(from); cfg.goodbyeText = texto; dbm.saveGrupo(from, cfg);
    return send(`✅ Despedida actualizada.\n_Vista previa: ${texto.replace(/@usuario/g,"@alguien")}_`);
  }

  if (t === "!reglas") {
    const cfg = dbm.getGrupo(from);
    return send(cfg.rules || "📜 Sin reglas configuradas. Usa !setreglas [texto]");
  }

  if (t.startsWith("!setreglas ")) {
    if (!tienePermiso) return send("❌ No tienes permisos.");
    const texto = text.replace(/^!setreglas\s+/i, "").trim();
    if (!texto) return send("❌ Uso: !setreglas [texto]");
    const cfg = dbm.getGrupo(from);
    cfg.rules = `📜 *Reglas del grupo:*\n\n${texto}`;
    dbm.saveGrupo(from, cfg);
    return send("✅ Reglas actualizadas.");
  }

  return false;
}

module.exports = { manejar };
