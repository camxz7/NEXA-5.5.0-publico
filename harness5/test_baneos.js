// npm test -- test_baneos usa únicamente el proyecto desechable del arnés.
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
process.env.OWNER = "999";
process.env.ADMIN2 = "777";
process.env.LIMITE_ADVERTENCIAS = "100";
process.env.FLOOD_MAX_MENSAJES = "3";
process.env.COOLDOWN_MS = "100";
process.env.LIMITE_MIN = "100";

const { loadDB, saveDB } = require("./database/db");
const dbm = require("./database/dbManager");
const b = require("@whiskeysockets/baileys");

const vetado = "222@s.whatsapp.net";
const grupoLink = "enlaces-baneos@g.us";
const grupoFlood = "flood-baneos@g.us";
const grupoSpam = "spam-baneos@g.us";
const grupoA = "aislado-a@g.us", grupoB = "aislado-b@g.us";
const pn = (numero) => numero + "@s.whatsapp.net";
const adminA = pn(111), adminB = pn(112), owner = pn(999), mod = pn(776);
const local = pn(400), aliasLocal = "9400@lid", noEsAlias = "400@lid", global = pn(401);
const antiguo = { por: "110", fecha: "fecha histórica", notas: "dato histórico" };
let desfase = Date.now();
Date.now = () => desfase;
let id = 0;
let fallos = 0;

async function prueba(nombre, probar) {
  try {
    await probar();
    console.log("PASS " + nombre);
  } catch (error) {
    fallos++;
    console.error("FAIL " + nombre, error);
  }
}

async function emitir(remoteJid, conversation, participant, mentionedJid) {
  desfase += 150;
  b.__out.length = 0;
  const key = { remoteJid, participant, fromMe: false, id: "B" + (++id) };
  const message = mentionedJid
    ? { extendedTextMessage: { text: conversation, contextInfo: { mentionedJid } } }
    : { conversation };
  await b.__h["messages.upsert"]({ type: "notify", messages: [{ key, message }] });
  return b.__out.map(({ jid, c }) => ({ jid, ...c }));
}

async function moderar(db, texto, mencionados, cambiosSocket = {}, from = grupoLink, sender = adminA) {
  const comandos = require("./commands/moderacion");
  const respuestas = [];
  const sock = {
    user: { id: "888:1@s.whatsapp.net", lid: "55004@lid" },
    groupMetadata: async () => ({ participants: [
      { id: "111@s.whatsapp.net", lid: "55005@lid", admin: "admin" },
      { id: "888@s.whatsapp.net", lid: "55004@lid", admin: "admin" },
      { id: "999@s.whatsapp.net" },
      { id: vetado },
    ] }),
    sendMessage: async (jid, contenido) => respuestas.push({ jid, ...contenido }),
    ...cambiosSocket,
  };
  const msg = { message: { extendedTextMessage: { contextInfo: { mentionedJid: mencionados } } } };
  const atendido = await comandos.manejar(texto.toLowerCase(), texto, msg, from, sender, sock, db, true, from.endsWith("@g.us"));
  return { atendido, respuestas };
}

function comprobarTexto(respuestas, destino, patron) {
  assert.equal(respuestas.length, 1, JSON.stringify(respuestas));
  assert.equal(respuestas[0].jid, destino);
  assert.match(respuestas[0].text, patron);
}

async function recibePong(grupo, remitente) {
  assert.ok((await emitir(grupo, "!ping", remitente)).some(({ text }) => text?.includes("Pong")));
}

function comprobarProteccion(salidas, grupo, motivo) {
  assert.equal(salidas.length, 2);
  assert.ok(salidas.every(({ jid }) => jid === grupo));
  assert.equal(salidas[0].delete?.participant, vetado);
  assert.equal(salidas[0].delete?.id, "B" + id);
  assert.ok(salidas[1].text?.includes(motivo), salidas[1].text);
}

(async () => {
  const db = loadDB();
  db.baneados[vetado] = antiguo;
  saveDB(db, true);
  require("./commands/moderadores/modManager").addMod("776");

  for (const [grupo, proteccion] of [[grupoLink, "antilink"], [grupoFlood, "antiflood"], [grupoSpam, "antispam"]]) {
    dbm.saveGrupo(grupo, { ...dbm.getGrupo(grupo), [proteccion]: true });
  }
  await require("./index").startBot();
  const sock = b.default();
  const metadataBase = sock.groupMetadata;
  const miembros = (grupo) => [
    { id: pn(888), admin: "admin" },
    { id: owner }, { id: mod }, { id: pn(777) },
    { id: adminA, admin: grupo === grupoA ? "admin" : null },
    { id: adminB, admin: grupo === grupoB ? "admin" : null },
    { id: local, lid: aliasLocal }, { id: noEsAlias }, { id: global },
  ];
  sock.groupMetadata = async (grupo) => [grupoA, grupoB].includes(grupo)
    ? { participants: miembros(grupo) }
    : metadataBase.call(sock, grupo);

  await prueba("H03 antilink elimina el enlace y emite advertencia aunque el remitente esté baneado", async () => {
    comprobarProteccion(await emitir(grupoLink, "https://example.invalid/prueba", vetado), grupoLink, "Enviar enlaces no permitidos");
  });

  await prueba("H03 antiflood cuenta mensajes de un baneado y actúa al superar el límite", async () => {
    for (let i = 1; i <= 3; i++) assert.deepEqual(await emitir(grupoFlood, "mensaje " + i, vetado), []);
    comprobarProteccion(await emitir(grupoFlood, "mensaje 4", vetado), grupoFlood, "Flood de mensajes");
  });

  await prueba("H03 antispam elimina el cuarto mensaje repetido de un baneado", async () => {
    for (let i = 1; i <= 3; i++) assert.deepEqual(await emitir(grupoSpam, "repetido", vetado), []);
    comprobarProteccion(await emitir(grupoSpam, "repetido", vetado), grupoSpam, "Spam (mensajes repetidos)");
  });

  await prueba("H03 el ban sigue bloqueando comandos en el grupo y en privado", async () => {
    assert.deepEqual(await emitir(grupoLink, "!ping", vetado), []);
    assert.deepEqual(await emitir(vetado, "!ping"), []);
    assert.ok((await emitir(grupoLink, "!ping", "333@s.whatsapp.net")).some(({ text }) => text?.includes("Pong")));
  });

  await prueba("H02 los comandos de baneo y desbaneo no coinciden por prefijo", async () => {
    for (const texto of ["!banearfoo @222", "!desbanearfoo @222", "!banear-otro @222"]) {
      assert.deepEqual(await moderar(db, texto, [vetado]), { atendido: false, respuestas: [] });
    }
  });

  await prueba("H02 se rechaza una mención que no identifica un usuario sin alterar sanciones", async () => {
    for (const comando of ["!banear", "!desbanear"]) {
      const antes = JSON.stringify(db.baneados);
      const { respuestas } = await moderar(db, comando + " @grupo", [grupoLink]);
      assert.match(respuestas[0].text, /Uso:/);
      assert.equal(JSON.stringify(db.baneados), antes);
    }
  });

  await prueba("H02 se protege al emisor, al bot y al Owner con identidades verificadas", async () => {
    const { registrarEquivalencia } = require("./utils/jid");
    registrarEquivalencia("55005@lid", "111@s.whatsapp.net");
    const antes = JSON.stringify(db.baneados);
    for (const [jid, patron] of [["55005@lid", /a ti mismo/], ["888@c.us", /a Nexa/],
      ["55004@lid", /a Nexa/], ["999@s.whatsapp.net", /al Owner/]]) {
      const { respuestas } = await moderar(db, "!banear @objetivo", [vetado, jid]);
      assert.match(respuestas[0].text, patron);
      assert.equal(JSON.stringify(db.baneados), antes);
    }
  });

  await prueba("H02 una mención externa, un emisor ajeno o falta de administrador del bot impiden el baneo", async () => {
    const antes = JSON.stringify(db.baneados);
    const rechazos = [
      [[vetado, "55100@s.whatsapp.net"], {}, /pertenecer a este grupo/],
      [[vetado], { groupMetadata: async () => ({ participants: [] }) }, /pertenezcas/],
      [[vetado], { user: { id: "55101@s.whatsapp.net" } }, /Nexa debe ser administrador/],
      [[vetado], { groupMetadata: async () => { throw new Error("sin metadata"); } }, /No pude verificar/],
    ];
    for (const [menciones, socket, mensaje] of rechazos) {
      const { respuestas } = await moderar(db, "!banear @objetivo", menciones, socket);
      assert.match(respuestas[0].text, mensaje);
      assert.equal(JSON.stringify(db.baneados), antes);
    }
  });

  await prueba("H01 admin de A banea a un miembro de A y solo allí se bloquean sus comandos", async () => {
    comprobarTexto(await emitir(grupoA, "!banear @400", adminA, [local]), grupoA, /^🚫 Baneado/);
    assert.deepEqual(await emitir(grupoA, "!ping", local), []);
    await recibePong(grupoB, local);
    await recibePong(local);
    assert.deepEqual(loadDB().baneados, { [vetado]: antiguo });
    assert.deepEqual(Object.keys(loadDB().grupos[grupoA].baneados), [local]);
  });

  await prueba("H01 alias verificado comparte baneo local y dígitos iguales sin equivalencia no lo comparten", async () => {
    assert.deepEqual(await emitir(grupoA, "!ping", aliasLocal), []);
    await recibePong(grupoA, noEsAlias);
    await recibePong(aliasLocal);
    const lista = await emitir(grupoA, "!baneados", adminA);
    comprobarTexto(lista, grupoA, /de este grupo.*\n\n1\. 400/);
    assert.doesNotMatch(lista[0].text, /222/);
  });

  await prueba("H01 administradores, moderadores y Admin2 no pueden crear ni quitar baneos globales", async () => {
    for (const actor of [adminA, mod, pn(777)]) {
      comprobarTexto(await emitir(grupoA, "!banear global @401", actor, [global]), grupoA, /Solo el Owner/);
      comprobarTexto(await emitir(grupoA, "!desbanear global @222", actor, [vetado]), grupoA, /Solo el Owner/);
      comprobarTexto(await emitir(grupoA, "!baneados global", actor), grupoA, /Solo el Owner/);
    }
    assert.deepEqual(loadDB().baneados, { [vetado]: antiguo });
  });

  await prueba("H02 un admin de A no puede sancionar fuera de A ni una identidad externa en A", async () => {
    comprobarTexto(await emitir(grupoA, "!banear @54100", adminA, [pn(54100)]), grupoA, /pertenecer a este grupo/);
    // El arnés llama al handler con un permiso anterior afirmativo. La lectura nueva del grupo lo revoca.
    const { respuestas } = await moderar(loadDB(), "!banear @401", [global], {
      groupMetadata: async () => ({ participants: miembros(grupoB) }),
    }, grupoB, adminA);
    comprobarTexto(respuestas, grupoB, /permisos vigentes/);
    assert.ok(!Object.hasOwn(loadDB().grupos[grupoA].baneados, pn(54100)));
  });

  await prueba("H02 administradores del grupo, Admin2 y moderadores están protegidos aun frente al Owner", async () => {
    for (const protegido of [adminA, pn(777), mod]) {
      comprobarTexto(await emitir(grupoA, "!banear @protegido", owner, [protegido]), grupoA, /usuarios protegidos/);
    }
    for (const protegido of [pn(777), mod, pn(888)]) {
      comprobarTexto(await emitir(owner, "!banear global @protegido", undefined, [protegido]), owner, /protegidos|a Nexa/);
    }
  });

  await prueba("H02 un LID sin equivalencia no recibe una sanción nueva por identidad no verificable", async () => {
    comprobarTexto(await emitir(grupoA, "!banear @400", adminA, [noEsAlias]), grupoA, /verificar el PN/);
    await recibePong(grupoA, noEsAlias);
  });

  await prueba("H01 Owner crea un baneo global explícito, sin cambiar el baneo histórico", async () => {
    comprobarTexto(await emitir(owner, "!banear global @401", undefined, [global]), owner, /Baneado.*\nÁmbito: global/);
    for (const grupo of [grupoA, grupoB]) assert.deepEqual(await emitir(grupo, "!ping", global), []);
    assert.deepEqual(await emitir(global, "!ping"), []);
    assert.deepEqual(loadDB().baneados[vetado], antiguo);
    comprobarTexto(await emitir(owner, "!baneados global"), owner, /global.*\(2\)/);
  });

  await prueba("H01 admin de A no levanta un baneo global del Owner ni con el comando local", async () => {
    comprobarTexto(await emitir(grupoA, "!desbanear global @401", adminA, [global]), grupoA, /Solo el Owner/);
    comprobarTexto(await emitir(grupoA, "!desbanear @401", adminA, [global]), grupoA, /Sin baneo/);
    assert.ok(Object.hasOwn(loadDB().baneados, global));
    assert.deepEqual(await emitir(grupoB, "!ping", global), []);
  });

  await prueba("reinicio real del proceso conserva baneo global, local y alias sin depender de caché anterior", async () => {
    const script = `
      const assert = require("node:assert/strict");
      const b = require("@whiskeysockets/baileys");
      const f = ${JSON.stringify({ grupoA, grupoB, local, aliasLocal, noEsAlias, global, vetado, antiguo })};
      const db = require("./database/db").loadDB();
      assert.deepEqual(db.baneados[f.vetado], f.antiguo);
      (async () => {
        await require("./index").startBot();
        async function ping(remoteJid, participant, bloqueado) {
          b.__out.length = 0;
          await b.__h["messages.upsert"]({type:"notify",messages:[{
            key:{remoteJid,participant,fromMe:false,id:"reinicio"},message:{conversation:"!ping"}
          }]});
          assert.equal(b.__out.some(({ c }) => c.text?.includes("Pong")), !bloqueado);
        }
        await ping(f.grupoA, f.aliasLocal, true);
        await ping(f.grupoA, f.noEsAlias, false);
        await ping(f.grupoB, f.aliasLocal, false);
        await ping(f.local, undefined, false);
        await ping(f.global, undefined, true);
        await ping(f.vetado, undefined, true);
        process.exit(0);
      })().catch((err)=>{console.error(err);process.exit(1);});
    `;
    const hijo = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 20000 });
    assert.equal(hijo.status, 0, hijo.stderr || hijo.error?.message);
  });

  await prueba("H04 el desbaneo local por alias no afecta la sanción en otro grupo", async () => {
    comprobarTexto(await emitir(grupoB, "!banear @400", adminB, [local]), grupoB, /Baneado/);
    comprobarTexto(await emitir(grupoA, "!desbanear @9400", adminA, [aliasLocal]), grupoA, /Desbaneado/);
    await recibePong(grupoA, local);
    assert.deepEqual(await emitir(grupoB, "!ping", local), []);
    assert.deepEqual(loadDB().grupos[grupoA].baneados, {});
    assert.ok(Object.hasOwn(loadDB().grupos[grupoB].baneados, local));
  });

  await prueba("H04 un rango inferior no puede retirar una sanción local del Owner", async () => {
    comprobarTexto(await emitir(grupoA, "!banear @400", owner, [local]), grupoA, /Baneado/);
    for (const actor of [adminA, mod, pn(777)]) {
      comprobarTexto(await emitir(grupoA, "!desbanear @400", actor, [local]), grupoA, /rango superior/);
    }
    assert.ok(Object.hasOwn(loadDB().grupos[grupoA].baneados, local));
    comprobarTexto(await emitir(grupoA, "!desbanear @400", owner, [local]), grupoA, /Desbaneado/);
    await recibePong(grupoA, local);
  });

  await prueba("H04 Owner elimina su baneo global y el histórico se conserva", async () => {
    comprobarTexto(await emitir(owner, "!desbanear global @401", undefined, [global]), owner, /Desbaneado.*\nÁmbito: global/);
    await recibePong(global);
    assert.deepEqual(loadDB().baneados, { [vetado]: antiguo });
  });

  await prueba("H04 retirar PN/LID verificados informa qué sanción sí se eliminó", async () => {
    const lid = "55001@lid", pn = "55002@s.whatsapp.net", sinBaneo = "55003@s.whatsapp.net";
    const persistido = loadDB();
    persistido.baneados[lid] = { por: "999" };
    persistido.baneados[pn] = { por: "999" };
    saveDB(persistido, true);
    const { respuestas } = await moderar(persistido, "!desbanear global @55002 @55003", [pn, sinBaneo], {
      signalRepository: { lidMapping: { getLIDForPN: async (id) => id === pn ? lid : null } },
    }, owner, owner);
    assert.deepEqual(respuestas, [{
      jid: owner,
      text: "✅ Desbaneado(s): @55002\nÁmbito: global.\nℹ️ Sin baneo: @55003",
      mentions: [pn, sinBaneo],
    }]);
    const resta = loadDB().baneados;
    assert.ok(!Object.hasOwn(resta, lid) && !Object.hasOwn(resta, pn));
    assert.ok(Object.hasOwn(resta, vetado));
  });

  await prueba("H04 un desbaneo inexistente o con PN/LID de iguales dígitos sin equivalencia no da éxito", async () => {
    const persistido = loadDB();
    for (const [usuario, numero] of [["55003@s.whatsapp.net", "55003"], ["222@lid", "222"]]) {
      const { respuestas } = await moderar(persistido, "!desbanear global @" + numero, [usuario], {}, owner, owner);
      assert.deepEqual(respuestas, [{
        jid: owner,
        text: "ℹ️ Sin baneo: @" + numero,
        mentions: [usuario],
      }]);
      assert.ok(Object.hasOwn(loadDB().baneados, vetado));
    }
  });

  await prueba("un baneo histórico por LID reconoce un PN desde los participantes sin modificar la entrada antigua", async () => {
    const { estaBaneado } = require("./commands/moderacion");
    const baneo = { baneados: { "65001@lid": { fecha: "histórica", por: "654" } }, grupos: {} };
    const previo = structuredClone(baneo);
    const sock = {
      groupMetadata: async () => ({ participants: [{ id: "65001@lid", phoneNumber: pn(65002) }] }),
    };
    assert.equal(await estaBaneado(baneo, sock, grupoA, pn(65001)), false);
    assert.equal(await estaBaneado(baneo, sock, grupoA, pn(65002)), true);
    assert.deepEqual(baneo, previo);
  });

  await prueba("H04 un fallo de guardado no anuncia éxito y restaura la sanción en memoria y en disco", async () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const persistido = loadDB();
    const anterior = structuredClone(persistido.baneados);
    const rename = fs.renameSync;
    fs.renameSync = function (origen, destino) {
      if (destino === path.resolve("data/db.json")) throw new Error("fallo sintético de escritura");
      return rename.apply(this, arguments);
    };
    try {
      const { respuestas } = await moderar(persistido, "!desbanear global @222", [vetado], {}, owner, owner);
      comprobarTexto(respuestas, owner, /No pude guardar/);
    } finally {
      fs.renameSync = rename;
    }
    assert.deepEqual(persistido.baneados, anterior);
    assert.deepEqual(loadDB().baneados, anterior);
  });

  process.exit(fallos ? 1 : 0);
})().catch((error) => { console.error("FAIL preparar pruebas de baneos", error); process.exit(1); });
