const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

process.env.OWNER = "999";
process.env.ADMIN2 = "777";
process.env.COOLDOWN_MS = "100";
process.env.LIMITE_MIN = "1000";

const b = require("@whiskeysockets/baileys");
const { startBot } = require("./index");
const dbm = require("./database/dbManager");
const { loadDB } = require("./database/db");
const mod = require("./commands/moderadores/modManager");
const { manejar: moderar } = require("./commands/moderacion");
const { manejar: proteger } = require("./commands/proteccion");
const { contieneLink } = require("./utils/helpers");
const { parsear } = require("./utils/jsonSeguro");
const { crearRespaldo, validarRespaldo } = require("./database/respaldo");

const pn = (id) => id + "@s.whatsapp.net";
const [normal, admin, moderador, admin2, owner] = [222, 111, 776, 777, 999].map(pn);
const lista = [{ id: normal }, { id: admin, admin: "admin" }, { id: moderador },
  { id: admin2 }, { id: owner }, { id: pn(888), admin: "admin" }, { id: pn(223) }];
const registra = (chat, cfg) => dbm.saveGrupo(chat, { ...dbm.getGrupo(chat), ...cfg });
const mensaje = (text, mentionedJid) => ({ message: { extendedTextMessage: { text, contextInfo: { mentionedJid } } } });
const conversar = (conversation) => ({ conversation });
const anidar = (n, contenido) => {
  const tipos = ["ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2", "documentWithCaptionMessage"];
  for (let i = 0; i < n; i++) contenido = { [tipos[i % tipos.length]]: { message: contenido } };
  return contenido;
};
const bom = (datos) => Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(JSON.stringify(datos))]);
const originalNow = Date.now;
let ahora = originalNow(), numero = 0;
Date.now = () => ahora;
const pruebas = [];
const prueba = (nombre, fn) => pruebas.push({ nombre, fn });

async function emitir(chat, actor, contenido) {
  ahora += 150;
  const key = { remoteJid: chat, id: "final-" + ++numero, participant: actor };
  b.__out.length = 0;
  await b.__h["messages.upsert"]({ type: "notify", messages: [{ key, message: contenido }] });
  return b.__out.map(({ c }) => c);
}
const borrado = (r) => r.some((c) => c.delete);
const textos = (r) => r.map((c) => c.text || "").join("\n");

prueba("M-1 mods.json y db.json con BOM mantienen roles, estado y bytes en respaldos", async () => {
  const archivo = "data/db.json", mods = "database/mods.json";
  const principal = bom({ grupos: { "historia@g.us": { config: {} } }, baneados: {} });
  const moderadores = bom(["776"]);
  fs.writeFileSync(archivo, principal);
  fs.writeFileSync(mods, moderadores);
  assert.equal(mod.esMod(moderador), true);
  assert.equal(await mod.esModAsync(b.default(), normal, "bom@g.us"), false);
  assert.ok(loadDB().grupos["historia@g.us"]);
  const payload = validarRespaldo(crearRespaldo());
  assert.deepEqual(payload.get(archivo), principal);
  assert.deepEqual(payload.get(mods), moderadores);
  assert.deepEqual(fs.readFileSync(archivo), principal);
  assert.deepEqual(fs.readFileSync(mods), moderadores);
  const chat = "despacho-bom@g.us";
  assert.match(textos(await emitir(chat, moderador, conversar("!antilink on"))), /Activado/);
  assert.match(textos(await emitir(chat, normal, conversar("!antilink off"))), /No tienes permisos/);
});

prueba("M-1 UTF-8 y estructura inválidos siguen rechazados y recuperación acepta respaldo con BOM", () => {
  const archivo = "data/db.json", anterior = fs.readFileSync(archivo);
  const respaldo = "backups/db.backup.json";
  const corrupto = Buffer.from([0xef, 0xbb, 0xbf, 0x7b, 0xff, 0x7d]);
  assert.throws(() => parsear(corrupto));
  assert.throws(() => parsear(bom([]), (v) => !Array.isArray(v)));
  try {
    fs.writeFileSync(archivo, corrupto);
    fs.writeFileSync(respaldo, bom({ grupos: { "recuperado-bom@g.us": { config: {} } }, baneados: {} }));
    assert.ok(loadDB().grupos["recuperado-bom@g.us"]);
    assert.ok(fs.readdirSync("data").filter((n) => n.startsWith("db.json.corrupto-"))
      .some((n) => fs.readFileSync(path.join("data", n)).equals(corrupto)));
  } finally {
    fs.writeFileSync(archivo, anterior);
    fs.rmSync(respaldo, { force: true });
  }
});

prueba("M-2 matriz de los cinco rangos, sin registros ni historial en operaciones rechazadas", async () => {
  const actores = [normal, admin, moderador, admin2, owner];
  const sock = b.default();
  for (const [rango, emisor] of actores.entries()) {
    for (const [nivel, destino] of actores.entries()) {
      const chat = "jerarquia-" + rango + "-" + nivel + "@g.us", db = { grupos: {}, baneados: {} };
      b.__out.length = 0;
      const cmd = "!silenciar @objetivo 1";
      await moderar(cmd, cmd, mensaje(cmd, [destino]), chat, emisor, sock, db, rango > 0, true);
      const respuesta = textos(b.__out.map(({ c }) => c));
      if (rango > 0 && nivel <= rango && nivel !== 4) {
        assert.equal(db.grupos[chat].silenciados[destino].origen, "manual");
        assert.equal(db.grupos[chat].historial.length, 1);
        assert.match(respuesta, /Silenciado/);
      } else {
        assert.deepEqual(db.grupos, {});
        assert.match(respuesta, rango === 0 ? /No tienes permisos/ : nivel === 4 ? /Owner no puede/ : /rango superior/);
      }
    }
  }
});

prueba("M-2 identidad PN/LID, pertenencia, lotes sin efectos parciales y alias de retiro", async () => {
  const chat = "identidad-silencios@g.us";
  const modLid = "9776@lid", falsoLid = "776@lid";
  registra(chat, { silencedUsers: [moderador], antilink: true });
  const sock = b.default();
  const anterior = sock.groupMetadata;
  sock.groupMetadata = async () => ({ subject: "G", participants: [
    ...lista.map((p) => p.id === moderador ? { id: modLid, phoneNumber: moderador } : p), { id: falsoLid },
  ] });
  const enviar = (actor, t, ...objetivos) => emitir(chat, actor, mensaje(t, objetivos).message);
  const silenciar = "!silenciar @objetivo 1";
  try {
    assert.match(textos(await enviar(admin, silenciar, pn(223), modLid)), /rango superior/);
    assert.equal(loadDB().grupos[chat]?.silenciados?.[pn(223)], undefined);
    assert.match(textos(await enviar(admin, silenciar, pn(9901))), /participantes verificados/);
    assert.match(textos(await enviar(admin, silenciar, falsoLid)), /Silenciado/);
    assert.match(textos(await enviar(admin2, silenciar, modLid)), /autor no verificable/);
    assert.deepEqual(dbm.getGrupo(chat).silencedUsers, [moderador]);
    assert.ok(borrado(await emitir(chat, modLid, conversar("!ping"))));
    assert.match(textos(await enviar(owner, silenciar, modLid)), /Silenciado/);
    assert.match(textos(await enviar(owner, "!unmute @objetivo", moderador)), /volver a escribir/);
    assert.deepEqual(dbm.getGrupo(chat).silencedUsers, []);
    assert.deepEqual(await emitir(chat, modLid, conversar("https://example.invalid")), []);
    const privado = await emitir(owner, owner, mensaje(silenciar, [admin]).message);
    assert.match(textos(privado), /Solo en grupos/);
  } finally { sock.groupMetadata = anterior; }
});

prueba("M-2/B-5 protección directa delega la jerarquía y conserva retiro de ambos almacenes", async () => {
  const chat = "proteger-silencios@g.us", db = { grupos: {}, baneados: {} };
  const sock = b.default();
  for (const [actor, destino, re] of [[admin, admin2, /rango superior/], [owner, admin2, /Silenciado/]]) {
    b.__out.length = 0;
    const t = "!silenciar @objetivo";
    await proteger(t, t, mensaje(t, [destino]), chat, actor, sock, db, true, true);
    assert.match(textos(b.__out.map(({ c }) => c)), re);
  }
  registra(chat, { silencedUsers: [admin2] });
  b.__out.length = 0;
  await proteger("!quitarsilencio", "!quitarsilencio", mensaje("!quitarsilencio", [admin2]), chat, admin, sock, db, true, true);
  assert.match(textos(b.__out.map(({ c }) => c)), /rango superior/);
  assert.deepEqual(dbm.getGrupo(chat).silencedUsers, [admin2]);
  await proteger("!quitarsilencio", "!quitarsilencio", mensaje("!quitarsilencio", [admin2]), chat, owner, sock, db, true, true);
  assert.deepEqual(dbm.getGrupo(chat).silencedUsers, []);
  assert.deepEqual(db.grupos[chat].silenciados, {});
});

prueba("M-2/B-4 corrupción impide decidir una sanción inferior y no deja autorización obsoleta", async () => {
  const archivo = "database/mods.json", anterior = fs.readFileSync(archivo), sock = b.default();
  const pathMod = path.resolve(archivo), lectura = fs.readFileSync;
  let lecturas = 0;
  fs.readFileSync = function (f, ...args) {
    if (f === pathMod) lecturas++;
    return lectura.call(this, f, ...args);
  };
  try {
    assert.equal(await mod.esModAsync(sock, normal, ""), false);
    assert.equal(lecturas, 1);
    assert.equal(await mod.esModAsync(sock, moderador, ""), true);
    assert.equal(lecturas, 2);
    const alterno = "97770@lid";
    const desconectado = { signalRepository: { lidMapping: { getPNForLID: async () => {
      fs.writeFileSync(archivo, "[]");
      return moderador;
    } } } };
    assert.equal(await mod.esModAsync(desconectado, alterno, ""), false);
    assert.equal(lecturas, 4);
    assert.equal(await mod.esModAsync(sock, moderador, ""), false);
    fs.writeFileSync(archivo, "roto");
    const t = "!silenciar @objetivo", chat = "silencios-corrupto@g.us", db = { grupos: {}, baneados: {} };
    b.__out.length = 0;
    await moderar(t, t, mensaje(t, [moderador]), chat, admin, sock, db, true, true);
    assert.match(textos(b.__out.map(({ c }) => c)), /No pude verificar los rangos/);
    assert.deepEqual(db.grupos, {});
    await moderar(t, t, mensaje(t, [moderador]), chat, owner, sock, db, true, true);
    assert.equal(db.grupos[chat].silenciados[moderador].origen, "manual");
  } finally { fs.readFileSync = lectura; fs.writeFileSync(archivo, anterior); }
});

prueba("M-3 registro IANA completo y excepciones, con dominios nuevos, rutas e IDN", async () => {
  const dominios = ["gana-dinero.icu", "casino.bet", "promo.cfd", "ofertas.vip", "premios.win", "hot.xxx",
    "cripto.sbs", "ganar.bond", "click.buzz", "canal.sh", "radio.fm", "ofertas.pl",
    "proyecto.photography", "méxico.travel", "regalo.wales", "例子.中国", "пример.рф"];
  for (const dominio of dominios) {
    for (const ejemplo of [dominio, "https://" + dominio, "👉(" + dominio + "/ruta)…", "portal." + dominio + "/a"]) {
      assert.equal(contieneLink(ejemplo), true, ejemplo);
    }
  }
  for (const ejemplo of ["mañana.es", "vale.me", "tienda.es", "miweb.io", "ASP.NET", "socket.io",
    "persona@ofertas.vip", "README.md", "revisa main.py", "www.ejemplo.falso123"]) {
    assert.equal(contieneLink(ejemplo), false, ejemplo);
  }
  for (const ejemplo of ["tienda.es/catalogo", "miweb.io:443", "https://socket.io", "www.mañana.es"]) {
    assert.equal(contieneLink(ejemplo), true, ejemplo);
  }
  const chat = "dominios-iana@g.us";
  registra(chat, { antilink: true });
  assert.ok(borrado(await emitir(chat, normal, { imageMessage: { caption: "revisa ofertas.vip/ruta" } })));
});

prueba("B-3 IPv4 desnuda se conserva y las URLs con direcciones IP siguen detectándose", async () => {
  for (const ip of ["1.2.3.4", "10.30.45.12", "1.1.1.1"]) {
    assert.equal(contieneLink(ip), false);
    assert.equal(contieneLink("versión (" + ip + ")"), false);
    for (const url of ["https://" + ip, "//" + ip, ip + "/recurso", ip + ":8080"]) {
      assert.equal(contieneLink(url), true, url);
    }
  }
  assert.equal(contieneLink("https://[2001:db8::1]:8080"), true);
  const chat = "falsa-ip@g.us";
  registra(chat, { antilink: true });
  assert.deepEqual(await emitir(chat, normal, conversar("estado de versión 1.1.1.1")), []);
});

prueba("B-1 niveles 12–13 moderan antilink, palabras y audio sin habilitar un comando tras el límite anterior", async () => {
  for (const n of [12, 13]) {
    const chat = "capas-" + n + "@g.us";
    registra(chat, { antilink: true, antiaudio: true, antipalabras: true, palabrasProhibidas: ["palabraoculta"] });
    assert.ok(borrado(await emitir(chat, normal, anidar(n, conversar("ofertas.vip/ruta")))));
    assert.ok(borrado(await emitir(chat, normal, anidar(n, conversar("palabraoculta")))));
    assert.ok(borrado(await emitir(chat, normal, anidar(n, { audioMessage: {} }))));
    assert.deepEqual(await emitir(chat, normal, anidar(n, { reactionMessage: { text: "👍" } })), []);
    assert.deepEqual(await emitir(chat, normal, anidar(n, { protocolMessage: {} })), []);
    assert.deepEqual(await emitir(chat, normal, anidar(n, { editedMessage: { message: conversar("!ping") } })), []);
    const cmd = textos(await emitir(chat, normal, anidar(n, conversar("!ping"))));
    assert.equal(/Pong/.test(cmd), n === 12);
  }
});

prueba("B-1 profundidad máxima es conservadora con filtros activos y respeta D4, edición y flood", async () => {
  const profundo = anidar(33, conversar("hola"));
  const chat = "profundidad-opaca@g.us", sinReglas = "sin-filtros@g.us";
  registra(chat, { antilink: true });
  const r = await emitir(chat, normal, profundo);
  assert.equal(r.length, 1);
  assert.ok(borrado(r));
  assert.deepEqual(await emitir(chat, moderador, profundo), []);
  assert.deepEqual(await emitir(sinReglas, normal, profundo), []);
  const key = { remoteJid: chat, participant: normal, id: "e-profunda" };
  b.__out.length = 0;
  await b.__h["messages.update"]([{ key, update: { message: { editedMessage: { message: profundo } } } }]);
  assert.ok(b.__out.some(({ c }) => c.delete?.id === key.id));
  const flood = "profundidad-flood@g.us";
  registra(flood, { antiflood: true });
  for (let i = 0; i < 6; i++) assert.deepEqual(await emitir(flood, normal, profundo), []);
  assert.ok(borrado(await emitir(flood, normal, profundo)));
});

(async () => {
  await startBot();
  b.default().groupMetadata = async () => ({ subject: "Prueba", participants: lista });
  let fallos = 0;
  for (const { nombre, fn } of pruebas) {
    try { await fn(); console.log("PASS " + nombre); }
    catch (error) { fallos++; console.error("FAIL " + nombre, error); }
  }
  Date.now = originalNow;
  process.exit(fallos ? 1 : 0);
})().catch((error) => { console.error("FAIL inicio pruebas de correcciones", error); process.exit(1); });
