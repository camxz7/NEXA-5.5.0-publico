const assert = require("node:assert/strict");

process.env.GROQ_KEY = "ficticia";
delete process.env.GROQ_MODEL;
const cfg = require("./config/config");
require("./utils/logger").api = () => {};
const groq = require("./providers/groq");
const llamadas = [];
const fetchReal = global.fetch;

async function main() {
  global.fetch = async (_url, opciones) => {
    llamadas.push(JSON.parse(opciones.body));
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "Respuesta simulada" } }] }) };
  };
  try {
    assert.equal(cfg.GROQ_MODEL, "openai/gpt-oss-20b");
    assert.deepEqual(await groq.llamar("Texto de prueba", 512), { ok: true, texto: "Respuesta simulada" });
    assert.equal(llamadas[0].model, "openai/gpt-oss-20b");
    assert.equal(llamadas[0].max_completion_tokens, 512);
    assert.equal(llamadas[0].reasoning_effort, "low");
    console.log("PASS Groq usa un modelo vigente y razonamiento bajo sin llamadas externas");
    cfg.GROQ_MODEL = "modelo-configurado";
    await groq.llamar("Texto de prueba", 512);
    assert.equal(llamadas[1].model, "modelo-configurado");
    assert.ok(!Object.hasOwn(llamadas[1], "reasoning_effort"));
    console.log("PASS Groq no añade opciones de GPT-OSS a un modelo distinto");
  } finally {
    global.fetch = fetchReal;
  }
}
main().catch((error) => { console.error("FAIL " + error.message); process.exitCode = 1; });
