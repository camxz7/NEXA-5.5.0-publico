const { claveCuota, coincide } = require("./jid");
const { identidadChatPrivado } = require("./chatPrivado");

const MAX_ELEMENTOS = 30;
const MAX_POR_ACTOR_CHAT = 4;
const MAX_TOTAL = 2048;
const INACTIVIDAD_MS = 30000;
const VIGENCIA_MS = 120000;

const identidad = (jid) => identidadChatPrivado(jid, jid) || jid;
const ambitoAlbum = (chat, actor) => JSON.stringify([chat, claveCuota(identidad(actor))]);

function crearRegistroAlbumes(ventana = 10000) {
  const ambitos = new Map();
  const rafagas = new Map();
  let total = 0;
  let ultimaLimpieza = -Infinity;

  function retirarVencidos(ambito, planes, ahora) {
    for (const [id, plan] of planes) {
      if (plan.vence <= ahora || plan.limite <= ahora) {
        planes.delete(id);
        total--;
      }
    }
    if (!planes.size) ambitos.delete(ambito);
  }

  function registrar(ambito, id, album, ahora) {
    const image = album.expectedImageCount ?? 0;
    const video = album.expectedVideoCount ?? 0;
    if (typeof id !== "string" || !id || ![image, video].every((n) => Number.isSafeInteger(n) && n >= 0) ||
        image + video < 2 || image + video > MAX_ELEMENTOS) return false;
    const planes = ambitos.get(ambito) || new Map();
    retirarVencidos(ambito, planes, ahora);
    const activa = rafagas.get(ambito);
    if (planes.has(id) || planes.size >= MAX_POR_ACTOR_CHAT || (activa?.id === id && activa.vence > ahora)) return false;
    if (total >= MAX_TOTAL && ahora - ultimaLimpieza >= 1000) limpiar(ahora);
    if (total >= MAX_TOTAL) return false;
    planes.set(id, { image, video, cantidad: image + video, indices: new Set(), hijos: new Set(),
      vence: ahora + INACTIVIDAD_MS, limite: ahora + VIGENCIA_MS });
    ambitos.set(ambito, planes);
    total++;
    return true;
  }

  function consumir(ambito, key, chat, actor, recibido, ahora) {
    const { asociacion, claseAlbum } = recibido;
    if (!claseAlbum || ![1, "MEDIA_ALBUM"].includes(asociacion?.associationType)) return false;
    const padre = asociacion.parentMessageKey;
    // Baileys copia la llave desde el emisor. fromMe es relativo a ese emisor.
    if (typeof key.id !== "string" || !key.id || typeof padre?.id !== "string" || !padre.id ||
        padre.id === key.id || padre.remoteJid !== chat || typeof padre.fromMe !== "boolean" ||
        (padre.participant && !coincide(identidad(padre.participant), identidad(actor)))) return false;
    const planes = ambitos.get(ambito);
    if (!planes) return false;
    retirarVencidos(ambito, planes, ahora);
    const plan = planes.get(padre.id);
    if (!plan || plan[claseAlbum] <= 0 || plan.hijos.has(key.id)) return false;
    // En rc14 la relación proviene del emisor. Una sola ráfaga recibe el trato de álbum.
    const activa = rafagas.get(ambito);
    if (activa && activa.vence > ahora && activa.id !== padre.id) return false;
    if (!activa && rafagas.size >= MAX_TOTAL) {
      if (ahora - ultimaLimpieza >= 1000) limpiar(ahora);
      if (rafagas.size >= MAX_TOTAL) return false;
    }
    const indice = asociacion.messageIndex;
    if (indice != null) {
      if (!Number.isInteger(indice) || indice < 0 || indice >= plan.cantidad || plan.indices.has(indice)) return false;
      plan.indices.add(indice);
    }
    plan.hijos.add(key.id);
    rafagas.set(ambito, { id: padre.id, vence: ahora + ventana });
    plan[claseAlbum]--;
    if (plan.image + plan.video === 0) {
      planes.delete(padre.id);
      total--;
      if (!planes.size) ambitos.delete(ambito);
    } else plan.vence = ahora + INACTIVIDAD_MS;
    return true;
  }

  function limpiar(ahora) {
    ultimaLimpieza = ahora;
    for (const [ambito, planes] of ambitos) retirarVencidos(ambito, planes, ahora);
    for (const [ambito, rafaga] of rafagas) if (rafaga.vence <= ahora) rafagas.delete(ambito);
  }

  return { registrar, consumir, limpiar };
}

module.exports = { crearRegistroAlbumes, ambitoAlbum, MAX_ELEMENTOS };
