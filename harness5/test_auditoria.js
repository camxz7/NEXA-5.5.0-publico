// Regresiones de la auditoría final. Ejecutar solo en la copia desechable del arnés.
process.env.OWNER = "999";
process.env.ADMIN2 = "";
process.env.PORT = "70000";
process.env.LIMITE_ADVERTENCIAS = "0";
process.env.FLUSH_INTERVALO = "inválido";

const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert/strict");
const app = require("./index");
const cfg = require("./config/config");
const jid = require("./utils/jid");
const owner = require("./middlewares/owner");
const { esAdmin } = require("./utils/adminCache");
const plataforma = require("./utils/plataforma");
const multimedia = require("./commands/multimedia");
const proteccion = require("./commands/proteccion");
const moderacion = require("./commands/moderacion");
const admin = require("./commands/admin");
const moderadores = require("./commands/moderadores");
const comandosOwner = require("./commands/owner");
const sugerencias = require("./commands/sugerencias");
const comunidad = require("./commands/comunidad");
const eventos = require("./commands/eventos");
const dbm = require("./database/dbManager");
const dbCore = require("./database/db");

let aprobadas = 0, fallidas = 0;
async function prueba(nombre, fn) {
  try { await fn(); aprobadas++; process.stdout.write(`PASS ${nombre}\n`); }
  catch (error) { fallidas++; process.stdout.write(`FAIL ${nombre}: ${error.stack || error}\n`); }
}
function socket() {
  const out = [], removes = [];
  return {
    out, removes, user: { id: "888@s.whatsapp.net" },
    sendMessage: async (id, contenido) => { out.push({ id, ...contenido }); },
    groupMetadata: async () => ({ participants: [
      { id: "111@s.whatsapp.net", admin: "admin" },
      { id: "888@s.whatsapp.net", admin: "admin" },
    ] }),
    groupParticipantsUpdate: async (id, ids, action) => { removes.push({ id, ids, action }); return [{ status: "200" }]; },
  };
}
function copiasCorruptas(archivo) {
  const dir = path.dirname(archivo), base = path.basename(archivo);
  return fs.readdirSync(dir).filter((f) => f.startsWith(`${base}.corrupto-`)).map((f) => path.join(dir, f));
}

(async () => {
  await prueba("configuración numérica inválida usa valores seguros", () => {
    assert.equal(cfg.PORT, 3000);
    assert.equal(cfg.LIMITE_ADVERTENCIAS, 3);
    assert.equal(cfg.FLUSH_INTERVALO, 5000);
  });

  await prueba("PN y LID con los mismos dígitos no conceden Owner ni admin sin mapeo", async () => {
    const pn = "570000000001@s.whatsapp.net", lid = "570000000001@lid";
    process.env.OWNER = "570000000001";
    assert.equal(jid.coincide(pn, lid), false);
    assert.equal(owner.esOwner(lid, "audit@g.us"), false);
    const s = socket();
    s.groupMetadata = async () => ({ participants: [{ id: pn, admin: "admin" }] });
    assert.equal(await esAdmin(s, "audit-admin@g.us", lid), false);
    jid.registrarEquivalencia(lid, pn);
    assert.equal(owner.esOwner(lid, "audit@g.us"), true);
    assert.equal(await esAdmin(s, "audit-admin@g.us", lid), true);
    process.env.OWNER = "999";
  });

  await prueba("FFmpeg explícito y PATH de Windows se resuelven como ejecutables", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nexa-bin-") );
    const original = process.env.FFMPEG_BIN;
    try {
      const ff = path.join(tmp, "ffmpeg-falso");
      fs.writeFileSync(ff, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
      process.env.FFMPEG_BIN = ff;
      assert.equal(require("./commands/multimedia/ffmpeg").resolverFfmpeg(), ff);
      const win = path.join(tmp, "herramienta.EXE");
      fs.writeFileSync(win, "simulado", { mode: 0o755 });
      assert.equal(plataforma.buscarEnPath("herramienta", { PATH: tmp, PATHEXT: ".EXE;.CMD" }, fs, "win32"), win);
    } finally {
      if (original === undefined) delete process.env.FFMPEG_BIN; else process.env.FFMPEG_BIN = original;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await prueba("!modlogs lee las líneas de texto que escribe el logger", async () => {
    fs.mkdirSync("logs", { recursive: true });
    fs.writeFileSync("logs/acciones.log", "[AUDIT] acción de prueba\n");
    const s = socket();
    await moderadores.manejar("!modlogs", "!modlogs", "999@s.whatsapp.net", "999@s.whatsapp.net", s, true);
    assert.match(s.out.at(-1).text, /acción de prueba/);
  });

  await prueba("!antipalabras activa la protección de grupo", async () => {
    const s = socket(), grupo = "palabras-audit@g.us";
    await proteccion.manejar("!antipalabras on", "!antipalabras on", {}, grupo, "111@s.whatsapp.net", s, {}, true, true);
    await proteccion.manejar("!palabra agregar secreto", "!palabra agregar secreto", {}, grupo, "111@s.whatsapp.net", s, {}, true, true);
    assert.equal(dbm.getGrupo(grupo).antipalabras, true);
    const msg = { key: { remoteJid: grupo, participant: "222@s.whatsapp.net" }, message: { conversation: "un secreto" } };
    assert.equal(await app.aplicarProteccion({ sock: s, msg, from: grupo, sender: "222@s.whatsapp.net", text: "un secreto", send: (txt) => s.sendMessage(grupo, { text: txt }), isOwner: false }), true);
    assert.ok(s.out.some((o) => o.delete));
  });

  await prueba("contacto público vacío no revela Owner y configuración explícita sí responde", async () => {
    const s = socket();
    cfg.NUMERO_SOPORTE_PUBLICO = "";
    await sugerencias.manejar("!numero admin", "!numero admin", "audit@g.us", "222@s.whatsapp.net", s, false);
    assert.match(s.out.at(-1).text, /No hay un número/);
    assert.doesNotMatch(s.out.at(-1).text, /wa\.me\/|999/);
    cfg.NUMERO_SOPORTE_PUBLICO = "570000000001"; // número sintético
    await sugerencias.manejar("!numero admin", "!numero admin", "audit@g.us", "222@s.whatsapp.net", s, false);
    assert.match(s.out.at(-1).text, /wa\.me\/570000000001/);
  });

  await prueba("!verarchivo bloquea secretos directos y por enlace simbólico", async () => {
    const s = socket();
    const enlace = "temp/enlace-secreto-audit.txt";
    const privado = "999@s.whatsapp.net";
    fs.mkdirSync("temp", { recursive: true });
    fs.writeFileSync(".env.save", "SECRETO_SINTETICO_AUDIT");
    try {
      const rutas = [".env.save", "config/owners.json"];
      try {
        fs.symlinkSync(path.resolve(".env.save"), enlace);
        rutas.push(enlace);
      } catch (error) {
        // test_c1 informa SKIP de enlaces si el sistema no permite crearlos.
        if (!["EPERM", "EACCES", "ENOSYS", "ENOTSUP"].includes(error.code)) throw error;
      }
      for (const ruta of rutas) {
        await comandosOwner.manejar(`!verarchivo ${ruta}`, `!verarchivo ${ruta}`, privado, privado, s, true);
        assert.deepEqual(s.out.at(-1), { id: privado, text: "❌ Ruta no permitida." });
      }
    } finally { fs.rmSync(enlace, { force: true }); fs.unlinkSync(".env.save"); }
  });

  await prueba("advertencias manuales no expulsan al Owner", async () => {
    const s = socket(), datos = dbCore.loadDB(), grupo = "manual-owner@g.us";
    const msg = { message: { extendedTextMessage: { contextInfo: { mentionedJid: ["999@s.whatsapp.net"] } } } };
    for (let i = 0; i < 3; i++) await moderacion.manejar("!advertir @999 motivo", "!advertir @999 motivo", msg, grupo, "111@s.whatsapp.net", s, datos, true, true);
    assert.equal(s.removes.length, 0);
    assert.match(s.out.at(-1).text, /exento/);
  });

  await prueba("un status 403 de WhatsApp conserva las advertencias", async () => {
    const s = socket(), datos = dbCore.loadDB(), grupo = "manual-rechazo@g.us";
    s.groupParticipantsUpdate = async () => [{ status: "403" }];
    const msg = { message: { extendedTextMessage: { contextInfo: { mentionedJid: ["555@s.whatsapp.net"] } } } };
    for (let i = 0; i < 3; i++) await moderacion.manejar("!advertir @555 motivo", "!advertir @555 motivo", msg, grupo, "111@s.whatsapp.net", s, datos, true, true);
    assert.equal(dbCore.getGrupo(datos, grupo).advertencias["555@s.whatsapp.net"].length, 3);
    assert.match(s.out.at(-1).text, /No pude expulsar/);
  });

  await prueba("!advertir aplica el límite a todos los mencionados", async () => {
    const s = socket(), datos = dbCore.loadDB(), grupo = "manual-varios@g.us";
    const objetivos = ["555@s.whatsapp.net", "556@s.whatsapp.net"];
    const msg = { message: { extendedTextMessage: { contextInfo: { mentionedJid: objetivos } } } };
    for (let i = 0; i < 3; i++) await moderacion.manejar("!advertir @555 @556 motivo", "!advertir @555 @556 motivo", msg, grupo, "111@s.whatsapp.net", s, datos, true, true);
    assert.deepEqual(s.removes.map((r) => r.ids[0]), objetivos);
    assert.equal(Object.keys(dbCore.getGrupo(datos, grupo).advertencias).length, 0);
  });

  await prueba("!resetall del despachador limpia stats y silencios de ambos almacenes", async () => {
    const grupo = "reset-audit@g.us", b = require("@whiskeysockets/baileys");
    const config = dbm.getGrupo(grupo);
    config.silencedUsers = ["555@s.whatsapp.net"];
    dbm.saveGrupo(grupo, config);
    dbm.registrarMensaje(grupo, "555@s.whatsapp.net");
    await app.startBot();
    const sock = b.default(), anterior = sock.groupMetadata;
    sock.groupMetadata = async (id) => {
      const datos = await anterior.call(sock, id);
      return { ...datos, participants: [...datos.participants, { id: "999@s.whatsapp.net" }] };
    };
    try {
      b.__out.length = 0;
      await b.__h["messages.upsert"]({ type: "notify", messages: [{
        key: { remoteJid: grupo, participant: "999@s.whatsapp.net", fromMe: false, id: "R-AUDIT" },
        message: { conversation: "!resetall" },
      }] });
    } finally { sock.groupMetadata = anterior; }
    assert.ok(b.__out.some((o) => /Todo reseteado/.test(o.c.text || "")));
    assert.deepEqual(dbm.getGrupo(grupo).silencedUsers, []);
    assert.deepEqual(dbm.getStats(grupo), {});
  });

  await prueba("!restaurar informa que no hay importación por chat", async () => {
    const s = socket();
    await admin.manejar("!restaurar", "!restaurar", {}, "audit@g.us", "222@s.whatsapp.net", s, {}, false, true);
    assert.match(s.out.at(-1).text, /todavía no está implementada/);
    assert.doesNotMatch(s.out.at(-1).text, /envía el archivo/);
  });

  await prueba("!anuncios no expone sugerencias de usuarios", async () => {
    dbm.addAnnouncement({ tipo: "sugerencia", texto: "PRIVADO_AUDIT", grupo: "audit", fecha: new Date().toISOString() });
    dbm.addAnnouncement({ texto: "PUBLICO_AUDIT", grupo: "audit", grupoId: "audit@g.us", fecha: new Date().toISOString() });
    const s = socket();
    await comunidad.manejar("!anuncios", "!anuncios", {}, "audit@g.us", "222@s.whatsapp.net", s, {}, false, false);
    assert.match(s.out.at(-1).text, /PUBLICO_AUDIT/);
    assert.doesNotMatch(s.out.at(-1).text, /PRIVADO_AUDIT/);
  });

  await prueba("juegos acepta Gemini como único proveedor configurado", async () => {
    const proveedor = require("./providers/gemini"), iaJuegos = require("./commands/juegos/ia");
    const anterior = proveedor.llamar;
    const claves = [cfg.GROQ_KEY, cfg.GROK_KEY, cfg.GEMINI_KEY, cfg.GLM_KEY];
    try {
      cfg.GROQ_KEY = cfg.GROK_KEY = cfg.GLM_KEY = "";
      cfg.GEMINI_KEY = "CLAVE_SINTETICA";
      proveedor.llamar = async (pregunta, tokens, historial, sistema) => {
        assert.equal(sistema, "tono de prueba");
        return { ok: true, texto: "respuesta de prueba" };
      };
      assert.equal(await iaJuegos.consultarIA("hola", "tono de prueba"), "respuesta de prueba");
    } finally {
      proveedor.llamar = anterior;
      [cfg.GROQ_KEY, cfg.GROK_KEY, cfg.GEMINI_KEY, cfg.GLM_KEY] = claves;
    }
  });

  await prueba("cumpleaños inválidos se rechazan y el de hoy sigue siendo hoy", async () => {
    assert.equal(eventos.fechaCumpleValida(31, 4), false);
    assert.equal(eventos.fechaCumpleValida(29, 2), true);
    assert.equal(eventos.diasHastaCumple("26/11", new Date(2026, 10, 26, 16)), 0);
    const s = socket();
    await eventos.manejar("!cumple ana 31/04", "!cumple ana 31/04", {}, "audit@g.us", "222@s.whatsapp.net", s, false);
    assert.match(s.out.at(-1).text, /Fecha inválida/);
  });

  await prueba("!calcular limita expresiones excesivas", async () => {
    const s = socket();
    await multimedia.manejar("!calcular:", `!calcular: ${"1+".repeat(60)}1`, {}, "audit@g.us", "222@s.whatsapp.net", s);
    assert.match(s.out.at(-1).text, /Expresión no válida/);
  });

  await prueba("la imagen de respaldo es neutral y se usa si falta el gesto", () => {
    const imagenes = require("./config/images");
    assert.equal(path.basename(imagenes.getImagen("gestures", "hello")), "default-safe.png");
    assert.equal(fs.existsSync("assets/default.jpg"), false);
  });

  await prueba("los módulos públicos conservan sus exportaciones", () => {
    for (const nombre of ["moderacion", "proteccion", "admin", "automatizacion", "estadisticas", "comunidad", "eventos", "moderadores", "owner", "admin_aliases", "ia", "multimedia", "juegos", "academico", "sugerencias"]) {
      assert.equal(typeof require(`./commands/${nombre}`).manejar, "function", nombre);
    }
    assert.equal(typeof app.startBot, "function");
    assert.equal(typeof dbCore.saveDB, "function");
  });

  await prueba("JSON operativos dañados conservan copia exacta y bloquean escritura normal", async () => {
    const casos = [
      ["database/economia.json", () => require("./commands/juegos/economia").sumar("audit", { monedas: 1 })],
      ["database/gaming.json", () => require("./commands/juegos/gaming").manejar("!clan crear audit", "!clan crear audit", "gaming-audit@g.us", "111@s.whatsapp.net", socket(), true)],
      ["data/contextos_v2.json", () => require("./database/contextos").agregarAlContexto("audit@g.us", "222@s.whatsapp.net", "user", "hola")],
      ["database/mods.json", () => require("./commands/moderadores/modManager").addMod("570000000050")],
      ["database/academico_por_chat.json", () => require("./commands/academico/almacen").agregarTarea("audit@g.us", "matematicas", "audit")],
      ["database/sugerencias.json", () => require("./commands/sugerencias/almacen").agregar("comandos", "audit", "idea")],
    ];
    for (const [archivo, ejecutar] of casos) {
      fs.mkdirSync(path.dirname(archivo), { recursive: true });
      const corrupto = `{truncado-${path.basename(archivo)}`;
      fs.writeFileSync(archivo, corrupto);
      await assert.rejects(async () => ejecutar(), /dañado/i, archivo);
      assert.ok(copiasCorruptas(archivo).some((copia) => fs.readFileSync(copia, "utf8") === corrupto), archivo);
      assert.equal(fs.readFileSync(archivo, "utf8"), corrupto, archivo);
    }
  });

  await prueba("dbManager preserva grupos con estructura inválida", () => {
    fs.writeFileSync("database/groups.json", "[]");
    assert.throws(() => dbm.saveGrupo("recuperado@g.us", { groupId: "recuperado@g.us" }), /dañado/);
    assert.ok(copiasCorruptas("database/groups.json").some((p) => fs.readFileSync(p, "utf8") === "[]"));
    assert.equal(fs.readFileSync("database/groups.json", "utf8"), "[]");
  });

  await prueba("DB principal dañada se preserva y restaura desde el backup validado", () => {
    const respaldo = { grupos: { "recuperado@g.us": { config: {} } }, baneados: {} };
    fs.writeFileSync("backups/db.backup.json", JSON.stringify(respaldo));
    fs.writeFileSync("data/db.json", "{incompleto");
    const recuperada = dbCore.loadDB();
    assert.ok(recuperada.grupos["recuperado@g.us"]);
    assert.ok(copiasCorruptas("data/db.json").some((p) => fs.readFileSync(p, "utf8") === "{incompleto"));
    assert.ok(JSON.parse(fs.readFileSync("data/db.json", "utf8")).grupos["recuperado@g.us"]);
  });

  await prueba("el respaldo periódico incluye modificaciones que aún no se han guardado", () => {
    const estado = dbCore.loadDB();
    const grupo = dbCore.getGrupo(estado, "pendiente@g.us");
    grupo.notas.push("nota todavía en memoria");
    dbCore.saveDB(estado);
    const setIntervalReal = global.setInterval;
    let tick;
    let luego = false;
    try {
      global.setInterval = (callback) => { tick = callback; };
      dbCore.iniciarBackups(() => { luego = true; });
    } finally { global.setInterval = setIntervalReal; }
    tick();
    const respaldo = JSON.parse(fs.readFileSync("backups/db.backup.json", "utf8"));
    assert.deepEqual(respaldo.grupos["pendiente@g.us"]?.notas, ["nota todavía en memoria"]);
    assert.equal(luego, true);
  });

  process.stdout.write(`RESUMEN test_auditoria: ${aprobadas} PASS, ${fallidas} FAIL\n`);
  process.exit(fallidas ? 1 : 0);
})();
