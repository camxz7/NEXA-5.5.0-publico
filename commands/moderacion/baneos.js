const { jidNumero, formatoFecha } = require("../../utils/helpers");
const logger = require("../../utils/logger");
const { identidadChatPrivado } = require("../../utils/chatPrivado");
const { esOwner, esAdmin2 } = require("../../middlewares/owner");
const { esMod } = require("../moderadores");
const { coincide, registrarEquivalencia } = require("../../utils/jid");
const { getGrupo, saveDB } = require("../../database/db");

const rango = { admin: 1, moderador: 2, admin2: 3, owner: 4 };

function jidUsuario(id) {
  return identidadChatPrivado(id, id);
}

function idsParticipante(p) {
  return [...new Set([p.id, p.jid, p.phoneNumber, p.lid].map(jidUsuario).filter(Boolean))];
}

function coincideAlguno(ids, otros) {
  return ids.some((id) => otros.some((otro) => coincide(id, otro)));
}

function esLid(id) {
  return typeof id === "string" && id.endsWith("@lid");
}

async function leerParticipantes(sock, from) {
  const { participants } = await sock.groupMetadata(from);
  return participants.map((p) => {
    const ids = idsParticipante(p);
    const pn = ids.find((id) => !esLid(id));
    const lid = ids.find(esLid);
    if (pn && lid) registrarEquivalencia(lid, pn);
    return { ids, admin: p.admin === "admin" || p.admin === "superadmin" };
  });
}

async function aliasVerificado(sock, id) {
  const repo = sock?.signalRepository?.lidMapping;
  const lid = esLid(id);
  try {
    const alias = jidUsuario(lid ? await repo?.getPNForLID?.(id) : await repo?.getLIDForPN?.(id));
    if (!alias || esLid(alias) === lid) return null;
    registrarEquivalencia(lid ? id : alias, lid ? alias : id);
    return alias;
  } catch {
    return null;
  }
}

async function identificar(sock, id, participantes) {
  const buscar = (ids) => participantes.find((p) => coincideAlguno(ids, p.ids));
  let participante = buscar([id]);
  let ids = [...new Set([id, ...(participante?.ids || [])])];
  if (!ids.some((otro) => esLid(otro) !== esLid(id))) {
    const alias = await aliasVerificado(sock, id);
    if (alias) {
      participante ||= buscar([alias]);
      ids = [...new Set([...ids, alias, ...(participante?.ids || [])])];
    }
  }
  return { ids, participante };
}

function idsSancion(clave, datos) {
  const alias = Array.isArray(datos?.idsVerificados) ? datos.idsVerificados.map(jidUsuario).filter(Boolean) : [];
  return [clave, ...alias];
}

function registro(db, grupoId) {
  const datos = grupoId ? db.grupos[grupoId]?.baneados : db.baneados;
  return datos && typeof datos === "object" && !Array.isArray(datos) ? datos : {};
}

async function estaBaneado(db, sock, from, sender) {
  const id = jidUsuario(sender);
  if (!id) return false;
  const globales = Object.entries(registro(db, null));
  const locales = from.endsWith("@g.us") ? Object.entries(registro(db, from)) : [];
  const ids = [...globales, ...locales].flatMap(([clave, datos]) => idsSancion(clave, datos));
  if (coincideAlguno([id], ids)) return true;
  if (!ids.some((otro) => esLid(otro) !== esLid(id))) return false;
  const alias = await aliasVerificado(sock, id);
  if (alias && coincideAlguno([alias], ids)) return true;
  if (!alias && from.endsWith("@g.us")) {
    try {
      const miembro = (await leerParticipantes(sock, from)).find((p) => coincideAlguno([id], p.ids));
      if (miembro) return coincideAlguno(miembro.ids, ids);
    } catch {
      // Si falta una fuente de equivalencia, el texto del número no prueba identidad.
    }
  }
  return false;
}

function obtenerRango({ ids, participante }) {
  if (ids.some((id) => esOwner(id, null))) return rango.owner;
  if (ids.some((id) => esAdmin2(id, null))) return rango.admin2;
  if (ids.some(esMod)) return rango.moderador;
  return participante?.admin ? rango.admin : 0;
}

function guardar(db, grupoId, actualizado) {
  const grupoNuevo = Boolean(grupoId && !Object.hasOwn(db.grupos, grupoId));
  const contenedor = grupoId ? (db.grupos[grupoId] || getGrupo(db, grupoId)) : db;
  const existia = Object.hasOwn(contenedor, "baneados");
  const anterior = contenedor.baneados;
  contenedor.baneados = actualizado;
  try {
    saveDB(db, true);
  } catch (error) {
    if (grupoNuevo) delete db.grupos[grupoId];
    else if (existia) contenedor.baneados = anterior;
    else delete contenedor.baneados;
    throw error;
  }
}

function textoListado(sanciones, global) {
  const ambito = global ? "global" : "de este grupo";
  const lista = Object.entries(sanciones);
  if (!lista.length) return `✅ No hay usuarios baneados en el ámbito ${ambito}.`;
  return `🚫 *Usuarios baneados · ${ambito} (${lista.length}):*\n\n` +
    lista.map(([id, d], i) => `${i + 1}. ${jidNumero(id)}${d?.fecha ? " — " + d.fecha : ""}`).join("\n");
}

async function manejarBaneos(t, menciones, from, sender, sock, db, tienePermiso) {
  const [comando, primerArg, ...resto] = t.split(/\s+/);
  if (!["!banear", "!desbanear", "!baneados"].includes(comando)) return false;
  const send = (text, opts = {}) => sock.sendMessage(from, { text, ...opts });
  if (!tienePermiso) return send("❌ No tienes permisos.");

  const global = primerArg === "global";
  const esGrupo = typeof from === "string" && from.endsWith("@g.us");
  const listar = comando === "!baneados";
  const aplicar = comando === "!banear";
  const uso = listar ? "❌ Uso: !baneados [global]" : `❌ Uso: ${comando} [global] @usuario`;
  if (listar ? (primerArg && (!global || resto.length)) :
    (!primerArg || (!global && !primerArg.startsWith("@")) || (global && !resto[0]?.startsWith("@")))) {
    return send(uso);
  }
  const objetivos = Array.isArray(menciones) ? menciones.map(jidUsuario) : [];
  if (!listar && (!objetivos.length || objetivos.some((id) => !id))) return send(uso);
  if (!global && !esGrupo) return send(`❌ ${comando} sin «global» solo se puede usar en un grupo.`);

  const emisor = esGrupo ? jidUsuario(sender) : identidadChatPrivado(from, sender);
  if (!emisor) return send("❌ No pude verificar la identidad del emisor.");
  let participantes = [];
  if (esGrupo) {
    try {
      participantes = await leerParticipantes(sock, from);
    } catch {
      return send("❌ No pude verificar los participantes.");
    }
  }

  const actor = await identificar(sock, emisor, participantes);
  if (esGrupo && !actor.participante) return send("❌ No pude verificar que pertenezcas al grupo.");
  const rol = obtenerRango(actor);
  if (global && rol !== rango.owner) return send("❌ Solo el Owner puede gestionar baneos globales.");
  if (!rol) return send("❌ No tienes permisos vigentes en este grupo.");
  const grupoId = global ? null : from;
  if (listar) return send(textoListado(registro(db, grupoId), global));

  const idsBot = [sock.user?.id, sock.user?.lid].map(jidUsuario).filter(Boolean);
  if (aplicar && !idsBot.length) return send("❌ No pude verificar la identidad de Nexa.");
  // El bot debe poder aplicar la moderación antes de crear un baneo desde un grupo.
  if (aplicar && esGrupo && !participantes.some((p) => p.admin && coincideAlguno(idsBot, p.ids))) {
    return send("❌ Nexa debe ser administrador del grupo.");
  }

  const sujetos = [];
  for (const id of new Set(objetivos)) {
    const sujeto = await identificar(sock, id, participantes);
    if (sujetos.some((otro) => coincideAlguno(sujeto.ids, otro.ids))) continue;
    if (aplicar) {
      if (esGrupo && !sujeto.participante) return send("❌ Todos los objetivos deben pertenecer a este grupo.");
      if (coincideAlguno(sujeto.ids, actor.ids)) return send("❌ No puedes banearte a ti mismo.");
      if (coincideAlguno(sujeto.ids, idsBot)) return send("❌ No puedes banear a Nexa.");
      if (obtenerRango(sujeto)) return send("❌ No puedes banear al Owner ni a usuarios protegidos.");
      if (esLid(id) && sujeto.ids.every(esLid)) return send("❌ No pude verificar el PN del objetivo LID.");
    }
    sujetos.push(sujeto);
  }

  // Después de las verificaciones asíncronas se opera sobre el estado más reciente.
  const actualizado = { ...registro(db, grupoId) };
  const cambiados = [], sinCambio = [], protegidos = [];
  for (const { ids } of sujetos) {
    const id = ids[0];
    const claves = Object.keys(actualizado).filter((clave) => coincideAlguno(ids, idsSancion(clave, actualizado[clave])));
    if (aplicar) {
      if (claves.length) {
        sinCambio.push(id);
        continue;
      }
      actualizado[id] = { fecha: formatoFecha(), por: jidNumero(emisor), rango: rol, idsVerificados: ids };
    } else {
      if (!claves.length) {
        sinCambio.push(id);
        continue;
      }
      if (!global && rol < rango.owner && claves.some((clave) => (actualizado[clave]?.rango ?? rango.owner) > rol)) {
        protegidos.push(id);
        continue;
      }
      for (const clave of claves) delete actualizado[clave];
    }
    cambiados.push(id);
  }

  const lineas = [];
  const nombrar = (ids) => ids.map((id) => "@" + jidNumero(id)).join(", ");
  if (cambiados.length) {
    try {
      guardar(db, grupoId, actualizado);
    } catch {
      return send("❌ No pude guardar el cambio de baneos.");
    }
    for (const id of cambiados) logger.accion(from, emisor, aplicar ? "BANEAR" : "DESBANEAR", id, global ? "global" : "grupo");
    lineas.push(aplicar ? `🚫 Baneado(s): ${nombrar(cambiados)}` : `✅ Desbaneado(s): ${nombrar(cambiados)}`);
    if (global) lineas.push("Ámbito: global.");
  }
  if (sinCambio.length) lineas.push(aplicar ? `ℹ️ Ya baneado(s): ${nombrar(sinCambio)}` : `ℹ️ Sin baneo: ${nombrar(sinCambio)}`);
  if (protegidos.length) lineas.push(`❌ La sanción requiere un rango superior: ${nombrar(protegidos)}`);
  return send(lineas.join("\n"), { mentions: [...cambiados, ...sinCambio, ...protegidos] });
}

module.exports = { manejarBaneos, estaBaneado, leerParticipantes, identificar };
