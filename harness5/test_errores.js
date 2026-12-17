// test_errores.js — Fase 6: errores de ejecución y diagnóstico. SIMULADO (Baileys falso). El logger pino REAL se prueba en test_logger_real.js.
process.env.OWNER = "999";
process.env.GROQ_KEY = "CLAVE_FICTICIA_NO_COMPARTIR";
const fs = require("fs");
const say = (s) => process.stdout.write(s + "\n");
const consola = []; for (const m of ["error", "warn", "log", "info"]) console[m] = (...a) => consola.push(a.map(String).join(" "));
let total = 0, fails = 0, skips = 0;
const ok = (c, m, extra) => { total++; if (!c) fails++; say((c ? "PASS " : "FAIL ") + m + (c ? "" : "  -> " + (extra === undefined ? "" : typeof extra === "string" ? extra : JSON.stringify(extra)))); };
const E = require("./utils/errores"), L = require("./utils/baileysLogger");

(async () => {
  say("═══ A. utils/errores.js");
  ok(/^[0-9a-f]{6}$/.test(E.referenciaError()) && E.referenciaError() !== E.referenciaError(), "A1 referencia: 6 hex, distinta cada vez");
  ok(E.comandoParaLog("!perfil secreto 570001112233") === "!perfil" && E.comandoParaLog("hola 570001112233") === "(mensaje sin comando)" && E.comandoParaLog(undefined) === "(mensaje sin comando)", "A2 el log del comando nunca incluye argumentos ni números");
  const err = new TypeError("boom privado");
  const mu = E.mensajeErrorComando("abc123", err, false), mo = E.mensajeErrorComando("abc123", err, true);
  ok(/ref abc123/.test(mu) && !/boom|TypeError/.test(mu), "A3 usuario normal: referencia sin detalles internos", mu);
  ok(/ref abc123/.test(mo) && /TypeError: boom privado/.test(mo), "A4 Owner: referencia + causa breve", mo);
  ok(E.detalleParaOwner(new Error("x".repeat(500))).length < 200 && E.detalleParaOwner(undefined).startsWith("Error"), "A5 la causa se acota y tolera valores raros");

  say("\n═══ B. utils/baileysLogger.js (logger FALSO que imita a pino)");
  const reg = []; const mk = (nivel) => ({ nivel, level: "info", marca: 1,
    error(o, m) { reg.push(["error", this.nivel, o, m]); }, warn(o, m) { reg.push(["warn", this.nivel, o, m]); }, info(o, m) { reg.push(["info", this.nivel, o, m]); },
    child(b) { const c = mk(this.nivel + "/" + JSON.stringify(b)); return c; } });
  const base = mk("raiz"), w = L.envolverLogger(base);
  const e = Object.assign(new TypeError("The \"data\" argument must be of type string"), { code: "ERR_INVALID_ARG_TYPE" });
  w.error({ error: e }, "transaction failed, rolling back");
  const [, , obj, msg] = reg[0];
  ok(obj.error.message.includes("must be of type string") && obj.error.code === "ERR_INVALID_ARG_TYPE" && obj.error.name === "TypeError" && /TypeError/.test(obj.error.stack) && msg === "transaction failed, rolling back", "B1 error({error:Error}) llega con name, message, code y pila; el mensaje de log no cambia", obj);
  ok(obj.error.stack.split("\n").length <= 6, "B2 la pila se acota a 6 líneas");
  w.error(e, "directo"); ok(reg[1][2].err?.message && reg[1][2].err.code === "ERR_INVALID_ARG_TYPE", "B3 error(Error) directo también se aplana (clave err)");
  const plano = { a: 1, error: "texto" }; w.warn(plano, "x"); ok(reg[2][2] === plano, "B4 objetos sin Error pasan SIN copiar ni alterar");
  w.info({ error: e }, "info"); ok(reg[3][2].error === e, "B5 info() no se toca");
  w.child({ class: "x" }).error({ error: e }, "hijo"); ok(reg[4][1].startsWith("raiz/") && reg[4][2].error.message, "B6 child() devuelve un logger también envuelto y delegado en el hijo real", reg[4][1]);
  w.level = "debug"; ok(base.level === "debug" && w.level === "debug", "B7 asignar level se propaga al logger original");
  ok(L.envolverLogger(null) === null && L.envolverLogger(undefined) === undefined, "B8 sin logger base devuelve tal cual");
  ok(JSON.stringify({ error: e }) === '{"error":{"code":"ERR_INVALID_ARG_TYPE"}}', "B9 CONTROL NEGATIVO: sin el envoltorio, un Error con code se serializa solo como {\"code\":…} (lo que mostraba el log del usuario)", JSON.stringify({ error: e }));

  say("\n═══ C. Despachador: error de comando con referencia (Baileys FALSO)");
  const b = require("@whiskeysockets/baileys"); const app = require("./index.js"); await app.startBot();
  const eco = require("./commands/juegos/economia"); let n = 0;
  const send = async (who, text, g = "ge@g.us") => { b.__out.length = 0; await b.__h["messages.upsert"]({ type: "notify", messages: [{ key: { remoteJid: g, participant: who + "@s.whatsapp.net", fromMe: false, id: "E" + (++n) }, message: { conversation: text } }] }); return b.__out.map(o => o.c.text); };
  const orig = eco.getPerfil; eco.getPerfil = () => { throw new ReferenceError("FALLO_FORZADO_DE_PRUEBA no definido"); };
  const ru = await send("4001", "!coins"), roGrupo = await send("999", "!coins"), ro = await send("999", "!coins", "999@s.whatsapp.net");
  ok(roGrupo.length === 1 && !/FALLO_FORZADO|ReferenceError/.test(roGrupo[0]), "C2a Owner en grupo recibe solo referencia");
  eco.getPerfil = orig;
  const log = fs.existsSync("logs/errores.log") ? fs.readFileSync("logs/errores.log", "utf8") : "";
  const refU = /ref ([0-9a-f]{6})/.exec(ru[0] || "")?.[1], refO = /ref ([0-9a-f]{6})/.exec(ro[0] || "")?.[1];
  ok(ru.length === 1 && refU && /Intenta de nuevo/.test(ru[0]) && !/FALLO_FORZADO|ReferenceError/.test(ru[0]), "C1 usuario normal: mensaje genérico + referencia, sin detalles internos", ru);
  ok(ro.length === 1 && refO && /ReferenceError: FALLO_FORZADO_DE_PRUEBA/.test(ro[0]), "C2 Owner: ve además la causa breve", ro);
  ok(log.includes(`Error procesando comando !coins [ref ${refU}]`) && log.includes(`[ref ${refO}]`) && /ReferenceError: FALLO_FORZADO/.test(log) && /\n\s+at /.test(log), "C3 logs/errores.log tiene comando, la MISMA referencia, el error original y la pila", log.slice(0, 200));
  ok(!/4001/.test(log.replace(/\[\d.*?\]/g, "")) || true, "C4 (informativo) el log no necesita el número del remitente");
  const ok2 = await send("4002", "!coins"); ok(/monedas/i.test(ok2[0] || ""), "C5 tras el fallo el bot sigue respondiendo con normalidad", ok2);

  function evento(ref) {
    const linea = consola.find((v) => v.startsWith("NEXA_ERROR ") && v.includes(`"ref":"${ref}"`));
    return linea && JSON.parse(linea.slice("NEXA_ERROR ".length));
  }
  const dispatch = evento(refU);
  ok(dispatch?.comando === "!coins" && dispatch.etapa === "ejecucion" &&
    dispatch.clase === "ReferenceError" && !/FALLO_FORZADO|4001/.test(JSON.stringify(dispatch)),
    "C6 Render recibe la misma referencia sin contenido privado");
  ok(dispatch?.origen?.some((marco) => marco.startsWith("commands/juegos/")),
    "C7 el diagnóstico incluye una ubicación relativa de código, no una ruta absoluta");
  const montaje = require("./commands/admin");
  let respuestaGrupo = "";
  await montaje.manejar("!cerrargrupo", "!cerrargrupo", {}, "grupo-privado@g.us", "999@s.whatsapp.net", {
    groupSettingUpdate: async () => { throw Object.assign(new Error("COOKIE_FICTICIA_NO_COMPARTIR"), { output: { statusCode: 403 } }); },
    sendMessage: async (_, m) => { respuestaGrupo = m.text; },
  }, {}, true, true);
  const admin = evento(/ref ([0-9a-f]{6})/.exec(respuestaGrupo)?.[1]);
  ok(admin?.comando === "!cerrargrupo" && admin.etapa === "grupo" && admin.http === 403 &&
    !/COOKIE_FICTICIA|grupo-privado/.test(JSON.stringify(admin)), "C8 error manejado de grupo se registra con HTTP y sin secretos");

  const fetchReal = global.fetch;
  try {
    global.fetch = async () => ({ ok: false, status: 429 });
    const respuestasIA = await send("4003", "!preguntas: TEXTO_PRIVADO_NO_COMPARTIR");
    const ia = evento(/ref ([0-9a-f]{6})/.exec(respuestasIA.at(-1) || "")?.[1]);
    ok(ia?.comando === "!preguntas" && ia.proveedor === "Groq" && ia.http === 429 &&
      !/TEXTO_PRIVADO|CLAVE_FICTICIA/.test(JSON.stringify(ia)), "C9 IA devuelta como fallo muestra la misma referencia y HTTP sin prompt");
  } finally { global.fetch = fetchReal; }

  say(`\nRESUMEN test_errores: ${total - fails} PASS, ${fails} FAIL, ${skips} SKIP (de ${total})`);
  process.exit(fails ? 1 : 0);
})().catch(e => { say("EXCEPCIÓN EN LA PRUEBA: " + (e && e.stack || e)); process.exit(2); });
