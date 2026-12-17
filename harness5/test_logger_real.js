// test_logger_real.js — usa el pino REAL de Baileys (node_modules real; NO con los stubs). Sin red ni WhatsApp.
// Ejecutar en la raíz del proyecto con `npm ci` hecho:  node harness5/test_logger_real.js
const path = require("path"); const root = path.resolve(__dirname, "..");
const { envolverLogger } = require(path.join(root, "utils/baileysLogger"));
let real; try { real = require(path.join(root, "node_modules/@whiskeysockets/baileys")).DEFAULT_CONNECTION_CONFIG?.logger; } catch (e) { real = null; }
const say = (s) => process.stdout.write(s + "\n");
if (!real) { say("SKIP Baileys real no disponible (¿falta npm ci?)"); say("RESUMEN test_logger_real: 0 PASS, 0 FAIL, 1 SKIP"); process.exit(0); }
const e = Object.assign(new TypeError('The "data" argument must be of type string'), { code: "ERR_INVALID_ARG_TYPE" });
if (process.argv[2] === "--sonda") {            // subproceso: pino escribe directo al descriptor, por eso se captura desde fuera
  real.error({ error: e }, "sonda-sin-envoltorio"); envolverLogger(real).error({ error: e }, "sonda-con-envoltorio");
  envolverLogger(real).child({ class: "x" }).error({ error: e }, "sonda-hijo"); process.exit(0);
}
const r = require("child_process").spawnSync(process.execPath, [__filename, "--sonda"], { encoding: "utf8" });
const lineas = (r.stdout || "").split("\n").filter(l => l.includes("sonda"));
const g = (k) => lineas.find(l => l.includes(k)) || "";
let fails = 0; const ok = (c, m, x) => { if (!c) fails++; say((c ? "PASS " : "FAIL ") + m + (c ? "" : "  -> " + x)); };
ok(!g("sin-envoltorio").includes("must be of type string") && g("sin-envoltorio").includes("ERR_INVALID_ARG_TYPE"), "G1 CONTROL: pino real sin envoltorio solo registra el code (sin mensaje ni pila)", g("sin-envoltorio").slice(0, 200));
ok(g("con-envoltorio").includes("must be of type string") && g("con-envoltorio").includes('"stack"'), "G2 con envoltorio aparecen mensaje y pila", g("con-envoltorio").slice(0, 200));
ok(g("sonda-hijo").includes("must be of type string") && g("sonda-hijo").includes('"class":"baileys"'), "G3 child() conserva class:baileys y también muestra el mensaje", g("sonda-hijo").slice(0, 200));
say(`RESUMEN test_logger_real: ${3 - fails} PASS, ${fails} FAIL, 0 SKIP`); process.exit(fails ? 1 : 0);
