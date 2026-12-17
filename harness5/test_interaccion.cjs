"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { manejarInteraccion } = require("../commands/comunidad/interaccion");
const grupo = "12056-987@g.us";
const dm = "570009990000@s.whatsapp.net";
const lid = "12345@lid";

function sockCaptura() {
  const envios = [];
  return {
    envios,
    async sendMessage(destino, payload) { envios.push({ destino, payload }); }
  };
}

async function ejecutar(text, from = grupo, azar = () => 0) {
  const sock = sockCaptura();
  const manejado = await manejarInteraccion({ text, from, sock, azar });
  assert.equal(sock.envios.length, manejado ? 1 : 0);
  if (!manejado) return false;
  const [{ destino, payload }] = sock.envios;
  assert.equal(destino, from);
  assert.deepEqual(Object.keys(payload), ["text"]);
  return payload.text;
}

const equipos = "!armarequipos 2 | Ana | Julián | Sara | Juan";
const elige = "!eligeopcion Película | Música | Trivia";

const interacciones = [
  {
    cmd: "rompehielo", ejemplo: "!rompehielo", resultado: /Rompehielo/,
    casos: [
      ["general por defecto", "!rompehielo", /habilidad/],
      ["general explícito", "!rompehielo general", /habilidad/],
      ["música con tilde", "!rompehielo música", /canción/],
      ["musica sin tilde", "!rompehielo musica", /canción/],
      ["juegos", "!rompehielo juegos", /videojuego/],
      ["espacios y mayúsculas", "  !ROMPEHIELO    MÚSICA ", /canción/],
      ["última pregunta de la lista", "!rompehielo juegos", /personaje/, undefined, n => n - 1],
      ["tema desconocido", "!rompehielo terror", /Elige general/],
      ["más de un tema", "!rompehielo juegos musica", /Elige general/],
      ["no toma propiedades heredadas", "!rompehielo constructor", /Elige general/],
      ["bloquea salto de línea", "!rompehielo juegos\ngeneral", /una sola línea/],
      ["bloquea dirección Unicode", "!rompehielo mu\u202esica", /una sola línea/],
      ["bloquea entrada enorme", "!rompehielo " + "x".repeat(1501), /larga/]
    ]
  },
  {
    cmd: "armarequipos", ejemplo: equipos, resultado: /Equipos al azar/,
    casos: [
      ["reparte todos y conserva acentos", equipos, /Equipo 1: Julián · Juan\nEquipo 2: Sara · Ana/],
      ["equipos impares no difieren por más de uno", equipos + " | José", /Equipo 1: Julián · Juan · Ana\nEquipo 2: Sara · José/],
      ["admite seis equipos de una persona", "!armarequipos 6 | A|B|C|D|E|F", /Equipo 6: A$/],
      ["la mezcla puede conservar orden", equipos, /Equipo 1: Ana · Sara\nEquipo 2: Julián · Juan/, undefined, n => n - 1],
      ["sin lista", "!armarequipos 2", /Uso/],
      ["sin argumentos", "!armarequipos", /Uso/],
      ["cero equipos", "!armarequipos 0 | A | B", /entre 2 y 6/],
      ["siete equipos", "!armarequipos 7 | A | B", /entre 2 y 6/],
      ["cantidad decimal", "!armarequipos 2.5 | A | B", /entero/],
      ["faltan personas", "!armarequipos 3 | A | B", /al menos una persona/],
      ["solo una persona", "!armarequipos 2 | A", /2 a 24/],
      ["nombre vacío", "!armarequipos 2 | A | | B", /visibl/],
      ["nombre solo con puntuación", "!armarequipos 2 | .. | B", /visibl/],
      ["duplicados por acento", "!armarequipos 2 | Julián | julian", /distintas/],
      ["duplicados por espacios", "!armarequipos 2 | Ana María | Ana   María", /distintas/],
      ["acepta 24 nombres", "!armarequipos 6 | " + Array.from({length:24}, (_, i) => "P" + i).join("|"), /Equipo 6:/],
      ["rechaza 25 nombres", "!armarequipos 6 | " + Array.from({length:25}, (_, i) => "P" + i).join("|"), /2 a 24/],
      ["rechaza nombre de 33 caracteres", "!armarequipos 2 | " + "ñ".repeat(33) + " | B", /32 caracteres/],
      ["rechaza mención", "!armarequipos 2 | @Ana | B", /sin menciones/],
      ["rechaza enlace", "!armarequipos 2 | ejemplo.com | B", /sin menciones/],
      ["rechaza salto de línea", "!armarequipos 2 | A\nA | B", /una sola línea/]
    ]
  },
  {
    cmd: "eligeopcion", ejemplo: elige, resultado: /Salió:/,
    casos: [
      ["omite espacios sin perder mayúsculas", " !ELIGEOPCION   Película |   Música  ", /Salió: Película$/],
      ["puede elegir la segunda opción", elige, /Salió: Música$/, undefined, () => 1],
      ["puede elegir la última opción", elige, /Salió: Trivia$/, undefined, n => n - 1],
      ["permite emoji visible", "!eligeopcion 🎵 | ¡Lectura!", /Salió: 🎵$/],
      ["sin argumentos", "!eligeopcion", /Uso/],
      ["sin separador", "!eligeopcion A", /Uso/],
      ["opción vacía", "!eligeopcion A || B", /visibl/],
      ["opción final vacía", "!eligeopcion A | B |", /visibl/],
      ["opción solo con puntuación", "!eligeopcion A | ...", /visibl/],
      ["opciones repetidas por mayúsculas", "!eligeopcion Café | CAFÉ", /distintas/],
      ["opciones repetidas por forma Unicode", "!eligeopcion Café | Cafe\u0301", /distintas/],
      ["opciones repetidas por selector de emoji", "!eligeopcion ☕ | ☕\ufe0f", /distintas/],
      ["opciones repetidas por ancho completo", "!eligeopcion A | Ａ", /distintas/],
      ["admite 12 opciones", "!eligeopcion " + Array.from({length:12}, (_, i) => "O" + i).join("|"), /Salió: O0$/],
      ["rechaza 13 opciones", "!eligeopcion " + Array.from({length:13}, (_, i) => "O" + i).join("|"), /2 a 12/],
      ["admite opción exactamente en límite", "!eligeopcion " + "🎵".repeat(50) + " | B", /Salió: 🎵/],
      ["rechaza más de 50 puntos de código", "!eligeopcion " + "🎵".repeat(51) + " | B", /50 caracteres/],
      ["rechaza URL", "!eligeopcion https://example.invalid | B", /sin menciones/],
      ["rechaza texto que comienza como comando", "!eligeopcion !anuncio hola | B", /sin menciones/],
      ["rechaza menciones de ancho completo", "!eligeopcion ＠Ana | B", /sin menciones/],
      ["rechaza separador de línea Unicode", "!eligeopcion A\u2028B | C", /una sola línea/]
    ]
  }
];

for (const { cmd, ejemplo, resultado, casos } of interacciones) {
  for (const [nombre, text, respuesta, from, azar] of casos) {
    test(cmd + " · " + nombre, async () => assert.match(await ejecutar(text, from, azar), respuesta));
  }

  for (const [etiqueta, from] of [["grupo", grupo], ["chat privado", dm], ["privado LID", lid]]) {
    test(cmd + " · Comunidad despacha como usuario público en " + etiqueta, async () => {
      const sock = sockCaptura();
      const { manejar } = require("../commands/comunidad");
      assert.equal(await manejar(ejemplo.toLowerCase(), ejemplo, {}, from, dm, sock, {}, false, false), true);
      assert.equal(sock.envios.length, 1);
      assert.equal(sock.envios[0].destino, from);
      assert.deepEqual(Object.keys(sock.envios[0].payload), ["text"]);
      assert.match(sock.envios[0].payload.text, resultado);
    });
  }

  test(cmd + " · conserva comandos con nombres similares", async () => {
    assert.equal(await ejecutar("!" + cmd + "extra"), false);
    assert.equal(await ejecutar("hola !" + cmd), false);
  });

  test(cmd + " · no envía a canales ni estados", async () => {
    assert.equal(await ejecutar(ejemplo, "12345@newsletter"), false);
    assert.equal(await ejecutar(ejemplo, "status@broadcast"), false);
  });

  test(cmd + " · falla de envío se propaga sin reintento", async () => {
    let intentos = 0;
    const fallo = new Error("Simulación de fallo único");
    await assert.rejects(manejarInteraccion({ text: ejemplo, from: grupo, sock: { async sendMessage() { intentos++; throw fallo; } } }), fallo);
    assert.equal(intentos, 1);
  });

  test(cmd + " · tiene instrucciones en el menú público y no muestra panel Owner", () => {
    const { leerMenu, generarMenu } = require("../utils/menuComandos");
    assert.equal(leerMenu("!menú interacción").seccion, "participar");
    assert.match(generarMenu(""), /!menu participar/);
    assert.match(generarMenu("participar"), new RegExp("!" + cmd));
    assert.doesNotMatch(generarMenu("participar"), /!panel/);
  });

  test(cmd + " · texto de salida pasa por el codec real de Baileys", async () => {
    const { generateWAMessageContent, proto } = await import("@whiskeysockets/baileys");
    const original = await ejecutar(ejemplo);
    const generado = await generateWAMessageContent({ text: original }, {});
    const decodificado = proto.Message.decode(proto.Message.encode(generado).finish());
    assert.equal(decodificado.extendedTextMessage?.text ?? decodificado.conversation, original);
  });
}

test("un mensaje de texto normal no se consume ni se reenvía", async () => {
  assert.equal(await ejecutar("Podemos hacer equipos"), false);
  assert.equal(await ejecutar(null), false);
});

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

test("los tres comandos pasan por messages.upsert y respetan permisos y duplicados", () => {
  const raiz = path.resolve(__dirname, "..");
  const temporal = fs.mkdtempSync(path.join(os.tmpdir(), "nexa55-interaccion-"));
  try {
    for (const nombre of ["index.js", "commands", "utils", "config", "cache", "database", "middlewares", "providers"]) {
      fs.cpSync(path.join(raiz, nombre), path.join(temporal, nombre), {
        recursive: true,
        filter: (origen) => fs.lstatSync(origen).isDirectory() || /\.(?:js|txt)$/.test(origen)
      });
    }
    fs.symlinkSync(path.join(raiz, "node_modules"), path.join(temporal, "node_modules"), "junction");
    const programa = `
      const assert = require("node:assert/strict");
      const Module = require("node:module");
      const baileys = require(process.argv[1]);
      const cargar = Module._load;
      Module._load = function (id, ...args) {
        return id === "@whiskeysockets/baileys" ? baileys : cargar.call(this, id, ...args);
      };
      const { startBot } = require("./index");
      const dbm = require("./database/dbManager");
      async function verificar() {
        await startBot();
        const notificar = baileys.__h["messages.upsert"];
        const miembro = "222@s.whatsapp.net";
        const casos = JSON.parse(process.argv[2]);
        for (const [i, { ejemplo, resultado }] of casos.entries()) {
          const grupo = "1206" + i + "@g.us";
          const restringido = "1207" + i + "@g.us";
          dbm.saveGrupo(restringido, { ...dbm.getGrupo(restringido), adminsOnly: true });
          function mensaje(jid, id) {
            const key = { remoteJid: jid, id, fromMe: false };
            if (jid.endsWith("@g.us")) key.participant = miembro;
            return { key, message: { conversation: ejemplo } };
          }
          for (const [j, jid] of [grupo, (40000 + i) + "@s.whatsapp.net"].entries()) {
            const original = mensaje(jid, "OK" + i + j);
            const antes = baileys.__out.length;
            await notificar({ type: "notify", messages: [original] });
            assert.equal(baileys.__out.length, antes + 1);
            assert.equal(baileys.__out[antes].jid, jid);
            assert.match(baileys.__out[antes].c.text, new RegExp(resultado));
            await notificar({ type: "notify", messages: [original] });
            assert.equal(baileys.__out.length, antes + 1);
          }
          const antes = baileys.__out.length;
          await notificar({ type: "notify", messages: [mensaje(restringido, "NO" + i)] });
          assert.deepEqual(baileys.__out.slice(antes), [{ jid: restringido, c: { delete: mensaje(restringido, "NO" + i).key } }]);
          await new Promise(resolve => setTimeout(resolve, 15));
        }
        console.log("EVENTOS_OK");
      }
      verificar().catch(error => { console.error(error); process.exit(1); });`;
    const stub = path.join(__dirname, "stubs", "@whiskeysockets", "baileys", "index.js");
    const datos = interacciones.map(({ ejemplo, resultado }) => ({ ejemplo, resultado: resultado.source }));
    const ejecucion = spawnSync(process.execPath, ["-e", programa, stub, JSON.stringify(datos)], {
      cwd: temporal, encoding: "utf8", timeout: 15000,
      env: { PATH: process.env.PATH, HOME: temporal, COOLDOWN_MS: "1" }
    });
    assert.ifError(ejecucion.error);
    assert.equal(ejecucion.status, 0, ejecucion.stdout + ejecucion.stderr);
    assert.match(ejecucion.stdout, /EVENTOS_OK/);
  } finally {
    fs.rmSync(temporal, { recursive: true, force: true });
  }
});
