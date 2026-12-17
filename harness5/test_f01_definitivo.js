const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { performance } = require("node:perf_hooks");
const { setImmediate: siguienteTurno } = require("node:timers/promises");
const { contieneLink } = require("./utils/helpers");

const KIB = 1024;
const SEMILLA = 0x3e8f2026;
const CASOS_FUZZ = 400;
const REPETICIONES = 7;
const familias = [
  ["url", "url:"],
  ["link", "link:"],
  ["enlace", "enlace:"],
  ["emoji", "=😀link:"],
  ["espacios", "url: link: enlace: "],
  ["saltos", "url:\nlink:\r\nenlace:\n"],
  ["benigno", "Al cruzar la calle vi la librería. Todo estaba abierto.\n"],
  ["malformado", "[referencia sin cierre\n  sitio web:\n  link: razón\n"],
];
const casos = [];
const caso = (nombre, fn) => casos.push({ nombre, fn });

function llenar(fragmento, bytes) {
  const cantidad = Math.floor(bytes / Buffer.byteLength(fragmento));
  const texto = fragmento.repeat(cantidad);
  return texto + " ".repeat(bytes - Buffer.byteLength(texto));
}

function cronometrar(texto, esperado, etiqueta) {
  const inicio = performance.now();
  const actual = contieneLink(texto);
  const ms = performance.now() - inicio;
  assert.equal(actual, esperado, etiqueta);
  return ms;
}

caso("F-01 mide 8, 32, 64, 128 y 256 KiB por familia con siete repeticiones", () => {
  let maximo = 0;
  for (const [familia, fragmento] of familias) cronometrar(llenar(fragmento, 8 * KIB), false, familia);
  for (const bytes of [8, 32, 64, 128, 256].map((k) => k * KIB)) {
    for (const [familia, fragmento] of familias) {
      const texto = llenar(fragmento, bytes);
      assert.equal(Buffer.byteLength(texto), bytes);
      const tiempos = Array.from({ length: REPETICIONES }, () => cronometrar(texto, false, familia))
        .sort((a, b) => a - b);
      const peor = tiempos.at(-1);
      maximo = Math.max(maximo, peor);
      console.log("BENCH F01 " + JSON.stringify({
        familia, bytes, unidadesUtf16: texto.length, repeticiones: REPETICIONES,
        medianaMs: Number(tiempos[Math.floor(REPETICIONES / 2)].toFixed(3)), maxMs: Number(peor.toFixed(3)),
      }));
    }
  }
  assert.ok(maximo < 750, "Exceso de latencia local en la matriz: " + maximo.toFixed(2) + " ms");
});

caso("F-01 conserva enlaces al principio, centro y final con ambos tamaños", () => {
  for (const bytes of [64 * KIB, 256 * KIB]) {
    for (const [familia, fragmento] of familias) {
      for (const enlace of ["\nEnlace:\ncasino.io\n", "\n[guía](casino.io)\n", "\nhttps://example.invalid/guia\n"]) {
        const libre = bytes - Buffer.byteLength(enlace);
        for (const inicio of [0, Math.floor(libre / 2), libre]) {
          const texto = llenar(fragmento, inicio) + enlace + llenar(fragmento, libre - inicio);
          assert.equal(Buffer.byteLength(texto), bytes);
          cronometrar(texto, true, familia + " / " + inicio);
        }
      }
    }
  }
  const contextuales = [
    "url: url: url: casino.io", "url:link:casino.io", "URL: [2001:db8::1]:8080",
    "papel\r\nPágina web :\n casino.io", "texto [documentación](casino.io)", "ok.link:",
    llenar("=😀link:", 64 * KIB) + "=😀link:casino.io",
    "Enlace: https://example.invalid/" + "a".repeat(100000),
  ];
  for (const t of contextuales) assert.equal(contieneLink(t), true);
  for (const t of ["casino.io", "ejecuta script.sh", "correo@example.invalid", "url: : :",
    "[incompleto\n](casino.io)", "[texto sin destino](\n", null]) assert.equal(contieneLink(t), false);
});

caso("F-01 fuzz reproducible con 400 casos de 64 KiB y resultados conocidos", () => {
  let estado = SEMILLA;
  const siguiente = () => {
    estado ^= estado << 13;
    estado ^= estado >>> 17;
    estado ^= estado << 5;
    return estado >>> 0;
  };
  const piezas = ["url:", "link:", "enlace:", "Página web:", "😀", "🙂", " ", "\n", "\r\n",
    "[guía", "](", ")", ",", "texto largo", "palabra", "ok. ", "123", "!"];
  let maxMs = 0, peor = 0, huella = "";
  for (let i = 0; i < CASOS_FUZZ; i++) {
    const trozos = [];
    const n = 2 + siguiente() % 28;
    for (let j = 0; j < n; j++) trozos.push(piezas[siguiente() % piezas.length]);
    const fragmento = trozos.join("");
    const enlace = i % 3 === 0 ? "\nPágina web: casino.io\n" : "";
    const libre = 64 * KIB - Buffer.byteLength(enlace);
    const corte = siguiente() % (libre + 1);
    const texto = llenar(fragmento, corte) + enlace + llenar(fragmento, libre - corte);
    assert.equal(Buffer.byteLength(texto), 64 * KIB);
    let ms;
    try {
      ms = cronometrar(texto, Boolean(enlace), "semilla " + SEMILLA + ", caso " + i);
      assert.ok(ms < 750, "latencia " + ms.toFixed(2) + " ms");
    } catch (error) {
      const sha256 = createHash("sha256").update(texto).digest("hex");
      throw new Error("Fuzz semilla " + SEMILLA + ", caso " + i + ", SHA-256 " + sha256, { cause: error });
    }
    if (ms > maxMs) {
      maxMs = ms;
      peor = i;
      huella = createHash("sha256").update(texto).digest("hex");
    }
  }
  console.log("FUZZ F01 " + JSON.stringify({ semilla: SEMILLA, casos: CASOS_FUZZ,
    bytesPorCaso: 64 * KIB, peorCaso: peor, sha256PeorCaso: huella, maxMs: Number(maxMs.toFixed(3)) }));
});

caso("F-01 mide la demora de setImmediate con entradas de 256 KiB", async () => {
  let maximaMs = 0;
  for (const [familia, fragmento] of familias) {
    const texto = llenar(fragmento, 256 * KIB);
    const antes = performance.now();
    const turno = siguienteTurno().then(() => performance.now() - antes);
    cronometrar(texto, false, familia);
    maximaMs = Math.max(maximaMs, await turno);
  }
  console.log("TURNO F01 " + JSON.stringify({ bytes: 256 * KIB, familias: familias.length,
    maxMs: Number(maximaMs.toFixed(3)) }));
  assert.ok(maximaMs < 1000, "Exceso de demora local en setImmediate: " + maximaMs.toFixed(2) + " ms");
});

(async () => {
  let fallos = 0;
  for (const { nombre, fn } of casos) {
    try {
      await fn();
      console.log("PASS " + nombre);
    } catch (error) {
      fallos++;
      console.error("FAIL " + nombre, error);
    }
  }
  process.exitCode = fallos ? 1 : 0;
})();
