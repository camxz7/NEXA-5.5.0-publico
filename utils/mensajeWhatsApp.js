const { identidadChatPrivado } = require("./chatPrivado");
const { indexarParticipantes } = require("./jid");

function participantesEvento(participantes) {
  if (!Array.isArray(participantes)) return [];
  indexarParticipantes(participantes);
  const ids = new Set();
  for (const p of participantes) {
    const id = typeof p === "string" ? p : p?.id;
    const canon = identidadChatPrivado(id, id);
    if (canon) ids.add(canon);
  }
  return [...ids];
}

const envoltorios = [
  "ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2", "viewOnceMessageV2Extension",
  "documentWithCaptionMessage", "groupMentionedMessage", "deviceSentMessage",
  "associatedChildMessage", "groupStatusMessage", "groupStatusMessageV2", "statusMentionMessage",
  "groupStatusMentionMessage", "commentMessage", "questionMessage", "questionReplyMessage",
  "pollCreationMessageV4", "eventCoverImage", "lottieStickerMessage", "botForwardedMessage",
  "botInvokeMessage", "limitSharingMessage",
];
const soloModeracion = new Set(envoltorios.slice(6));
const eventos = ["reactionMessage", "encReactionMessage", "protocolMessage", "editedMessage",
  "pollUpdateMessage", "keepInChatMessage", "pinInChatMessage"];
const resultadosEncuesta = ["pollResultSnapshotMessage", "pollResultSnapshotMessageV3"];
const encuestas = ["pollCreationMessage", "pollCreationMessageV2", "pollCreationMessageV3", "pollCreationMessageV5"];
const tipos = [
  "conversation", "extendedTextMessage", "imageMessage", "videoMessage", "ptvMessage",
  "documentMessage", "audioMessage", "stickerMessage", "stickerPackMessage", "locationMessage",
  "liveLocationMessage", "contactMessage", "contactsArrayMessage", "groupInviteMessage", "requestPhoneNumberMessage",
  "newsletterAdminInviteMessage", "newsletterFollowerInviteMessageV2", "eventMessage",
  "scheduledCallCreationMessage", "questionResponseMessage", "buttonsMessage", "buttonsResponseMessage",
  "listMessage", "listResponseMessage", "interactiveMessage", "interactiveResponseMessage",
  "templateMessage", "templateButtonReplyMessage", "highlyStructuredMessage",
  "productMessage", "orderMessage", "invoiceMessage", "requestPaymentMessage", "sendPaymentMessage",
  "paymentInviteMessage", "richResponseMessage", ...encuestas,
];

const PROFUNDIDAD_COMANDOS = 12;
const PROFUNDIDAD_INSPECCION = 32;

function desenvolver(original) {
  let contenido = original;
  let comandos = true, asociacion;
  for (let i = 0; contenido && i <= PROFUNDIDAD_INSPECCION; i++) {
    if (contenido.editedMessage) return null;
    if (eventos.some((tipo) => contenido[tipo] != null)) comandos = false;
    asociacion = contenido.messageContextInfo?.messageAssociation || asociacion;
    const tipo = envoltorios.find((nombre) => contenido[nombre]?.message);
    if (!tipo) return { contenido, comandos, asociacion };
    if (i >= PROFUNDIDAD_COMANDOS || soloModeracion.has(tipo)) comandos = false;
    contenido = contenido[tipo].message;
  }
  return contenido ? { incompleto: true } : null;
}

function contenidoMensaje(mensaje) { return desenvolver(mensaje)?.contenido || {}; }
const lista = (v) => Array.isArray(v) ? v : [];

function camposVCard(vcard) {
  if (typeof vcard !== "string") return [];
  return vcard.replace(/\r?\n[ \t]/g, "").split(/\r?\n/).flatMap((linea) => {
    const campo = /^(?:[\w-]+\.)?(?:FN|N|ORG|TITLE|NOTE|URL)(?:;[^:]*)?:(.*)$/iu.exec(linea)?.[1];
    return campo ? [campo.replace(/\\n/gi, " ")] : [];
  });
}

function textosVisibles(m, inspeccion, incluirNota = true) {
  const partes = [];
  const agregar = (...valores) => {
    for (const valor of valores) if (typeof valor === "string" && valor) partes.push(valor);
  };
  const adjunto = (v) => agregar(v?.imageMessage?.caption, v?.videoMessage?.caption,
    v?.ptvMessage?.caption, v?.documentMessage?.caption, v?.documentMessage?.title,
    v?.documentMessage?.fileName);
  agregar(m.conversation, m.extendedTextMessage?.text, m.extendedTextMessage?.matchedText,
    m.extendedTextMessage?.canonicalUrl, m.extendedTextMessage?.title, m.extendedTextMessage?.description,
    m.locationMessage?.name, m.locationMessage?.address,
    m.locationMessage?.comment, m.locationMessage?.url, m.liveLocationMessage?.caption,
    m.contactsArrayMessage?.displayName,
    m.groupInviteMessage?.groupName, m.groupInviteMessage?.caption, m.eventMessage?.name,
    m.eventMessage?.description, m.eventMessage?.joinLink, m.eventMessage?.location?.name,
    m.eventMessage?.location?.address, m.eventMessage?.location?.comment, m.eventMessage?.location?.url,
    m.questionResponseMessage?.text,
    m.newsletterAdminInviteMessage?.caption, m.newsletterFollowerInviteMessageV2?.caption,
    m.buttonsResponseMessage?.selectedDisplayText, m.templateButtonReplyMessage?.selectedDisplayText,
    m.listResponseMessage?.title, m.listResponseMessage?.description, m.interactiveResponseMessage?.body?.text,
    m.scheduledCallCreationMessage?.title, m.productMessage?.product?.title,
    m.productMessage?.product?.description, m.productMessage?.product?.url,
    m.productMessage?.body, m.productMessage?.footer, m.stickerPackMessage?.name,
    m.stickerPackMessage?.publisher, m.stickerPackMessage?.caption, m.stickerPackMessage?.packDescription,
    m.orderMessage?.message, m.orderMessage?.orderTitle, m.invoiceMessage?.note);
  adjunto(m);
  for (const c of [m.contactMessage, ...lista(m.contactsArrayMessage?.contacts)]) {
    agregar(c?.displayName);
    for (const campo of camposVCard(c?.vcard)) agregar(campo);
  }
  for (const dato of Object.values(m)) {
    const vista = dato?.contextInfo?.externalAdReply;
    agregar(vista?.title, vista?.body, vista?.sourceUrl);
  }
  for (const tipo of resultadosEncuesta) {
    const resultado = m[tipo];
    agregar(resultado?.name);
    for (const voto of lista(resultado?.pollVotes)) agregar(voto?.optionName);
  }
  for (const parte of lista(m.richResponseMessage?.submessages)) {
    agregar(parte?.messageText, parte?.imageMetadata?.imageText, parte?.imageMetadata?.tapLinkUrl);
  }
  if (incluirNota) {
    for (const nota of [m.requestPaymentMessage?.noteMessage, m.sendPaymentMessage?.noteMessage]) {
      const normal = desenvolver(nota);
      if (normal?.incompleto) inspeccion.incompleto = true;
      if (normal?.contenido) agregar(textosVisibles(normal.contenido, inspeccion, false));
    }
  }
  for (const tipo of encuestas) {
    const encuesta = m[tipo];
    agregar(encuesta?.name);
    for (const opcion of lista(encuesta?.options)) agregar(opcion?.optionName);
  }
  const botones = m.buttonsMessage;
  agregar(botones?.text, botones?.contentText, botones?.footerText);
  adjunto(botones);
  for (const b of lista(botones?.buttons)) agregar(b?.buttonText?.displayText);

  const listado = m.listMessage;
  agregar(listado?.title, listado?.description, listado?.footerText, listado?.buttonText);
  for (const s of lista(listado?.sections)) {
    agregar(s?.title);
    for (const fila of lista(s?.rows)) agregar(fila?.title, fila?.description);
  }

  const interactivo = m.interactiveMessage;
  for (const panel of [interactivo, ...lista(interactivo?.carouselMessage?.cards)]) {
    agregar(panel?.header?.title, panel?.header?.subtitle, panel?.body?.text, panel?.footer?.text);
    adjunto(panel?.header);
    for (const b of lista(panel?.nativeFlowMessage?.buttons)) {
      if (!["cta_url", "cta_copy", "quick_reply"].includes(b?.name) ||
          typeof b.buttonParamsJson !== "string" || b.buttonParamsJson.length > 8192) continue;
      try {
        const datos = JSON.parse(b.buttonParamsJson);
        agregar(datos?.display_text);
        if (b.name === "cta_url") agregar(datos?.url);
      } catch {}
    }
  }

  const hsm = m.highlyStructuredMessage;
  agregar(...lista(hsm?.params).slice(0, 256));
  const t = m.templateMessage || hsm?.hydratedHsm;
  for (const plantilla of [t?.hydratedTemplate, t?.hydratedFourRowTemplate, t?.fourRowTemplate]) {
    agregar(plantilla?.hydratedContentText, plantilla?.hydratedTitleText, plantilla?.hydratedFooterText);
    adjunto(plantilla);
    for (const b of lista(plantilla?.hydratedButtons)) agregar(b?.urlButton?.url, b?.urlButton?.displayText);
  }
  return partes.join("\n");
}

// participantAlt procede de la clave de transporte de Baileys, fuera del contenido.
function indexarParticipanteDeMensaje(key) {
  const id = identidadChatPrivado(key.participant, key.participant);
  const alterno = identidadChatPrivado(key.participantAlt, key.participantAlt);
  if (id && alterno && id.endsWith("@lid") !== alterno.endsWith("@lid")) indexarParticipantes([{ id, jid: alterno }]);
}

function prepararMensaje(original) {
  const normal = desenvolver(original);
  if (!normal) return null;
  if (normal.incompleto) return {
    contenido: {}, texto: "", textoProteccion: "", enlaceNativo: false, incompleto: true,
  };
  const { contenido, comandos, asociacion } = normal;
  const ordinario = tipos.some((tipo) => contenido[tipo] != null) || resultadosEncuesta.some((tipo) => {
    const r = contenido[tipo];
    return Boolean(r?.name || lista(r?.pollVotes).some((voto) => voto?.optionName));
  });
  const album = ordinario ? null : contenido.albumMessage;
  const claseAlbum = contenido.imageMessage ? "image" : contenido.videoMessage ? "video" : null;
  if (!album && !ordinario) return null;
  const texto = comandos && (contenido.conversation || contenido.extendedTextMessage?.text);
  const inspeccion = { incompleto: false };
  const textoProteccion = textosVisibles(contenido, inspeccion);
  return {
    contenido, texto: typeof texto === "string" ? texto : "", textoProteccion, incompleto: inspeccion.incompleto,
    enlaceNativo: Boolean(contenido.groupInviteMessage?.inviteCode || contenido.newsletterFollowerInviteMessageV2?.newsletterJid),
    album: album || null, claseAlbum, asociacion,
  };
}

// Baileys entrega la edición como editedMessage. Algunas versiones exponen el
// protocolo directamente. Una edición jamás pasa por el despachador de comandos.
function prepararEdicion(message) {
  const protocolo = message?.protocolMessage;
  const editado = message?.editedMessage?.message ||
    (protocolo?.type === 14 || protocolo?.type === "MESSAGE_EDIT" ? protocolo.editedMessage : null);
  return editado ? prepararMensaje(editado) : null;
}

module.exports = { participantesEvento, contenidoMensaje, prepararMensaje, prepararEdicion, indexarParticipanteDeMensaje };
