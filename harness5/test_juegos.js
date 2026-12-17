process.env.COOLDOWN_MS = "100"; process.env.LIMITE_MIN = "1000";
// test_juegos.js — Fase 3: menú de juegos y reglas de sesión/apuesta. SIMULADO (Baileys falso, identidades sintéticas).
// Ejecutar desde la raíz de una COPIA DESECHABLE con los stubs del arnés instalados (ver README_PRUEBAS.md).
// Diseño anti-falso-positivo: un comando "responde" solo cuenta si NO es el mensaje genérico de error y si no hay
// ningún "Error procesando comando" en la consola ni en logs/errores.log.
process.env.OWNER = "999"; process.env.ADMIN2 = "777";
delete process.env.GROQ_KEY; delete process.env.GROK_KEY; delete process.env.GEMINI_KEY; delete process.env.GLM_KEY;
const fs = require("fs");
const consola = [];                                  // captura de console.* para detectar errores ocultos
for (const m of ["error", "warn"]) { const o = console[m]; console[m] = (...a) => { consola.push(a.map(String).join(" ")); }; }
const say = (s) => process.stdout.write(s + "\n");
const b = require("@whiskeysockets/baileys"); const app = require("./index.js");
const sesiones = require("./commands/juegos/sesiones"), eco = require("./commands/juegos/economia");
let total = 0, fails = 0, n = 0;
const ok = (c, m, extra) => { total++; if (!c) fails++; say((c ? "PASS " : "FAIL ") + m + (c ? "" : "  -> " + (extra === undefined ? "" : typeof extra === "string" ? extra : JSON.stringify(extra)))); };
const GENERICO = /Ocurrió un error/;
let avance = Date.now();
Date.now = () => avance;
const send = async (who, text, g, mentions) => {
  avance += 150;
  b.__out.length = 0;
  const message = mentions ? { extendedTextMessage: { text, contextInfo: { mentionedJid: mentions } } } : { conversation: text };
  await b.__h["messages.upsert"]({ type: "notify", messages: [{ key: { remoteJid: g, participant: who + "@s.whatsapp.net", fromMe: false, id: "M" + (++n) }, message }] });
  return b.__out.map(o => o.c.text !== undefined ? o.c.text : JSON.stringify(o.c));
};
const uid = (u) => u + "@s.whatsapp.net";
const sal = (u) => eco.getPerfil(uid(u)).monedas;
const dar = (u, m) => eco.sumar(uid(u), { monedas: m });
let gi = 0; const grupo = () => `jg${++gi}@g.us`; let ui = 5000; const usuario = (m = 0) => { const u = String(++ui); if (m) dar(u, m); return u; };
const hayErrorOculto = () => consola.some(l => /Error procesando comando/.test(l)) ||
  (fs.existsSync("logs/errores.log") && /Error procesando comando/.test(fs.readFileSync("logs/errores.log", "utf8")));
const capturarTimer = async (ms, fn) => {            // captura (sin ejecutar) los setTimeout de `ms`
  const cap = [], st = global.setTimeout;
  global.setTimeout = (f, t, ...a) => { if (t === ms) { cap.push(f); return st(() => {}, 0); } return st(f, t, ...a); };
  try { await fn(); } finally { global.setTimeout = st; }
  return cap;
};

(async () => {
  await app.startBot();
  const U = usuario(), G = grupo();

  say("═══ A. Menú de juegos: !juegos y !menujuegos");
  const menus = {};
  for (const cmd of ["!juegos", "!menujuegos"]) {
    const r = await send(U, cmd, G); menus[cmd] = r[0];
    ok(r.length === 1 && !GENERICO.test(r[0]) && /!trivia/.test(r[0]) && /!apuesta/.test(r[0]) && /!responder/.test(r[0]),
       `A1 ${cmd} responde con el menú real (no el mensaje genérico de error)`, r.map(x => x.slice(0, 60)));
  }
  ok(menus["!juegos"] === menus["!menujuegos"], "A2 !juegos y !menujuegos devuelven el mismo menú");
  ok(!hayErrorOculto(), "A3 ningún 'Error procesando comando' en consola ni en logs/errores.log tras pedir el menú", consola.filter(l => /Error procesando/.test(l)).slice(0, 2));
  ok(!consola.concat(fs.existsSync("logs/errores.log") ? [fs.readFileSync("logs/errores.log", "utf8")] : []).some(l => /MENU_JUEGOS is not defined|ReferenceError/.test(l)), "A4 sin ReferenceError / 'MENU_JUEGOS is not defined'");
  { let mod = null; try { mod = require("./commands/juegos/menu"); } catch (e) { mod = { error: e.message }; }
    ok(mod && typeof mod.MENU_JUEGOS === "string" && mod.MENU_JUEGOS.length > 200, "A5 commands/juegos/menu.js exporta MENU_JUEGOS (string no trivial)", mod && mod.error);
    ok(mod && mod.MENU_JUEGOS === menus["!juegos"], "A6 lo que se envía es exactamente MENU_JUEGOS"); }
  { // Defensa estática: ningún identificador MAYÚSCULAS usado en juegos/index.js queda sin definir/importar.
    const src = fs.readFileSync("commands/juegos/index.js", "utf8");
    const usados = [...new Set(src.replace(/\/\/.*$/gm, "").replace(/`[^`]*`|"[^"\n]*"|'[^'\n]*'/g, "").match(/(?<![.\w])[A-Z][A-Z0-9_]{3,}\b/g) || [])];
    const sinDefinir = usados.filter(id => !new RegExp(`(const|let|var|function)\\s+(\\{[^}]*\\b${id}\\b[^}]*\\}|${id}\\b)`).test(src) && !["Date", "Math", "Promise", "JSON"].includes(id));
    ok(sinDefinir.length === 0, "A7 identificadores en MAYÚSCULAS usados en juegos/index.js están definidos/importados", sinDefinir); }

  say("\n═══ B. Menú vs. comandos realmente implementados");
  const textoMenu = menus["!juegos"] || "";
  const tokens = [...new Set([...textoMenu.matchAll(/(?<![\w!])!([a-záéíóúñ][\w-]*)/gi)].map(m => m[1].toLowerCase()))];
  ok(tokens.length >= 25, "B0 el menú lista al menos 25 comandos distintos", tokens.length);
  const dedic = ["@" + "570000000011"];
  // Entrada de ejemplo y marca de respuesta esperada por comando del menú (sala limpia por comando).
  const MUESTRAS = {
    trivia: ["!trivia", /Trivia/], peliculas: ["!peliculas", /película/i], adivina: ["!adivina", /Adivina el número/], palabra: ["!palabra", /Adivina la palabra/],
    math: ["!math", /Resuelve/], memoria: ["!memoria", /Memoriza/], emoji: ["!emoji", /representa/],
    pista: ["!pista", /Pista/, "!trivia"], apuesta: ["!apuesta 10", /Apostaste/, "!trivia", 100], responder: ["!responder xx", /Incorrecto/, "!trivia+apuesta"],
    rendirse: ["!rendirse", /respuesta era/, "!trivia"],
    reto: ["!reto", /Reto/], verdad: ["!verdad", /Verdad/], yonunca: ["!yonunca", /./], chiste: ["!chiste", /./], frase: ["!frase", /./], amor: ["!amor", /./],
    dedicatoria: ["!dedicatoria", /./], ship: ["!ship", /Ship/, null, 0, ["111@s.whatsapp.net", "222@s.whatsapp.net"]],
    dado: ["!dado", /Dado/], moneda: ["!moneda", /Cara|Sello/], elegir: ["!elegir a, b", /Elijo/], ppt: ["!ppt piedra", /Tú:/], ruleta: ["!ruleta", /\[/],
    perfil: ["!perfil", /Perfil/], estadisticas: ["!estadisticas", /Perfil/], coins: ["!coins", /monedas/i], puntos: ["!puntos", /monedas/i],
    rank: ["!rank", /Top|monedas/], top: ["!top", /Top|monedas/], ranking: ["!ranking", /Top|monedas/], daily: ["!daily", /Daily|daily/],
    iaamorosa: ["!iaamorosa: hola", /./], consejoamistad: ["!consejoamistad", /./], mensajecrush: ["!mensajecrush", /./], reconciliar: ["!reconciliar", /./],
    gaming: ["!gaming", /Nexa Gaming/], menugaming: ["!menugaming", /Nexa Gaming/],
    juegos: ["!juegos", /!trivia/], menujuegos: ["!menujuegos", /!trivia/],
  };
  for (const tk of tokens) {
    if (tk === "menu") { ok(/Escribe !menu/.test(textoMenu), "B1 !menu solo se menciona como remisión al menú general (lo atiende index.js)"); continue; }
    const m = MUESTRAS[tk];
    if (!m) { ok(false, `B1 !${tk} aparece en el menú pero no hay prueba definida (añadirla o quitarlo del menú)`); continue; }
    const [cmd, marca, previo, fondos, mentions] = m; const g = grupo(), u = usuario(fondos || 0);
    consola.length = 0; let r;
    if (previo === "!trivia") await send(u, "!trivia", g);
    if (previo === "!trivia+apuesta") { dar(u, 100); await send(u, "!trivia", g); await send(u, "!apuesta 10", g); }
    r = await send(u, cmd, g, mentions);
    const txt = r.join(" | ");
    ok(r.length >= 1 && marca.test(txt) && !GENERICO.test(txt) && !consola.some(l => /Error procesando/.test(l)),
       `B1 !${tk} responde correctamente (y no con el error genérico)`, txt.slice(0, 90));
    sesiones.cerrar(g);
  }
  { // inverso: todo comando de juego implementado (literal en el código) figura en el menú
    const src = fs.readFileSync("commands/juegos/index.js", "utf8");
    const impl = [...new Set([...src.matchAll(/t === "!([a-z]+)"|t\.startsWith\("!([a-z]+)[ "]/g)].map(m => (m[1] || m[2])))];
    const faltan = impl.filter(c => !tokens.includes(c) && !["juegos", "menujuegos"].includes(c)); ok(faltan.length === 0, "B2 todo comando de juegos/index.js figura en el menú", faltan); }

  say("\n═══ C. Condiciones de inicio, participación y respuesta");
  { const g = grupo(), u = usuario(100); let r = await send(u, "!apuesta", g);
    ok(r.length === 1 && /Primero inicia un juego|Uso/.test(r[0]), "C1 !apuesta sin sesión → mensaje claro (no silencio)", r);
    await send(u, "!trivia", g); r = await send(u, "!apuesta", g);
    ok(r.length === 1 && /Uso: !apuesta/.test(r[0]) && sal(u) === 100, "C2 !apuesta sin cantidad con sesión → uso, sin cobrar", { r, s: sal(u) });
    for (const bad of ["0", "-5", "abc", "999"]) { r = await send(u, "!apuesta " + bad, g); ok(r.length === 1 && /Uso|suficientes/.test(r[0]) && sal(u) === 100, `C3 !apuesta ${bad} rechazada sin cobrar`, { r, s: sal(u) }); }
    sesiones.cerrar(g); }
  { const g = grupo(), u = usuario(100), o = usuario(100); await send(u, "!trivia", g); await send(u, "!apuesta 40", g);
    let r = await send(o, "!apuesta 10", g); ok(/Ya hay una apuesta/.test(r[0]) && sal(o) === 100, "C4 un segundo usuario no puede apostar en la misma ronda", { r, s: sal(o) });
    r = await send(o, "!responder lo-que-sea", g); ok(/Solo quien apostó/.test(r[0]), "C5 quien no apostó no puede !responder", r);
    r = await send(o, "!rendirse", g); ok(/Solo quien apostó/.test(r[0]) && sesiones.obtener(g), "C6 quien no apostó no puede !rendirse (la sesión sigue)", r);
    sesiones.cerrar(g); }
  { const g = grupo(), u = usuario(100); await send(u, "!trivia", g); let r = await send(u, "!responder x", g);
    ok(/solo se usa en rondas con apuesta/.test(r[0]), "C7 !responder sin apuesta → aviso informativo", r);
    sesiones.cerrar(g); r = await send(u, "!responder x", g); ok(/No hay ningún juego activo/.test(r[0]), "C8 !responder sin sesión → 'No hay ningún juego activo'", r); }

  say("\n═══ D. Tres intentos, acierto, rendición y cierre único");
  { const g = grupo(), u = usuario(100); await send(u, "!trivia", g); await send(u, "!apuesta 50", g);
    const resp = String(sesiones.obtener(g).respuesta);
    let r = await send(u, "!responder zzz1", g); ok(/2.*intento/.test(r[0]), "D1 1.er fallo: quedan 2", r);
    r = await send(u, "!responder zzz2", g); ok(/1.*intento/.test(r[0]), "D2 2.º fallo: queda 1", r);
    r = await send(u, "!responder zzz3", g); ok(/Sin intentos/.test(r[0]) && sal(u) === 50 && !sesiones.obtener(g), "D3 3.er fallo: pierde la apuesta, sin reembolso, sesión cerrada", { r, s: sal(u) });
    r = await send(u, "!responder " + resp, g); ok(/No hay ningún juego activo/.test(r[0]) && sal(u) === 50, "D4 un 4.º intento (aunque sea correcto) ya no cuenta ni paga", { r, s: sal(u) }); }
  { const g = grupo(), u = usuario(100); await send(u, "!trivia", g); await send(u, "!apuesta 50", g);
    const resp = sesiones.obtener(g).respuesta; await send(u, "!responder zzz", g);
    const r = await send(u, "!responder " + resp, g); ok(/Correcto/.test(r[0]) && sal(u) === 150, "D5 acierto en el 2.º intento paga 2× la apuesta (100-50+100=150)", { r, s: sal(u) }); }
  { const g = grupo(), u = usuario(100); await send(u, "!trivia", g); await send(u, "!apuesta 50", g); const resp = sesiones.obtener(g).respuesta;
    const [r1, r2] = await Promise.all([send(u, "!responder " + resp, g), send(u, "!responder " + resp, g)]);   // dos mensajes simultáneos
    ok(sal(u) === 150 && !sesiones.obtener(g), "D6 dos respuestas correctas simultáneas pagan UNA sola vez (saldo 150)", { s: sal(u) }); }
  { const g = grupo(), u = usuario(100); await send(u, "!trivia", g); await send(u, "!apuesta 50", g);
    let r = await send(u, "!rendirse", g); ok(/respuesta era/.test(r[0]) && /Perdiste 50/.test(r[0]) && sal(u) === 50, "D7 !rendirse con apuesta: pierde, sin reembolso (saldo 50)", { r, s: sal(u) });
    r = await send(u, "!rendirse", g); ok(/No hay ningún juego activo/.test(r[0]) && sal(u) === 50, "D8 segundo !rendirse no vuelve a cobrar", { r, s: sal(u) }); }
  { const g = grupo(), u = usuario(0), o = usuario(0); await send(u, "!trivia", g); const resp = String(sesiones.obtener(g).respuesta);
    let r = await send(o, resp, g); ok(/Correcto/.test(r[0]) && sal(o) === 15, "D9 sesión SIN apuesta: respuesta libre de cualquiera paga 15 una vez", { r, s: sal(o) });
    r = await send(u, resp, g); ok(r.length === 0 && sal(u) === 0, "D10 la misma respuesta tras cerrarse la ronda no paga de nuevo", { r, s: sal(u) }); }

  say("\n═══ E. Vencimiento: !apuesta sobre una sesión ya vencida y temporizador de !memoria");
  { const g = grupo(), u = usuario(100); const ses = (await send(u, "!trivia", g), sesiones.obtener(g));
    ses.expira = Date.now() - 1;                       // vencida; el temporizador real todavía no se ha ejecutado
    const r = await send(u, "!apuesta 30", g);
    ok(sal(u) === 100 && !ses.apuesta, "E1 !apuesta sobre sesión vencida NO cobra (saldo 100, sin apuesta registrada)", { s: sal(u), apuesta: ses.apuesta, r });
    ok(r.length === 1 && /tiempo se acabó/.test(r[0]) && !sesiones.obtener(g), "E2 avisa el vencimiento y limpia la sesión", { r, hay: !!sesiones.obtener(g) }); }
  { const g = grupo(), u = usuario(0); let cap, salida;
    cap = await capturarTimer(10000, async () => { await send(u, "!memoria", g); });
    ok(cap.length === 1, "E3 !memoria programa el aviso a los 10 s", cap.length);
    await send(u, "!rendirse", g);                    // la ronda se cierra antes del aviso
    b.__out.length = 0; await cap[0](); salida = b.__out.slice();
    ok(salida.length === 1 && salida[0].c?.delete, "E4 tras cerrar la ronda se solicita borrar la secuencia y se omite el aviso", salida); }
  { const g = grupo(), u = usuario(0); let cap = await capturarTimer(10000, async () => { await send(u, "!memoria", g); });
    b.__out.length = 0; await cap[0](); ok(b.__out.length === 2 && b.__out[0].c.delete && /Ahora escribe/.test(b.__out[1].c.text), "E5 con la ronda viva, el aviso de !memoria sí se envía", b.__out.map(o => o.c.text));
    sesiones.cerrar(g); }

  ok(!hayErrorOculto(), "Z0 al final: ningún 'Error procesando comando' acumulado en toda la suite", consola.filter(l => /Error procesando/.test(l)).slice(0, 3));
  say(`\nRESUMEN test_juegos: ${total - fails} PASS, ${fails} FAIL (de ${total})`);
  process.exit(fails ? 1 : 0);
})().catch(e => { say("EXCEPCIÓN EN LA PRUEBA: " + (e && e.stack || e)); process.exit(2); });
