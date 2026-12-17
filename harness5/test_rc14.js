// Codificación y generación con la dependencia real. No crea un socket.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { crearRegistroAlbumes, ambitoAlbum } = require("../utils/antifloodAlbumes");
const { prepararMensaje } = require("../utils/mensajeWhatsApp");
const { contieneLink } = require("../utils/helpers");

async function principal() {
  const entrada = require.resolve("@whiskeysockets/baileys");
  const paquete = JSON.parse(fs.readFileSync(path.join(path.dirname(entrada), "../package.json"), "utf8"));
  assert.equal(paquete.version, "7.0.0-rc14");
  const { proto, generateWAMessageContent, generateWAMessageFromContent } = await import("@whiskeysockets/baileys");
  const chat = "120363000000000000@g.us", actor = "15550000001@s.whatsapp.net";
  const ambito = ambitoAlbum(chat, actor);
  const trasRed = (msg) => proto.WebMessageInfo.decode(proto.WebMessageInfo.encode(msg).finish());
  const base = (id, message) => ({ key: { id, remoteJid: chat, participant: actor, fromMe: false }, message });

  for (const cantidad of [7, 10, 25, 30]) {
    const registro = crearRegistroAlbumes();
    const payload = await generateWAMessageContent({ album: { expectedImageCount: cantidad, expectedVideoCount: 0 } }, {});
    const remitido = generateWAMessageFromContent(chat, payload, { userJid: actor, messageId: "ALBUM" + cantidad });
    assert.equal(remitido.key.fromMe, true);
    assert.equal(remitido.participant, actor);
    const raiz = trasRed(base(remitido.key.id, remitido.message));
    assert.equal(raiz.key.fromMe, false);
    const recibido = prepararMensaje(raiz.message);
    assert.equal(recibido.album.expectedImageCount, cantidad);
    assert.ok(registro.registrar(ambito, raiz.key.id, recibido.album, 100));
    for (let i = 0; i < cantidad; i++) {
      const modelo = base("MEDIA" + cantidad + "-" + i, { imageMessage: { mimetype: "image/jpeg" } });
      const llave = i === 1 ? proto.MessageKey.create({ ...remitido.key, participant: actor }) : remitido.key;
      const media = await generateWAMessageContent({ forward: modelo, albumParentKey: llave }, {});
      const imagen = trasRed(base(modelo.key.id, media));
      const normal = prepararMensaje(imagen.message);
      assert.equal(normal.asociacion.parentMessageKey.fromMe, true);
      assert.equal(normal.asociacion.parentMessageKey.remoteJid, chat);
      assert.equal(normal.asociacion.parentMessageKey.participant, i === 1 ? actor : null);
      assert.equal(normal.asociacion.messageIndex, null);
      // Los primeros hijos llegan separados por más de una ventana normal de flood.
      assert.ok(registro.consumir(ambito, imagen.key, chat, actor, normal, 100 + Math.min(i + 1, 5) * 12000));
    }
    console.log("PASS Baileys rc14 real: álbum " + cantidad + ", llaves y asociación de generador y Protobuf");
  }

  const visibles = [
    { requestPaymentMessage: { noteMessage: { conversation: "https://example.invalid" } } },
    { sendPaymentMessage: { noteMessage: { conversation: "https://example.invalid" } } },
    { pollResultSnapshotMessage: { pollVotes: [{ optionName: "https://example.invalid" }] } },
    { richResponseMessage: { submessages: [{ messageText: "https://example.invalid" }] } },
    { botInvokeMessage: { message: { conversation: "https://example.invalid" } } },
    { limitSharingMessage: { message: { conversation: "https://example.invalid" } } },
    { imageMessage: { contextInfo: { externalAdReply: { sourceUrl: "https://example.invalid" } } } },
    { stickerPackMessage: { packDescription: "https://example.invalid" } },
  ];
  for (const [i, mensaje] of visibles.entries()) {
    const recibido = prepararMensaje(trasRed(base("T" + i, mensaje)).message);
    assert.equal(recibido.texto, "");
    assert.ok(contieneLink(recibido.textoProteccion), Object.keys(mensaje)[0]);
  }
  assert.equal(prepararMensaje(trasRed(base("C", { callLogMesssage: { durationSecs: 5 } })).message), null);
  console.log("PASS Baileys rc14 real: campos estructurados conservados tras codificación y evento de llamada excluido");
  const capas = ["ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2", "documentWithCaptionMessage"];
  const anidar = (profundidad, payload) => {
    for (let i = 0; i < profundidad; i++) payload = { [capas[i % capas.length]]: { message: payload } };
    return payload;
  };
  for (const profundidad of [12, 13]) {
    const url = prepararMensaje(trasRed(base("D" + profundidad, anidar(profundidad, { conversation: "https://example.invalid" }))).message);
    assert.ok(contieneLink(url.textoProteccion));
    assert.equal(url.texto, profundidad === 12 ? "https://example.invalid" : "");
    assert.equal(prepararMensaje(trasRed(base("C" + profundidad,
      anidar(profundidad, { reactionMessage: { text: "👍" } }))).message), null);
    console.log("PASS Baileys rc14 real: inspección a profundidad " + profundidad + " y exclusión de reacciones");
  }
}

principal().catch((error) => { console.error("FAIL Baileys rc14 real", error); process.exitCode = 1; });
