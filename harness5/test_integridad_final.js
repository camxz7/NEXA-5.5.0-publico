const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { setImmediate: siguienteTurno } = require("node:timers/promises");
const cfg = require("./config/config");
for (const nombre of ["GROQ", "GROK", "GLM", "GEMINI", "HF", "GENIUS"]) cfg[nombre + "_KEY"] = "CLAVE_FICTICIA";
const { validarDB, loadDB, saveDB } = require("./database/db");
const dbm = require("./database/dbManager");
const b = require("@whiskeysockets/baileys");
const casos = [];
const caso = (nombre, ejecutar) => casos.push([nombre, ejecutar]);

function aplazar() {
  let resolver;
  const promesa = new Promise((r) => { resolver = r; });
  return { promesa, resolver };
}

const remoto = [
  ["Groq texto", () => require("./providers/groq").llamar("pregunta sintética", 50), "json"],
  ["Grok texto", () => require("./providers/grok").llamar("pregunta sintética", 50), "json"],
  ["GLM texto", () => require("./providers/glm").llamar("pregunta sintética", 50), "json"],
  ["Gemini texto", () => require("./providers/gemini").llamar("pregunta sintética", 50), "json"],
  ["Gemini imagen", () => require("./providers/gemini").generarImagen("figura sintética"), "json"],
  ["Gemini error HTTP", () => require("./providers/gemini").llamar("pregunta sintética", 50), "text", 400],
  ["Hugging Face imagen", () => require("./providers/huggingface").generarImagen("figura sintética"), "arrayBuffer"],
  ["Hugging Face en espera", () => require("./providers/huggingface").generarImagen("figura sintética"), "json", 503],
  ["Genius", () => require("./providers/genius").buscarCancion("tema sintético"), "json"],
  ["IA de juegos y sus alternativas", async () => {
    const previa = cfg.GEMINI_KEY;
    cfg.GEMINI_KEY = "";
    try { await require("./commands/juegos/ia").consultarIA("pregunta sintética", "instrucción", "551@s.whatsapp.net", true); }
    finally { cfg.GEMINI_KEY = previa; }
  }, "json", 200, 3],
];

for (const [nombre, consultar, cuerpo, status = 200, esperados = 1] of remoto) {
  caso(nombre + " mantiene el timeout hasta terminar de leer el cuerpo HTTP", async () => {
    const inicial = { fetch: global.fetch, setTimeout: global.setTimeout, clearTimeout: global.clearTimeout };
    const activos = new Map();
    let abortos = 0;
    try {
      global.setTimeout = (fn) => {
        const id = {};
        activos.set(id, fn);
        return id;
      };
      global.clearTimeout = (timer) => { activos.delete(timer); };
      global.fetch = async (_url, { signal }) => ({
        ok: status === 200, status,
        [cuerpo]: async () => {
          for (const fn of activos.values()) fn();
          if (signal.aborted) {
            abortos++;
            throw new DOMException("cuerpo de prueba cancelado", "AbortError");
          }
          throw new Error("El lector perdió el plazo al recibir cabeceras");
        },
      });
      await consultar();
      assert.equal(abortos, esperados);
      assert.equal(activos.size, 0);
    } finally { Object.assign(global, inicial); }
  });
}

caso("un creds.json inválido queda intacto y Baileys no inicializa otra sesión", async () => {
  let intentos = 0;
  b.useMultiFileAuthState = async () => { intentos++; return { state: {}, saveCreds() {} }; };
  const { startBot } = require("./index");
  const ruta = path.join("auth", "creds.json");
  try {
    for (const bytes of ['{"registered":', '\ufeff{"registered":true}', '[]']) {
      fs.writeFileSync(ruta, bytes, { mode: 0o600 });
      await assert.rejects(startBot(), { code: "NEXA_AUTH_INVALIDA" });
      assert.equal(fs.readFileSync(ruta, "utf8"), bytes);
    }
    assert.equal(intentos, 0);
  } finally { fs.rmSync(ruta, { force: true }); }
});

caso("el reemplazo de socket espera las escrituras de credenciales ya recibidas", async () => {
  const guardado = aplazar();
  let lecturas = 0;
  b.useMultiFileAuthState = async () => ({ state: {}, saveCreds: (++lecturas === 1) ? () => guardado.promesa : () => {} });
  delete require.cache[require.resolve("./index")];
  const { startBot } = require("./index");
  await startBot();
  const escritura = b.__h["creds.update"]();
  const sustitucion = startBot();
  try {
    await siguienteTurno();
    assert.equal(lecturas, 1);
  } finally {
    guardado.resolver();
    await Promise.all([escritura, sustitucion]);
  }
  assert.equal(lecturas, 2);
});

caso("un lote pendiente de un socket obsoleto no inicia su segundo comando", async () => {
  const avanzar = aplazar();
  const inicio = aplazar();
  const make = b.default;
  const sockReal = make();
  const nuevoSocket = () => {
    const handlers = {};
    const envios = [];
    return { ...sockReal, handlers, envios, ev: { on: (evento, fn) => { handlers[evento] = fn; } },
      async sendMessage(_chat, datos) {
        envios.push(datos.text);
        if (datos.text === "🏓 Calculando...") { inicio.resolver(); await avanzar.promesa; }
      },
    };
  };
  const sockets = [];
  b.default = () => { const sock = nuevoSocket(); sockets.push(sock); return sock; };
  try {
    delete require.cache[require.resolve("./index")];
    const { startBot } = require("./index");
    await startBot();
    const lote = sockets[0].handlers["messages.upsert"]({ type: "notify", messages: ["!ping", "!version"].map((text, i) => ({
      key: { remoteJid: (771 + i) + "@s.whatsapp.net", id: "aud-" + i }, message: { conversation: text },
    })) });
    await inicio.promesa;
    try { await startBot(); }
    finally { avanzar.resolver(); await lote; }
    assert.ok(sockets[0].envios.some((m) => m.includes("Pong")));
    assert.ok(!sockets[0].envios.some((m) => m.includes("5.0.0")));
  } finally { b.default = make; }
});

caso("valida estructuras de moderación anidadas y conserva grupos históricos sin esos campos", () => {
  const id = "prueba@g.us";
  assert.ok(validarDB({ grupos: { [id]: { config: {} } } }));
  assert.ok(validarDB({ grupos: { [id]: { silenciados: { "100": { hasta: null } } } } }));
  for (const grupo of [{ silenciados: { "100": null } }, { advertencias: { "100": {} } },
    { actividad: { "100": 0 } }, { notas: {} }, { historial: "" }]) {
    assert.equal(validarDB({ grupos: { [id]: grupo } }), false);
  }
});

caso("una base principal con estructura inválida se preserva antes de recuperar el respaldo", () => {
  const archivo = "data/db.json", copia = "backups/db.backup.json";
  const mal = JSON.stringify({ grupos: { "prueba@g.us": { silenciados: { "100": null } } } });
  const bien = { grupos: { "anterior@g.us": { config: {}, historial: [] } }, baneados: {} };
  fs.writeFileSync(archivo, mal, { mode: 0o600 });
  fs.writeFileSync(copia, JSON.stringify(bien), { mode: 0o600 });
  assert.deepEqual(loadDB(), bien);
  const resguardo = fs.readdirSync("data").find((n) => n.startsWith("db.json.corrupto-"));
  assert.equal(fs.readFileSync(path.join("data", resguardo), "utf8"), mal);
  const salida = fs.readFileSync(archivo);
  assert.throws(() => saveDB({ grupos: { "prueba@g.us": { historial: {} } }, baneados: {} }, true), TypeError);
  assert.deepEqual(fs.readFileSync(archivo), salida);
  saveDB(bien, true);
});

caso("la configuración ilegible de silencios se reporta como corrupción sin reemplazar el original", () => {
  const ruta = "database/groups.json";
  const id = "prueba@g.us";
  const datos = JSON.stringify({ [id]: { silencedUsers: {} } });
  fs.writeFileSync(ruta, datos, { mode: 0o600 });
  assert.throws(() => dbm.getGrupo(id), { code: "NEXA_JSON_CORRUPTO" });
  assert.equal(fs.readFileSync(ruta, "utf8"), datos);
});

caso("la difusión no envía si revocan al moderador durante la consulta de membresía", async () => {
  const actor = "892@s.whatsapp.net", bot = "893@s.whatsapp.net", grupo = "aud-difusion@g.us";
  const obsoleto = require("./commands/moderadores/modManager");
  const { manejarDifusion } = require("./commands/comunidad/difusion");
  obsoleto.addMod(actor);
  dbm.editarAjustes((ajustes) => { ajustes.difusionGrupos = { [grupo]: { por: actor } }; });
  const envios = [];
  const sock = { user: { id: bot },
    async groupMetadata() { obsoleto.delMod(actor); return { participants: [{ id: bot }] }; },
    async sendMessage(chat, { text }) { envios.push({ chat, text }); },
  };
  const ejecutar = (cmd) => manejarDifusion(cmd, cmd, actor, actor, sock, "modanuncio");
  await ejecutar("!modanuncio prueba sintética");
  const codigo = /confirmar ([0-9a-f]{8})/.exec(envios.at(-1).text)?.[1];
  assert.ok(codigo);
  await ejecutar("!modanuncio confirmar " + codigo);
  assert.equal(envios.some((e) => e.chat === grupo), false);
  assert.equal(dbm.leerAjustes().historialDifusion.at(-1).estado, "interrumpida");
});

(async () => {
  for (const [nombre, ejecutar] of casos) {
    try { await ejecutar(); console.log("PASS " + nombre); }
    catch (error) { console.error("FAIL " + nombre + ": " + error.stack); process.exitCode = 1; }
  }
})();
