// test_comandos.js — Fase 5: auditoría ejecutable de comandos anunciados y manejo de comandos desconocidos. SIMULADO (Baileys falso).
// Las líneas "INV" son el inventario (no cuentan como PASS/FAIL). Cada comando del menú se envía como usuario NORMAL a un grupo
// de prueba: así no se ejecuta ninguna acción privilegiada (los comandos de Owner/admin deben negarse).
process.env.OWNER = "999"; process.env.ADMIN2 = "777";
delete process.env.GROQ_KEY; delete process.env.GROK_KEY; delete process.env.GEMINI_KEY; delete process.env.GLM_KEY;
const fs = require("fs");
const say = (s) => process.stdout.write(s + "\n");
const consola = []; for (const m of ["error", "warn", "log", "info"]) console[m] = (...a) => consola.push(a.map(String).join(" "));
let total = 0, fails = 0;
const ok = (c, m, extra) => { total++; if (!c) fails++; say((c ? "PASS " : "FAIL ") + m + (c ? "" : "  -> " + (extra === undefined ? "" : typeof extra === "string" ? extra : JSON.stringify(extra)))); };
const b = require("@whiskeysockets/baileys"); const app = require("./index.js");
const NR = require("./utils/comandosNoResueltos"); const own = require("./commands/owner/index");
let n = 0, ui = 7000;
const send = async (who, text, g) => { b.__out.length = 0; await b.__h["messages.upsert"]({ type: "notify", messages: [{ key: { remoteJid: g, participant: who + "@s.whatsapp.net", fromMe: false, id: "C" + (++n) }, message: { conversation: text } }] }); return b.__out.map(o => o.c.text !== undefined ? o.c.text : "[" + Object.keys(o.c).join(",") + "]"); };
const GENERICO = /Ocurrió un error/;

(async () => {
  await app.startBot();
  say("═══ A. Inventario: cada comando del menú contra el despachador (usuario normal, grupo)");
  const { SECCIONES } = require("./utils/menuComandos");
  const resumen = app.generarMenu();
  const paginas = Object.keys(SECCIONES).filter(k => k !== "juegos").map(k => app.generarMenu(k, { ownerPrivado: true }));
  const menu = [...paginas, SECCIONES.juegos.detalle].join("\n"); // !juegos tiene su propio inventario en test_juegos
  const ayuda = fs.readFileSync("index.js", "utf8").match(/const AYUDA = `([\s\S]*?)`;/)[1];
  const tok = (s) => [...new Set([...s.matchAll(/(?<![\w!])!([a-záéíóúñ][\w-]*)/gi)].map(m => m[1].toLowerCase()))];
  const tokens = [...new Set([...tok(resumen), ...tok(menu), ...tok(ayuda)])].sort();
  const clases = {};
  let gi = 0;
  for (const t of tokens) {
    const conDosPuntos = new RegExp("!" + t + ":").test(menu + ayuda);
    const sonda = "!" + t + (conDosPuntos ? ":" : "");
    const g = `ga${++gi}@g.us`, u = String(++ui);
    consola.length = 0;
    const r = await send(u, sonda, g); const txt = r.join(" | ");
    let clase;
    if (/^🚧/.test(txt)) clase = "ANUNCIADO_SIN_IMPLEMENTAR";
    else if (/^🔒/.test(txt)) clase = "OWNER (negado a usuario normal)";
    else if (/necesita más datos/.test(txt)) clase = "REQUIERE_ARGUMENTOS (sin ellos: aviso)";
    else if (/No reconozco el comando/.test(txt)) clase = "NO_RECONOCIDO";
    else if (GENERICO.test(txt)) clase = "ERROR_REPRODUCIDO";
    else if (r.length === 0) clase = "SILENCIO";
    else clase = "RESPONDE";
    clases[t] = clase; say(`INV !${t.padEnd(16)} ${clase.padEnd(34)} ${txt.replace(/\n/g, " ").slice(0, 70)}`);
  }
  const por = (c) => tokens.filter(t => clases[t] === c);
  ok(por("ERROR_REPRODUCIDO").length === 0, "A1 ningún comando del menú produce el error genérico", por("ERROR_REPRODUCIDO"));
  ok(por("NO_RECONOCIDO").length === 0, "A2 ningún comando anunciado cae en 'No reconozco' (o está implementado o marcado 🚧)", por("NO_RECONOCIDO"));
  ok(JSON.stringify([...NR.REQUIEREN_ARGUMENTOS].sort()) === JSON.stringify(por("REQUIERE_ARGUMENTOS (sin ellos: aviso)")), "A2b la lista REQUIEREN_ARGUMENTOS coincide con lo observado", { lista: [...NR.REQUIEREN_ARGUMENTOS].sort(), real: por("REQUIERE_ARGUMENTOS (sin ellos: aviso)") });
  const silencios = por("SILENCIO");
  ok(silencios.length === 0, "A3 ningún comando anunciado queda en silencio para un usuario normal", silencios);
  ok(JSON.stringify([...NR.NO_DISPONIBLES].sort()) === JSON.stringify(por("ANUNCIADO_SIN_IMPLEMENTAR")), "A4 la lista NO_DISPONIBLES coincide con lo que realmente responde 🚧", { lista: [...NR.NO_DISPONIBLES].sort(), real: por("ANUNCIADO_SIN_IMPLEMENTAR") });
  ok(/🚧 = anunciado/.test(menu) && !resumen.includes("🚧"), "A5 la marca 🚧 solo aparece en el detalle");
  for (const t of NR.NO_DISPONIBLES) ok(new RegExp("!" + t.replace("-", "\\-") + "[^\\n]*🚧").test(menu), `A6 !${t} lleva la marca 🚧 en el menú`);
  ok(!clases.voz || clases.voz === "RESPONDE", "A7 !voz ya no está anunciado sin implementar", clases.voz);
  const srcOwner = fs.readFileSync("commands/owner/index.js", "utf8") + fs.readFileSync("index.js", "utf8");
  for (const c of NR.SOLO_OWNER) ok(new RegExp(`"!${c}[" ]|!${c}\\b`).test(srcOwner), `A8 SOLO_OWNER: !${c} existe de verdad en el código`);
  ok(JSON.stringify(Object.keys(require("./commands/owner/index"))).includes("manejar"), "A9 el módulo Owner conserva su interfaz (manejar)");

  say("\n═══ B. Comandos desconocidos, charla normal y permisos");
  NR.reiniciarEstado();
  const U = String(++ui); let r;
  r = await send(U, "!comandoquenoexiste 123", "gb1@g.us"); ok(r.length === 1 && /No reconozco el comando \*!comandoquenoexiste\*.*!menu/.test(r[0]) && !GENERICO.test(r[0]), "B1 comando inexistente → ayuda breve que remite a !menu", r);
  r = await send(U + "1", "!otrocomando", "gb1@g.us"); ok(r.length === 0, "B2 segundo desconocido en el mismo chat dentro de 5 s → sin respuesta (anti-ruido)", r);
  r = await send(U + "2", "!otrocomando", "gb2@g.us"); ok(r.length === 1, "B3 en otro chat sí responde", r);
  for (const charla of ["hola a todos", "buenos días !", "! hola", "!!!", "!", "¿qué tal? !bien", "!123abc"]) {
    NR.reiniciarEstado(); r = await send(String(++ui), charla, "gb3@g.us");
    ok(r.length === 0, `B4 charla normal ${JSON.stringify(charla)} → NO se trata como comando`, r);
  }
  NR.reiniciarEstado(); r = await send(String(++ui), "!" + "a".repeat(60), "gb4@g.us");
  ok(r.length === 1 && r[0].match(/\*!(a+)\*/)[1].length === 20, "B5 el nombre eco se limita a 20 caracteres", r[0]?.slice(0, 80));
  NR.reiniciarEstado(); r = await send(String(++ui), "!a<b>@5700000000", "gb5@g.us");
  ok(r.length === 1 && !/[<>@\d]{4,}/.test(r[0]) && /\*!a\*/.test(r[0]), "B6 solo se repite el nombre saneado (sin símbolos ni números del resto del texto)", r);
  NR.reiniciarEstado(); r = await send(String(++ui), "!nexa", "gb6@g.us");
  ok(r.length === 1 && r[0] === resumen && !/PANEL DE NEXA/.test(r[0]), "B7 !nexa es alias del resumen, no del panel", r);
  NR.reiniciarEstado(); r = await send("999", "!panel", "gb7@g.us"); ok(r.length === 1 && /chat privado/.test(r[0]), "B8 panel en grupo se deniega aunque sea Owner", r);
  r = await send("999", "!panel", "999@s.whatsapp.net"); ok(r.length === 1 && /PANEL DE NEXA/.test(r[0]), "B8b el Owner sigue accediendo al panel en privado", r);
  r = await send(String(++ui), "!panel", "gb13@g.us"); ok(r.length === 1 && /exclusivo del creador/.test(r[0]), "B8c el panel sigue restringido al Owner", r);
  ok(Object.values(SECCIONES).every(({ muestra }) => muestra.length >= 5 && muestra.length <= 6) && !resumen.includes("Sistema"),
    "B8d cada apartado tiene cinco o seis opciones y el público no ve el sistema");
  for (const alias of ["!menu", "!menú", "nexa"]) {
    r = await send(String(++ui), alias, "gb14@g.us");
    ok(r.length === 1 && r[0] === resumen && r[0].includes("!voces"), "B8e alias muestra el resumen con voces: " + alias, r);
  }
  const gdet = await send(String(++ui), "!menú completo grupos", "gb15@g.us");
  ok(gdet.length === 1 && gdet[0].includes("!despedida") && !gdet[0].includes("!video"), "B8f detalle de grupos, sin otras categorías", gdet);
  ok(Object.entries(SECCIONES).filter(([id]) => id !== "sistema").every(([id, ficha]) =>
    resumen.includes(ficha.muestra.slice(0, 3).join(" · ") + "\n" + ficha.muestra.slice(3).join(" · ") + "\n↳ *!menu " + id + "*")),
    "B8d2 navegación breve con comandos listos para escribir en cada bloque");
  const multimedia = await send(String(++ui), "!menu multimedia", "gb16@g.us");
  ok(multimedia.length === 1 && multimedia[0].includes("CarlFM, David, Bruno y Luna") && !multimedia[0].includes("!banear"), "B8g voces visibles en multimedia", multimedia);
  ok(multimedia[0]?.includes("!audio URL") && multimedia[0]?.includes("!voz David Hola, equipo") &&
    multimedia[0]?.includes("contenido que tengas permiso") && multimedia[0]?.includes("Volver a las secciones"),
    "B8g2 Multimedia explica cómo usar descargas autorizadas y notas de voz");
  const canciones = await send(String(++ui), "!menú canciones", "gb16b@g.us");
  ok(canciones.length === 1 && canciones[0] === multimedia[0], "B8g3 canciones abre Multimedia sin ejecutar una descarga");
  const jue = await send(String(++ui), "!menu juegos", "gb17@g.us");
  ok(jue.length === 1 && jue[0].includes("!rendirse"), "B8h página de juegos reutiliza catálogo completo", jue);
  const sis = await send("999", "!menu sistema", "gb18@g.us");
  ok(sis.length === 1 && /chat privado/.test(sis[0]) && !sis[0].includes("!verarchivo"), "B8i sistema privado incluso para Owner en grupo", sis);
  const seccionInexistente = await send(String(++ui), "!menu xxxxx", "gb19@g.us");
  ok(seccionInexistente.length === 1 && seccionInexistente[0].includes("!menu grupos") && !seccionInexistente[0].includes("xxxxx"), "B8j sección desconocida ofrece opciones sin repetir el texto");
  const restringido = "gb20@g.us";
  require("./database/dbManager").saveGrupo(restringido, { adminsOnly: true });
  const enRestringido = await send(String(++ui), "!menu grupos", restringido);
  ok(enRestringido.some(x => x.includes("!despedida")), "B8k el submenú conserva el acceso público de !menu en solo admins", enRestringido);
  NR.reiniciarEstado(); r = await send("999", "!debug nosub", "gb8@g.us"); ok(r.length === 1 && /No reconozco/.test(r[0]), "B9 Owner con subcomando inexistente → mensaje útil, no silencio", r);
  r = await send(String(++ui), "!offbot", "gb9@g.us"); ok(/Solo el creador/.test(r[0] || ""), "B10 !offbot por usuario normal sigue negado (permisos intactos)", r);
  r = await send(String(++ui), "!estado", "gb9@g.us"); ok(/Activo/.test(r[0] || ""), "B11 el bot sigue activo tras el intento", r);
  r = await send(String(++ui), "!soyowner", "gb9@g.us"); ok(r.length === 1 && !/\d{6,}/.test(r[0]) && /Remitente reconocido: no/.test(r[0]), "B12 !soyowner a usuario normal: informa 'no', sin números ni identificadores", r[0]?.slice(0, 80));
  NR.reiniciarEstado(); r = await send(String(++ui), "!sticker", "gb10@g.us"); ok(/^🚧 \*!sticker\*/.test(r[0] || ""), "B13 !sticker: aviso honesto de no implementado (no silencio ni 'No reconozco')", r);
  const juegos = await send(String(++ui), "!trivia", "gb11@g.us"); ok(juegos.length === 1 && /Trivia/.test(juegos[0]), "B14 los comandos que ya funcionaban (trivia) no cambian", juegos);
  say(`\nRESUMEN test_comandos: ${total - fails} PASS, ${fails} FAIL (de ${total})`);
  process.exit(fails ? 1 : 0);
})().catch(e => { say("EXCEPCIÓN EN LA PRUEBA: " + (e && e.stack || e)); process.exit(2); });
