// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🧑‍💼 ALIAS DE ADMIN DE GRUPO — Nexa V5
//
// El documento maestro nombra estos comandos en inglés/jerga
// (!kick, !tagall, !warn, !mute...). En vez de duplicar la lógica que
// ya existe en español (commands/moderacion, commands/proteccion),
// este módulo solo TRADUCE el comando recibido al equivalente en
// español y reenvía el control a esos módulos. Así nunca hay dos
// implementaciones del mismo comportamiento que puedan desincronizarse.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const { mencionados, jidNumero } = require("../../utils/helpers");
const { invalidar } = require("../../utils/adminCache");
const dbm  = require("../../database/dbManager");
const cmdMod  = require("../moderacion");
const cmdProt = require("../proteccion");

// Mapa comando_nuevo -> comando_existente equivalente (mismo texto base,
// solo cambia la palabra clave; los argumentos después se preservan).
const ALIAS = {
  "!kick":    "!expulsar",
  "!warn":    "!advertir",
  "!unwarn":  "!resetpuntos",
  "!mute":    "!silenciar",
  "!unmute":  "!quitarsilencio",
  "!abrir":   "!abrirgrupo",
  "!cerrar":  "!cerrargrupo",
};

async function manejar(t, text, msg, from, sender, sock, db, tienePermiso, esGrupo) {
  const send = (txt, opts = {}) => sock.sendMessage(from, { text: txt, ...opts });
  const ms   = mencionados(msg);

  // ── Alias directos: reescribir el comando y reenviar ──────────────────
  for (const [nuevo, viejo] of Object.entries(ALIAS)) {
    if (t === nuevo || t.startsWith(nuevo + " ")) {
      const restoTexto = text.slice(nuevo.length); // preserva mayúsculas/espacios originales
      const tNuevo = viejo + restoTexto;
      const textoNuevo = viejo + restoTexto;

      // !abrir / !cerrar viven en commands/admin, los demás en moderacion
      if (viejo === "!abrirgrupo" || viejo === "!cerrargrupo") {
        const cmdAdmin = require("../admin");
        const r = await cmdAdmin.manejar(tNuevo, textoNuevo, msg, from, sender, sock, db, tienePermiso, esGrupo);
        return r !== false ? r : false;
      }
      const r = await cmdMod.manejar(tNuevo, textoNuevo, msg, from, sender, sock, db, tienePermiso, esGrupo);
      return r !== false ? r : false;
    }
  }

  // ── !add número — agregar participante al grupo ───────────────────────
  if (t.startsWith("!add ")) {
    if (!tienePermiso) return send("❌ No tienes permisos.");
    if (!esGrupo)      return send("❌ Solo en grupos.");
    const numero = text.replace(/^!add\s+/i, "").trim().replace(/\D/g, "");
    if (!numero) return send("❌ Uso: !add número (con código de país, sin +)");
    try {
      await sock.groupParticipantsUpdate(from, [`${numero}@s.whatsapp.net`], "add");
      invalidar(from);
      return send(`✅ Invitación enviada a +${numero}.`);
    } catch {
      return send("❌ No pude agregarlo. Puede tener la privacidad activada o el bot no es admin.");
    }
  }

  // ── !tagall — menciona a todos los miembros del grupo ──────────────────
  if (t === "!tagall" || t.startsWith("!tagall ")) {
    if (!tienePermiso) return send("❌ No tienes permisos.");
    if (!esGrupo)      return send("❌ Solo en grupos.");
    try {
      const meta = await sock.groupMetadata(from);
      const participantes = meta.participants.map(p => p.id);
      const mensaje = text.replace(/^!tagall\s*/i, "").trim() || "📢 Atención a todos";
      const texto = `${mensaje}\n\n${participantes.map(p => `@${jidNumero(p)}`).join(" ")}`;
      return send(texto, { mentions: participantes });
    } catch {
      return send("❌ No pude obtener la lista de participantes.");
    }
  }

  // ── !hidetag — igual que tagall pero sin mostrar la lista de @menciones ─
  if (t === "!hidetag" || t.startsWith("!hidetag ")) {
    if (!tienePermiso) return send("❌ No tienes permisos.");
    if (!esGrupo)      return send("❌ Solo en grupos.");
    try {
      const meta = await sock.groupMetadata(from);
      const participantes = meta.participants.map(p => p.id);
      const mensaje = text.replace(/^!hidetag\s*/i, "").trim() || "📢 Atención a todos";
      return send(mensaje, { mentions: participantes });
    } catch {
      return send("❌ No pude obtener la lista de participantes.");
    }
  }

  // ── !antiaudio on/off — bloquea notas de voz en el grupo ────────────────
  if (t.startsWith("!antiaudio")) {
    if (!tienePermiso) return send("❌ No tienes permisos.");
    if (!esGrupo)      return send("❌ Solo en grupos.");
    const cfg2  = dbm.getGrupo(from);
    const resto = t.replace("!antiaudio", "").trim();
    if      (resto === "on")  cfg2.antiaudio = true;
    else if (resto === "off") cfg2.antiaudio = false;
    else return send("❌ Uso: !antiaudio on/off");
    dbm.saveGrupo(from, cfg2);
    return send(`🎙️ *Antiaudio:* ${cfg2.antiaudio ? "🟢 Activado" : "🔴 Desactivado"}`);
  }

  return false;
}

module.exports = { manejar };
