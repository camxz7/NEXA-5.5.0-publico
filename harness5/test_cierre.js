const assert = require("node:assert/strict");
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
process.env.OWNER = "999";
process.env.LIMITE_IA_H = "2";
const ctx = require("./database/contextos");
const a = "100@g.us", g = "200@g.us", u = "900@s.whatsapp.net", lid = "900@lid", otro = "901@s.whatsapp.net";
const pruebas = [];
const prueba = (nombre, fn) => pruebas.push({ nombre, fn });

prueba("C5 contexto por chat y usuario, PN/LID separados y sufijo de dispositivo normalizado", () => {
  for (const chat of [a, g, u]) for (const id of [u, otro]) {
    assert.ok(ctx.agregarAlContexto(chat, id, "user", chat + id));
  }
  for (const chat of [a, g, u]) for (const id of [u, otro]) {
    assert.deepEqual(ctx.getContexto(chat, id), [{ role: "user", content: chat + id }]);
  }
  assert.deepEqual(ctx.getContexto(a, lid), []);
  assert.deepEqual(ctx.getContexto(a, "900:4@s.whatsapp.net"), ctx.getContexto(a, u));
  assert.equal(ctx.agregarAlContexto("__proto__", u, "user", "x"), false);
  assert.equal(ctx.agregarAlContexto(a, "__proto__", "user", "x"), false);
  assert.deepEqual(ctx.getContexto(u), []);
});

prueba("C5 limpieza aislada invalida consultas en curso y permanece tras un proceso nuevo", async () => {
  const groq = require("./providers/groq");
  groq.habilitado = true;
  let contestar;
  const anterior = groq.llamar;
  groq.llamar = () => new Promise((resolve) => { contestar = resolve; });
  const ia = require("./commands/ia");
  const salida = [];
  const sock = { sendMessage: async (j, c) => salida.push(c.text) };
  try {
    await ia.manejar("!contexto", "!contexto", {}, a, u, sock);
    assert.match(salida.at(-1), /100@g\.us/);
    const consulta = ia.manejar("!preguntas: texto en curso", "!preguntas: texto en curso", {}, a, u, sock);
    await Promise.resolve();
    assert.equal(typeof contestar, "function");
    await ia.manejar("!limpiarcontexto", "!limpiarcontexto", {}, a, u, sock);
    contestar({ ok: true, texto: "no se guarda" });
    await consulta;
    assert.match(salida.at(-1), /se descartó/);
    assert.deepEqual(ctx.getContexto(a, u), []);
    assert.equal(ctx.getContexto(g, u).length, 1);
    const codigo = 'const c=require("./database/contextos"); process.exit(c.getContexto("200@g.us","900@s.whatsapp.net").length===1 && c.getContexto("100@g.us","900@s.whatsapp.net").length===0?0:1)';
    assert.equal(spawnSync(process.execPath, ["-e", codigo]).status, 0);
  } finally { groq.llamar = anterior; }
});

prueba("C5 histórico intacto salvo borrado privado de la entrada exacta, con copia de los bytes", async () => {
  const bytes = JSON.stringify(Object.fromEntries([u, lid, otro].map((id) => [id, [{ role: "user", content: id }]])));
  fs.writeFileSync("data/contextos.json", bytes);
  const ia = require("./commands/ia");
  const sock = { sendMessage: async () => {} };
  await ia.manejar("!limpiarcontexto antiguo", "!limpiarcontexto antiguo", {}, g, u, sock);
  assert.equal(fs.readFileSync("data/contextos.json", "utf8"), bytes);
  await ia.manejar("!limpiarcontexto antiguo", "!limpiarcontexto antiguo", {}, u, u, sock);
  const historico = JSON.parse(fs.readFileSync("data/contextos.json", "utf8"));
  assert.deepEqual(Object.keys(historico).sort(), [lid, otro].sort());
  const copia = fs.readdirSync("data").find((n) => n.startsWith("contextos.json.resguardo-"));
  assert.equal(fs.readFileSync("data/" + copia, "utf8"), bytes);
});

prueba("eventos aceptan participantes objeto y cadena, omiten inválidos y aplican antiraid", async () => {
  const b = require("@whiskeysockets/baileys");
  const db = require("./database/dbManager");
  db.saveGrupo(a, { ...db.getGrupo(a), antiraid: true });
  await require("./index").startBot();
  b.__out.length = 0;
  await b.__h["group-participants.update"]({ id: a, participants: [{ id: "905@lid", phoneNumber: u }, otro, null], action: "add" });
  assert.ok(b.__out.some(({ j, jid, c }) => (j || jid) === a && c.mentions?.[0] === "905@lid"));
  const guardado = require("./database/db").loadDB();
  assert.deepEqual(Object.keys(guardado.grupos[a].silenciados).sort(), ["905@lid", otro].sort());
});

prueba("antilink aplica al pie de imagen efímera y antiaudio a la nota envuelta", async () => {
  const b = require("@whiskeysockets/baileys");
  const db = require("./database/dbManager");
  db.saveGrupo(g, { ...db.getGrupo(g), antilink: true, antiaudio: true });
  for (const [index, m] of [{ imageMessage: { caption: "https://example.invalid" } }, { audioMessage: {} }].entries()) {
    b.__out.length = 0;
    const key = { remoteJid: g, participant: u, id: "contenido" + index };
    await b.__h["messages.upsert"]({ type: "notify", messages: [{ key, message: { ephemeralMessage: { message: m } } }] });
    assert.ok(b.__out.some(({ jid, c }) => jid === g && c.delete?.id === key.id));
  }
});

prueba("IA de juegos y cuota general comparten límite para PN/LID verificado", async () => {
  const { registrarEquivalencia } = require("./utils/jid");
  const { verificarLimiteIA } = require("./utils/cooldown");
  const cfg = require("./config/config");
  const id = "990@s.whatsapp.net", alias = "9190@lid";
  registrarEquivalencia(alias, id);
  assert.equal(verificarLimiteIA(id).ok, true);
  assert.equal(verificarLimiteIA(alias).ok, true);
  assert.equal(verificarLimiteIA("990@lid").ok, true);
  const anterior = cfg.GROQ_KEY, fetch = global.fetch;
  cfg.GROQ_KEY = "CLAVE_FALSA_PRUEBA";
  global.fetch = async () => { assert.fail("El proveedor no debe recibir una consulta al superar el límite"); };
  try {
    const salida = await require("./commands/juegos/ia").consultarIA("consulta", "sistema", alias);
    assert.match(salida, /límite de consultas/);
  } finally { cfg.GROQ_KEY = anterior; global.fetch = fetch; }
});

prueba("anuncio confirma en origen, revalida vigencia del admin, y no se duplica", async () => {
  const db = require("./database/dbManager");
  const c = require("./commands/comunidad");
  const permitido = "registrado@g.us", observado = "observado@g.us";
  db.saveGrupo(permitido, db.getGrupo(permitido));
  db.registrarGrupoObservado(observado);
  assert.ok(db.idsGruposObservados().includes(observado));
  assert.ok(!Object.hasOwn(db.todosLosGrupos(), observado));
  let admin = true;
  const out = [];
  const sock = { user: { id: "888@s.whatsapp.net" }, sendMessage: async (j, m) => out.push({ j, ...m }),
    groupMetadata: async (j) => {
      if (![permitido, observado].includes(j)) throw new Error("grupo ajeno al escenario");
      return { subject: j, participants: [{ id: "888@s.whatsapp.net" }, { id: u, admin: admin ? "admin" : null }] };
    },
  };
  const ejecutar = (cmd, chat = u, usuario = u) => c.manejar(cmd.toLowerCase(), cmd, {}, chat, usuario, sock, {}, false, false);
  const enviados = () => out.filter(({ j }) => j.endsWith("@g.us") && j === permitido);
  await ejecutar("!anuncio grupos PRIMER-AVISO");
  assert.ok(out.some(({ text }) => text.includes("registrado@g.us") && !text.includes(observado)));
  await ejecutar("1", g, u);
  await ejecutar("1", otro, otro);
  await ejecutar("1abc");
  assert.equal(enviados().length, 0);
  admin = false;
  await ejecutar("1");
  assert.equal(enviados().length, 0);
  assert.match(out.at(-1).text, /Ya no puedes/);
  admin = true;
  await ejecutar("!anuncio grupos SEGUNDO-AVISO");
  await Promise.all([ejecutar("1"), ejecutar("1")]);
  assert.equal(enviados().length, 1);
  assert.match(enviados()[0].text, /SEGUNDO-AVISO/);
  const ahora = Date.now;
  await ejecutar("!anuncio grupos CADUCO");
  Date.now = () => ahora() + 120001;
  try { await ejecutar("1"); }
  finally { Date.now = ahora; }
  assert.equal(enviados().length, 1);
  assert.match(out.at(-1).text, /caducó/);
});

prueba("historial de anuncios, cumpleaños y tareas quedan en su chat", async () => {
  const db = require("./database/dbManager"), comunidad = require("./commands/comunidad");
  const fecha = new Date().toISOString();
  db.addAnnouncement({ texto: "SOLO-EN-A", grupoId: a, grupo: "A", fecha });
  db.addAnnouncement({ texto: "SOLO-EN-G", grupoId: g, grupo: "G", fecha });
  db.addAnnouncement({ texto: "SUGERENCIA-PRIVADA", tipo: "sugerencia", grupoId: a, fecha });
  const out = [];
  const sock = { sendMessage: async (j, c) => out.push({ j, ...c }) };
  await comunidad.manejar("!anuncios", "!anuncios", {}, a, u, sock, {}, false, false);
  assert.match(out.at(-1).text, /SOLO-EN-A/);
  assert.doesNotMatch(out.at(-1).text, /SOLO-EN-G|SUGERENCIA-PRIVADA/);
  await comunidad.manejar("!anuncios", "!anuncios", {}, u, u, sock, {}, false, false);
  assert.doesNotMatch(out.at(-1).text, /SOLO-EN-/);
  const ev = require("./commands/eventos");
  const legado = '{"secretoanterior":"10/01"}';
  fs.writeFileSync("database/birthdays.json", legado);
  await ev.manejar("!cumple local 15/02", "!cumple local 15/02", {}, a, u, sock, false);
  await ev.manejar("!proximocumple", "!proximocumple", {}, a, u, sock, false);
  assert.match(out.at(-1).text, /local/);
  await ev.manejar("!proximocumple", "!proximocumple", {}, g, u, sock, false);
  assert.doesNotMatch(out.at(-1).text, /local|secretoanterior/);
  assert.equal(fs.readFileSync("database/birthdays.json", "utf8"), legado);
  const acad = require("./commands/academico");
  await acad.manejar("!tarea mate dato-local", "!tarea mate dato-local", a, u, sock, false);
  await acad.manejar("!tareas", "!tareas", a, u, sock, false);
  assert.match(out.at(-1).text, /dato-local/);
  await acad.manejar("!tareas", "!tareas", g, u, sock, false);
  assert.doesNotMatch(out.at(-1).text, /dato-local/);
});

prueba("backup y modlogs bloquean grupo o remitente distinto y limitan datos privados", async () => {
  const mods = require("./commands/moderadores");
  const out = [];
  const sock = { sendMessage: async (j, c) => out.push({ j, ...c }) };
  const owner = "999@s.whatsapp.net";
  fs.writeFileSync("logs/acciones.log", Array.from({ length: 60 }, (_, i) => "registro" + i).join("\n"));
  await mods.manejar("!modlogs", "!modlogs", a, owner, sock, true);
  assert.match(out.at(-1).text, /chat privado/);
  await mods.manejar("!modlogs -1", "!modlogs -1", owner, owner, sock, true);
  assert.equal(out.at(-1).text.match(/registro\d+/g).length, 1);
  await mods.manejar("!logs 999", "!logs 999", owner, owner, sock, true);
  assert.equal(out.at(-1).text.match(/registro\d+/g).length, 40);
  await mods.manejar("!modlogs", "!modlogs", owner, u, sock, true);
  assert.match(out.at(-1).text, /chat privado/);
});

prueba("restauración rechaza la estructura entera antes de escribir y el backup ve stats pendientes", () => {
  const db = require("./database/dbManager");
  const previo = fs.readFileSync("database/settings.json", "utf8");
  assert.throws(() => db.restaurar(JSON.stringify({ settings: {}, announcements: {} })), /inválida/);
  assert.equal(fs.readFileSync("database/settings.json", "utf8"), previo);
  const chat = "9091@g.us";
  db.registrarMensaje(chat, u);
  assert.equal(JSON.parse(db.backup()).stats.grupos[chat].mensajes, 1);
  db.flushStats();
  const codigo = 'const db=require("./database/dbManager"); process.exit(db.getStats("9091@g.us").mensajes===1?0:1)';
  assert.equal(spawnSync(process.execPath, ["-e", codigo]).status, 0);
});

prueba("una segunda instancia no adquiere el almacén y la salida normal libera el lock propio", () => {
  const { bloquear } = require("./utils/bloqueoInstancia");
  const soltar = bloquear("data");
  try {
    const hijo = spawnSync(process.execPath, ["index.js"], { encoding: "utf8", timeout: 5000 });
    assert.equal(hijo.status, 1, hijo.stderr);
    assert.match(hijo.stderr, /almacén de Nexa ya está bloqueado/);
  } finally { soltar(); }
  assert.equal(fs.existsSync("data/nexa.instancia.lock"), false);
});

prueba("CLI reintenta un arranque fallido, anuncia 503 y guarda datos pendientes al cerrar por SIGTERM", async () => {
  if (process.platform === "win32") {
    console.log("SKIP Señales POSIX no disponibles en Windows");
    return;
  }
  const path = require("node:path");
  const net = require("node:net");
  const { spawn } = require("node:child_process");
  const servidor = net.createServer();
  await new Promise((resolve) => servidor.listen(0, resolve));
  const port = servidor.address().port;
  await new Promise((resolve) => servidor.close(resolve));
  const fixture = path.resolve("data/cierre-hijo.cjs");
  fs.writeFileSync(fixture, `
    const { createRequire } = require("node:module");
    const local = createRequire(process.cwd()+"/index.js");
    const b = local("@whiskeysockets/baileys");
    let intento = 0;
    b.fetchLatestBaileysVersion = async () => {
      if (++intento === 1) { process.send("primer-fallo"); throw new Error("fallo de conexión simulado"); }
      return { version: [2, 3000, 1] };
    };
    const crear = b.default;
    b.default = (...args) => {
      const sock = crear(...args);
      setImmediate(async () => {
        const id = "9092@g.us";
        b.__h["connection.update"]({ connection: "open" });
        await b.__h["messages.upsert"]({ type: "notify", messages: [{
          key: { remoteJid: id, participant: "901@s.whatsapp.net" }, message: { conversation: "actividad" }
        }] });
        process.send("actividad-pendiente");
      });
      return sock;
    };
  `);
  const hijo = spawn(process.execPath, ["-r", fixture, "index.js"], {
    env: { ...process.env, PORT: String(port), FLUSH_INTERVALO: "120000" }, stdio: ["ignore", "ignore", "pipe", "ipc"],
  });
  let detalle = "";
  hijo.stderr.on("data", (datos) => { detalle += datos; });
  const mensajes = [];
  hijo.on("message", (m) => mensajes.push(m));
  let vencido;
  const fin = new Promise((resolve) => hijo.once("exit", (code, signal) => resolve({ code, signal })));
  const espera = async (m) => {
    for (let i = 0; i < 160 && !mensajes.includes(m) && hijo.exitCode === null; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.ok(mensajes.includes(m), detalle);
  };
  try {
    await espera("primer-fallo");
    const origen = "http://127.0.0.1:" + port;
    const [raiz, salud, cabecera] = await Promise.all([
      fetch(origen), fetch(origen + "/healthz"), fetch(origen + "/healthz", { method: "HEAD" }),
    ]);
    assert.equal(raiz.status, 503);
    assert.equal(await raiz.text(), "Nexa aún no está conectada a WhatsApp");
    assert.equal(salud.status, 200);
    assert.equal(salud.headers.get("cache-control"), "no-store");
    assert.equal(await salud.text(), "ok\n");
    assert.equal(cabecera.status, 200);
    assert.equal(await cabecera.text(), "");
    await espera("actividad-pendiente");
    assert.equal((await fetch(origen)).status, 200);
    assert.equal((await fetch(origen + "/healthz?sonda=1")).status, 200);
    hijo.kill("SIGTERM");
    const resultado = await Promise.race([fin, new Promise((_, reject) => {
      vencido = setTimeout(() => reject(new Error("El proceso no cerró: " + detalle)), 5000);
    })]);
    assert.equal(resultado.code, 0, detalle);
    assert.equal(fs.existsSync("data/nexa.instancia.lock"), false);
    assert.equal(JSON.parse(fs.readFileSync("database/stats.json")).grupos["9092@g.us"].mensajes, 1);
    assert.equal(JSON.parse(fs.readFileSync("data/db.json")).grupos["9092@g.us"].actividad["901@s.whatsapp.net"].mensajes, 1);
  } finally {
    clearTimeout(vencido);
    if (hijo.exitCode === null && hijo.signalCode === null) hijo.kill("SIGKILL");
    fs.rmSync(fixture, { force: true });
  }
});

prueba("AUD-010 y NX-10 señalan procesos reales con SIGINT, SIGHUP y SIGKILL", async () => {
  if (process.platform === "win32") {
    console.log("SKIP Señales POSIX SIGINT/SIGHUP/SIGKILL en CLI");
    return;
  }
  const { spawn } = require("node:child_process");
  const { once } = require("node:events");
  const path = require("node:path");
  const fixture = path.resolve("data/senales-hijo.cjs");
  fs.writeFileSync(fixture, `
    const { Server } = require("node:net");
    const escuchar = Server.prototype.listen;
    Server.prototype.listen = function (_, fn) {
      return escuchar.call(this, 0, () => { fn(); process.send("listo"); });
    };
  `);
  try {
    for (const senal of ["SIGINT", "SIGHUP", "SIGKILL"]) {
      const hijo = spawn(process.execPath, ["-r", fixture, "index.js"], { stdio: ["ignore", "ignore", "pipe", "ipc"] });
      const final = once(hijo, "exit");
      const terminar = setTimeout(() => { hijo.kill("SIGKILL"); }, 4000);
      try {
        assert.equal((await Promise.race([once(hijo, "message"), final]))[0], "listo");
        hijo.kill(senal);
        assert.deepEqual(await final, senal === "SIGKILL" ? [null, "SIGKILL"] : [0, null]);
        const bloqueo = "data/nexa.instancia.lock";
        assert.equal(fs.existsSync(bloqueo), senal === "SIGKILL");
        if (senal === "SIGKILL") {
          const anterior = fs.readFileSync(bloqueo);
          const soltar = require("./utils/bloqueoInstancia").bloquear("data");
          assert.notDeepEqual(fs.readFileSync(bloqueo), anterior);
          soltar();
        }
      } finally {
        clearTimeout(terminar);
        if (hijo.exitCode === null && hijo.signalCode === null) hijo.kill("SIGKILL");
        await final;
      }
    }
  } finally { fs.rmSync(fixture, { force: true }); }
});

prueba("AUD-011 limita reintentos iniciales y AUD-018 libera lock al agotar intentos", () => {
  const path = require("node:path");
  const fixture = path.resolve("data/arranque-hijo.cjs");
  fs.writeFileSync(fixture, `
    const { createRequire } = require("node:module");
    const { Server } = require("node:net");
    const local = createRequire(process.cwd()+"/index.js");
    local("@whiskeysockets/baileys").fetchLatestBaileysVersion = async () => {
      console.error("fetch-sintetico");
      throw new Error("fallo temporal permanente simulado");
    };
    const escuchar = Server.prototype.listen;
    Server.prototype.listen = function (_, fn) { return escuchar.call(this, 0, fn); };
    const esperar = global.setTimeout;
    global.setTimeout = (fn, ms, ...args) => esperar(fn, ms === 5000 || ms === 10000 ? 5 : ms, ...args);
  `);
  try {
    const resultado = spawnSync(process.execPath, ["-r", fixture, "index.js"], {
      env: { ...process.env, ARRANQUE_MAX_REINTENTOS: "2" }, encoding: "utf8", timeout: 8000,
    });
    const registro = resultado.stdout + resultado.stderr;
    assert.equal(resultado.status, 1, registro);
    assert.equal((registro.match(/^fetch-sintetico$/gm) || []).length, 3);
    assert.match(registro, /en 5s.*intento 1/);
    assert.match(registro, /en 10s.*intento 2/);
    assert.match(registro, /Agotado el límite de reintentos/);
    assert.equal(fs.existsSync("data/nexa.instancia.lock"), false);
  } finally { fs.rmSync(fixture, { force: true }); }
});

prueba("S-03 un rechazo no manejado produce código 1 y libera el bloqueo", () => {
  const path = require("node:path");
  const fixture = path.resolve("data/rechazo-hijo.cjs");
  fs.writeFileSync(fixture, `
    const { Server } = require("node:net");
    const escuchar = Server.prototype.listen;
    Server.prototype.listen = function (_, fn) {
      return escuchar.call(this, 0, () => { fn(); Promise.reject(new Error("rechazo-sintetico")); });
    };
  `);
  try {
    const resultado = spawnSync(process.execPath, ["-r", fixture, "index.js"], { encoding: "utf8", timeout: 8000 });
    assert.equal(resultado.status, 1, resultado.stderr);
    assert.match(resultado.stderr, /unhandledRejection/);
    assert.equal(fs.existsSync("data/nexa.instancia.lock"), false);
  } finally { fs.rmSync(fixture, { force: true }); }
});

prueba("caché de admin rechaza una respuesta que quedó obsoleta mientras se consultaba", async () => {
  const { esAdmin, invalidar } = require("./utils/adminCache");
  let fin;
  const grupo = "admin-revocada@g.us";
  const sock = { groupMetadata: () => new Promise((resolve) => { fin = resolve; }) };
  const pendiente = esAdmin(sock, grupo, u);
  await Promise.resolve();
  invalidar(grupo);
  fin({ participants: [{ id: u, admin: "admin" }] });
  assert.equal(await pendiente, false);
  sock.groupMetadata = async () => ({ participants: [{ id: u, admin: "admin" }] });
  assert.equal(await esAdmin(sock, grupo, u), true);
  const cfg = require("./config/config");
  const ttl = cfg.ADMIN_CACHE_TTL; cfg.ADMIN_CACHE_TTL = 0;
  sock.groupMetadata = async () => { throw new Error("sin acceso"); };
  try { assert.equal(await esAdmin(sock, grupo, u), false); }
  finally { cfg.ADMIN_CACHE_TTL = ttl; }
});

prueba("límite incluye comandos que antes saltaban el cooldown y conserva cuotas al verificar un alias tardío", async () => {
  const b = require("@whiskeysockets/baileys");
  const { registrarEquivalencia } = require("./utils/jid");
  const { verificarLimiteIA } = require("./utils/cooldown");
  const alias = "9750@lid", id = "1750@s.whatsapp.net";
  assert.equal(verificarLimiteIA(id).ok, true);
  assert.equal(verificarLimiteIA(alias).ok, true);
  registrarEquivalencia(alias, id);
  assert.equal(verificarLimiteIA(alias).ok, false);
  const key = { remoteJid: "1222@g.us", participant: "1950@s.whatsapp.net", id: "cooldown" };
  let secuencia = 0;
  const enviar = async (conversation) => {
    key.id = "cooldown-" + ++secuencia;
    b.__out.length = 0;
    await b.__h["messages.upsert"]({ type: "notify", messages: [{ key, message: { conversation } }] });
    return b.__out[0].c.text;
  };
  assert.match(await enviar("!juegos"), /!trivia/);
  assert.match(await enviar("!menujuegos"), /Espera/);
});

prueba("evento de grupo sin remitente no hereda el rol Owner del número del grupo", async () => {
  const b = require("@whiskeysockets/baileys");
  const { esOwnerAsync } = require("./middlewares/owner");
  assert.equal(await esOwnerAsync(b.default(), "999@g.us", "999@g.us"), false);
  b.__out.length = 0;
  await b.__h["messages.upsert"]({ type: "notify", messages: [{
    key: { remoteJid: "999@g.us", id: "sin-remitente" }, message: { conversation: "!offbot" }
  }] });
  assert.deepEqual(b.__out, []);
  assert.equal(require("./commands/owner").botActivoRef.activo, true);
});

prueba("redacción elimina credenciales sintéticas y rutas absolutas de errores", () => {
  const { redactar } = require("./utils/redactar");
  const { detalleParaOwner } = require("./utils/errores");
  const texto = "authorization: Bearer CREDENCIAL_FALSA GROQ_KEY=OTRA_CLAVE https://sitio.invalid/?token=TERCERA_CLAVE /directorio/privado/modulo.js:4";
  for (const valor of [redactar(texto), detalleParaOwner(new Error(texto))]) {
    assert.doesNotMatch(valor, /CREDENCIAL_FALSA|OTRA_CLAVE|TERCERA_CLAVE|directorio\/privado/);
    assert.match(valor, /oculto/);
  }
});

prueba("calculadora conserva precedencia y decimales sin ejecutar código", () => {
  const { calcular } = require("./utils/aritmetica");
  assert.equal(calcular("2 * (3+.5) - 1"), 6);
  assert.equal(calcular("15 % 4"), 3);
  for (const expresion of ["1/0", "1 2", "2**3", "globalThis", "1.2.3", "3+"]) assert.throws(() => calcular(expresion));
});

prueba("anuncio masivo no incluye grupos solo observados ni grupos de los que salió el bot", async () => {
  const owner = "999@s.whatsapp.net", disponible = "masivo-registrado@g.us", salido = "masivo-salido@g.us";
  const db = require("./database/dbManager");
  db.saveGrupo(disponible, db.getGrupo(disponible));
  db.saveGrupo(salido, db.getGrupo(salido));
  db.registrarGrupoObservado("masivo-observado@g.us");
  db.editarAjustes((ajustes) => { ajustes.difusionGrupos = { [disponible]: {}, [salido]: {} }; });
  const cfg = require("./config/config"); cfg.DIFUSION_PAUSA_MS = 0;
  const out = [];
  const sock = { user: { id: "888@s.whatsapp.net" }, sendMessage: async (j, c) => out.push({ j, ...c }),
    groupMetadata: async (id) => ({ participants: id === disponible || id === "masivo-observado@g.us"
      ? [{ id: "888@s.whatsapp.net" }] : [] }),
  };
  const cmd = "!anuncioall mensaje";
  const manejar = (entrada) => require("./commands/owner").manejar(entrada, entrada, owner, owner, sock, true);
  await manejar(cmd);
  assert.equal(out.filter(({ j }) => j.endsWith("@g.us")).length, 0);
  await manejar("!anuncioall confirmar " + /confirmar ([a-f0-9]{8})/.exec(out.at(-1).text)[1]);
  assert.deepEqual(out.filter(({ j }) => j.endsWith("@g.us")).map(({ j }) => j), [disponible]);
});

prueba("sugerencias nuevas no ocupan el historial de anuncios y el Owner conserva acceso a las antiguas", async () => {
  const db = require("./database/dbManager"), control = db.getAnnouncements(100);
  const out = [];
  const sock = { sendMessage: async (j, c) => out.push({ j, ...c }) };
  const sugerencia = "!sugerencia REGISTRO-NUEVO";
  await require("./commands/comunidad").manejar(sugerencia.toLowerCase(), sugerencia, {}, a, u, sock, {}, false, false);
  assert.deepEqual(db.getAnnouncements(100), control);
  const cmds = require("./commands/sugerencias");
  const owner = "999@s.whatsapp.net";
  await cmds.manejar("!sugerencias", "!sugerencias", a, owner, sock, true);
  assert.doesNotMatch(out.at(-1).text, /REGISTRO-NUEVO|SUGERENCIA-PRIVADA/);
  await cmds.manejar("!sugerencias", "!sugerencias", owner, owner, sock, true);
  assert.match(out.at(-1).text, /REGISTRO-NUEVO/);
  assert.match(out.at(-1).text, /SUGERENCIA-PRIVADA/);
});

prueba("puerto HTTP ocupado termina el CLI sin dejar el almacén bloqueado", async () => {
  const net = require("node:net");
  const { execFile } = require("node:child_process");
  const ocupado = net.createServer();
  await new Promise((resolve) => ocupado.listen(0, resolve));
  try {
    const resultado = await new Promise((resolve) => {
      execFile(process.execPath, ["index.js"], {
        env: { ...process.env, PORT: String(ocupado.address().port) }, timeout: 8000,
      }, (error, stdout, stderr) => resolve({ error, stderr }));
    });
    assert.equal(resultado.error?.code, 1, resultado.stderr);
    assert.match(resultado.stderr, /HTTP en puerto .* no disponible/);
    assert.equal(fs.existsSync("data/nexa.instancia.lock"), false);
  } finally {
    await new Promise((resolve) => ocupado.close(resolve));
  }
});

prueba("Owner no confunde !eventosgaming con los registros privados de !eventos", async () => {
  const b = require("@whiskeysockets/baileys");
  b.__out.length = 0;
  await b.__h["messages.upsert"]({ type: "notify", messages: [{
    key: { remoteJid: a, participant: "999@s.whatsapp.net", id: "gaming" },
    message: { conversation: "!eventosgaming" }
  }] });
  assert.equal(b.__out.length, 1);
  assert.match(b.__out[0].c.text, /eventos/i);
  assert.doesNotMatch(b.__out[0].c.text, /chat privado|acciones/);
});

(async () => {
  let fallos = 0;
  for (const { nombre, fn } of pruebas) {
    try { await fn(); console.log("PASS " + nombre); }
    catch (error) { fallos++; console.error("FAIL " + nombre, error); }
  }
  process.exit(fallos ? 1 : 0);
})();
