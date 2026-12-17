const { randomBytes } = require("node:crypto");
const { setTimeout: esperar } = require("node:timers/promises");
const cfg = require("../../config/config");
const dbm = require("../../database/dbManager");
const { esOwnerAsync } = require("../../middlewares/owner");
const { esModAsync } = require("../moderadores/modManager");
const { identidadChatPrivado } = require("../../utils/chatPrivado");
const { claveCuota } = require("../../utils/jid");
const { grupoDisponible } = require("../../utils/gruposAnuncios");

const pendientes = new Map();
const DURACION = 120000;
let ejecutando = false, cerrando = false;

function autorizacion(s, id) { return Object.hasOwn(s.difusionGrupos || {}, id); }

async function registro(t, from, sender, sock) {
  if (!/^!anuncio\s+registro(?:\s|$)/.test(t)) return false;
  const send = (text) => sock.sendMessage(from, { text });
  if (!from.endsWith("@g.us") || !await grupoDisponible(sock, from, sender, false, { exigeRegistro: false })) {
    return send("❌ Solo un administrador vigente del grupo puede gestionar esta autorización, con Nexa presente.");
  }
  const accion = t.split(/\s+/).slice(2).join(" ");
  const explicacion = "Autorizar permite recibir anuncios masivos del Owner y de sus moderadores globales. No autoriza a enviar difusiones.";
  if (!accion) {
    const estado = autorizacion(dbm.leerAjustes(), from) ? "autorizadas" : "no autorizadas";
    return send("Difusiones masivas " + estado + ". " + explicacion +
      "\nUsa !anuncio registro autorizar o !anuncio registro retirar en este grupo.");
  }
  if (!["autorizar", "retirar"].includes(accion)) return send("Uso: !anuncio registro [autorizar|retirar]");
  dbm.editarAjustes((ajustes) => {
    ajustes.difusionGrupos ||= {};
    if (accion === "autorizar") ajustes.difusionGrupos[from] = { por: claveCuota(sender), fecha: new Date().toISOString() };
    else delete ajustes.difusionGrupos[from];
  });
  return send(accion === "autorizar" ? "✅ Grupo autorizado. " + explicacion :
    "✅ Autorización retirada. El grupo deja de recibir difusiones.");
}

async function tieneRol(sock, from, sender, modo) {
  if (await esOwnerAsync(sock, sender, from)) return true;
  return modo === "modanuncio" && await esModAsync(sock, sender, from);
}

function errorPublicable(error) {
  const codigo = error?.code;
  return typeof codigo === "string" && /^[A-Z0-9_-]{1,40}$/.test(codigo) ? codigo : "ENVIO_FALLIDO";
}

function ponerFila(id, fn) {
  dbm.editarAjustes((ajustes) => {
    const fila = ajustes.historialDifusion.find((item) => item.id === id);
    if (!fila) throw new Error("Falta el registro de la difusión");
    fn(fila);
  });
}

async function manejarDifusion(t, text, from, sender, sock, modo, opciones = {}) {
  const sintaxis = new RegExp("^!" + modo + "(?:\\s|$)");
  if (!sintaxis.test(t)) return false;
  const send = (respuesta) => sock.sendMessage(from, { text: respuesta });
  if (!await tieneRol(sock, from, sender, modo)) {
    return send("❌ Solo el Owner" + (modo === "modanuncio" ? " o un moderador global" : "") + " puede iniciar esta difusión.");
  }
  if (cerrando) return send("❌ Nexa está cerrando y no inicia difusiones.");
  const identificador = identidadChatPrivado(sender, sender);
  if (!identificador || (!from.endsWith("@g.us") && !identidadChatPrivado(from, sender))) return;
  const actor = claveCuota(identificador);
  const clave = JSON.stringify([from, actor, modo]);
  const entrada = text.trim().slice(modo.length + 1).trim();
  const confirmacion = /^confirmar\s+([0-9a-f]{8})$/i.exec(entrada);
  const ahora = Date.now();

  if (!confirmacion) {
    if (!entrada || /^confirmar(?:\s|$)/i.test(entrada)) return send("Uso: !" + modo + " mensaje o !" + modo + " confirmar CÓDIGO.");
    if (entrada.length > 3000) return send("❌ El anuncio supera 3.000 caracteres.");
    if (ejecutando) return send("❌ Ya hay una difusión en curso.");
    for (const [k, v] of pendientes) if (v.vence <= ahora) pendientes.delete(k);
    if (pendientes.size >= 20 && !pendientes.has(clave)) return send("❌ Hay demasiadas confirmaciones pendientes.");
    const grupos = Object.keys(dbm.leerAjustes().difusionGrupos || {}).filter((id) => id.endsWith("@g.us"));
    if (!grupos.length) return send("📭 No hay grupos que hayan autorizado difusiones.");
    if (grupos.length > cfg.DIFUSION_MAX_GRUPOS) return send("❌ El alcance supera el máximo de grupos configurado.");
    const codigo = randomBytes(4).toString("hex");
    pendientes.set(clave, { codigo, grupos, texto: entrada, vence: ahora + DURACION });
    return send("Confirma el envío a hasta " + grupos.length + " grupos autorizados con !" + modo +
      " confirmar " + codigo + " en este mismo chat. El código vence en 2 minutos.");
  }

  const plan = pendientes.get(clave);
  if (!plan || plan.vence <= ahora || plan.codigo !== confirmacion[1].toLowerCase()) {
    return send("❌ Confirmación inválida, caducada o ya usada.");
  }
  if (ejecutando) return send("❌ Ya hay una difusión en curso.");
  pendientes.delete(clave);
  ejecutando = true;
  let fila;
  try {
    dbm.editarAjustes((ajustes) => {
      const historial = (ajustes.historialDifusion || []).slice(-99);
      const recientes = historial.filter((r) => ahora - r.inicio < 3600000);
      if (recientes.length >= cfg.DIFUSION_MAX_HORA ||
          recientes.filter((r) => r.por === actor).length >= cfg.DIFUSION_MAX_USUARIO_HORA) return;
      fila = { id: randomBytes(8).toString("hex"), por: actor, origen: from, tipo: modo, inicio: ahora,
        fecha: new Date(ahora).toISOString(), alcance: plan.grupos, resultados: [], estado: "en_curso" };
      historial.push(fila);
      ajustes.historialDifusion = historial;
    });
    if (!fila) return send("❌ Se alcanzó la cuota de difusiones en esta hora.");
    const resultados = [];
    for (const grupo of plan.grupos) {
      let estado = "excluido";
      let error;
      const disponible = !cerrando && autorizacion(dbm.leerAjustes(), grupo) &&
        await grupoDisponible(sock, grupo, sender, true, { exigeRegistro: false });
      const rolVigente = !cerrando && await tieneRol(sock, from, sender, modo);
      if (!rolVigente || cerrando) {
        ponerFila(fila.id, (f) => { f.estado = "interrumpida"; f.fin = Date.now(); });
        return send("⚠️ Difusión interrumpida tras " + resultados.length + " comprobaciones.");
      }
      if (disponible && autorizacion(dbm.leerAjustes(), grupo)) {
        try {
          await sock.sendMessage(grupo, { text: "📢 *Anuncio Nexa:*\n\n" + plan.texto });
          estado = "enviado";
        } catch (e) { estado = "error"; error = errorPublicable(e); }
      }
      resultados.push({ grupo, estado, ...(error ? { error } : {}) });
      ponerFila(fila.id, (f) => { f.resultados = resultados; });
      if (!cerrando && grupo !== plan.grupos.at(-1)) await (opciones.esperar || esperar)(cfg.DIFUSION_PAUSA_MS);
    }
    ponerFila(fila.id, (f) => { f.estado = "terminada"; f.fin = Date.now(); });
    const total = (estado) => resultados.filter((r) => r.estado === estado).length;
    return send("Difusión terminada: " + total("enviado") + " enviados, " + total("error") +
      " con error y " + total("excluido") + " excluidos.");
  } catch (error) {
    if (fila) {
      try { ponerFila(fila.id, (f) => { f.estado = "error"; f.fin = Date.now(); f.error = errorPublicable(error); }); } catch {}
    }
    return send("❌ Difusión detenida por un fallo de registro o ejecución. No se reintenta automáticamente.");
  } finally { ejecutando = false; }
}

function detenerDifusiones() { cerrando = true; pendientes.clear(); }

module.exports = { registro, manejarDifusion, detenerDifusiones };
