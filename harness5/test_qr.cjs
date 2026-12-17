"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { manejarQR, generarCodigoQR, MAX_BYTES_QR } = require("../commands/multimedia/qr");
const id = "123@s.whatsapp.net";

function chat() {
  const out = [];
  return { out, sock: { sendMessage: async (destino, payload) => out.push({ destino, payload }) } };
}
test("!qr texto devuelve una imagen PNG en el mismo chat sin repetir el contenido", async () => {
  const { out, sock } = chat();
  for (const text of ["!qr Hola, Bogotá ☕", "!QR: https://example.com/a?origen=qr#seccion", "!qr Uno\nDos"]) {
    assert.equal(await manejarQR({ text, from: id, sock }), true);
    assert.equal(out.at(-1).destino, id);
    assert.equal(out.at(-1).payload.mimetype, "image/png");
    assert.equal(out.at(-1).payload.image.subarray(1, 4).toString(), "PNG");
    assert.equal(out.at(-1).payload.caption, "📱 Código QR de Nexa");
  }
});
test("la entrada se queda en memoria y conserva el enlace como texto literal", async () => {
  const { out, sock } = chat();
  const literal = "https://example.invalid/ruta?a=1&b=2";
  let recibida;
  const generar = async (contenido) => { recibida = contenido; return generarCodigoQR(contenido); };
  await manejarQR({ text: "!qr " + literal, from: "prueba@g.us", sock, generar });
  assert.equal(recibida, literal);
  assert.equal(out[0].destino, "prueba@g.us");
});
test("rechaza vacío y exceso de bytes antes de invocar el generador", async () => {
  const { out, sock } = chat();
  const generar = () => assert.fail("No debe generar");
  await manejarQR({ text: "!qr:", from: id, sock, generar });
  assert.match(out.at(-1).payload.text, /Uso:/);
  await manejarQR({ text: "!qr " + "é".repeat(MAX_BYTES_QR / 2 + 1), from: id, sock, generar });
  assert.match(out.at(-1).payload.text, /demasiado largo/);
  await manejarQR({ text: "!qr " + "é".repeat(MAX_BYTES_QR / 2), from: id, sock });
  assert.ok(Buffer.isBuffer(out.at(-1).payload.image));
});
test("no confunde un comando de vinculación ni un comando parecido", async () => {
  const { out, sock } = chat();
  for (const text of ["!qrcode uno", "!vincular", "hola !qr uno"]) {
    assert.equal(await manejarQR({ text, from: id, sock }), false);
  }
  assert.equal(out.length, 0);
});
