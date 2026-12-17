"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { analizarEncuesta, manejarEncuesta } = require("../commands/comunidad/encuestas");
const grupo = "123@g.us";
const privado = "570001234567@s.whatsapp.net";
const ejemplo = "!encuesta ¿Qué jugamos? | Trivia | Adivina";

const invalidas = [
  ["sin argumentos", "!encuesta", /Uso/],
  ["solo pregunta", "!encuesta ¿Qué jugamos?", /Uso/],
  ["sin pregunta", "!encuesta | A | B", /Uso/],
  ["solo una opción", "!encuesta Pregunta | A", /2 a 8/],
  ["nueve opciones", "!encuesta Pregunta | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9", /2 a 8/],
  ["opción intermedia vacía", "!encuesta Pregunta | A | | B", /vacía/],
  ["opción final vacía", "!encuesta Pregunta | A | B |", /vacía/],
  ["opción inicial vacía", "!encuesta Pregunta | | A | B", /vacía/],
  ["duplicado por mayúsculas", "!encuesta Pregunta | SÍ | sí", /distintas/],
  ["duplicado por Unicode", "!encuesta Pregunta | café | cafe\u0301", /distintas/],
  ["duplicado por espacios", "!encuesta Pregunta | Muy bien | Muy  bien", /distintas/],
  ["duplicado por selector emoji", "!encuesta Pregunta | ☕ | ☕\ufe0f", /distintas/],
  ["duplicado por caracteres de ancho completo", "!encuesta Pregunta | A | Ａ", /distintas/],
  ["opción invisible", "!encuesta Pregunta | A | \u200b", /visible/],
  ["control de dirección", "!encuesta Pregunta | A\u202eBC | D", /visible/],
  ["salto de línea en pregunta", "!encuesta Línea\nOtra | A | B", /una sola línea/],
  ["salto Unicode dentro de opción", "!encuesta Pregunta | A\u2028B | C", /una sola línea/],
  ["pregunta supera 200 caracteres", "!encuesta " + "ñ".repeat(201) + " | A | B", /200 caracteres/],
  ["opción supera 80 caracteres", "!encuesta Pregunta | A | " + "🎶".repeat(81), /80 caracteres/],
  ["entrada total sobredimensionada", "!encuesta " + "a".repeat(2001) + " | A | B", /larga/]
];

for (const [caso, text, error] of invalidas) {
  test("rechaza " + caso + " sin publicar encuesta", async () => {
    const salida = [];
    await manejarEncuesta({ text, from: grupo, sock: { async sendMessage(destino, payload) { salida.push({ destino, payload }); } } });
    assert.equal(salida.length, 1);
    assert.equal(salida[0].destino, grupo);
    assert.deepEqual(Object.keys(salida[0].payload), ["text"]);
    assert.match(salida[0].payload.text, error);
  });
}
test("conserva acentos, mayúsculas y emojis y limita a una selección", () => {
  assert.deepEqual(analizarEncuesta(" !ENCUESTA  ¿Bogotá o Cali? 🎵 | Bogotá | Cali "), {
    poll: { name: "¿Bogotá o Cali? 🎵", values: ["Bogotá", "Cali"], selectableCount: 1 }
  });
});
test("acepta ocho opciones y conserva el orden", () => {
  const values = ["H", "G", "F", "E", "D", "C", "B", "A"];
  assert.deepEqual(analizarEncuesta("!encuesta P|" + values.join("|")).poll.values, values);
});
test("acepta pregunta y opción exactamente en el límite de caracteres", () => {
  const { poll } = analizarEncuesta("!encuesta " + "ñ".repeat(200) + " | A | " + "🎶".repeat(80));
  assert.equal([...poll.name].length, 200);
  assert.equal([...poll.values[1]].length, 80);
});
for (const text of [null, "!encuestas", "!encuestaaa P|A|B", "hola !encuesta P|A|B"]) {
  test("ignora entrada no reconocida: " + JSON.stringify(text), async () => {
    assert.equal(await manejarEncuesta({ text, from: grupo, sock: { sendMessage: () => assert.fail("No debe responder") } }), false);
  });
}
test("envía la encuesta nativa solo al grupo de origen", async () => {
  const salida = [];
  assert.equal(await manejarEncuesta({ text: ejemplo, from: grupo, sock: { async sendMessage(destino, payload) { salida.push({ destino, payload }); } } }), true);
  assert.deepEqual(salida, [{ destino: grupo, payload: { poll: { name: "¿Qué jugamos?", values: ["Trivia", "Adivina"], selectableCount: 1 } } }]);
});
test("en privado solo indica cómo usarla en un grupo", async () => {
  const salida = [];
  await manejarEncuesta({ text: ejemplo, from: privado, sock: { async sendMessage(destino, payload) { salida.push({ destino, payload }); } } });
  assert.equal(salida.length, 1);
  assert.equal(salida[0].destino, privado);
  assert.deepEqual(Object.keys(salida[0].payload), ["text"]);
  assert.match(salida[0].payload.text, /solo funciona dentro de un grupo/);
});
test("un rechazo de WhatsApp se propaga sin reintentar", async () => {
  let intentos = 0;
  const causa = new Error("simulación: grupo no admite el envío");
  await assert.rejects(manejarEncuesta({ text: ejemplo, from: grupo, sock: { async sendMessage() { intentos++; throw causa; } } }), err => err === causa);
  assert.equal(intentos, 1);
});
test("el módulo de Comunidad despacha el comando de un miembro", async () => {
  const { manejar } = require("../commands/comunidad");
  const salida = [];
  assert.equal(await manejar(ejemplo.toLowerCase(), ejemplo, {}, grupo, privado, { async sendMessage(destino, payload) { salida.push({ destino, payload }); } }, {}, false, false), true);
  assert.equal(salida[0].destino, grupo);
  assert.equal(salida[0].payload.poll.selectableCount, 1);
});
test("el Baileys fijado codifica y decodifica la encuesta de voto único", async () => {
  const { generateWAMessageContent, proto } = await import("@whiskeysockets/baileys");
  const mensaje = await generateWAMessageContent(analizarEncuesta(ejemplo), {});
  const decodificado = proto.Message.decode(proto.Message.encode(mensaje).finish());
  const poll = decodificado.pollCreationMessage || decodificado.pollCreationMessageV2 || decodificado.pollCreationMessageV3;
  assert.ok(poll);
  assert.equal(poll.name, "¿Qué jugamos?");
  assert.equal(poll.selectableOptionsCount, 1);
  assert.deepEqual(poll.options.map(o => o.optionName), ["Trivia", "Adivina"]);
});
test("el menú de Grupos anuncia el comando y el voto único", () => {
  const { generarMenu } = require("../utils/menuComandos");
  assert.match(generarMenu("grupos"), /!encuesta[^\n]+Un voto por persona/);
});
