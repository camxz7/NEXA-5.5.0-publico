// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// test_reconexion.js — Fase 2A: reconexión y cierre de Baileys
// Ejecutar desde la raíz del proyecto:  node test_reconexion.js
//
// • Sustituye Baileys por un socket FALSO (no se conecta a WhatsApp) y controla los
//   temporizadores (no espera tiempo real). Valida la LÓGICA de reconexión de
//   index.js; NO demuestra el comportamiento de WhatsApp real ni que el sock.end()
//   y la limpieza de listeners de Baileys 7.0.0-rc14 funcionen igual.
// • Es de caja negra: solo usa startBot() y los eventos del socket, así que también
//   se puede ejecutar contra la versión anterior de index.js (debe FALLAR allí).
// • Escribe en logs/ del directorio actual (logger del proyecto).
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const Module = require("module");
let FAKE = null;

// ── Baileys falso, uno nuevo por caso ──
function crearFake() {
  const f = { creados: [], authFalla: null };
  f.mod = {
    default: () => {
      const s = { n: f.creados.length + 1, todos: {}, ended: 0, removed: 0,
        ev: { on(nombre, fn) { s.todos[nombre] = fn; }, removeAllListeners() { s.removed++; } },
        end() { s.ended++; }, user: { id: "1:1@s.whatsapp.net" },
        sendMessage: async () => {}, groupMetadata: async () => ({ participants: [] }) };
      f.creados.push(s); return s;
    },
    useMultiFileAuthState: async () => { if (f.authFalla) throw f.authFalla(); return { state: {}, saveCreds() {} }; },
    fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 1] }),
    DisconnectReason: { loggedOut: 401, connectionReplaced: 440, restartRequired: 515 },
  };
  return f;
}
const origLoad = Module._load;
Module._load = function (request) {
  if (request === "@whiskeysockets/baileys") return FAKE.mod;
  if (request === "qrcode-terminal") return { generate() {} };
  return origLoad.apply(this, arguments);
};

// ── Temporizadores controlados: solo se capturan los creados dentro de una "ventana" ──
const realST = global.setTimeout, realCT = global.clearTimeout;
let ventana = null;
global.setTimeout = (fn, ms, ...a) => {
  if (ventana) { const t = { fn, ms, cleared: false, _fake: true }; ventana.push(t); return t; }
  return realST(fn, ms, ...a);
};
global.clearTimeout = (t) => { if (t && t._fake) { t.cleared = true; return; } return realCT(t); };

let unhandled = 0; process.on("unhandledRejection", () => unhandled++);
const consola = []; const origLog = console.log;
console.log = (...a) => { consola.push(a.join(" ")); };   // se silencia y se guarda
console.warn = () => {}; console.error = () => {};

let total = 0, fallos = 0;
const ok = (cond, msg, extra) => { total++; if (!cond) fallos++;
  origLog((cond ? "PASS " : "FAIL ") + msg + (cond ? "" : "  -> " + (extra === undefined ? "" : JSON.stringify(extra)))); };

function cargar() {
  FAKE = crearFake(); consola.length = 0;
  delete require.cache[require.resolve("./index.js")];
  return { app: require("./index.js"), F: FAKE };
}
// Simula 'connection.update' del socket (con el listener que index.js registró)
function cerrar(s, code) {
  const prev = ventana; ventana = [];
  s.todos["connection.update"]({ connection: "close", lastDisconnect: code === undefined ? undefined : { error: { output: { statusCode: code } } } });
  const r = ventana; ventana = prev; return r;
}
const abrir = (s) => s.todos["connection.update"]({ connection: "open" });
async function ejecutar(t) {                       // dispara el callback de un reintento capturado
  ventana = []; let err = null;
  try { await t.fn(); } catch (e) { err = e; }
  const r = ventana; ventana = null; return { timers: r, err };
}
const activos = (lista) => lista.filter(t => !t.cleared);
const ultimo = (F) => F.creados[F.creados.length - 1];

const casos = [];
const caso = (nombre, fn) => casos.push([nombre, fn]);

caso("C1 arranque y primer cierre", async () => {
  const { app, F } = cargar(); await app.startBot();
  ok(F.creados.length === 1, "C1.1 el arranque crea exactamente 1 socket", F.creados.length);
  const t = cerrar(F.creados[0], 500);
  ok(activos(t).length === 1 && t[0].ms === 5000, "C1.2 un cierre programa 1 reintento a los 5 s", t.map(x => x.ms));
});

caso("C2 un único reintento activo", async () => {
  const { app, F } = cargar(); await app.startBot();
  const s = F.creados[0]; const a = cerrar(s, 500), b = cerrar(s, 500), c = cerrar(s, 428);
  ok(activos([...a, ...b, ...c]).length === 1, "C2.1 tres eventos 'close' seguidos → 1 solo reintento activo", [...a, ...b, ...c].map(x => x.ms));
});

caso("C3 cierre del socket anterior", async () => {
  const { app, F } = cargar(); await app.startBot(); const s1 = F.creados[0];
  const t = cerrar(s1, 500); await ejecutar(t[0]);
  ok(F.creados.length === 2, "C3.1 el reintento crea exactamente 1 socket nuevo (total 2)", F.creados.length);
  ok(s1.ended === 1, "C3.2 el socket anterior recibe end() una vez", s1.ended);
  ok(s1.removed >= 1, "C3.3 se quitan los listeners del socket anterior", s1.removed);
  ok(F.creados[1].ended === 0, "C3.4 el socket nuevo sigue abierto");
});

caso("C4 eventos de un socket obsoleto", async () => {
  const { app, F } = cargar(); await app.startBot(); const s1 = F.creados[0];
  await ejecutar(cerrar(s1, 500)[0]);
  const tardio = cerrar(s1, 500);
  ok(activos(tardio).length === 0, "C4.1 un 'close' tardío del socket viejo se ignora (0 reintentos)", tardio.map(x => x.ms));
  const nuevo = cerrar(ultimo(F), 500);
  ok(activos(nuevo).length === 1, "C4.2 el 'close' del socket vigente sí programa reintento");
});

caso("C5 backoff creciente con tope de 60 s", async () => {
  const { app, F } = cargar(); await app.startBot(); const vistos = [];
  for (let i = 0; i < 7; i++) {
    const t = activos(cerrar(ultimo(F), 500)); vistos.push(t[0] && t[0].ms); await ejecutar(t[0]);
  }
  ok(JSON.stringify(vistos) === JSON.stringify([5000, 10000, 20000, 40000, 60000, 60000, 60000]), "C5.1 esperas 5-10-20-40-60-60-60 s (tope 60 s)", vistos);
});

caso("C6 abrir conexión reinicia el contador", async () => {
  const { app, F } = cargar(); await app.startBot();
  for (let i = 0; i < 3; i++) await ejecutar(activos(cerrar(ultimo(F), 500))[0]);
  const t4 = activos(cerrar(ultimo(F), 500))[0]; const antes = t4.ms;   // 4.º fallo = 40 s
  await ejecutar(t4);
  const s = ultimo(F); abrir(s);
  const despues = activos(cerrar(s, 500));
  ok(antes === 40000, "C6.1 tras 3 fallos el siguiente espera 40 s", antes);
  ok(despues.length === 1 && despues[0].ms === 5000, "C6.2 tras abrir la conexión el siguiente cierre vuelve a 5 s", despues.map(x => x.ms));
});

caso("C7 logout (401): sin reintento", async () => {
  const { app, F } = cargar(); await app.startBot(); const s = F.creados[0];
  const t = cerrar(s, 401);
  ok(activos(t).length === 0, "C7.1 401 no programa reintento", t.map(x => x.ms));
  ok(consola.some(l => l.includes("Sesión cerrada")), "C7.2 se avisa en consola", consola);
  ok(s.ended === 1, "C7.3 el socket se cierra", s.ended);
  ok(activos(cerrar(s, 500)).length === 0 && F.creados.length === 1, "C7.4 no hay reintentos ni sockets nuevos después", F.creados.length);
});

caso("C8 sesión reemplazada (440): detener y avisar", async () => {
  const { app, F } = cargar(); await app.startBot(); const s = F.creados[0];
  const t = cerrar(s, 440);
  ok(activos(t).length === 0, "C8.1 440 no programa reintento", t.map(x => x.ms));
  ok(consola.some(l => l.includes("440") && l.includes("NO reintentará")), "C8.2 aviso claro en consola", consola);
  ok(s.ended === 1 && F.creados.length === 1, "C8.3 se cierra el socket y no se crea otro", { ended: s.ended, creados: F.creados.length });
});

caso("C9 falla el propio reintento", async () => {
  const { app, F } = cargar(); await app.startBot(); const u0 = unhandled;
  const t = cerrar(F.creados[0], 500)[0];
  F.authFalla = () => new Error("sin red");
  const r = await ejecutar(t);
  ok(r.err === null && unhandled === u0, "C9.1 el fallo del reintento no escapa como excepción ni rechazo no manejado", { err: r.err && r.err.message });
  ok(activos(r.timers).length === 1 && r.timers[0].ms === 10000, "C9.2 se vuelve a programar con el siguiente backoff (10 s)", r.timers.map(x => x.ms));
  F.authFalla = null;
  await ejecutar(activos(r.timers)[0]);
  ok(F.creados.length === 2, "C9.3 al recuperarse la red, el siguiente reintento crea el socket", F.creados.length);
});

caso("C10 temporizador duplicado", async () => {
  const { app, F } = cargar(); await app.startBot();
  const t = cerrar(F.creados[0], 500)[0];
  await ejecutar(t); await ejecutar(t);
  ok(F.creados.length === 2, "C10.1 ejecutar dos veces el mismo reintento crea 1 solo socket nuevo", F.creados.length);
});

caso("C11 arranques simultáneos", async () => {
  const { app, F } = cargar(); await Promise.all([app.startBot(), app.startBot()]);
  ok(F.creados.length === 1, "C11.1 dos startBot() a la vez crean 1 solo socket", F.creados.length);
});

caso("C12 ciclos repetidos sin fugas", async () => {
  const { app, F } = cargar(); await app.startBot();
  for (let i = 0; i < 5; i++) await ejecutar(activos(cerrar(ultimo(F), 500))[0]);
  const previos = F.creados.slice(0, -1);
  ok(F.creados.length === 6 && previos.every(s => s.ended === 1) && ultimo(F).ended === 0, "C12.1 tras 5 ciclos: 6 sockets creados, 5 cerrados 1 vez, solo 1 vivo", F.creados.map(s => s.ended));
});

caso("C13 cierre sin código", async () => {
  const { app, F } = cargar(); await app.startBot();
  const t = cerrar(F.creados[0], undefined);
  ok(activos(t).length === 1, "C13.1 'close' sin lastDisconnect también reintenta", t.map(x => x.ms));
});

caso("C14 logout cancela un reintento pendiente", async () => {
  const { app, F } = cargar(); await app.startBot(); const s = F.creados[0];
  const t = cerrar(s, 500)[0]; cerrar(s, 401);
  ok(t.cleared === true, "C14.1 el reintento pendiente se cancela al recibir 401", t.cleared);
  await ejecutar(t);
  ok(F.creados.length === 1, "C14.2 aunque el callback se ejecutara, no se crea otro socket", F.creados.length);
});

caso("C15 reinicio manual tras 440", async () => {
  const { app, F } = cargar(); await app.startBot(); cerrar(F.creados[0], 440);
  await app.startBot();
  ok(F.creados.length === 2, "C15.1 startBot() manual crea un socket nuevo tras detenerse", F.creados.length);
  const t = cerrar(ultimo(F), 500);
  ok(activos(t).length === 1 && t[0].ms === 5000, "C15.2 y el backoff empieza de nuevo en 5 s", t.map(x => x.ms));
});

(async () => {
  for (const [nombre, fn] of casos) {
    try { await fn(); } catch (e) { ok(false, nombre + " — EXCEPCIÓN: " + e.message); }
  }
  ok(unhandled === 0, "FIN no hubo rechazos de promesa sin manejar en toda la suite", unhandled);
  origLog(`\nRESULTADO: ${total - fallos}/${total} PASS` + (fallos ? `, ${fallos} FALLOS` : ""));
  process.exit(fallos ? 1 : 0);
})();
