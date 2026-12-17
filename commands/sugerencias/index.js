// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 💡 SUGERENCIAS — Nexa Completo V5
// Portado del prototipo Nexa V4: cualquier usuario puede sugerir
// comandos/cambios/mejoras; el owner las revisa con !sugerencias.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const { ownerEnPrivado, AVISO_PRIVADO } = require("../../utils/operacionPrivada");
const almacen = require("./almacen");
const cfg = require("../../config/config");

async function manejar(t, text, from, sender, sock, isOwner) {
  const send = txt => sock.sendMessage(from, { text: txt });
  const notifyOwner = (txt) => /^\d{8,15}$/.test(cfg.OWNER)
    ? sock.sendMessage(`${cfg.OWNER}@s.whatsapp.net`, { text: txt }).catch(() => {})
    : Promise.resolve();
  const usuario = (sender || "").split("@")[0];

  if (t === "!recomendaciones") {
    await send(
`🛠️ *Recomendaciones y Administración*

💡 *Sugerir mejoras al bot:*
• !agregar comando: descripción
• !cambiar comando: descripción
• !mejorar comando: descripción

📞 *Soporte:*
• !numero admin — Contacto público, si fue configurado
• !sugerencias — Ver todas las sugerencias (solo owner)

_Las sugerencias quedan guardadas para revisión del Owner_ 📬`
    );
    return true;
  }

  if (t.startsWith("!agregar comando:")) {
    const sugerencia = text.replace(/^!agregar comando:\s*/i, "").trim();
    if (!sugerencia) { await send("❌ Uso: *!agregar comando: descripción*\nEjemplo: !agregar comando: un comando para ver el clima"); return true; }
    almacen.agregar("comandos", usuario, sugerencia);
    await send(`✅ *Sugerencia registrada:*\n"${sugerencia}"\n\n📬 Gracias por tu aporte, ${usuario} 😊\nEl creador la revisará pronto.`);
    await notifyOwner(`💡 *Nueva sugerencia de comando*\n\n👤 De: ${usuario}\n📝 Sugerencia: "${sugerencia}"\n\n_Usa !sugerencias para ver todas_`);
    return true;
  }

  if (t.startsWith("!cambiar comando:")) {
    const solicitud = text.replace(/^!cambiar comando:\s*/i, "").trim();
    if (!solicitud) { await send("❌ Uso: *!cambiar comando: descripción*\nEjemplo: !cambiar comando: el !trivia debería dar más puntos"); return true; }
    almacen.agregar("cambios", usuario, solicitud);
    await send(`✅ *Solicitud de cambio registrada:*\n"${solicitud}"\n\n📬 Será revisada pronto, ${usuario} 🔧`);
    await notifyOwner(`🔧 *Solicitud de cambio*\n\n👤 De: ${usuario}\n📝 Solicitud: "${solicitud}"\n\n_Usa !sugerencias para ver todas_`);
    return true;
  }

  if (t.startsWith("!mejorar comando:")) {
    const mejora = text.replace(/^!mejorar comando:\s*/i, "").trim();
    if (!mejora) { await send("❌ Uso: *!mejorar comando: descripción*\nEjemplo: !mejorar comando: el !ship debería mostrar más detalles"); return true; }
    almacen.agregar("mejoras", usuario, mejora);
    await send(`✅ *Propuesta de mejora registrada:*\n"${mejora}"\n\n📬 Tu opinión es valiosa, ${usuario} 💡`);
    await notifyOwner(`💡 *Propuesta de mejora*\n\n👤 De: ${usuario}\n📝 Mejora: "${mejora}"\n\n_Usa !sugerencias para ver todas_`);
    return true;
  }

  if (t === "!numero admin") {
    const numero = cfg.NUMERO_SOPORTE_PUBLICO;
    await send(numero
      ? `👨‍💼 *Contacto público de soporte*\n\n📱 +${numero}\n💬 wa.me/${numero}`
      : "ℹ️ No hay un número de soporte público configurado. Puedes enviar sugerencias con !recomendaciones.");
    return true;
  }

  if (t === "!sugerencias") {
    if (!isOwner) { await send("❌ No tienes permisos."); return true; }
    if (!await ownerEnPrivado(sock, from, sender, isOwner)) { await send(AVISO_PRIVADO); return true; }
    const db = almacen.listar();
    let txt = `📊 *Resumen de Sugerencias*\n\n`;

    txt += `📌 *Nuevos Comandos (${db.comandos.length}):*\n`;
    txt += db.comandos.length
      ? db.comandos.map((s, i) => `${i + 1}. ${s.usuario}: "${s.texto}" (${s.fecha})`).join("\n") + "\n\n"
      : "   • Sin sugerencias\n\n";

    txt += `🔧 *Cambios Solicitados (${db.cambios.length}):*\n`;
    txt += db.cambios.length
      ? db.cambios.map((s, i) => `${i + 1}. ${s.usuario}: "${s.texto}" (${s.fecha})`).join("\n") + "\n\n"
      : "   • Sin solicitudes\n\n";

    txt += `💡 *Propuestas de Mejora (${db.mejoras.length}):*\n`;
    txt += db.mejoras.length
      ? db.mejoras.map((s, i) => `${i + 1}. ${s.usuario}: "${s.texto}" (${s.fecha})`).join("\n")
      : "   • Sin propuestas";

    const antiguos = require("../../database/dbManager").getAnnouncements(100)
      .filter((a) => a?.tipo === "sugerencia" && typeof a.texto === "string")
      .map((a) => ({ usuario: a.por, texto: a.texto, fecha: a.fecha }));
    const generales = [...(db.generales || []).slice().reverse(), ...antiguos];
    txt += "\n\n💬 *Generales (" + generales.length + "):*\n" +
      generales.slice(0, 15).map((item) => String(item.usuario || "") + ": " + item.texto.slice(0, 230)).join("\n");

    await send(txt);
    return true;
  }

  return false;
}

module.exports = { manejar };
