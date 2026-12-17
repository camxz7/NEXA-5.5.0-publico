const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { spawn, spawnSync } = require("node:child_process");
const { once } = require("node:events");

process.env.OWNER = "999";
process.env.ADMIN2 = "777";
process.env.COOLDOWN_MS = "100";
process.env.LIMITE_MIN = "1000";
const b = require("@whiskeysockets/baileys");
const dbm = require("./database/dbManager");
const { startBot } = require("./index.js");
const { loadDB } = require("./database/db");
const modMgr = require("./commands/moderadores/modManager");
const { registrarEquivalencia } = require("./utils/jid");
const owner = "999@s.whatsapp.net", admin = "111@s.whatsapp.net", admin2 = "777@s.whatsapp.net";
const mod = "776@s.whatsapp.net", user = "222@s.whatsapp.net", otro = "333@s.whatsapp.net";
const casos = [];
const caso = (nombre, fn) => casos.push({ nombre, fn });
const reloj = Date.now;
let tiempo = reloj(), secuencia = 0;
const texto = (conversation) => ({ conversation });

function grupo(nombre, ajustes = {}) {
  const chat = nombre + "@g.us";
  dbm.saveGrupo(chat, { ...dbm.getGrupo(chat), ...ajustes });
  return chat;
}

async function emitir(chat, actor, message, id = "f5-" + ++secuencia, datosClave = {}) {
  tiempo += 150;
  b.__out.length = 0;
  await b.__h["messages.upsert"]({ type: "notify", messages: [{
    key: { remoteJid: chat, ...(chat.endsWith("@g.us") ? { participant: actor } : {}), id, ...datosClave },
    message,
  }] });
  return b.__out.map(({ c }) => c);
}
const borrado = (out) => out.some((c) => Boolean(c.delete));
const tieneTexto = (out, re) => out.some((c) => re.test(c.text || ""));
const mensajeMencion = (text, who) => ({ extendedTextMessage: { text, contextInfo: { mentionedJid: [who] } } });
const asociado = (id, extra = {}) => ({ messageAssociation: { associationType: 1, parentMessageKey: { id }, ...extra } });
const clavePadre = (chat, id, actor = user) => ({ id, remoteJid: chat, participant: actor, fromMe: true });

caso("F5-01 modera invitaciones, eventos, encuestas, botones, listas y respuestas estructuradas", async () => {
  const fixtures = [
    { groupInviteMessage: { inviteCode: "codigo-sintetico" } },
    { eventMessage: { name: "sesión", joinLink: "https://example.invalid/join" } },
    { pollCreationMessageV5: { name: "encuesta", options: [{ optionName: "documentos.example.cloud" }] } },
    { buttonsMessage: { footerText: "chat.whatsapp.com/codigo" } },
    { listMessage: { sections: [{ rows: [{ description: "biblioteca.example.cl" }] }] } },
    { templateMessage: { hydratedTemplate: { hydratedButtons: [{ urlButton: { url: "https://example.invalid" } }] } } },
    { interactiveMessage: { carouselMessage: { cards: [{ nativeFlowMessage: { buttons: [
      { name: "cta_url", buttonParamsJson: '{"url":"https://example.invalid"}' },
    ] } }] } } },
    { listResponseMessage: { description: "https://example.invalid" } },
    { groupStatusMessageV2: { message: { imageMessage: { caption: "https://example.invalid" } } } },
  ];
  for (const [i, m] of fixtures.entries()) {
    const chat = grupo("tipos-" + i, { antilink: true });
    assert.ok(borrado(await emitir(chat, user, m)), Object.keys(m)[0]);
  }
});

caso("F5-01 campos visibles usan antipalabras y flood; eventos y comandos incrustados no se despachan", async () => {
  const chat = grupo("estructurados", { antipalabras: true, palabrasProhibidas: ["marcador"], antiflood: true });
  assert.ok(borrado(await emitir(chat, user, { buttonsResponseMessage: { selectedDisplayText: "marcador" } })));
  for (let i = 0; i < 10; i++) {
    assert.deepEqual(await emitir(chat, user, { pollUpdateMessage: {}, reactionMessage: {} }), []);
  }
  assert.deepEqual(await emitir(chat, user, { commentMessage: { message: texto("!ping") } }), []);
  for (let i = 1; i <= 5; i++) {
    assert.deepEqual(await emitir(chat, user, { interactiveResponseMessage: { body: { text: "opción " + i } } }), []);
  }
  assert.ok(borrado(await emitir(chat, user, { questionResponseMessage: { text: "otro texto" } })));
  const otroChat = grupo("encapsulado-con-claves", {});
  assert.ok(tieneTexto(await emitir(otroChat, user, {
    senderKeyDistributionMessage: {}, ephemeralMessage: { message: texto("!ping") },
  }), /Pong/));
});

caso("F5-01 modera ediciones en el formato de protocolo documentado sin ejecutar comandos", async () => {
  const chat = grupo("edicion-proto", { antilink: true });
  const key = { remoteJid: chat, participant: user, id: "edit-caso-f5" };
  const editar = async (editedMessage) => {
    b.__out.length = 0;
    await b.__h["messages.update"]([{ key, update: { message: { protocolMessage: { type: 14, editedMessage } } } }]);
    return b.__out.map(({ c }) => c);
  };
  assert.deepEqual(await editar(texto("!ping")), []);
  assert.ok(borrado(await editar({ locationMessage: { url: "https://example.invalid" } })));
});

caso("F5-02 detecta dominios regionales, enlaces www, IDN, esquema y caracteres invisibles", () => {
  const { contieneLink } = require("./utils/helpers");
  for (const t of ["(youtu.be/sintetico)", "https://example.invalid/a", "www.ejemplo.technology",
    "biblioteca.edu.co", "portal.example.pe", "пример.рф", "enlace:https://example.invalid",
    "www\u200B.ejemplo.com", "portal。example．cloud/ruta", "//host.example.org/ruta",
    "youtube.com/@canal", "sitio.example.social/@usuario",
    "https://files.example.zip", "video.mov/archivo", "HTTP://[::1]:8080/path"]) {
    assert.equal(contieneLink(t), true, JSON.stringify(t));
  }
});

caso("F5-04 conserva texto, correos, versiones y adjuntos ambiguos sin un indicador de URL", async () => {
  const { contieneLink } = require("./utils/helpers");
  for (const t of ["persona@dominio.com", "nombre+prueba@correo.example.org", "aquí va la versión 2.0.1",
    "archivo.zip", "clip.mov", "fecha 29.11.2026", "https://", "https://...", "escribe hola.mundo",
    "config.js", "dir./archivo.txt", "puntuación: hola, mundo"]) assert.equal(contieneLink(t), false, t);
  const chat = grupo("falsos-positivos", { antilink: true });
  assert.deepEqual(await emitir(chat, user, {
    extendedTextMessage: { text: "respondo al mensaje anterior", contextInfo: { quotedMessage: texto("https://example.invalid") } },
  }), []);
  assert.deepEqual(await emitir(chat, user, { imageMessage: { url: "https://example.invalid/cdn", caption: "sin enlace" } }), []);
});

caso("F5-03 mods.json ilegible conserva bytes, quita el privilegio global y mantiene el despacho", async () => {
  const ruta = "database/mods.json", bytes = Buffer.from("{incompleto-f5");
  fs.writeFileSync(ruta, bytes);
  try {
    const chat = grupo("mods-corruptos");
    assert.ok(tieneTexto(await emitir(chat, user, texto("!ping")), /Pong/));
    assert.ok(tieneTexto(await emitir(chat, admin, texto("!antilink on")), /Activado/));
    assert.ok(tieneTexto(await emitir(owner, owner, texto("!version")), /5\.0\.0/));
    assert.equal(await modMgr.esModAsync(b.default(), mod, chat), false);
    assert.ok(tieneTexto(await emitir(mod, mod, texto("!modanuncio aviso")), /Solo el Owner/));
    assert.throws(() => modMgr.addMod("345"), { code: "NEXA_JSON_CORRUPTO" });
    assert.deepEqual(fs.readFileSync(ruta), bytes);
    const copias = fs.readdirSync("database").filter((f) => f.startsWith("mods.json.corrupto-"));
    assert.ok(copias.some((f) => fs.readFileSync(path.join("database", f)).equals(bytes)));
    b.__out.length = 0;
    b.__h["connection.update"]({ connection: "open" });
    await new Promise(setImmediate);
    assert.ok(b.__out.some(({ jid, c }) => jid === owner && /mods\.json/.test(c.text)));
  } finally { fs.rmSync(ruta, { force: true }); }
});

caso("F5-05 sin padre, con padre de otro usuario o con texto híbrido se contabiliza cada mensaje", async () => {
  for (const modo of ["sin-padre", "otro-actor", "mezcla", "otro-chat"]) {
    const chat = grupo("album-" + modo, { antiflood: true });
    if (modo === "otro-actor") await emitir(chat, otro, { albumMessage: { expectedImageCount: 25 } }, "padre");
    if (modo === "otro-chat") await emitir(grupo("album-padre-externo", { antiflood: true }), user,
      { albumMessage: { expectedImageCount: 25 } }, "padre");
    for (let i = 1; i <= 7; i++) {
      const message = modo === "mezcla" ? { conversation: "mensaje " + i, albumMessage: { expectedImageCount: 26 } }
        : { imageMessage: {}, messageContextInfo: asociado("padre", { parentMessageKey: clavePadre(chat, "padre") }) };
      assert.equal(borrado(await emitir(chat, user, message)), i === 7, modo);
    }
  }
});

caso("F5-05 cupos de tipo e índice y una sola ráfaga con trato de álbum", async () => {
  const chat = grupo("cuota-album", { antiflood: true });
  await emitir(chat, user, { albumMessage: { expectedImageCount: 20, expectedVideoCount: 1 } }, "padre");
  for (let i = 1; i <= 7; i++) {
    const out = await emitir(chat, user, { videoMessage: {}, messageContextInfo: asociado("padre", { parentMessageKey: clavePadre(chat, "padre"), messageIndex: 0 }) });
    assert.equal(borrado(out), i === 7);
  }
  const indices = grupo("indice-album", { antiflood: true });
  await emitir(indices, user, { albumMessage: { expectedImageCount: 20 } }, "padre");
  for (let i = 1; i <= 7; i++) {
    const out = await emitir(indices, user, { imageMessage: {}, messageContextInfo: asociado("padre", { parentMessageKey: clavePadre(indices, "padre"), messageIndex: 0 }) });
    assert.equal(borrado(out), i === 7);
  }
  const alto = grupo("limite-album", { antiflood: true });
  for (let n = 0; n < 2; n++) {
    const padre = "padre-" + n;
    await emitir(alto, user, { albumMessage: { expectedImageCount: 30 } }, padre);
    for (let i = 0; i < 30; i++) {
      const out = await emitir(alto, user, { imageMessage: {}, messageContextInfo: asociado(padre, {
        parentMessageKey: clavePadre(alto, padre), messageIndex: i,
      }) });
      assert.equal(borrado(out), n === 1 && i >= 4);
    }
  }
});

caso("F5-05 álbumes de 7, 10, 25 y 30, claves completas y fromMe relativo", async () => {
  for (const cantidad of [7, 10, 25, 30]) {
    const chat = grupo("album-tamano-" + cantidad, { antiflood: true });
    const padre = { id: "A" + cantidad, remoteJid: chat, participant: user, fromMe: true };
    await emitir(chat, user, { albumMessage: { expectedImageCount: cantidad, expectedVideoCount: 0 } }, padre.id);
    for (let i = 0; i < cantidad; i++) {
      if (i < 4 && cantidad === 7) tiempo += 12000;
      const out = await emitir(chat, user, {
        imageMessage: { mimetype: "image/jpeg" },
        messageContextInfo: asociado(padre.id, { parentMessageKey: padre }),
      });
      assert.deepEqual(out, [], cantidad + " n=" + i);
    }
    assert.equal(b.__removes.some((r) => r.jid === chat), false);
  }
});

caso("F5-05 cabeceras vacías, falsas y repetidas consumen cupo una vez y agrupan avisos por ventana", async () => {
  const chat = grupo("album-cabeceras", { antiflood: true });
  await emitir(chat, user, { albumMessage: { expectedImageCount: 2 } }, "padre");
  for (let i = 0; i < 5; i++) assert.deepEqual(await emitir(chat, user, { albumMessage: {} }, "padre"), []);
  const padre = { id: "padre", remoteJid: chat, fromMe: true, participant: user };
  for (let i = 0; i < 2; i++) assert.deepEqual(await emitir(chat, user, {
    imageMessage: {}, messageContextInfo: asociado(padre.id, { parentMessageKey: padre }),
  }), []);
  let avisos = 0;
  for (let i = 1; i <= 9; i++) {
    const out = await emitir(chat, user, { albumMessage: i % 2 ? {} : { expectedImageCount: 31 } });
    assert.equal(borrado(out), i > 5);
    avisos += out.filter((c) => /advertencia automática/.test(c.text || "")).length;
  }
  assert.equal(avisos, 1);
  assert.equal(b.__removes.some((r) => r.jid === chat), false);
  tiempo += 10001;
  for (let i = 0; i < 7; i++) {
    const out = await emitir(chat, user, { albumMessage: {} });
    if (i === 6) assert.ok(tieneTexto(out, /2\/3/));
  }
});

caso("F5-05 límites de planes protegen a otros actores y respetan inactividad y vigencia absoluta", () => {
  const { crearRegistroAlbumes, ambitoAlbum } = require("./utils/antifloodAlbumes");
  const registro = crearRegistroAlbumes(), chat = "planes@g.us", actor = user;
  const ambito = ambitoAlbum(chat, actor);
  const album = { expectedImageCount: 30, expectedVideoCount: 0 };
  const hijo = (id, padre, cuando, a = actor, ch = chat) => registro.consumir(ambitoAlbum(ch, a), { id }, ch, a, {
    claseAlbum: "image", asociacion: { associationType: 1,
      parentMessageKey: { id: padre, remoteJid: chat, participant: actor, fromMe: true } },
  }, cuando);
  assert.ok(registro.registrar(ambito, "vigente", album, 0));
  const abusivo = ambitoAlbum(chat, otro);
  for (let i = 0; i < 12; i++) assert.equal(registro.registrar(abusivo, "abusivo-" + i, album, 1), i < 4);
  for (let i = 0; i < 2043; i++) assert.ok(registro.registrar(ambitoAlbum(chat, (5000 + i) + "@s.whatsapp.net"), "p", album, 1));
  assert.equal(registro.registrar(ambitoAlbum(chat, "9090@s.whatsapp.net"), "p", album, 2), false);
  assert.equal(hijo("externo", "vigente", 3, otro), false);
  assert.equal(hijo("externo", "vigente", 3, actor, "externo@g.us"), false);
  assert.ok(hijo("uno", "vigente", 25000));
  assert.ok(hijo("dos", "vigente", 50000));
  assert.ok(hijo("tres", "vigente", 75000));
  assert.ok(hijo("cuatro", "vigente", 100000));
  assert.equal(hijo("vencido", "vigente", 120000), false);
  assert.ok(registro.registrar(ambito, "pausa", album, 130000));
  assert.equal(registro.registrar(ambito, "pausa", album, 150000), false);
  assert.equal(hijo("vencido", "pausa", 160000), false);
});
 
caso("F5-06 SIGTERM cancela el árbol de descarga y voz y retira sus temporales", async () => {
  if (process.platform === "win32") {
    console.log("SKIP F5-06 prueba de árbol y señales POSIX; taskkill requiere Windows real");
    return false;
  }
  const anterior = "data/nexa.instancia.lock";
  const lanzador = path.resolve("data/f5-medio.cjs"), carga = path.resolve("data/f5-medios-bot.cjs");
  const marca = path.resolve("data/f5-procesos.jsonl");
  fs.writeFileSync(lanzador, [
    "#!/usr/bin/env node",
    'const { spawn } = require("node:child_process");',
    'const fs = require("node:fs");',
    'const args = process.argv.slice(2);',
    'if (args.includes("--dump-single-json")) { console.log(JSON.stringify({ duration: 2, id: "dQw4w9WgXcQ", webpage_url: "https://youtu.be/dQw4w9WgXcQ" })); }',
    'else {',
    '  const nieto = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "inherit" });',
    `  fs.appendFileSync(${JSON.stringify(marca)}, JSON.stringify([process.pid, nieto.pid]) + "\\n");`,
    '  setInterval(() => {}, 1000);',
    '}',
  ].join("\n"), { mode: 0o700 });
  fs.writeFileSync(carga, [
    'const { Server } = require("node:net");',
    'const cp = require("node:child_process");',
    'const local = require("node:module").createRequire(process.cwd() + "/index.js");',
    'const b = local("@whiskeysockets/baileys"), anterior = b.default;',
    'const listen = Server.prototype.listen;',
    'Server.prototype.listen = function (_, fn) { return listen.call(this, 0, fn); };',
    'b.default = (...args) => {',
    '  const sock = anterior(...args);',
    '  setImmediate(() => {',
    '    for (const [jid, cmd] of [["999@s.whatsapp.net", "!video https://youtu.be/dQw4w9WgXcQ"], ["222@s.whatsapp.net", "!voz hola"]]) {',
    '      void b.__h["messages.upsert"]({ type: "notify", messages: [{ key: { remoteJid: jid, id: jid }, message: { conversation: cmd } }] });',
    '    }',
    '  });',
    '  return sock;',
    '};',
  ].join("\n"));
  const hijo = spawn(process.execPath, ["-r", carga, "index.js"], {
    env: { ...process.env, YTDLP_BIN: lanzador, ESPEAK_BIN: lanzador },
    stdio: ["ignore", "ignore", "pipe"],
  });
  const salida = once(hijo, "exit");
  let detalle = "";
  hijo.stderr.on("data", (d) => { detalle += d; });
  let pids = [];
  const vivos = () => pids.filter((pid) => {
    try { process.kill(pid, 0); } catch (e) { if (e.code === "ESRCH") return false; }
    if (process.platform !== "linux") return true;
    try { return !/^\S+\s+\(.*\)\s+Z\s/.test(fs.readFileSync("/proc/" + pid + "/stat", "utf8")); }
    catch (e) { if (e.code === "ENOENT") return false; throw e; }
  });
  const relojCierre = setTimeout(() => { hijo.kill("SIGKILL"); }, 6500);
  try {
    for (let i = 0; i < 150; i++) {
      if (fs.existsSync(marca)) pids = fs.readFileSync(marca, "utf8").trim().split("\n").filter(Boolean).flatMap(JSON.parse);
      if (pids.length === 4 || hijo.exitCode !== null) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(pids.length, 4, detalle);
    assert.equal(vivos().length, 4);
    hijo.kill("SIGTERM");
    assert.deepEqual(await salida, [0, null], detalle);
    for (let i = 0; i < 50 && vivos().length; i++) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(vivos(), []);
    for (const dir of ["temp/downloads", "temp/voz"]) assert.ok(fs.readdirSync(dir).every((f) => f === ".gitkeep"), dir);
    assert.equal(fs.existsSync(anterior), false);
  } finally {
    clearTimeout(relojCierre);
    if (hijo.exitCode === null && hijo.signalCode === null) hijo.kill("SIGKILL");
    await salida;
    for (const pid of vivos()) { try { process.kill(pid, "SIGKILL"); } catch {} }
    for (const f of [lanzador, carga, marca]) fs.rmSync(f, { force: true });
  }
});

caso("F5-07 ranking amplio usa una sola pasada, conserva alias y jamás escribe el almacén", () => {
  const fuente = path.join("database", "economia.json");
  const previa = fs.readFileSync(fuente);
  const filas = {};
  for (let i = 10000; i < 55000; i++) filas[i + "@s.whatsapp.net"] = { monedas: i, xp: 4 };
  filas["50500@lid"] = { monedas: 1000000 };
  filas["190001@lid"] = { monedas: 40 };
  filas["999999@s.whatsapp.net"] = { monedas: 9999999 };
  fs.writeFileSync(fuente, JSON.stringify(filas));
  const bytes = fs.readFileSync(fuente);
  const script = [
    'const a = require("node:assert/strict");',
    'const eco = require("./commands/juegos/economia");',
    'const { registrarEquivalencia } = require("./utils/jid");',
    'registrarEquivalencia("190001@lid", "50500@s.whatsapp.net");',
    'const grupo = Array.from({ length: 900 }, (_, i) => (50000 + i) + "@s.whatsapp.net");',
    'grupo.push("190001@lid");',
    'const miembros = eco.ranking(1000, "monedas", grupo);',
    'a.equal(miembros.length, 900);',
    'a.equal(miembros.find(([id]) => id === "50500@s.whatsapp.net")[1].monedas, 50540);',
    'a.equal(miembros[0][0], "50899@s.whatsapp.net");',
    'a.equal(eco.ranking(10, "monedas", ["50500@lid"])[0][1].monedas, 1000000);',
  ].join("\n");
  try {
    const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 6000 });
    assert.equal(r.status, 0, r.stderr || String(r.error));
    assert.deepEqual(fs.readFileSync(fuente), bytes);
  } finally { fs.writeFileSync(fuente, previa); }
});

caso("F5-08 respaldo preserva legados compatibles y rechaza un formato activo inválido antes de restaurar", () => {
  const { crearRespaldo, validarRespaldo, restaurarFueraDeLinea } = require("./database/respaldo");
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "nexa-f5-schema-"));
  const origen = path.join(base, "origen"), destino = path.join(base, "destino");
  const poner = (ruta, value) => {
    const archivo = path.join(origen, ruta);
    fs.mkdirSync(path.dirname(archivo), { recursive: true });
    fs.writeFileSync(archivo, JSON.stringify(value));
    return archivo;
  };
  try {
    poner("data/db.json", { grupos: {}, baneados: {} });
    const historial = poner("data/contextos.json", { "400@s.whatsapp.net": [{ role: "user", content: "ejemplo" }], formatoLegado: { campo: "histórico" } });
    const mods = poner("database/mods.json", ["776", 678]);
    const ruta = "database/academico_por_chat.json";
    const valido = poner(ruta, { "g@g.us": { tareas: [{ materia: "x" }], examenes: [] } });
    const respaldo = crearRespaldo(origen);
    const entradas = validarRespaldo(respaldo);
    assert.deepEqual(entradas.get("data/contextos.json"), fs.readFileSync(historial));
    assert.deepEqual(entradas.get("database/mods.json"), fs.readFileSync(mods));
    assert.deepEqual(entradas.get(ruta), fs.readFileSync(valido));
    assert.equal(modMgr.validarMods([776, "677"]), true);
    assert.equal(modMgr.validarMods([{ id: "776" }]), false);
    const roto = JSON.parse(respaldo);
    const fila = roto.archivos.find((row) => row.ruta === ruta);
    const bytes = Buffer.from('{"g@g.us":{"tareas":[false],"examenes":[]}}');
    fila.datos = bytes.toString("base64");
    fila.sha256 = createHash("sha256").update(bytes).digest("hex");
    assert.throws(() => restaurarFueraDeLinea(JSON.stringify(roto), destino), /Estructura JSON inesperada/);
    assert.equal(fs.existsSync(destino), false);
    restaurarFueraDeLinea(respaldo, destino);
    assert.deepEqual(fs.readFileSync(path.join(destino, "data/contextos.json")), fs.readFileSync(historial));
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

caso("F5-09 !silenciar afecta a los otros roles, Owner exento, y !quitarsilencio conserva permisos", async () => {
  modMgr.addMod("776");
  const chat = grupo("manuales", { antilink: true });
  assert.ok(tieneTexto(await emitir(user, user, texto("!ping")), /Pong/));
  for (const actor of [admin2, mod, admin, user, owner]) {
    const peticion = await emitir(chat, owner, mensajeMencion("!silenciar objetivo 1", actor));
    assert.ok(tieneTexto(peticion, actor === owner ? /El Owner no puede ser silenciado/ : /Silenciado/));
    const r = await emitir(chat, actor, texto("!ping"));
    assert.equal(borrado(r), actor !== owner, actor);
    assert.equal(tieneTexto(r, /Pong/), actor === owner);
  }
  assert.equal(loadDB().grupos[chat].silenciados[owner], undefined);
  assert.ok(borrado(await emitir(chat, admin2, texto("https://example.invalid"))));
  assert.ok(tieneTexto(await emitir(admin2, admin2, texto("!ping")), /Pong/));
  const editado = { remoteJid: chat, participant: mod, id: "f5-edit-mute" };
  b.__out.length = 0;
  await b.__h["messages.update"]([{ key: editado, update: { message: { editedMessage: { message: texto("mensaje ordinario") } } } }]);
  assert.ok(b.__out.some(({ c }) => c.delete?.id === editado.id));
  const otroChat = grupo("manuales-b");
  assert.ok(tieneTexto(await emitir(otroChat, mod, texto("!ping")), /Pong/));
  assert.ok(tieneTexto(await emitir(chat, owner, mensajeMencion("!quitarsilencio objetivo", admin2)), /volver a escribir/));
  assert.deepEqual(await emitir(chat, admin2, texto("https://example.invalid")), []);
  tiempo += 60001;
  assert.ok(tieneTexto(await emitir(chat, mod, texto("!ping")), /Pong/));
  assert.equal(Object.hasOwn(loadDB().grupos[chat].silenciados, mod), false);
});

caso("F5-09 lista histórica manual, alias verificado y antiraid se tratan por origen", async () => {
  const lidReal = "9776@lid";
  registrarEquivalencia(lidReal, mod);
  const chat = grupo("manuales-lista", { silencedUsers: [mod, owner] });
  assert.ok(borrado(await emitir(chat, lidReal, texto("!ping"))));
  assert.ok(tieneTexto(await emitir(chat, "776@lid", texto("!ping")), /Pong/));
  assert.ok(tieneTexto(await emitir(chat, owner, texto("!ping")), /Pong/));
  await emitir(chat, owner, mensajeMencion("!quitarsilencio objetivo", lidReal));
  assert.ok(tieneTexto(await emitir(chat, mod, texto("!ping")), /Pong/));
  const raid = grupo("antiraid-f5", { antiraid: true });
  await b.__h["group-participants.update"]({ id: raid, participants: [otro], action: "add" });
  assert.equal(loadDB().grupos[raid].silenciados[otro].origen, "antiraid");
  assert.ok(borrado(await emitir(raid, otro, texto("!ping"))));
  modMgr.addMod("333");
  assert.ok(tieneTexto(await emitir(raid, otro, texto("!ping")), /Pong/));
});

caso("F5-02 y F5-04 conservan señales de enlace y evitan expresiones españolas y técnicas", () => {
  const { contieneLink } = require("./utils/helpers");
  for (const literal of ["mañana.es lunes", "Sr.García", "fin.Él", "sí.También", "listo.mañana", "hola.adiós",
    "no.sé", "nos vemos.de una", "revisa main.py", "listo.in situ", "claro.us", "vale.me", "Hola.Me voy",
    "ASP.NET", "socket.io"]) {
    assert.equal(contieneLink(literal), false, literal);
  }
  for (const literal of ["👉chat.whatsapp.com/AbC", "🔥wa.me/570001234567", "Link:chat.whatsapp.com/AbC",
    "grupo:t.me/canal", "•wa.me/1", "—google.com", "hola.https://x.com", "google.com…",
    "bit.ly/uno", "ow.ly", "203.0.113.19:8080", "[2001:db8::1]:8080", "https://[2001:db8::2]",
    "www.mañana.es", "https://mañana.es", "https://socket.io", "пример.рф", "商店.中国", "https://xn--caf-dma.fr"]) {
    assert.equal(contieneLink(literal), true, literal);
  }
});

caso("F5-01 textos estructurados correctos, excluyendo metadatos privados e internos", async () => {
  const formatos = [
    { requestPaymentMessage: { noteMessage: texto("—google.com") } },
    { sendPaymentMessage: { noteMessage: { ephemeralMessage: { message: texto("—google.com") } } } },
    { pollResultSnapshotMessage: { pollVotes: [{ optionName: "—google.com", optionVoteCount: 1 }] } },
    { richResponseMessage: { submessages: [{ messageText: "—google.com" }] } },
    { botInvokeMessage: { message: texto("—google.com") } },
    { limitSharingMessage: { message: texto("—google.com") } },
    { contactMessage: { vcard: "BEGIN:VCARD\r\nFN:Ejemplo\r\nitem1.URL:https://example.invalid\r\nEND:VCARD" } },
    { documentMessage: { fileName: "manual.pdf", title: "https://example.invalid" } },
    { extendedTextMessage: { text: "ver recurso", description: "—google.com" } },
    { imageMessage: { contextInfo: { externalAdReply: { sourceUrl: "https://example.invalid" } } } },
    { interactiveMessage: { nativeFlowMessage: { buttons: [{ name: "cta_copy", buttonParamsJson: '{"display_text":"—google.com"}' }] } } },
    { eventMessage: { location: { url: "https://example.invalid" } } },
    { stickerPackMessage: { packDescription: "—google.com" } },
    { productMessage: { body: "—google.com" } },
  ];
  for (const [i, m] of formatos.entries()) {
    const chat = grupo("f5-formatos-" + i, { antilink: true });
    assert.ok(borrado(await emitir(chat, user, m)), Object.keys(m)[0]);
  }
  const chat = grupo("f5-control", { antilink: true, antiflood: true });
  const controles = [{ callLogMesssage: { durationSecs: 4 } }, { limitSharingMessage: { message: { protocolMessage: {} } } },
    { pollResultSnapshotMessage: {} }, { reactionMessage: {} }];
  for (let i = 0; i < 8; i++) assert.deepEqual(await emitir(chat, user, controles[i % controles.length]), []);
  for (let i = 0; i < 6; i++) assert.deepEqual(await emitir(chat, user, { paymentInviteMessage: { serviceType: 1 } }), []);
  assert.ok(borrado(await emitir(chat, user, { paymentInviteMessage: { serviceType: 1 } })));
  const comandos = grupo("f5-comandos-estructurados");
  for (const m of [{ botInvokeMessage: { message: texto("!ping") } },
    { sendPaymentMessage: { noteMessage: texto("!ping") } }, { limitSharingMessage: { message: texto("!ping") } }]) {
    assert.deepEqual(await emitir(comandos, user, m), []);
  }
  assert.deepEqual(await emitir(comandos, user, { contactMessage: { vcard: "EMAIL:persona@correo.com" } }), []);
});

caso("F5-09 !unmute respeta permisos y elimina silencios de alias en ambos registros", async () => {
  const chat = grupo("desmute-f5", { silencedUsers: [mod] });
  const alias = "9776@lid";
  registrarEquivalencia(alias, mod);
  await emitir(chat, owner, mensajeMencion("!silenciar objetivo 2", mod));
  assert.ok(borrado(await emitir(chat, alias, texto("!ping"))));
  assert.ok(tieneTexto(await emitir(chat, user, mensajeMencion("!unmute objetivo", alias)), /No tienes permisos/));
  assert.ok(borrado(await emitir(chat, alias, texto("!ping"))));
  assert.ok(tieneTexto(await emitir(chat, admin, mensajeMencion("!unmute objetivo", alias)), /rango superior/));
  assert.ok(borrado(await emitir(chat, alias, texto("!ping"))));
  assert.ok(tieneTexto(await emitir(chat, owner, mensajeMencion("!unmute objetivo", alias)), /volver a escribir/));
  assert.ok(tieneTexto(await emitir(chat, alias, texto("!ping")), /Pong/));
  assert.deepEqual(dbm.getGrupo(chat).silencedUsers, []);
  assert.equal(loadDB().grupos[chat].silenciados[mod], undefined);
});

caso("F5-09 clave de transporte verifica el alias para silencio, sin confiar en contenido ni dígitos", async () => {
  const pn = "11012@s.whatsapp.net", lid = "91012@lid";
  const chat = grupo("alias-transporte", { silencedUsers: [pn] });
  assert.ok(tieneTexto(await emitir(chat, "11012@lid", texto("!ping")), /Pong/));
  assert.ok(tieneTexto(await emitir(chat, lid, { ...texto("!ping"),
    messageContextInfo: { participantAlt: pn },
  }), /Pong/));
  assert.ok(borrado(await emitir(chat, lid, texto("!ping"), undefined, { participantAlt: pn })));
  const otroChat = grupo("alias-transporte-b");
  assert.ok(tieneTexto(await emitir(otroChat, lid, texto("!ping")), /Pong/));
});

caso("!offbot pausa la moderación de mensajes nuevos y ediciones, incluso un reenvío de edición", async () => {
  const chat = grupo("off-ediciones", { antilink: true });
  const key = { remoteJid: chat, participant: user, id: "edit-off" };
  const cambios = [{ key, update: { message: { editedMessage: { message: texto("https://example.invalid") } } } }];
  await emitir(owner, owner, texto("!offbot"));
  try {
    assert.deepEqual(await emitir(chat, user, texto("https://example.invalid")), []);
    await b.__h["messages.update"](cambios);
    assert.equal(b.__out.length, 0);
  } finally { await emitir(owner, owner, texto("!onbot")); }
  b.__out.length = 0;
  await b.__h["messages.update"](cambios);
  assert.ok(b.__out.some(({ c }) => c.delete?.id === "edit-off"));
});

caso("F5-03/F5-08 mods históricos válidos conservan PN y LID y no se reescriben al leer", async () => {
  const archivo = "database/mods.json", previo = fs.readFileSync(archivo);
  const legado = [778, " +57 (000) 100-2000 ", "654:2@c.us", "525@hosted.lid", "5250@hosted"];
  fs.writeFileSync(archivo, JSON.stringify(legado));
  const original = fs.readFileSync(archivo);
  try {
    assert.equal(modMgr.validarMods(legado), true);
    assert.equal(modMgr.validarMods(["caso 525@lid"]), false);
    assert.equal(modMgr.validarMods(["525@g.us"]), false);
    assert.equal(await modMgr.esModAsync(b.default(), "525@s.whatsapp.net", ""), false);
    assert.equal(await modMgr.esModAsync(b.default(), "525@lid", ""), true);
    assert.equal(modMgr.esMod("654@s.whatsapp.net"), true);
    assert.equal(modMgr.esMod("570001002000@s.whatsapp.net"), true);
    assert.equal(modMgr.esMod("5250@s.whatsapp.net"), true);
    registrarEquivalencia("525@lid", "1525@s.whatsapp.net");
    assert.equal(modMgr.esMod("1525@s.whatsapp.net"), true);
    assert.deepEqual(fs.readFileSync(archivo), original);
    assert.match(modMgr.addMod("881@s.whatsapp.net"), /agregado/);
    assert.deepEqual(JSON.parse(fs.readFileSync(archivo)).slice(0, -1), legado);
  } finally { fs.writeFileSync(archivo, previo); }
});

caso("S-01 validación local admite rutas de video y descarta destinos ajenos, sin tráfico de red", () => {
  const { validarUrlMedia } = require("./commands/multimedia/utils");
  const id = "dQw4w9WgXcQ", canon = "https://www.youtube.com/watch?v=" + id;
  for (const valor of ["https://m.youtube.com/watch?v=" + id + "&feature=share",
    "https://www.youtube.com/shorts/" + id, "https://www.youtube.com/live/" + id,
    "https://www.youtube-nocookie.com/embed/" + id, "http://youtube.com/v/" + id]) {
    assert.equal(validarUrlMedia(valor), canon);
  }
  for (const valor of ["http://127.0.0.1/", "http://[::1]/", "https://example.invalid/video",
    "https://www.youtube.com/about", "https://studio.youtube.com/watch?v=" + id,
    "https://www.youtube.com/watch?v=" + id + "&list=LISTA", "https://youtu.be/incorrecto"]) {
    assert.throws(() => validarUrlMedia(valor));
  }
});

(async () => {
  let fallos = 0;
  Date.now = () => tiempo;
  await startBot();
  const sock = b.default(), metadata = sock.groupMetadata;
  sock.groupMetadata = async (jid) => {
    const info = await metadata.call(sock, jid);
    return { ...info, participants: [...info.participants, { id: owner }, { id: mod }] };
  };
  for (const { nombre, fn } of casos) {
    try { if (await fn() !== false) console.log("PASS " + nombre); }
    catch (e) { fallos++; console.error("FAIL " + nombre, e); }
  }
  Date.now = reloj;
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error("FAIL inicio pruebas F5", e); process.exit(1); });
