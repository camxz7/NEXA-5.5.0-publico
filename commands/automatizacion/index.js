const { getGrupo, saveDB } = require("../../database/db");

async function manejar(t, text, msg, from, sender, sock, db, tienePermiso) {
  const send = (txt) => sock.sendMessage(from, { text: txt });

  // NOTA: !setbienvenida y !setdespedida viven en commands/admin y escriben
  // en database/dbManager.js (welcomeText/goodbyeText), que es la fuente que
  // lee commands/eventos::manejarParticipantes. No duplicarlos aquí.

  // ── !reglas ───────────────────────────────────────────────────────────
  if (t === "!reglas") {
    return send(getGrupo(db, from).config.reglas);
  }

  // ── !setreglas [texto] ────────────────────────────────────────────────
  if (t.startsWith("!setreglas ")) {
    if (!tienePermiso) return send("❌ No tienes permisos.");
    const texto = text.replace(/^!setreglas\s+/i, "").trim();
    if (!texto) return send("❌ Uso: !setreglas [texto]");
    getGrupo(db, from).config.reglas = `📜 *Reglas del grupo:*\n\n${texto}`;
    saveDB(db, true);
    return send("✅ Reglas actualizadas.");
  }

  return false;
}

// Nota: el manejador de participantes (bienvenida/despedida/antiraid) real es
// commands/eventos::manejarParticipantes, invocado desde el evento
// "group-participants.update" en index.js. La versión anterior de este archivo
// quedó sin usar y se eliminó.

module.exports = { manejar };
