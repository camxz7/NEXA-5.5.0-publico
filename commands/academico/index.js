// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 📚 TAREAS Y EXÁMENES — Nexa Completo V5
// Portado del prototipo Nexa V4 a la arquitectura modular.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const { identidadChatPrivado } = require("../../utils/chatPrivado");
const almacen = require("./almacen");

async function manejar(t, text, from, sender, sock, isOwner) {
  const send = txt => sock.sendMessage(from, { text: txt });

  if (!/^!(?:tarea|tareas|borrartarea|examen|examenes|borrarexamen)(?:\s|$)/.test(t)) return false;
  const chat = from.endsWith("@g.us") ? from : identidadChatPrivado(from, sender);
  if (!chat) { await send("❌ No pude verificar el chat."); return true; }

  if (t.startsWith("!tarea ")) {
    const contenido = text.replace(/^!tarea\s+/i, "").trim().split(/\s+/);
    if (contenido.length < 2) {
      await send("❌ Uso: *!tarea materia descripción*\nEjemplo: !tarea matematicas Ejercicios pág 45");
      return true;
    }
    const materia = contenido[0];
    const desc    = contenido.slice(1).join(" ");
    almacen.agregarTarea(chat, materia, desc);
    await send(`✅ Tarea guardada:\n📖 *${materia}* — ${desc}`);
    return true;
  }

  if (t === "!tareas") {
    const tareas = almacen.listarTareas(chat);
    if (!tareas.length) { await send("📭 No hay tareas registradas."); return true; }
    let txt = "📚 *Tareas pendientes:*\n\n";
    tareas.forEach((ta, i) => { txt += `${i + 1}. *${ta.materia}* — ${ta.desc} _(${ta.fecha})_\n`; });
    await send(txt);
    return true;
  }

  if (t.startsWith("!borrartarea ")) {
    if (!isOwner) { await send("❌ No tienes permisos."); return true; }
    const num = Number(t.split(" ")[1]);
    const borrada = almacen.borrarTarea(chat, num);
    if (!borrada) { await send(`❌ Número inválido.`); return true; }
    await send(`🗑️ Tarea borrada: *${borrada.materia}* — ${borrada.desc}`);
    return true;
  }

  if (t.startsWith("!examen ")) {
    const partes = text.replace(/^!examen\s+/i, "").trim().split(/\s+/);
    if (partes.length < 2) {
      await send("❌ Uso: *!examen materia fecha*\nEjemplo: !examen quimica 15/07");
      return true;
    }
    almacen.agregarExamen(chat, partes[0], partes[1]);
    await send(`✅ Examen guardado:\n📝 *${partes[0]}* — ${partes[1]}`);
    return true;
  }

  if (t === "!examenes") {
    const examenes = almacen.listarExamenes(chat);
    if (!examenes.length) { await send("📭 No hay exámenes registrados."); return true; }
    let txt = "📝 *Exámenes próximos:*\n\n";
    examenes.forEach((ex, i) => { txt += `${i + 1}. *${ex.materia}* — ${ex.fecha}\n`; });
    await send(txt);
    return true;
  }

  if (t.startsWith("!borrarexamen ")) {
    if (!isOwner) { await send("❌ No tienes permisos."); return true; }
    const num = Number(t.split(" ")[1]);
    const borrado = almacen.borrarExamen(chat, num);
    if (!borrado) { await send(`❌ Número inválido.`); return true; }
    await send(`🗑️ Examen borrado: *${borrado.materia}* — ${borrado.fecha}`);
    return true;
  }

  return false;
}

module.exports = { manejar };
