const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

process.env.OWNER = "999";
process.env.ADMIN2 = "777";
process.env.LIMITE_IA_H = "2";
process.env.LIMITE_IA_OWNER_H = "1";
process.env.COOLDOWN_MS = "100";
process.env.LIMITE_MIN = "2000";

const b = require("@whiskeysockets/baileys");
const dbm = require("./database/dbManager");
const eco = require("./commands/juegos/economia");
const rol = require("./commands/moderadores/modManager");
const { registrarEquivalencia } = require("./utils/jid");
const { startBot } = require("./index");
const owner = "999@s.whatsapp.net", admin = "111@s.whatsapp.net", ad2 = "777@s.whatsapp.net";
const mod = "776@s.whatsapp.net", user = "222@s.whatsapp.net", bot = "888@s.whatsapp.net";
const otro = "333@s.whatsapp.net";
const envuelto = (message) => ({ ephemeralMessage: { message } });
const texto = (conversation) => ({ conversation });
const pruebas = [];
const prueba = (nombre, fn) => pruebas.push({ nombre, fn });
let numero = 0;
const ahoraReal = Date.now;
let reloj = ahoraReal();
Date.now = () => reloj;

function grupo(id, ajustes) {
  dbm.saveGrupo(id, { ...dbm.getGrupo(id), ...ajustes });
  return id;
}
function key(chat, actor, id = "final-" + ++numero) {
  return { remoteJid: chat, id, ...(chat.endsWith("@g.us") ? { participant: actor } : {}) };
}
async function evento(chat, actor, message, id) {
  reloj += 150;
  const llave = key(chat, actor, id);
  b.__out.length = 0;
  await b.__h["messages.upsert"]({ type: "notify", messages: [{ key: llave, message }] });
  return b.__out.map(({ c }) => c);
}

prueba("NX-01 comandos normales y temporales, Owner verificado, mención envuelta y deduplicación", async () => {
  assert.match((await evento(owner, owner, texto("!ping"))).at(-1).text, /pong|latencia/i);
  assert.match((await evento(owner, owner, envuelto(texto("!ping")))).at(-1).text, /pong|latencia/i);
  const aviso = await evento(owner, owner, envuelto({ viewOnceMessageV2: { message: texto("!version") } }));
  assert.match(aviso[0].text, /5\.0\.0/);
  const chat = grupo("normalizado@g.us", {});
  const mensaje = envuelto({ extendedTextMessage: { text: "!ship", contextInfo: { mentionedJid: [admin, user] } } });
  const respuesta = await evento(chat, user, mensaje, "final-mencion");
  assert.ok(respuesta.some((c) => c.text?.includes("Ship") && c.mentions?.includes(admin)));
  assert.deepEqual(await evento(chat, user, texto("!ping"), "final-mencion"), []);
});

prueba("NX-02 reacciones y protocolo no cuentan, 7 textos causan una advertencia", async () => {
  const chat = grupo("flood-texto@g.us", { antiflood: true });
  for (let i = 0; i < 20; i++) {
    assert.deepEqual(await evento(chat, user, { reactionMessage: { text: "👍" } }), []);
  }
  assert.deepEqual(await evento(chat, user, { protocolMessage: { type: 0 } }), []);
  for (let i = 0; i < 6; i++) {
    assert.deepEqual(await evento(chat, user, texto("texto " + i)), []);
    assert.deepEqual(await evento(chat, user, { reactionMessage: { text: "👍" } }), []);
  }
  const salida = await evento(chat, user, texto("séptimo"));
  assert.equal(salida.filter((c) => c.delete).length, 1);
  assert.equal(salida.filter((c) => c.text?.includes("Flood")).length, 1);
  assert.equal(b.__removes.filter((r) => r.jid === chat).length, 0);
});

prueba("NX-02 seis miembros de un álbum cuentan como un mensaje", async () => {
  const chat = grupo("flood-album@g.us", { antiflood: true });
  assert.deepEqual(await evento(chat, user, { albumMessage: { expectedImageCount: 6 } }, "album-cfg"), []);
  for (let i = 0; i < 6; i++) {
    const asociado = { messageAssociation: { associationType: 1, parentMessageKey: { id: "album-cfg", remoteJid: chat, fromMe: true } } };
    assert.deepEqual(await evento(chat, user, { imageMessage: {}, messageContextInfo: asociado }), []);
  }
  for (let i = 0; i < 5; i++) assert.deepEqual(await evento(chat, user, texto("complemento " + i)), []);
  assert.ok((await evento(chat, user, texto("exceso"))).some((c) => c.delete));
});

prueba("NX-03 dominios sin esquema, ediciones antipalabras y enlaces, sin ejecutar comandos editados", async () => {
  const chat = grupo("ediciones@g.us", { antilink: true, antipalabras: true, palabrasProhibidas: ["prohibida"] });
  const { contieneLink } = require("./utils/helpers");
  for (const valor of ["youtu.be/ejemplo", "chat.whatsapp.com/ejemplo", "riesgo-ejemplo.xyz/path"]) assert.ok(contieneLink(valor), valor);
  for (const valor of ["hola.mundo", "nombre@mail.com", "versión 2.0.1"]) assert.equal(Boolean(contieneLink(valor)), false, valor);
  const origen = key(chat, user, "original-edicion");
  const editar = async (message, id) => {
    b.__out.length = 0;
    await b.__h["messages.update"]([{ key: { ...origen, id }, update: { message: { editedMessage: { message } } } }]);
    return b.__out.map(({ c }) => c);
  };
  assert.deepEqual(await editar(envuelto(texto("!ping")), "ed-cmd"), []);
  assert.equal((await editar(envuelto({ imageMessage: { caption: "youtu.be/ejemplo" } }), "ed-link"))[0].delete.id, "ed-link");
  assert.equal((await editar(envuelto(texto("palabra prohibida")), "ed-palabra"))[0].delete.id, "ed-palabra");
});

prueba("D4 exenciones Owner, Admin2, moderador global y admin local en la ruta automática", async () => {
  rol.addMod("776");
  const casos = [
    ["enlace", { antilink: true }, texto("youtube.com"), 1],
    ["palabra", { antipalabras: true, palabrasProhibidas: ["prohibida"] }, texto("prohibida"), 1],
    ["flood", { antiflood: true }, texto("hola"), 7],
    ["spam", { antispam: true }, texto("constante"), 4],
    ["audio", { antiaudio: true }, { audioMessage: {} }, 1],
    ["solo-admins", { adminsOnly: true }, texto("hola"), 1],
  ];
  for (const [nombre, ajustes, contenido, umbral] of casos) {
    const chat = grupo("d4-" + nombre + "@g.us", ajustes);
    for (const actor of [owner, ad2, mod, admin, user]) {
      for (let i = 1; i <= umbral; i++) {
        const salida = await evento(chat, actor, contenido);
        assert.equal(salida.some((c) => c.delete), actor === user && i === umbral, nombre + " " + actor);
      }
    }
  }
  const privado = await evento(mod, mod, texto("!anuncioall prueba"));
  assert.equal(privado.some((c) => /Confirma el envío/.test(c.text || "")), false);
});

prueba("D5 Owner supera la cuota antigua; cuota pública mantiene dos consultas", async () => {
  const groq = require("./providers/groq");
  const anterior = groq.llamar;
  groq.habilitado = true;
  groq.llamar = async () => ({ ok: true, texto: "respuesta sintética final" });
  try {
    for (let i = 0; i < 4; i++) {
      const out = await evento(owner, owner, texto("!preguntas: ejemplo constante " + i));
      assert.ok(out.some((c) => c.text?.includes("respuesta sintética final")));
    }
    for (let i = 0; i < 2; i++) {
      const out = await evento(otro, otro, texto("!preguntas: ejemplo público " + i));
      assert.ok(out.some((c) => c.text?.includes("respuesta sintética final")));
    }
    const limite = await evento(otro, otro, texto("!preguntas: tercera"));
    assert.ok(limite.some((c) => /límite/.test(c.text || "")));
  } finally { groq.llamar = anterior; }
});

prueba("NX-04 respuesta exacta, lista de candidatos sin premio y pago único", async () => {
  const chat = "respuesta-exacta@g.us", sesiones = require("./commands/juegos/sesiones");
  eco.sumar(user, { monedas: 100 });
  await evento(chat, user, texto("!trivia"));
  const correcta = sesiones.obtener(chat).respuesta;
  await evento(chat, user, texto("!apuesta 10"));
  const previo = eco.getPerfil(user).monedas;
  await evento(chat, user, texto("!responder opción, " + correcta + ", alternativa"));
  assert.equal(eco.getPerfil(user).monedas, previo);
  const ronda = sesiones.obtener(chat);
  assert.ok(ronda);
  await evento(chat, otro, texto("!mathvariacion"));
  assert.equal(sesiones.obtener(chat), ronda);
  await evento(chat, user, texto("!responder " + correcta), "premio-exacto");
  const despues = eco.getPerfil(user).monedas;
  assert.ok(despues > previo);
  await evento(chat, user, texto("!responder " + correcta), "premio-exacto");
  assert.equal(eco.getPerfil(user).monedas, despues);
});

prueba("D1 ranking solo incluye miembros vigentes y el usuario de un privado", async () => {
  const a = "ranking-a@g.us", c = "ranking-b@g.us", sock = b.default();
  const meta = sock.groupMetadata;
  eco.sumar(user, { monedas: 100 });
  eco.sumar(otro, { monedas: 2000 });
  try {
    sock.groupMetadata = async (id) => ({ participants: (id === a ? [user, admin] : [user, otro]).map((id) => ({ id })) });
    const primero = (await evento(a, user, texto("!rank")))[0];
    assert.match(primero.text, /Tú/);
    assert.doesNotMatch(primero.text, /333|2000/);
    assert.ok(!primero.mentions.includes(otro));
    const segundo = (await evento(c, user, texto("!rank")))[0];
    assert.match(segundo.text, /333/);
    assert.ok(segundo.mentions.includes(otro));
    const privado = (await evento(user, user, texto("!rank")))[0];
    assert.doesNotMatch(privado.text, /333|2000/);
    assert.deepEqual(privado.mentions, []);
  } finally { sock.groupMetadata = meta; }
});

prueba("NX-15 equivalencia verificada conserva saldos, evita daily doble y persiste al reiniciar", () => {
  const pn = "605@s.whatsapp.net", falso = "605@lid", alias = "9605@lid";
  eco.sumar(pn, { monedas: 21, xp: 7 });
  eco.sumar(alias, { monedas: 13, xp: 3 });
  eco.sumar(falso, { monedas: 40 });
  assert.equal(eco.getPerfil(pn).monedas, 21);
  assert.equal(eco.getPerfil(alias).monedas, 13);
  eco.reclamarDaily(alias);
  const conjunto = eco.getPerfil(alias).monedas + 21;
  registrarEquivalencia(alias, pn);
  assert.equal(eco.getPerfil(pn).monedas, conjunto);
  assert.equal(eco.getPerfil(alias).monedas, conjunto);
  assert.equal(eco.getPerfil(falso).monedas, 40);
  eco.reclamarDaily(pn);
  assert.equal(eco.getPerfil(pn).monedas, conjunto);
  const codigo = [
    'const eco = require("./commands/juegos/economia");',
    'const { registrarEquivalencia } = require("./utils/jid");',
    'registrarEquivalencia("9605@lid", "605@s.whatsapp.net");',
    'const saldo = eco.getPerfil("9605@lid").monedas;',
    'eco.reclamarDaily("9605@lid");',
    'process.exit(saldo === ' + conjunto + ' && eco.getPerfil("605@s.whatsapp.net").monedas === saldo ? 0 : 1);',
  ].join("\n");
  assert.equal(spawnSync(process.execPath, ["-e", codigo]).status, 0);
});

prueba("AUD-020 cobros concurrentes serializados conservan el saldo y las estadísticas", async () => {
  const cuenta = "444@s.whatsapp.net";
  eco.sumar(cuenta, { monedas: 20 });
  const cobros = await Promise.all(Array.from({ length: 25 }, async () => eco.quitar(cuenta, 1)));
  assert.equal(cobros.filter(Boolean).length, 20);
  assert.equal(eco.getPerfil(cuenta).monedas, 0);
  await Promise.all(Array.from({ length: 25 }, async () => eco.sumar(cuenta, { monedas: 2, partida: true })));
  assert.equal(eco.getPerfil(cuenta).monedas, 50);
  assert.equal(eco.getPerfil(cuenta).partidas, 25);
});

prueba("D2/D3 consentimiento, confirmaciones, pausas, fallos, duplicado, cuota y revocación de rol", async () => {
  const d = require("./commands/comunidad/difusion"), fallido = "dif-falla@g.us", excluido = "dif-revocado@g.us";
  const valido = "dif-valido@g.us", observado = "dif-observado@g.us";
  dbm.saveGrupo(observado, dbm.getGrupo(observado));
  const salida = [];
  const sock = {
    user: { id: bot },
    groupMetadata: async () => ({ participants: [{ id: bot }, { id: admin, admin: "admin" }, { id: user }] }),
    sendMessage: async (j, c) => {
      if (j === fallido && c.text.includes("Anuncio Nexa")) throw Object.assign(new Error("fallo sintético"), { code: "ETIMEDOUT" });
      salida.push({ j, ...c });
    },
  };
  const accion = (cmd, actor = owner, chat = actor, tipo = "anuncioall", esperar) =>
    d.manejarDifusion(cmd, cmd, chat, actor, sock, tipo, { esperar });
  const codigo = () => /confirmar ([a-f0-9]{8})/.exec(salida.at(-1).text)?.[1];
  const enviadas = () => salida.filter(({ text }) => text.includes("Anuncio Nexa"));
  await d.registro("!anuncio registro autorizar", valido, user, sock);
  assert.match(salida.at(-1).text, /administrador vigente/);
  for (const chat of [fallido, excluido, valido]) {
    await d.registro("!anuncio registro autorizar", chat, admin, sock);
    assert.match(salida.at(-1).text, /Grupo autorizado/);
  }
  await accion("!anuncioall aviso");
  const token = codigo();
  assert.ok(token);
  assert.deepEqual(enviadas(), []);
  await accion("!anuncioall confirmar " + token, owner, valido);
  assert.match(salida.at(-1).text, /inválida/);
  await d.registro("!anuncio registro retirar", excluido, admin, sock);
  let pausas = 0;
  const pausa = async (ms) => { assert.ok(ms > 0); pausas++; };
  const confirmar = () => accion("!anuncioall confirmar " + token, owner, owner, "anuncioall", pausa);
  await Promise.all([confirmar(), confirmar()]);
  assert.deepEqual(enviadas().map(({ j }) => j), [valido]);
  assert.equal(pausas, 2);
  const fila = dbm.leerAjustes().historialDifusion.at(-1);
  assert.equal(fila.por, owner);
  assert.equal(fila.estado, "terminada");
  assert.deepEqual(fila.resultados.map((x) => x.estado), ["error", "excluido", "enviado"]);
  assert.equal(fila.resultados[0].error, "ETIMEDOUT");
  await accion("!anuncioall segundo");
  await accion("!anuncioall confirmar " + codigo());
  assert.match(salida.at(-1).text, /cuota/);
  await accion("!modanuncio texto", mod, mod, "modanuncio");
  const deMod = codigo();
  assert.ok(deMod);
  rol.delMod("776");
  await accion("!modanuncio confirmar " + deMod, mod, mod, "modanuncio");
  assert.match(salida.at(-1).text, /Solo el Owner o un moderador/);
  assert.equal(enviadas().length, 1);
});

const { crearRespaldo, validarRespaldo, restaurarFueraDeLinea, rutas, pendienteRestauracion } = require("./database/respaldo");
const { leerJson, escribirJsonAtomico, escribirBytesAtomicos } = require("./utils/jsonSeguro");
const muestras = {
  "data/db.json": { grupos: {}, baneados: {} },
  "backups/db.backup.json": { grupos: {}, baneados: {} },
  "data/contextos_v2.json": { version: 2, conversaciones: {} },
  "database/stats.json": { grupos: {} },
  "database/mods.json": [],
  "database/announcements.json": [],
  "database/sugerencias.json": { comandos: [], cambios: [], mejoras: [] },
  "database/academico.json": { tareas: [], examenes: [] },
};

function conDatos(fn) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "ficticio-nexa-"));
  const origen = path.join(base, "origen"), destino = path.join(base, "destino");
  try {
    for (const ruta of rutas) escribirJsonAtomico(path.join(origen, ruta), muestras[ruta] ?? {});
    return fn(origen, destino);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
}

prueba("NX-08 restauración desechable valida todas las entradas, resguarda bytes previos y revierte fallos", () => conDatos((origen, destino) => {
  const copia = crearRespaldo(origen);
  assert.equal(validarRespaldo(copia).size, rutas.length);
  for (const alterar of [
    (doc) => doc.archivos.pop(),
    (doc) => { doc.archivos[0].ruta = "../externo.json"; },
    (doc) => { doc.archivos[0].sha256 = "0".repeat(64); },
    (doc) => { doc.version = 999; },
  ]) {
    const doc = JSON.parse(copia); alterar(doc);
    assert.throws(() => restaurarFueraDeLinea(JSON.stringify(doc), destino));
    assert.equal(fs.existsSync(destino), false);
  }
  const relativo = "data/db.json", previa = Buffer.from('{"grupos":{},"baneados":{},"previa":1}\n');
  escribirBytesAtomicos(path.join(destino, relativo), previa);
  let intento = 0;
  assert.throws(() => restaurarFueraDeLinea(copia, destino, { grabar: (archivo, bytes) => {
    if (++intento === 3) throw new Error("fallo de escritura simulado");
    escribirBytesAtomicos(archivo, bytes, { reemplazarCorrupto: true });
  } }), /fallo de escritura/);
  assert.equal(pendienteRestauracion(destino), false);
  assert.deepEqual(fs.readFileSync(path.join(destino, relativo)), previa);
  const salida = restaurarFueraDeLinea(copia, destino);
  assert.equal(salida.aplicados, rutas.length);
  assert.deepEqual(fs.readFileSync(path.join(destino, "backups", salida.carpeta, relativo)), previa);
  for (const ruta of rutas) assert.deepEqual(fs.readFileSync(path.join(destino, ruta)), fs.readFileSync(path.join(origen, ruta)));
}));

prueba("NX-09 cada almacén corrupto bloquea lectura y escritura, conserva bytes y permite restauración verificada", () => conDatos((origen) => {
  const copia = crearRespaldo(origen);
  for (const ruta of rutas) {
    const archivo = path.join(origen, ruta), antes = fs.readFileSync(archivo);
    const corrupto = Buffer.from([123, 255, 128, 10]);
    fs.writeFileSync(archivo, corrupto);
    assert.throws(() => leerJson(archivo, () => ({})), /dañado/i, ruta);
    assert.throws(() => escribirJsonAtomico(archivo, {}), /dañado/i, ruta);
    assert.throws(() => crearRespaldo(origen), /dañado/i, ruta);
    assert.deepEqual(fs.readFileSync(archivo), corrupto);
    const guardados = fs.readdirSync(path.dirname(archivo)).filter((f) => f.startsWith(path.basename(archivo) + ".corrupto-"));
    assert.ok(guardados.some((n) => fs.readFileSync(path.join(path.dirname(archivo), n)).equals(corrupto)), ruta);
    restaurarFueraDeLinea(copia, origen);
    assert.deepEqual(fs.readFileSync(archivo), antes);
  }
}));

prueba("NX-10 un bloqueo activo se conserva y un proceso muerto deja un bloqueo recuperable", () => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "nexa-pid-"));
  const { bloquear } = require("./utils/bloqueoInstancia");
  const codigo = 'require("./utils/bloqueoInstancia").bloquear(process.argv[1]);';
  const archivo = path.join(carpeta, "nexa.instancia.lock");
  try {
    const soltar = bloquear(carpeta);
    const vigente = fs.readFileSync(archivo);
    assert.notEqual(spawnSync(process.execPath, ["-e", codigo, carpeta]).status, 0);
    assert.deepEqual(fs.readFileSync(archivo), vigente);
    soltar();
    assert.equal(spawnSync(process.execPath, ["-e", codigo, carpeta]).status, 0);
    const huerfano = fs.readFileSync(archivo);
    const recuperado = bloquear(carpeta);
    assert.notDeepEqual(fs.readFileSync(archivo), huerfano);
    recuperado();
    fs.writeFileSync(archivo, JSON.stringify({ pid: process.pid, id: "38a6a822-ae7a-4c38-ab91-b81915b41b7e" }));
    const antiguo = fs.readFileSync(archivo);
    assert.throws(() => bloquear(carpeta), /ya está bloqueado/);
    assert.deepEqual(fs.readFileSync(archivo), antiguo);
  } finally { fs.rmSync(carpeta, { recursive: true, force: true }); }
});

prueba("AUD-018 arranque se bloquea por restauración pendiente y libera su propio lock", () => {
  fs.writeFileSync("data/nexa.restauracion.json", '{"carpeta":"incompleta"}');
  try {
    const run = spawnSync(process.execPath, ["index.js"], { encoding: "utf8", timeout: 5000 });
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /restauración interrumpida/i);
    assert.equal(fs.existsSync("data/nexa.instancia.lock"), false);
  } finally { fs.unlinkSync("data/nexa.restauracion.json"); }
});

prueba("S-01 y S-02 validan entrada, URL de metadata y tamaño final con subprocess simulado", async () => {
  const script = [
    'const assert = require("node:assert/strict");',
    'const fs = require("node:fs"), path = require("node:path");',
    'const { EventEmitter } = require("node:events");',
    'const cp = require("node:child_process"), cfg = require("./config/config");',
    'const { validarUrlMedia } = require("./commands/multimedia/utils");',
    'const permitida = "https://youtu.be/dQw4w9WgXcQ";',
    'assert.equal(validarUrlMedia(permitida), permitida);',
    'assert.throws(() => validarUrlMedia("https://example.invalid/watch?v=material"));',
    'let salida = {}, captura;',
    'cp.spawn = (bin, args, opciones) => {',
    '  captura = args;',
    '  const e = new EventEmitter(); e.stdout = new EventEmitter(); e.stderr = new EventEmitter();',
    '  queueMicrotask(() => {',
    '    if (args.includes("--dump-single-json")) e.stdout.emit("data", Buffer.from(JSON.stringify(salida)));',
    '    else fs.writeFileSync(path.join(opciones.cwd, "resultado.mp4"), Buffer.alloc(1001));',
    '    e.emit("close", 0);',
    '  });',
    '  return e;',
    '};',
    'const { obtenerMetadata, descargar } = require("./commands/multimedia/ytdlp");',
    '(async () => {',
    '  cfg.YTDLP_MAX_BYTES = 1000;',
    '  salida = { duration: 25, filesize: 30, webpage_url: "https://example.invalid/video" };',
    '  await assert.rejects(obtenerMetadata(permitida));',
    '  salida = { duration: 25, filesize_approx: 1001, webpage_url: permitida };',
    '  await assert.rejects(obtenerMetadata(permitida), /tamaño máximo/);',
    '  salida.filesize_approx = 10;',
    '  assert.equal((await obtenerMetadata(permitida)).duration, 25);',
    '  const dir = fs.mkdtempSync(path.join("temp", "media-sintetica-"));',
    '  try { await assert.rejects(descargar(permitida, path.resolve(dir)), /tamaño máximo/); }',
    '  finally { fs.rmSync(dir, { recursive: true, force: true }); }',
    '  assert.ok(captura.includes("--max-filesize"));',
    '})().catch((e) => { console.error(e); process.exitCode = 1; });',
  ].join("\n");
  const resultado = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 8000 });
  assert.equal(resultado.status, 0, resultado.stderr);
});

prueba("NX-08 CLI valida un respaldo y aplica solo en la copia desechable", () => conDatos((origen, destino) => {
  const copia = path.join(origen, "respaldo.json");
  fs.writeFileSync(copia, crearRespaldo(origen));
  fs.mkdirSync(path.join(destino, "scripts"), { recursive: true });
  for (const dir of ["database", "utils", "config", "commands"]) {
    fs.cpSync(dir, path.join(destino, dir), { recursive: true, filter: (ruta) => !ruta.endsWith(".json") });
  }
  fs.cpSync("node_modules", path.join(destino, "node_modules"), { recursive: true });
  const cli = path.join(destino, "scripts", "restaurar_nexa.js");
  fs.copyFileSync("scripts/restaurar_nexa.js", cli);
  const correr = (...flags) => spawnSync(process.execPath, [cli, copia, ...flags], { cwd: destino, encoding: "utf8", timeout: 8000 });
  const previa = correr();
  assert.equal(previa.status, 0, previa.stderr);
  assert.equal(fs.existsSync(path.join(destino, "data")), false);
  const hecha = correr("--aplicar");
  assert.equal(hecha.status, 0, hecha.stderr);
  for (const ruta of rutas) assert.deepEqual(fs.readFileSync(path.join(destino, ruta)), fs.readFileSync(path.join(origen, ruta)));
  assert.equal(fs.existsSync(path.join(destino, "data/nexa.instancia.lock")), false);
}));

(async () => {
  let fallos = 0;
  await startBot();
  for (const { nombre, fn } of pruebas) {
    try { await fn(); console.log("PASS " + nombre); }
    catch (error) { fallos++; console.error("FAIL " + nombre, error); }
  }
  Date.now = ahoraReal;
  process.exit(fallos ? 1 : 0);
})().catch((error) => { console.error("FAIL preparación de pruebas", error); process.exit(1); });
