// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 📢 COMANDOS DE COMUNIDAD — Nexa Simple v4
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const dbm    = require("../../database/dbManager");
const { jidNumero } = require("../../utils/helpers");
const { identidadChatPrivado } = require("../../utils/chatPrivado");
const { ownerEnPrivado, AVISO_PRIVADO } = require("../../utils/operacionPrivada");
const { grupoDisponible, idsRegistrados } = require("../../utils/gruposAnuncios");
const { informarFalloComando } = require("../../utils/errores");

const { registro } = require("./difusion");
const { manejarEncuesta } = require("./encuestas");
const { manejarInteraccion } = require("./interaccion");

const sesionesAnuncio = new Map();
const DURACION = 120000;

async function buscarGrupos(sock, sender, owner) {
  const grupos = [];
  for (const id of idsRegistrados()) {
    const grupo = await grupoDisponible(sock, id, sender, owner);
    if (grupo) grupos.push(grupo);
  }
  return grupos;
}

async function manejar(t, text, msg, from, sender, sock, db, tienePermiso, isOwner) {
  const send = (txt, opts = {}) => sock.sendMessage(from, { text: txt, ...opts });
  const esGrupo = from.endsWith("@g.us");
  const autorizacion = await registro(t, from, sender, sock);
  if (autorizacion !== false) return autorizacion;

  // ── !grupos — lista todos los grupos donde el bot está presente ────────
  if (t === "!grupos") {
    if (!isOwner) return send("❌ Solo el creador puede ver todos los grupos.");
    if (!await ownerEnPrivado(sock, from, sender, isOwner)) return send(AVISO_PRIVADO);
    const lista = dbm.idsGruposObservados();
    if (!lista.length) return send("📭 No hay grupos registrados aún.");
    let txt = `👥 *Grupos registrados (${lista.length}):*\n\n`;
    lista.slice(0, 20).forEach((id, i) => { txt += `${i+1}. \`${id}\`\n`; });
    if (lista.length > 20) txt += `\n_...y ${lista.length - 20} más._`;
    return send(txt);
  }

  const identidad = identidadChatPrivado(from, sender);
  if (t === "!misgrupos" || /^!anuncio grupos(?:\s|$)/.test(t)) {
    if (!identidad) return send(AVISO_PRIVADO);
    const owner = await ownerEnPrivado(sock, from, sender, isOwner);
    if (t === "!misgrupos") {
      await send("🔍 Buscando tus grupos, un momento...");
      const grupos = await buscarGrupos(sock, identidad, owner);
      if (!grupos.length) return send("📭 No eres admin en ningún grupo registrado donde esté el bot.");
      return send("👑 *Grupos donde eres admin*\n\n" +
        grupos.map(({ id, nombre }, i) => (i + 1) + ". *" + nombre + "*\n" + id).join("\n\n"));
    }
    const texto = text.replace(/^!anuncio grupos\s*/i, "").trim();
    if (!texto) return send("❌ Uso: !anuncio grupos [texto del anuncio]");
    for (const [k, v] of sesionesAnuncio) if (Date.now() >= v.vence) sesionesAnuncio.delete(k);
    const clave = JSON.stringify([from, identidad]);
    const sesion = { vence: Date.now() + DURACION, texto, grupos: [] };
    sesionesAnuncio.set(clave, sesion);
    await send("🔍 Buscando tus grupos...");
    const grupos = await buscarGrupos(sock, identidad, owner);
    if (sesionesAnuncio.get(clave) !== sesion) return;
    if (!grupos.length || Date.now() >= sesion.vence) {
      sesionesAnuncio.delete(clave);
      return send("📭 No hay grupos elegibles. Vuelve a iniciar el comando.");
    }
    sesion.grupos = grupos;
    return send("📢 *¿A qué grupo enviar el anuncio?*\n\n" +
      grupos.map(({ nombre }, i) => (i + 1) + ". " + nombre).join("\n") + "\n\n_Responde con el número del grupo._");
  }

  if (identidad && /^\d+$/.test(t)) {
    const clave = JSON.stringify([from, identidad]);
    const sesion = sesionesAnuncio.get(clave);
    if (sesion && Date.now() >= sesion.vence) {
      sesionesAnuncio.delete(clave);
      return send("⏳ La selección de grupo caducó.");
    }
    const elegido = sesion?.grupos[Number(t) - 1];
    if (elegido) {
      // Consumir la selección antes del primer await evita envíos duplicados.
      sesionesAnuncio.delete(clave);
      const owner = await ownerEnPrivado(sock, from, sender, isOwner);
      const grupo = await grupoDisponible(sock, elegido.id, identidad, owner);
      if (!grupo || Date.now() >= sesion.vence) return send("❌ Ya no puedes enviar el anuncio a ese grupo.");
      try {
        await sock.sendMessage(grupo.id, { text: "📢 *ANUNCIO*\n\n" + sesion.texto + "\n\n— _Nexa Plus_" });
      } catch (error) {
        const ref = informarFalloComando("!anuncio", "entrega", error);
        return send(`❌ No pude enviar el anuncio. (ref ${ref})`);
      }
      try {
        dbm.addAnnouncement({ texto: sesion.texto, grupo: grupo.nombre, grupoId: grupo.id,
          por: jidNumero(sender), fecha: new Date().toISOString() });
      } catch (error) {
        const ref = informarFalloComando("!anuncio", "historial", error);
        return send(`⚠️ Anuncio enviado, pero no pude guardar el historial. (ref ${ref})`);
      }
      return send("✅ Anuncio enviado a *" + grupo.nombre + "*.");
    }
  }

  if (t === "!anuncios") {
    const global = await ownerEnPrivado(sock, from, sender, isOwner);
    const lista = dbm.getAnnouncements(100).filter((a) =>
      a?.tipo !== "sugerencia" && typeof a?.texto === "string" && (global || (esGrupo && a.grupoId === from))).slice(0, 10);
    if (!lista.length) return send("📭 No hay anuncios registrados para esta consulta.");
    return send("📢 *Últimos anuncios (" + lista.length + "):*\n\n" +
      lista.map((a, i) => (i + 1) + ". *" + a.grupo + "* — " +
        new Date(a.fecha).toLocaleDateString("es-CO") + "\n_" + a.texto.slice(0, 60) + "_").join("\n\n"));
  }

  // ── !sugerencia texto ──────────────────────────────────────────────────
  if (t.startsWith("!sugerencia ")) {
    const texto = text.replace(/^!sugerencia\s+/i, "").trim();
    if (!texto) return send("❌ Uso: !sugerencia [tu sugerencia]");
    require("../sugerencias/almacen").agregar("generales", jidNumero(sender), texto);
    return send("✅ Sugerencia recibida. ¡Gracias!");
  }

  if (await manejarInteraccion({ text, from, sock })) return true;
  return manejarEncuesta({ text, from, sock });
}

module.exports = { manejar };
