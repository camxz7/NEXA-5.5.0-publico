"use strict";

const COMANDO = /^!encuesta(?=$|\s)/iu;
const MAX_PREGUNTA = 200;
const MAX_OPCION = 80;
const MAX_OPCIONES = 8;
const MAX_ENTRADA = 2000;
const USO = "📊 Uso: !encuesta ¿Qué jugamos? | Trivia | Adivina";
const NO_GRUPO = "📊 Este comando solo funciona dentro de un grupo.";
const longitud = (s) => Array.from(s).length;
const caracteresNoPermitidos = /[\p{Cc}\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u;
const claveOpcion = (s) => s.normalize("NFKC").replace(/[\p{Cf}\ufe0e\ufe0f]/gu, "").replace(/\s+/gu, " ").trim().toLowerCase();

function analizarEncuesta(text) {
  if (typeof text !== "string") return null;
  const entrada = text.trimStart();
  if (!COMANDO.test(entrada)) return null;
  if (entrada.length > MAX_ENTRADA) return { error: "❌ Encuesta demasiado larga." };
  const [name, ...values] = entrada.replace(COMANDO, "").split("|").map(p => p.trim().normalize("NFC"));
  if (!name || values.length === 0) return { error: USO };
  if (values.length < 2 || values.length > MAX_OPCIONES) return { error: "❌ Incluye de 2 a 8 opciones." };
  if (values.some(v => !v)) return { error: "❌ Ninguna opción puede estar vacía." };
  if ([name, ...values].some(v => caracteresNoPermitidos.test(v) || !claveOpcion(v))) {
    return { error: "❌ Escribe la pregunta y cada opción en una sola línea, con texto visible." };
  }
  if (longitud(name) > MAX_PREGUNTA) return { error: "❌ La pregunta admite hasta 200 caracteres." };
  if (values.some(v => longitud(v) > MAX_OPCION)) return { error: "❌ Cada opción admite hasta 80 caracteres." };
  if (new Set(values.map(claveOpcion)).size !== values.length) return { error: "❌ Las opciones deben ser distintas." };
  return { poll: { name, values, selectableCount: 1 } };
}

async function manejarEncuesta({ text, from, sock }) {
  const resultado = analizarEncuesta(text);
  if (!resultado) return false;
  if (!from.endsWith("@g.us")) {
    await sock.sendMessage(from, { text: NO_GRUPO });
    return true;
  }
  if (resultado.error) {
    await sock.sendMessage(from, { text: resultado.error });
    return true;
  }
  // No se leen ni se guardan votos en Nexa. WhatsApp muestra el resultado.
  // Si falla el envío, el despachador informa el error; no se reintenta.
  await sock.sendMessage(from, { poll: resultado.poll });
  return true;
}

module.exports = { analizarEncuesta, manejarEncuesta };
