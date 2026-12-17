const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { performance } = require("node:perf_hooks");
const { setImmediate: siguienteTurno } = require("node:timers/promises");
const { spawnSync } = require("node:child_process");

process.env.OWNER = "900";
process.env.ADMIN2 = "800";
const b = require("@whiskeysockets/baileys");
const { contieneLink, MAX_TEXTO_ANTILINK } = require("./utils/helpers");
const { startBot } = require("./index");
const { loadDB } = require("./database/db");
const dbm = require("./database/dbManager");
const roles = require("./middlewares/owner");
const moderacion = require("./commands/moderacion");
const alias = require("./commands/admin_aliases");
const { crearRegistroAlbumes, ambitoAlbum } = require("./utils/antifloodAlbumes");
const pn = (n) => n + "@s.whatsapp.net";
const owner = pn(900), admin2 = pn(800), admin = pn(700), usuario = pn(600), otro = pn(601);
const participantes = [owner, admin2, admin, usuario, otro].map((id) =>
  ({ id, admin: id === admin ? "admin" : null }));
const casos = [];
const caso = (nombre, fn) => casos.push({ nombre, fn });
let n = 0;
const grupo = (cfg = {}) => {
  const id = "ultima-" + ++n + "@g.us";
  dbm.saveGrupo(id, { ...dbm.getGrupo(id), ...cfg });
  return id;
};
const mensaje = (text, ids = []) => ({ extendedTextMessage: { text, contextInfo: { mentionedJid: ids } } });
async function emitir(chat, actor, message, claveExtra = {}) {
  b.__out.length = 0;
  await b.__h["messages.upsert"]({ type: "notify", messages: [{
    key: { remoteJid: chat, participant: actor, id: "ultima-msg-" + ++n, ...claveExtra }, message,
  }] });
  return b.__out.map(({ c }) => c);
}
const borrado = (out) => out.some((p) => p.delete);
const respuesta = (out) => out.map((p) => p.text || "").join("\n");

caso("F-01 escanea texto largo y Markdown incompleto con latencia acotada", async () => {
  const repetido = "[".repeat(120000);
  const largos = [
    [repetido, false],
    ["[frase sin cierre ".repeat(10500), false],
    ["texto diario\n".repeat(15000) + "\n[Visitar](casino.io)", true],
    ["[".repeat(100000) + "\r\nSitio\nweb:\ncasino.io", true],
    [(".".repeat(3999) + "!x ").repeat(60), false],
    ["https://example.invalid/" + "a".repeat(120000), true],
    ["x".repeat(MAX_TEXTO_ANTILINK + 5000), false],
  ];
  let tiempoMaximo = 0, demoraMaxima = 0;
  for (const [entrada, esperado] of largos) {
    const antes = performance.now();
    const turno = siguienteTurno().then(() => performance.now() - antes);
    assert.equal(contieneLink(entrada), esperado);
    tiempoMaximo = Math.max(tiempoMaximo, performance.now() - antes);
    demoraMaxima = Math.max(demoraMaxima, await turno);
  }
  console.log("MEDICIÓN F-01: máximo síncrono " + tiempoMaximo.toFixed(2) +
    " ms, turno siguiente " + demoraMaxima.toFixed(2) + " ms");
  assert.ok(tiempoMaximo < 750 && demoraMaxima < 1000, "Presupuesto de latencia excedido");
  assert.equal(contieneLink("Hola. Nos vemos mañana."), false);
  assert.equal(contieneLink("Consulta https://example.invalid"), true);
});

caso("F-01 el límite reutiliza el tratamiento de contenido incompleto y conserva las exenciones", async () => {
  const chat = grupo({ antilink: true });
  const largo = "mensaje normal sin enlaces\n".repeat(5000);
  assert.deepEqual(await emitir(chat, usuario, { conversation: largo }), []);
  const excedido = "[".repeat(MAX_TEXTO_ANTILINK + 2000);
  const antes = loadDB().grupos[chat]?.advertencias;
  assert.ok(borrado(await emitir(chat, usuario, { conversation: excedido })));
  assert.deepEqual(loadDB().grupos[chat]?.advertencias, antes);
  assert.deepEqual(await emitir(chat, admin2, { conversation: excedido }), []);
  const link = await emitir(chat, usuario, { conversation: largo + "https://example.invalid" });
  assert.ok(borrado(link));
  assert.ok(loadDB().grupos[chat].advertencias[usuario]?.length > 0);
});

caso("F-02/F-03 documenta la cuota común en álbumes consecutivos y su aislamiento", () => {
  const registro = crearRegistroAlbumes(10000);
  const cargar = (chat, actor, id, count, ahora) =>
    registro.registrar(ambitoAlbum(chat, actor), id, { expectedImageCount: count }, ahora);
  const parte = (chat, actor, id, indice, ahora) => registro.consumir(ambitoAlbum(chat, actor),
    { id: id + "-" + indice }, chat, actor, { claseAlbum: "image", asociacion: {
      associationType: 1, parentMessageKey: { id, remoteJid: chat, participant: actor, fromMe: true },
      messageIndex: indice,
    } }, ahora);
  for (const [i, cuantos] of [7, 10, 25, 30].entries()) {
    const chat = "alb-una-" + i + "@g.us", segundoChat = "alb-dos-" + i + "@g.us";
    assert.equal(parte(chat, usuario, "sin-cabecera", 0, 0), false);
    assert.equal(cargar(chat, usuario, "inválida", 31, 0), false);
    assert.ok(cargar(chat, usuario, "primero", cuantos, 0));
    assert.ok(cargar(chat, usuario, "siguiente", cuantos, 0));
    assert.ok(cargar(chat, otro, "siguiente", cuantos, 0));
    assert.ok(cargar(segundoChat, usuario, "siguiente", cuantos, 0));
    for (let indice = cuantos - 1; indice >= 0; indice--) {
      // Índices válidos fuera de orden, siempre después de su cabecera.
      assert.ok(parte(chat, usuario, "primero", indice, 1));
      assert.equal(parte(chat, usuario, "siguiente", indice, 1), false);
      assert.ok(parte(chat, otro, "siguiente", indice, 1));
      assert.ok(parte(segundoChat, usuario, "siguiente", indice, 1));
    }
    registro.limpiar(10002);
    for (let indice = 0; indice < cuantos; indice++) {
      assert.ok(parte(chat, usuario, "siguiente", indice, 10002));
    }
    assert.equal(parte(chat, usuario, "siguiente", cuantos, 10002), false);
  }
});

caso("F-04 antiraid guarda origen automático y conserva D4 y los permisos de gestión", async () => {
  const chat = grupo({ antiraid: true });
  await b.__h["group-participants.update"]({ id: chat, participants: [usuario, admin2, owner], action: "add" });
  const restricciones = loadDB().grupos[chat].silenciados;
  assert.deepEqual(Object.keys(restricciones), [usuario]);
  assert.deepEqual(restricciones[usuario], { hasta: restricciones[usuario].hasta, origen: "antiraid" });
  assert.ok(restricciones[usuario].hasta > Date.now());
  const out = await emitir(chat, admin, mensaje("!quitarsilencio @600", [usuario]));
  assert.match(respuesta(out), /silencio automático de antiraid/);
  assert.deepEqual(loadDB().grupos[chat].silenciados, restricciones);
  assert.ok(borrado(await emitir(chat, usuario, { conversation: "mensaje" })));
  const listado = await emitir(chat, owner, { conversation: "!silenciados" });
  assert.match(respuesta(listado), /\(antiraid\)/);
  const outOwner = await emitir(chat, owner, mensaje("!quitarsilencio @600", [usuario]));
  assert.match(respuesta(outOwner), /volver a escribir/);
  assert.deepEqual(loadDB().grupos[chat].silenciados, {});
});

caso("F-05/F-06 combina formato de dominio y contexto sin confundir texto técnico", () => {
  const positivos = ["proyecto-web.io", "equipo-legal.es", "contacto-central.me", "viaje24.to",
    "Página web: casino.io", "[Abrir](descuentos.me)", "Enlace:\nviaja.to", "https://libcrypto.so",
    "libcrypto.so/version", "www.readme.md#manual", "https://README.md#uso", "no.se/ruta", "wa.me",
    "qué-hacer.es/ruta", "https://youtube.com/@nexa", "xn--caf-dma.fr", "例子.中国"];
  const negativos = ["no.se", "claro.si", "aquí.no", "ok.to", "ve-ya.no", "miweb.io", "vale.me",
    "gana.es", "casino.io", "script.sh", "libcrypto.so", "mira README.md#instalacion",
    "revisa CHANGELOG.md#version", "nombre+otra@proyecto-web.io", "mi-link: casino.io",
    "[sin cerrar\n nombre](casino.io)", "cierra ](casino.io)", "versión 2.0.1", "ASP.NET"];
  for (const t of positivos) assert.equal(contieneLink(t), true, t);
  for (const t of negativos) assert.equal(contieneLink(t), false, t);
});

caso("F-07 duración mal situada o inválida no abre un silencio ni escribe historial", async () => {
  const chat = grupo();
  const db = { grupos: {}, baneados: {} };
  let respuesta;
  const sock = { groupMetadata: async () => ({ participants: participantes }), sendMessage: async (_, p) => { respuesta = p.text; } };
  for (const cmd of ["!silenciar", "!silenciar 15", "!silenciar 15 @600", "!silenciar @600 15 @601",
    "!silenciar @600 5 6", "!silenciar @600 texto extra", "!silenciar @600 1h", "!silenciar @600 1.5",
    "!silenciar @600 -4", "!silenciar @600 +4", "!silenciar @600 0", "!silenciar @600 01e9",
    "!silenciar @600 9007199254740991", "!mute @600 8888888888888888888", "!mute 5 @600"]) {
    const antes = fs.readFileSync("data/db.json");
    await (cmd.startsWith("!mute") ? alias : moderacion).manejar(cmd, cmd,
      { message: mensaje(cmd, [usuario]) }, chat, owner, sock, db, true, true);
    assert.match(respuesta, /Uso: !silenciar @usuario \[minutos positivos al final\]/, cmd);
    assert.deepEqual(db.grupos, {}, cmd);
    assert.deepEqual(fs.readFileSync("data/db.json"), antes, cmd);
  }
  const cmd = "!silenciar @600 3";
  await moderacion.manejar(cmd, cmd, { message: mensaje(cmd) }, chat, owner, sock, db, true, true);
  assert.match(respuesta, /Uso:/);
});

caso("F-07 duración válida y silencio permanente quedan persistidos con su origen", async () => {
  const chat = grupo();
  const antes = Date.now();
  const salida = await emitir(chat, owner, mensaje("!mute @600 @601 03", [usuario, otro]));
  assert.match(respuesta(salida), /3 minutos/);
  const silencios = loadDB().grupos[chat].silenciados;
  for (const target of [usuario, otro]) {
    assert.equal(silencios[target].origen, "manual");
    assert.ok(silencios[target].hasta >= antes + 180000 && silencios[target].hasta <= Date.now() + 180000);
  }
  assert.equal(silencios[usuario].hasta, silencios[otro].hasta);
  const out = await emitir(chat, owner, mensaje("!silenciar @600", [usuario]));
  assert.match(respuesta(out), /permanentemente/);
  assert.equal(loadDB().grupos[chat].silenciados[usuario].hasta, null);
  assert.deepEqual(loadDB().grupos[chat].silenciados[otro], silencios[otro]);
});

caso("F-08 la escritura atómica conserva roles, formato y modo frente a fallos", () => {
  const archivo = path.resolve("config/owners.json");
  const anterior = fs.readFileSync(archivo);
  const modoAnterior = fs.statSync(archivo).mode & 0o777;
  const config = { owners: ["4900"], owner_lids: [], admin2_phones: ["4800"], admin2_lids: [], otro: "conservar" };
  const original = Buffer.from("\uFEFF" + JSON.stringify(config));
  const tem = () => fs.readdirSync("config").filter((n) => n.startsWith("owners.json.") && n.endsWith(".tmp"));
  try {
    fs.writeFileSync(archivo, original);
    if (process.platform !== "win32") fs.chmodSync(archivo, 0o640);
    for (const operacion of ["writeFileSync", "fsyncSync", "renameSync"]) {
      const funcion = fs[operacion];
      fs[operacion] = function (...args) {
        if (operacion === "writeFileSync") funcion.call(fs, args[0], Buffer.from("{"));
        if (operacion === "renameSync") {
          assert.equal(path.dirname(args[0]), path.dirname(archivo));
          assert.equal(args[1], archivo);
        }
        throw new Error("fallo sintético " + operacion);
      };
      try { assert.throws(() => roles.agregarOwner(pn(4901)), /fallo sintético/); }
      finally { fs[operacion] = funcion; }
      assert.deepEqual(fs.readFileSync(archivo), original);
      assert.deepEqual(tem(), []);
      assert.equal(roles.esOwner(pn(4901), null), false);
    }
    assert.equal(roles.agregarOwner(pn(4901)), true);
    assert.equal(roles.agregarOwner("6911@lid"), true);
    assert.equal(roles.esOwner(pn(4901), null), true);
    assert.equal(roles.esOwner("6911@lid", null), true);
    assert.equal(roles.esAdmin2(pn(4800), null), true);
    assert.deepEqual(JSON.parse(fs.readFileSync(archivo, "utf8")), {
      ...config, owners: ["4900", "4901"], owner_lids: ["6911"],
    });
    if (process.platform !== "win32") assert.equal(fs.statSync(archivo).mode & 0o777, 0o640);
    assert.deepEqual(tem(), []);
  } finally {
    fs.writeFileSync(archivo, anterior);
    fs.chmodSync(archivo, modoAnterior);
  }
});

caso("F-08 interrupción antes del rename conserva el original y permite reintentar", () => {
  const archivo = "config/owners.json";
  const antes = fs.readFileSync(archivo);
  const limpiar = () => fs.readdirSync("config").filter((n) => n.startsWith("owners.json.") && n.endsWith(".tmp"));
  try {
    const codigo = `const fs = require("node:fs"); const roles = require("./middlewares/owner");
      fs.renameSync = () => process.exit(81); roles.agregarOwner("4902@s.whatsapp.net");`;
    const p = spawnSync(process.execPath, ["-e", codigo], { encoding: "utf8" });
    assert.equal(p.status, 81, p.stderr);
    assert.deepEqual(fs.readFileSync(archivo), antes);
    assert.equal(roles.esOwner(pn(4902), null), false);
    const pendientes = limpiar();
    assert.equal(pendientes.length, 1);
    assert.equal(roles.agregarOwner(pn(4902)), true);
    assert.equal(roles.esOwner(pn(4902), null), true);
    assert.deepEqual(limpiar(), pendientes);
  } finally {
    fs.writeFileSync(archivo, antes);
    for (const nombre of limpiar()) fs.rmSync(path.join("config", nombre));
  }
});

(async () => {
  await startBot();
  b.default().groupMetadata = async () => ({ participants: participantes, subject: "grupo sintético" });
  let fallos = 0;
  for (const { nombre, fn } of casos) {
    try { await fn(); console.log("PASS " + nombre); }
    catch (error) { ++fallos; console.error("FAIL " + nombre, error); }
  }
  process.exit(fallos ? 1 : 0);
})().catch((error) => { console.error("FAIL arranque última corrección", error); process.exit(1); });
