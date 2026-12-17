// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🎉 COMANDOS DE EVENTOS — Nexa Simple v4
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const { identidadChatPrivado } = require("../../utils/chatPrivado");
const dbm = require("../../database/dbManager");
const { jidNumero } = require("../../utils/helpers");

function fechaCumpleValida(dia, mes) {
  return Number.isInteger(dia) && Number.isInteger(mes) && mes >= 1 && mes <= 12 &&
    dia >= 1 && dia <= new Date(2024, mes, 0).getDate(); // 2024 permite el 29 de febrero
}

function diasHastaCumple(fecha, hoy = new Date()) {
  const [dia, mes] = String(fecha).split("/").map(Number);
  if (!fechaCumpleValida(dia, mes)) return null;
  const hoyUTC = Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  for (let ano = hoy.getFullYear(); ano <= hoy.getFullYear() + 8; ano++) {
    const candidato = new Date(ano, mes - 1, dia);
    if (candidato.getMonth() !== mes - 1 || candidato.getDate() !== dia) continue;
    const dias = Math.round((Date.UTC(ano, mes - 1, dia) - hoyUTC) / 86400000);
    if (dias >= 0) return dias;
  }
  return null;
}

async function manejar(t, text, msg, from, sender, sock, tienePermiso) {
  const send = (txt) => sock.sendMessage(from, { text: txt });

  const chat = from.endsWith("@g.us") ? from : identidadChatPrivado(from, sender);
  if ((t.startsWith("!cumple ") || t === "!proximocumple") && !chat) return send("❌ No pude verificar el chat.");

  // ── !cumple nombre DD/MM ────────────────────────────────────────────────
  if (t.startsWith("!cumple ")) {
    const contenido = text.replace(/^!cumple\s+/i, "").trim();
    // Formato esperado: "nombre DD/MM"
    const match = contenido.match(/^(.+?)\s+(\d{1,2}\/\d{1,2})$/);
    if (!match) return send("❌ Uso: !cumple nombre DD/MM\nEjemplo: !cumple Juan 15/06");
    const [, nombre, fecha] = match;
    const [d, m] = fecha.split("/").map(Number);
    if (!fechaCumpleValida(d, m)) return send("❌ Fecha inválida. Usa DD/MM.\nEjemplo: !cumple Ana 25/12");
    dbm.setBirthday(chat, nombre.trim(), fecha);
    return send(`🎂 Cumpleaños de *${nombre.trim()}* registrado para el *${fecha}* ✅`);
  }

  // ── !proximocumple ─────────────────────────────────────────────────────
  if (t === "!proximocumple") {
    const bd = dbm.getBirthdays(chat);
    const lista = Object.entries(bd);
    if (!lista.length) return send("📭 No hay cumpleaños registrados.\nUsa !cumple nombre DD/MM para agregar.");

    const hoy = new Date();
    const conDias = lista.map(([nombre, fecha]) => ({ nombre, fecha, dias: diasHastaCumple(fecha, hoy) }))
      .filter((item) => item.dias !== null).sort((a, b) => a.dias - b.dias).slice(0, 7);
    if (!conDias.length) return send("📭 No hay cumpleaños con fechas válidas.");

    let txt = "🎂 *Próximos cumpleaños:*\n\n";
    conDias.forEach(({ nombre, fecha, dias }) => {
      const desc = dias === 0 ? "🎉 ¡HOY!" : dias === 1 ? "mañana 🎈" : `en ${dias} días`;
      txt += `• *${nombre}* — ${fecha} (${desc})\n`;
    });
    return send(txt);
  }

  return false;
}

// Manejador de bienvenida y despedida automática (llamado desde el evento group-participants.update)
async function manejarParticipantes(id, participants, action, sock, isOwner) {
  const cfg = dbm.getGrupo(id);

  if (action === "add" && cfg.welcome) {
    for (const p of participants) {
      const texto = (cfg.welcomeText || "👋 ¡Bienvenido/a @usuario!")
        .replace(/@usuario/g, `@${jidNumero(p)}`);
      try { await sock.sendMessage(id, { text: texto, mentions: [p] }); } catch {}
    }
  }

  if (action === "remove" && cfg.goodbye) {
    for (const p of participants) {
      const texto = (cfg.goodbyeText || "👋 @usuario ha salido.")
        .replace(/@usuario/g, `@${jidNumero(p)}`);
      try { await sock.sendMessage(id, { text: texto, mentions: [p] }); } catch {}
    }
  }
}

module.exports = { manejar, manejarParticipantes, fechaCumpleValida, diasHastaCumple };
