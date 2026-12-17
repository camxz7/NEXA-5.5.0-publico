const cfg    = require("../../config/config");
const logger = require("../../utils/logger");
const dbm = require("../../database/dbManager");
const { jidNumero, formatoFecha, mencionados } = require("../../utils/helpers");
const { invalidar }           = require("../../utils/adminCache");
const { esAdmin } = require("../../utils/adminCache");
const { esOwner, esAdmin2, esOwnerAsync, esAdmin2Async } = require("../../middlewares/owner");
const { esModAsync } = require("../moderadores");
const { coincide, coincideEnLista } = require("../../utils/jid");
const { identidadChatPrivado } = require("../../utils/chatPrivado");
const { leerParaPermisos } = require("../moderadores/modManager");
const { manejarBaneos, estaBaneado, leerParticipantes, identificar } = require("./baneos");
const { getGrupo, saveDB, registrarHistorial } = require("../../database/db");

function claveCoincidente(registro, usuario) {
  return Object.keys(registro || {}).find((id) => coincide(id, usuario)) || usuario;
}

function eliminarCoincidentes(registro, usuario) {
  let eliminados = 0;
  for (const id of Object.keys(registro || {})) {
    if (coincide(id, usuario) && delete registro[id]) eliminados++;
  }
  return eliminados;
}

async function exentoDeExpulsion(sock, from, usuario) {
  return (await esOwnerAsync(sock, usuario, from)) ||
    (await esAdmin2Async(sock, usuario, from)) ||
    (await esModAsync(sock, usuario, from)) ||
    (await esAdmin(sock, from, usuario));
}

function rangoSilencio({ ids, participante }, mods) {
  if (ids.some((id) => esOwner(id, null))) return 4;
  if (ids.some((id) => esAdmin2(id, null))) return 3;
  if (ids.some((id) => coincideEnLista(id, mods))) return 2;
  return participante?.admin ? 1 : 0;
}

const FECHA_MAXIMA = 8640000000000000;
const canon = (jid) => identidadChatPrivado(jid, jid);
function idRegistra(id) {
  const jid = canon(id);
  if (jid) return jid;
  // Los números heredados ya se interpretaban como PN, nunca como LID.
  const texto = String(id ?? "");
  if (/^\+?[\d\s()-]+$/u.test(texto) && /\d/u.test(texto)) {
    return texto.replace(/\D/gu, "") + "@s.whatsapp.net";
  }
  return null;
}

function rangoDelAutor(silencio, participantes, mods) {
  const autor = canon(silencio?.autor);
  const almacenado = silencio?.rangoAutor;
  if (!autor || !Number.isInteger(almacenado) || almacenado < 1 || almacenado > 4) return 4;
  const participante = participantes.find((p) => coincideEnLista(autor, p.ids));
  return Math.max(almacenado, rangoSilencio({ ids: [autor, ...(participante?.ids || [])], participante }, mods));
}

async function validarSilencios(sock, from, sender, menciones, db, { quitar = false, todos = false } = {}) {
  const emisor = canon(sender);
  try {
    const leerEstado = () => {
      const legado = dbm.getGrupo(from).silencedUsers || [];
      const actuales = db?.grupos?.[from]?.silenciados || {};
      return { legado, actuales, firma: JSON.stringify([actuales, legado]) };
    };
    const previo = leerEstado();
    const solicitados = todos ? [...Object.keys(previo.actuales), ...previo.legado] : menciones;
    const objetivos = Array.isArray(solicitados) ? solicitados.map(todos ? idRegistra : canon) : [];
    if (todos && !objetivos.length) return { vigente: () => leerEstado().firma === previo.firma };
    if (!emisor || !objetivos.length || objetivos.some((id) => !id)) {
      return { error: "❌ No pude verificar las identidades. Menciona a participantes del grupo." };
    }

    const participantes = await leerParticipantes(sock, from);
    const [actor, ...identificados] = await Promise.all(
      [emisor, ...new Set(objetivos)].map((id) => identificar(sock, id, participantes)));
    const { actuales, legado, firma } = leerEstado();
    if (todos && firma !== previo.firma) return { error: "⚠️ Los silencios cambiaron durante la consulta. Repite el comando." };
    if (!actor.participante) return { error: "❌ No pude verificar al emisor como participante del grupo." };
    const rangoBase = rangoSilencio(actor, []);
    const mods = rangoBase < 3 ? leerParaPermisos() : [];
    if (!mods) return { error: "❌ No pude verificar los rangos de moderación. No se modificaron silencios." };
    const rango = rangoSilencio(actor, mods);
    if (!rango) return { error: "❌ No tienes permisos para gestionar silencios en este grupo." };

    const destinos = [];
    for (const destino of identificados) {
      const coincideDestino = (id) => coincideEnLista(idRegistra(id), destino.ids);
      const previos = Object.keys(actuales).filter(coincideDestino);
      const historicos = legado.filter(coincideDestino);
      if (rangoSilencio(destino, mods) === 4) return { error: "❌ El Owner no puede ser silenciado. Sus registros quedan intactos." };
      if (!destino.participante && !(quitar && rango === 4 && (previos.length || historicos.length))) {
        return { error: "❌ Solo puedes gestionar silencios de participantes verificados de este grupo." };
      }
      if (rangoSilencio(destino, mods) > rango) return { error: "❌ No puedes gestionar el silencio de un usuario de rango superior." };
      // Los silencios de antiraid los emite el sistema. Se conserva el permiso anterior de Owner.
      const automatico = (id) => actuales[id]?.origen === "antiraid";
      if (rango < 4 && previos.some(automatico)) {
        return { error: "❌ Solo el Owner puede gestionar este silencio automático de antiraid." };
      }
      if ((historicos.length && rango < 4) ||
          previos.some((id) => !automatico(id) && rangoDelAutor(actuales[id], participantes, mods) > rango)) {
        return { error: "❌ No puedes modificar un silencio de autor no verificable o de rango superior." };
      }
      if (!destinos.some((anterior) => anterior.ids.some(coincideDestino))) {
        destinos.push({ ids: destino.ids, id: destino.ids[0], previos, historicos });
      }
    }
    return { actuales, legado, destinos, emisor, rango, vigente: () => leerEstado().firma === firma };
  } catch {
    return { error: "❌ No pude verificar los participantes y sus rangos en este grupo." };
  }
}

function listarSilencios(actuales, legado) {
  const entradas = [];
  const registrar = (id, fila) => {
    const conocida = entradas.find((v) => coincide(idRegistra(v.id), idRegistra(id)));
    if (conocida) conocida.filas.push(fila);
    else entradas.push({ id, filas: [fila] });
  };
  for (const [id, datos] of Object.entries(actuales)) registrar(id, datos);
  for (const id of legado) registrar(id, { hasta: null, origen: "histórico" });
  return entradas;
}

function minutosSilencio(comando) {
  const argumentos = comando.trim().split(/\s+/u).slice(1);
  const final = argumentos.at(-1);
  if (!final) return undefined;
  const minutos = /^\d+$/u.test(final) ? Number(argumentos.pop()) : null;
  const esMencion = (token) => /^@[\p{L}\p{N}][\p{L}\p{M}\p{N}_-]*$/u.test(token);
  const esNombre = (token) => /^[\p{L}][\p{L}\p{M}_-]*$/u.test(token);
  // El identificador efectivo sigue viniendo de mentionedJid, no del texto visible.
  const tieneObjetivos = argumentos.length > 0 && (argumentos.every(esMencion) ||
    (argumentos.length === 1 && esNombre(argumentos[0])));
  if (!tieneObjetivos || (minutos !== null && (!Number.isSafeInteger(minutos) || minutos <= 0 ||
      Date.now() + minutos * 60000 > FECHA_MAXIMA))) return undefined;
  return minutos;
}

async function manejar(t, text, msg, from, sender, sock, db, tienePermiso, esGrupo) {
  const send = (txt, opts = {}) => sock.sendMessage(from, { text: txt, ...opts });
  const ms   = mencionados(msg);

  const fueBaneo = await manejarBaneos(t, ms, from, sender, sock, db, tienePermiso);
  if (fueBaneo !== false) return fueBaneo;

  // ── !expulsar @usuario ─────────────────────────────────────────────────
  if (t.startsWith("!expulsar")) {
    if (!tienePermiso) return send("❌ No tienes permisos.");
    if (!esGrupo) return send("❌ Solo en grupos.");
    if (!ms.length)    return send("❌ Uso: !expulsar @usuario");
    try {
      for (const u of ms) if (await esOwnerAsync(sock, u, from)) return send("❌ El Owner no se puede expulsar.");
      const resultado = await sock.groupParticipantsUpdate(from, ms, "remove");
      if (Array.isArray(resultado) && resultado.some((r) => r?.status && String(r.status) !== "200")) {
        throw new Error("La expulsión fue rechazada por WhatsApp");
      }
      invalidar(from);
      for (const u of ms) {
        registrarHistorial(db, from, sender, "EXPULSAR", u);
        logger.accion(from, sender, "EXPULSAR", u);
      }
      saveDB(db, true);
      return send(`🦵 Expulsado(s): ${ms.map(u => "@" + jidNumero(u)).join(", ")}`, { mentions: ms });
    } catch {
      return send("❌ No pude expulsar. El bot debe ser administrador del grupo.");
    }
  }

  // ── !advertir @usuario motivo ──────────────────────────────────────────
  if (t.startsWith("!advertir ")) {
    if (!tienePermiso) return send("❌ No tienes permisos.");
    if (!esGrupo) return send("❌ Solo en grupos.");
    if (!ms.length)    return send("❌ Uso: !advertir @usuario motivo");
    const motivo = text.replace(/^!advertir\s+/i, "").replace(/@\d+/g, "").trim() || "Sin motivo";
    const grupo  = getGrupo(db, from);

    const objetivos = [...new Set(ms)];
    for (const u of objetivos) {
      const clave = claveCoincidente(grupo.advertencias, u);
      if (!grupo.advertencias[clave]) grupo.advertencias[clave] = [];
      grupo.advertencias[clave].push({ motivo, fecha: formatoFecha(), por: jidNumero(sender), auto: false });
      registrarHistorial(db, from, sender, "ADVERTIR", u, motivo);
      logger.accion(from, sender, "ADVERTIR", u, motivo);
    }
    saveDB(db, true);

    const respuestas = [];
    for (const u of objetivos) {
      const clave = claveCoincidente(grupo.advertencias, u);
      const total = grupo.advertencias[clave].length;
      let resp = `⚠️ @${jidNumero(u)} recibió una advertencia.\n📝 *Motivo:* ${motivo}\n📊 ${total}/${cfg.LIMITE_ADVERTENCIAS}`;
      if (total >= cfg.LIMITE_ADVERTENCIAS) {
        resp += "\n🚨 *Límite de advertencias alcanzado.*";
        try {
          if (await exentoDeExpulsion(sock, from, u)) {
            resp += "\n🛡️ Usuario exento: no se expulsa.";
          } else {
            const resultado = await sock.groupParticipantsUpdate(from, [u], "remove");
            if (Array.isArray(resultado) && resultado.some((r) => r?.status && String(r.status) !== "200")) {
              throw new Error("La expulsión fue rechazada por WhatsApp");
            }
            invalidar(from);
            registrarHistorial(db, from, sender, "AUTO-EXPULSAR", u, "Límite advertencias");
            eliminarCoincidentes(grupo.advertencias, u);
            saveDB(db, true);
            resp += " Expulsado ✅";
          }
        } catch (error) {
          logger.error("advertir: no se pudo completar la expulsión", error);
          resp += "\n⚠️ No pude expulsar automáticamente. El bot necesita ser admin.";
        }
      }
      respuestas.push(resp);
    }
    return send(respuestas.join("\n\n"), { mentions: objetivos });
  }

  // ── !advertencias [@usuario] ───────────────────────────────────────────
  if (t.startsWith("!advertencias")) {
    const objetivo = ms[0] || sender;
    const grupo    = getGrupo(db, from);
    const lista    = grupo.advertencias[claveCoincidente(grupo.advertencias, objetivo)] || [];
    if (!lista.length) return send(`✅ @${jidNumero(objetivo)} no tiene advertencias.`, { mentions: [objetivo] });
    let txt = `⚠️ *Advertencias de ${jidNumero(objetivo)} (${lista.length}/${cfg.LIMITE_ADVERTENCIAS}):*\n\n`;
    lista.forEach((a, i) => {
      txt += `${i + 1}. ${a.motivo}${a.auto ? " 🤖" : ""} _(${a.fecha})_\n`;
    });
    return send(txt);
  }

  // !mute y !unmute llegan aquí mediante la tabla de alias.
  if (/^!(?:silenciar|quitarsilencio)(?:\s|$)/u.test(t)) {
    if (!esGrupo || !from.endsWith("@g.us")) return send("❌ Solo en grupos.");
    if (!tienePermiso) return send("❌ No tienes permisos.");
    const quitar = /^!quitarsilencio(?:\s|$)/u.test(t);
    const uso = quitar ? "❌ Uso: !quitarsilencio @usuario" : "❌ Uso: !silenciar @usuario [minutos positivos al final]";
    const minutos = quitar ? null : minutosSilencio(t);
    if (!ms.length || minutos === undefined) return send(uso);
    const resultado = await validarSilencios(sock, from, sender, ms, db, { quitar });
    if (resultado.error) return send(resultado.error);
    if (!resultado.vigente()) return send("⚠️ Los silencios cambiaron durante la consulta. Repite el comando.");
    const { actuales, legado, destinos, emisor, rango } = resultado;
    const hasta = minutos === null ? null : Date.now() + minutos * 60000;
    if (hasta > FECHA_MAXIMA) return send(uso);
    const legadoAfectado = new Set(destinos.flatMap((d) => d.historicos));
    const afectados = new Set(destinos.flatMap((d) => d.previos));
    if (quitar && !afectados.size && !legadoAfectado.size) return send("ℹ️ Los usuarios indicados no tenían silencio.");

    if (!quitar || afectados.size) {
      const grupo = getGrupo(db, from);
      const nuevos = { ...actuales };
      for (const id of afectados) delete nuevos[id];
      grupo.silenciados = nuevos;
      if (!quitar) {
        for (const { id } of destinos) {
          nuevos[id] = { origen: "manual", hasta, autor: emisor, rangoAutor: rango };
          registrarHistorial(db, from, sender, "SILENCIAR", id, minutos === null ? "permanente" : minutos + " min");
        }
      }
      saveDB(db, true);
    }
    if (legadoAfectado.size) {
      dbm.saveGrupo(from, { ...dbm.getGrupo(from), silencedUsers: legado.filter((id) => !legadoAfectado.has(id)) });
    }
    if (quitar) return send("🔊 Ya pueden volver a escribir.");
    const desc = minutos === null ? "*permanentemente*" : "por *" + minutos + " minutos*";
    return send("🔇 Silenciado(s) " + desc + ".");
  }

  if (t === "!silenciados") {
    if (!esGrupo || !from.endsWith("@g.us")) return send("❌ Solo en grupos.");
    if (!tienePermiso) return send("❌ No tienes permisos.");
    const legado = dbm.getGrupo(from).silencedUsers || [];
    const actuales = db.grupos[from]?.silenciados || {};
    if (legado.length + Object.keys(actuales).length > 1) {
      try { await leerParticipantes(sock, from); } catch { /* Se usan solo equivalencias ya verificadas. */ }
    }
    const lista = listarSilencios(actuales, legado);
    if (!lista.length) return send("✅ No hay usuarios silenciados en este grupo.");
    const ahora = Date.now();
    let txt = "🔇 *Usuarios silenciados (" + lista.length + "):*\n\n";
    for (const { id, filas } of lista) {
      const permanente = filas.some((s) => s?.hasta === null);
      const hasta = Math.max(0, ...filas.map((s) => s?.hasta || 0));
      const estado = permanente ? "Permanente" : hasta > ahora
        ? "hasta " + new Date(hasta).toLocaleTimeString("es-CO") : "Expirado";
      const origenes = [...new Set(filas.map((s) => s?.origen || "histórico"))];
      txt += "• " + jidNumero(id) + " — " + estado + " (" + origenes.join(", ") + ")\n";
    }
    return send(txt);
  }

  // ── !resetpuntos @usuario ──────────────────────────────────────────────
  if (t.startsWith("!resetpuntos")) {
    if (!tienePermiso) return send("❌ No tienes permisos.");
    if (!ms.length)    return send("❌ Uso: !resetpuntos @usuario");
    const grupo = getGrupo(db, from);
    for (const u of ms) eliminarCoincidentes(grupo.advertencias, u);
    saveDB(db, true);
    return send(`✅ Advertencias reseteadas para ${ms.map(u => "@" + jidNumero(u)).join(", ")}.`, { mentions: ms });
  }

  // ── !historial — log de acciones del grupo ────────────────────────────
  if (t === "!historial") {
    if (!tienePermiso) return send("❌ No tienes permisos.");
    const grupo = getGrupo(db, from);
    if (!grupo.historial.length) return send("📭 No hay acciones registradas en este grupo.");
    let txt = `📋 *Historial de acciones (últimas ${Math.min(grupo.historial.length, 15)}):*\n\n`;
    grupo.historial.slice(0, 15).forEach(h => {
      txt += `• *${h.accion}* — ${h.objetivo}${h.motivo ? ` (${h.motivo})` : ""}\n  👤 ${h.admin} | 🕐 ${h.fecha}\n\n`;
    });
    return send(txt);
  }

  return false;
}

module.exports = { manejar, estaBaneado, validarSilencios };
