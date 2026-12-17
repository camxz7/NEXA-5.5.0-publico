const { redactar } = require("../../utils/redactar");
const { manejarDifusion } = require("../comunidad/difusion");
const fs = require("fs");
const path = require("path");
const { identidadChatPrivado } = require("../../utils/chatPrivado");
const { ownerEnPrivado, AVISO_PRIVADO, limiteRegistros } = require("../../utils/operacionPrivada");
const modMgr = require("./modManager");

const PROJECT_ROOT = path.join(__dirname, "..", "..");

function ultimosLogs(n = 15) {
  const archivo = path.join(PROJECT_ROOT, "logs", "acciones.log");
  let contenido = "";
  try { contenido = fs.readFileSync(archivo, "utf8"); } catch {}
  const logs = contenido.split("\n").filter(Boolean).slice(-Math.min(n, 40));
  if (!logs.length) return "No hay logs registrados.";
  return logs.map((l, i) => {
    return `${i + 1}. ${redactar(l).slice(0, 500)}`;
  }).join("\n");
}

async function manejar(t, text, from, sender, sock, isOwner) {
  const send = txt => sock.sendMessage(from, { text: txt });
  const privadoMod = async (id) => isOwner
    ? ownerEnPrivado(sock, from, sender, isOwner)
    : Boolean(id);

  if (/^!addmod(?:\s|$)/.test(t)) {
    if (!isOwner) { await send("Solo el creador puede agregar moderadores."); return true; }
    if (!await ownerEnPrivado(sock, from, sender, isOwner)) { await send(AVISO_PRIVADO); return true; }
    const numero = text.replace(/^!addmod\s*/i, "").trim();
    if (!numero) { await send("Uso: !addmod numero\nEjemplo: !addmod <código-país+número>"); return true; }
    await send(modMgr.addMod(numero));
    return true;
  }

  if (/^!delmod(?:\s|$)/.test(t)) {
    if (!isOwner) { await send("Solo el creador puede eliminar moderadores."); return true; }
    if (!await ownerEnPrivado(sock, from, sender, isOwner)) { await send(AVISO_PRIVADO); return true; }
    const numero = text.replace(/^!delmod\s*/i, "").trim();
    if (!numero) { await send("Uso: !delmod numero"); return true; }
    await send(modMgr.delMod(numero));
    return true;
  }

  if (t === "!mods") {
    const id = identidadChatPrivado(from, sender);
    if (!isOwner && !await modMgr.esModAsync(sock, id || sender, id ? null : from)) {
      await send("Solo el creador o un moderador global puede ver esta lista."); return true;
    }
    if (!await privadoMod(id)) { await send(AVISO_PRIVADO); return true; }
    await send(modMgr.listaMods());
    return true;
  }

  if (/^!(?:modlogs|logs)(?:\s|$)/.test(t)) {
    const id = identidadChatPrivado(from, sender);
    if (!isOwner && !await modMgr.esModAsync(sock, id || sender, id ? null : from)) return false;
    if (!await privadoMod(id)) { await send(AVISO_PRIVADO); return true; }
    const n = limiteRegistros(t.replace(/^!(?:modlogs|logs)/, "").trim());
    await send(`*Logs recientes*\n\n${ultimosLogs(n)}`);
    return true;
  }

  const difusion = await manejarDifusion(t, text, from, sender, sock, "modanuncio");
  if (difusion !== false) return difusion;

  return false;
}

module.exports = { manejar, esMod: modMgr.esMod, esModAsync: modMgr.esModAsync };
