const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

process.env.OWNER = "999";
process.env.ADMIN2 = "777";
const dbm = require("./database/dbManager");
const moderacion = require("./commands/moderacion");
const adminCmd = require("./commands/admin");
const alias = require("./commands/admin_aliases");
const mod = require("./commands/moderadores/modManager");
const { startBot } = require("./index");
const b = require("@whiskeysockets/baileys");

const pn = (n) => n + "@s.whatsapp.net";
const rangos = [222, 111, 776, 777, 999].map(pn);
const [usuario, admin, moderador, admin2, owner] = rangos;
const equipo = rangos.map((id) => ({ id, admin: id === admin ? "admin" : undefined }));
const idExtra = pn(223), usuarioLid = "9222@lid";
const participantes = [...equipo.map((p) => p.id === usuario ? { id: usuarioLid, phoneNumber: usuario } : p),
  { id: idExtra }, { id: pn(888), admin: "admin" }, { id: "222@lid" }];
const salidas = [];
const sock = { groupMetadata: async () => ({ participants: participantes }), sendMessage: async (_, obj) => salidas.push(obj.text) };
const men = (text, ids) => ({ message: { extendedTextMessage: { text, contextInfo: { mentionedJid: ids } } } });
const caso = (nombre, f) => pruebas.push({ nombre, f });
const pruebas = [];
const bom = (texto) => Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(texto)]);
const bomJson = (v) => bom(JSON.stringify(v));
const manual = (autor, rangoAutor, hasta = null) => ({ origen: "manual", autor, rangoAutor, hasta });
let n = 0;
const nuevoGrupo = () => "h-" + ++n + "@g.us";

async function enviar(db, chat, actor, t, ids, esGrupo = true) {
  const fn = t.startsWith("!unmute") ? alias.manejar : moderacion.manejar;
  salidas.length = 0;
  await fn(t, t, men(t, ids), chat, actor, sock, db, actor !== usuario, esGrupo);
  return salidas.at(-1);
}

caso("H-1 matriz de 75 combinaciones de rangos para silenciar, quitar y alias unmute", async () => {
  for (const [i, actor] of rangos.entries()) {
    for (const [j, objetivo] of rangos.entries()) {
      for (const verbo of ["!silenciar", "!quitarsilencio", "!unmute"]) {
        const chat = nuevoGrupo();
        const previo = manual(admin, 1, (i + j) % 2 === 0 ? null : Date.now() + 90000);
        const db = { grupos: { [chat]: { silenciados: { [objetivo]: previo }, config: {} } }, baneados: {} };
        const antes = structuredClone(db);
        const texto = verbo + " @objetivo" + (verbo === "!silenciar" ? " 7" : "");
        const resultado = await enviar(db, chat, actor, texto, [objetivo]);
        if (i > 0 && j <= i && j < 4) {
          if (verbo === "!silenciar") {
            const estado = db.grupos[chat].silenciados[objetivo];
            assert.deepEqual(estado, manual(actor, i, estado.hasta));
            assert.ok(estado.hasta > Date.now() + 400000 && estado.hasta <= Date.now() + 420000);
            assert.match(resultado, /7 minutos/);
          } else {
            assert.deepEqual(db.grupos[chat].silenciados, {});
            assert.match(resultado, /volver a escribir/);
          }
        } else {
          assert.deepEqual(db, antes);
          assert.match(resultado, i === 0 ? /No tienes permisos/ : j === 4 ? /Owner no puede/ : /rango superior/);
        }
      }
    }
  }
});

caso("H-1 protege autor, duración y origen al modificar, con PN/LID y lotes rechazados íntegros", async () => {
  const chat = nuevoGrupo(), otro = nuevoGrupo();
  const db = { grupos: {
    [chat]: { config: {}, silenciados: { [usuario]: manual(owner, 4), [idExtra]: manual(admin, 1, Date.now() + 60000) } },
    [otro]: { config: {}, silenciados: { [usuario]: manual(moderador, 2) } },
  }, baneados: {} };
  const antes = structuredClone(db);
  for (const t of ["!silenciar @objetivo 2", "!quitarsilencio @objetivo", "!unmute @objetivo"]) {
    assert.match(await enviar(db, chat, admin2, t, [idExtra, usuarioLid]), /autor no verificable o de rango superior/);
    assert.deepEqual(db, antes);
  }
  assert.match(await enviar(db, chat, owner, "!silenciar @objetivo 2", [usuarioLid]), /2 minutos/);
  assert.deepEqual(Object.keys(db.grupos[chat].silenciados).sort(), [usuarioLid, idExtra].sort());
  const nuevo = db.grupos[chat].silenciados[usuarioLid];
  assert.equal(nuevo.rangoAutor, 4);
  assert.equal(nuevo.autor, owner);
  assert.equal(nuevo.origen, "manual");
  assert.ok(nuevo.hasta > Date.now());
  assert.deepEqual(db.grupos[otro], antes.grupos[otro]);
  assert.match(await enviar(db, otro, owner, "!quitarsilencio @objetivo", ["222@lid"]), /no tenían silencio/);
  assert.deepEqual(db.grupos[otro], antes.grupos[otro]);
});

caso("H-1 históricos y antiraid solo Owner, con orígenes distintos y registros de Owner intactos", async () => {
  const chat = nuevoGrupo(), legado = [usuarioLid];
  const db = { grupos: { [chat]: { config: {}, silenciados: {
    [usuario]: { hasta: null, origen: "manual" },
    [idExtra]: { hasta: Date.now() + 10000, origen: "antiraid" },
    [owner]: { hasta: null },
  } } }, baneados: {} };
  dbm.saveGrupo(chat, { ...dbm.getGrupo(chat), silencedUsers: legado });
  const original = structuredClone(db);
  for (const t of ["!silenciar @objetivo 1", "!quitarsilencio @objetivo", "!unmute @objetivo"]) {
    assert.match(await enviar(db, chat, admin2, t, [usuario]), /autor no verificable/);
    assert.match(await enviar(db, chat, admin2, t, [idExtra]), /silencio automático de antiraid/);
    assert.match(await enviar(db, chat, owner, t, [owner]), /Owner no puede/);
    assert.deepEqual(db, original);
    assert.deepEqual(dbm.getGrupo(chat).silencedUsers, legado);
  }
  assert.match(await enviar(db, chat, owner, "!silenciar @objetivo 3", [usuarioLid]), /3 minutos/);
  assert.deepEqual(dbm.getGrupo(chat).silencedUsers, []);
  assert.equal(db.grupos[chat].silenciados[usuario], undefined);
  assert.ok(db.grupos[chat].silenciados[usuarioLid].hasta !== null);
  assert.match(await enviar(db, chat, owner, "!unmute @objetivo", [usuario, idExtra]), /volver a escribir/);
  assert.deepEqual(db.grupos[chat].silenciados, { [owner]: { hasta: null } });
  assert.match(await enviar(db, chat, owner, "!silenciar @objetivo", [usuario]), /permanentemente/);
  assert.deepEqual(db.grupos[chat].silenciados[usuario], manual(owner, 4));
});

caso("H-1 resetall protege los silencios antes de borrar estadísticas o historiales", async () => {
  const chat = nuevoGrupo();
  const db = { grupos: { [chat]: { config: {}, silenciados: { [usuario]: manual(owner, 4) } } }, baneados: {} };
  dbm.saveGrupo(chat, { ...dbm.getGrupo(chat), silencedUsers: [idExtra] });
  const antes = structuredClone(db);
  for (const actor of [admin, owner]) {
    salidas.length = 0;
    await adminCmd.manejar("!resetall", "!resetall", {}, chat, actor, sock, db, true, true, actor === owner);
    assert.match(salidas.at(-1), actor === owner ? /Todo reseteado/ : /autor no verificable o de rango superior/);
    if (actor === admin) {
      assert.deepEqual(db, antes);
      assert.deepEqual(dbm.getGrupo(chat).silencedUsers, [idExtra]);
    } else {
      assert.deepEqual(db.grupos[chat].silenciados, {});
      assert.deepEqual(dbm.getGrupo(chat).silencedUsers, []);
    }
  }
});

caso("H-3 !silenciados integra ambos registros con una fila por identidad verificada y sin migrar", async () => {
  const chat = nuevoGrupo(), temporal = Date.now() + 90000;
  const db = { grupos: { [chat]: { config: {}, silenciados: {
    [usuario]: manual(admin, 1, temporal), [idExtra]: { hasta: temporal, origen: "antiraid" },
  } } }, baneados: {} };
  dbm.saveGrupo(chat, { ...dbm.getGrupo(chat), silencedUsers: [usuarioLid, "222@lid"] });
  const antes = structuredClone(db), bytes = fs.readFileSync("database/groups.json");
  const r = await enviar(db, chat, admin, "!silenciados", []);
  assert.match(r, /Usuarios silenciados \(3\)/);
  assert.match(r, /Permanente \(manual, histórico\)/);
  assert.match(r, /hasta .* \(antiraid\)/);
  assert.match(r, /222 — Permanente \(histórico\)/);
  assert.deepEqual(db, antes);
  assert.deepEqual(fs.readFileSync("database/groups.json"), bytes);
  const otro = nuevoGrupo();
  assert.match(await enviar(db, otro, admin, "!silenciados", []), /No hay usuarios silenciados/);
  assert.equal(db.grupos[otro], undefined);
  const legadoNumerico = nuevoGrupo();
  dbm.saveGrupo(legadoNumerico, { ...dbm.getGrupo(legadoNumerico), silencedUsers: [222, usuarioLid] });
  assert.match(await enviar(db, legadoNumerico, admin, "!silenciados", []), /Usuarios silenciados \(1\)/);
  salidas.length = 0;
  await adminCmd.manejar("!resetall", "!resetall", {}, legadoNumerico, owner, sock, db, true, true, true);
  assert.match(salidas.at(-1), /Todo reseteado/);
  assert.deepEqual(dbm.getGrupo(legadoNumerico).silencedUsers, []);
});

caso("H-4 quitar silencios en privado no cambia db.grupos ni su archivo", async () => {
  const chat = nuevoGrupo();
  const db = { grupos: { [chat]: { config: {}, silenciados: { [usuario]: manual(owner, 4) } } }, baneados: {} };
  const antes = structuredClone(db), bytes = fs.readFileSync("data/db.json");
  for (const t of ["!quitarsilencio @objetivo", "!unmute @objetivo", "!silenciados"]) {
    assert.match(await enviar(db, owner, owner, t, [usuario], false), /Solo en grupos/);
    assert.equal(Object.keys(db.grupos).length, 1);
    assert.deepEqual(db, antes);
    assert.deepEqual(fs.readFileSync("data/db.json"), bytes);
  }
  assert.match(await enviar(db, chat, owner, "!unmute @objetivo", [usuario]), /volver a escribir/);
  assert.deepEqual(db.grupos[chat].silenciados, {});
});

caso("H-2 roles y diagnóstico admiten BOM y rechazan byte inválido sin exponer contenido", () => {
  const ruta = "config/owners.json", anterior = fs.readFileSync(ruta);
  try {
    fs.writeFileSync(ruta, bomJson({ owners: ["44111"], admin2_phones: ["44112"], owner_lids: ["94111"], admin2_lids: ["94112"] }));
    const roles = require("./middlewares/owner");
    assert.ok(roles.esOwner(pn(44111), null));
    assert.ok(roles.esOwner("94111@lid", null));
    assert.ok(roles.esAdmin2(pn(44112), null));
    assert.ok(roles.esAdmin2("94112@lid", null));
    assert.equal(roles.esOwner("44111@lid", null), false);
    const salida = spawnSync(process.execPath, ["scripts/diagnostico_owner.js"], { encoding: "utf8" });
    assert.equal(salida.status, 0, salida.stderr);
    assert.match(salida.stdout, /owners: 1 entrada/);
    assert.doesNotMatch(salida.stdout, /44111|44112/);
    fs.writeFileSync(ruta, Buffer.concat([Buffer.from('{"owners":["44111"],"otro":"'), Buffer.from([0xff]), Buffer.from('"}')]));
    assert.equal(roles.esOwner(pn(44111), null), false);
    assert.ok(roles.esOwner(owner, null));
    const invalidos = fs.readFileSync(ruta);
    assert.equal(roles.agregarOwner(pn(44113)), false);
    assert.deepEqual(fs.readFileSync(ruta), invalidos);
  } finally { fs.writeFileSync(ruta, anterior); }
});

caso("H-2 contextos actuales e históricos aceptan BOM y el resguardo conserva los bytes originales", () => {
  const c = require("./database/contextos");
  const actual = "data/contextos_v2.json", historico = "data/contextos.json";
  const mensaje = [{ role: "user", content: "prueba local" }];
  const chat = nuevoGrupo();
  const legado = bomJson({ [usuario]: mensaje, [idExtra]: mensaje });
  fs.writeFileSync(actual, bomJson({ version: 2, conversaciones: { [chat]: { [usuario]: mensaje } } }));
  fs.writeFileSync(historico, legado);
  assert.deepEqual(c.getContexto(chat, usuario), mensaje);
  assert.equal(c.limpiarHistoricoExacto(usuario), true);
  assert.deepEqual(JSON.parse(fs.readFileSync(historico, "utf8")), { [idExtra]: mensaje });
  const reserva = fs.readdirSync("data").find((n) => n.startsWith("contextos.json.resguardo-"));
  assert.deepEqual(fs.readFileSync(path.join("data", reserva)), legado);
  const roto = Buffer.from([0xef, 0xbb, 0xbf, 0x7b, 0xff, 0x7d]);
  fs.writeFileSync(historico, roto);
  assert.throws(() => c.limpiarHistoricoExacto(idExtra));
  assert.deepEqual(fs.readFileSync(historico), roto);
  fs.writeFileSync(historico, legado);
});

caso("H-2 bloqueo acepta BOM, recupera un huérfano y conserva un candado ilegible", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexa-h-lock-"));
  const archivo = path.join(dir, "nexa.instancia.lock");
  const { bloquear } = require("./utils/bloqueoInstancia");
  try {
    const liberar = bloquear(dir);
    fs.writeFileSync(archivo, bom(fs.readFileSync(archivo)));
    assert.throws(() => bloquear(dir), /ya está bloqueado/);
    liberar();
    assert.equal(fs.existsSync(archivo), false);
    const hijo = spawnSync(process.execPath, ["-e", "require('./utils/bloqueoInstancia').bloquear(process.argv[1])", dir]);
    assert.equal(hijo.status, 0, hijo.stderr.toString());
    fs.writeFileSync(archivo, bom(fs.readFileSync(archivo)));
    bloquear(dir)();
    const corrupto = Buffer.from([0xff, 0x7d]);
    fs.writeFileSync(archivo, corrupto);
    assert.throws(() => bloquear(dir), /ya está bloqueado/);
    assert.deepEqual(fs.readFileSync(archivo), corrupto);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

caso("H-2 restauración con BOM valida el formato y el hash y rechaza UTF-8 inválido antes de escribir", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "nexa-h-bom-"));
  const origen = path.join(base, "origen"), destino = path.join(base, "destino");
  const archivo = path.join(base, "exportacion.json");
  const { crearRespaldo, validarRespaldo, restaurarFueraDeLinea } = require("./database/respaldo");
  const db = bomJson({ grupos: {}, baneados: {} });
  try {
    fs.mkdirSync(path.join(origen, "data"), { recursive: true });
    fs.writeFileSync(path.join(origen, "data/db.json"), db);
    const json = crearRespaldo(origen), respaldo = bom(json);
    fs.writeFileSync(archivo, respaldo);
    const cli = () => spawnSync(process.execPath, ["scripts/restaurar_nexa.js", archivo], { encoding: "utf8" });
    assert.equal(cli().status, 0);
    assert.deepEqual(validarRespaldo(respaldo).get("data/db.json"), db);
    restaurarFueraDeLinea(respaldo, destino);
    assert.deepEqual(fs.readFileSync(path.join(destino, "data/db.json")), db);

    const invalido = Buffer.concat([Buffer.from(json.slice(0, -1) + ',"extra":"'), Buffer.from([0xff]), Buffer.from('"}')]);
    fs.writeFileSync(archivo, invalido);
    assert.equal(cli().status, 1);
    assert.throws(() => restaurarFueraDeLinea(invalido, destino), /UTF-8 válido/);
    const roto = JSON.parse(json);
    roto.archivos.find((v) => v.ruta === "data/db.json").sha256 = "0".repeat(64);
    assert.throws(() => restaurarFueraDeLinea(bomJson(roto), destino), /Hash de respaldo incorrecto/);
    assert.deepEqual(fs.readFileSync(path.join(destino, "data/db.json")), db);
    assert.doesNotThrow(() => dbm.restaurar(bomJson({ settings: {} })));
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

caso("H-5 texto español, nombres de archivo, dominios y señales de navegación", () => {
  const { contieneLink } = require("./utils/helpers");
  const texto = ["no.se", "claro.si", "aqui.no", "aquí.no", "hoy.no", "ya.se", "ok.to", "que.va", "script.sh",
    "ejecuta script.sh, luego mira el registro", "README.md", "mañana.es", "vale.me", "tienda.es", "miweb.io",
    "ASP.NET", "socket.io", "Enlace: persona@casino.io", "URL: no", "Texto: gana.es"];
  for (const literal of texto) assert.equal(contieneLink(literal), false, literal);
  for (const dominio of ["gana.es", "casino.io", "descuentos.me", "claro.si", "aquí.no", "script.sh", "que.va"]) {
    for (const literal of ["https://" + dominio + "…", "(" + dominio + "/ruta)", "Enlace: " + dominio,
      "🔥Link:" + dominio, "[ver ofertas](" + dominio + ")", "www." + dominio]) {
      assert.ok(contieneLink(literal), literal);
    }
  }
  for (const literal of ["¡canal.sh!", "sub.ejemplo.no", "radio.fm", "https://例子.中国", "URL: café.es", "url: 203.0.113.2"]) {
    assert.ok(contieneLink(literal), literal);
  }
  for (const literal of ["gana.es", "casino.io", "descuentos.me"]) assert.equal(contieneLink(literal), false, literal);
});

caso("H-6 asociación requiere cabecera vigente y clave de rc14 con chat, actor y unicidad", () => {
  const { crearRegistroAlbumes, ambitoAlbum } = require("./utils/antifloodAlbumes");
  const registro = crearRegistroAlbumes(10000), chat = nuevoGrupo(), otro = nuevoGrupo();
  const ambito = ambitoAlbum(chat, usuario), plan = { expectedImageCount: 30 };
  const consumir = (id, override = {}, indice, reloj = 0, actor = usuario, grupo = chat) =>
    registro.consumir(ambitoAlbum(grupo, actor), { id }, grupo, actor, { claseAlbum: "image",
      asociacion: { associationType: 1, messageIndex: indice,
        parentMessageKey: { id: "padre", remoteJid: chat, participant: usuario, fromMe: true, ...override } },
    }, reloj);
  assert.equal(consumir("antes"), false);
  assert.equal(registro.registrar(ambito, "padre", { expectedImageCount: 31 }, 0), false);
  assert.ok(registro.registrar(ambito, "padre", plan, 0));
  assert.equal(consumir("sin-chat", { remoteJid: undefined }), false);
  assert.equal(consumir("sin-direccion", { fromMe: undefined }), false);
  assert.equal(consumir("otro-chat", { remoteJid: otro }), false);
  assert.equal(consumir("otro-actor", { participant: admin }), false);
  assert.equal(consumir("otro-evento", {}, 0, 1, admin), false);
  assert.equal(consumir("otro-grupo", { remoteJid: otro }, 0, 1, usuario, otro), false);
  assert.ok(consumir("válido", { participant: undefined }, 0, 1));
  assert.equal(consumir("mismo-índice", {}, 0, 2), false);
  assert.equal(consumir("válido", {}, 1, 2), false);
  assert.equal(consumir("caducado", {}, 1, 30001), false);
});

caso("H-6 una sola ráfaga por actor y chat conserva los tamaños legítimos y limita asociaciones adicionales", () => {
  const { crearRegistroAlbumes, ambitoAlbum } = require("./utils/antifloodAlbumes");
  for (const total of [7, 10, 25, 30]) {
    const registro = crearRegistroAlbumes(10000), chat = nuevoGrupo(), otro = nuevoGrupo();
    const actores = [[chat, usuario], [chat, admin], [otro, usuario]];
    const registrar = (grupo, actor, id) => registro.registrar(ambitoAlbum(grupo, actor), id, { expectedImageCount: total }, 0);
    const consumir = (grupo, actor, id, i, t) => registro.consumir(ambitoAlbum(grupo, actor), { id: id + "-" + i }, grupo,
      actor, { claseAlbum: "image", asociacion: { associationType: 1, parentMessageKey: { id, remoteJid: grupo, fromMe: true } } }, t);
    for (const [grupo, actor] of actores) assert.ok(registrar(grupo, actor, "álbum"));
    assert.ok(registrar(chat, usuario, "segundo"));
    for (let i = 0; i < total; i++) {
      for (const [grupo, actor] of actores) assert.ok(consumir(grupo, actor, "álbum", i, i + 1));
      assert.equal(consumir(chat, usuario, "segundo", i, i + 1), false);
    }
    assert.ok(consumir(chat, usuario, "segundo", 0, 10031));
  }
});

(async () => {
  await startBot();
  mod.addMod("776");
  // El stub de transporte permanece sin red. Sus metadatos son los mismos que usan las pruebas directas.
  b.default().groupMetadata = sock.groupMetadata;
  let fallos = 0;
  for (const { nombre, f } of pruebas) {
    try { await f(); console.log("PASS " + nombre); }
    catch (error) { fallos++; console.error("FAIL " + nombre, error); }
  }
  process.exit(fallos ? 1 : 0);
})().catch((error) => { console.error("FAIL inicio pruebas H", error); process.exit(1); });
