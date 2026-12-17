"use strict";

const { informarFalloComando } = require("../../utils/errores");
const MAX_BYTES_QR = 512;
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const PISTA = "Uso: !qr texto o enlace. Ejemplo: !qr https://ejemplo.com";

async function generarCodigoQR(contenido) {
  const QR = require("qrcode");
  return QR.toBuffer(contenido, { type: "png", errorCorrectionLevel: "M", margin: 4, scale: 8 });
}

async function manejarQR({ text, from, sock, generar = generarCodigoQR }) {
  const original = String(text ?? "").trimStart();
  const comando = /^!qr(?=$|[\s:])(?:[ \t]*:[ \t]*|\s+)?/i.exec(original);
  if (!comando) return false;
  const texto = original.slice(comando[0].length).trim();
  if (!texto) {
    await sock.sendMessage(from, { text: PISTA, linkPreview: null });
    return true;
  }
  if (Buffer.byteLength(texto, "utf8") > MAX_BYTES_QR) {
    await sock.sendMessage(from, { text: "❌ El contenido es demasiado largo para este QR. Usa máximo 512 bytes de texto.", linkPreview: null });
    return true;
  }

  let imagen;
  try {
    imagen = await generar(texto);
    if (!Buffer.isBuffer(imagen) || imagen.length <= PNG.length || !imagen.subarray(0, PNG.length).equals(PNG)) {
      throw new Error("PNG inválido");
    }
  } catch {
    const ref = informarFalloComando("!qr", "generacion", null, { codigo: "QR_GENERACION_FALLIDA" });
    await sock.sendMessage(from, { text: "❌ No pude generar el código QR. (ref " + ref + ")" });
    return true;
  }
  await sock.sendMessage(from, { image: imagen, mimetype: "image/png", caption: "📱 Código QR de Nexa" });
  return true;
}

module.exports = { manejarQR, generarCodigoQR, MAX_BYTES_QR };
