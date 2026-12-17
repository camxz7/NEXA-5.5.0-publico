#!/usr/bin/env node
// Suite simulada en una copia desechable; funciona en Windows, Linux y Termux.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const raiz = path.resolve(__dirname, "..");
const temporal = fs.mkdtempSync(path.join(os.tmpdir(), "nexa-pruebas-"));
const salidaDir = process.env.SALIDA || "";
const suites = ["test_fase1", "test_fase1b", "test_reconexion", "test_owner", "test_juegos",
  "test_voz", "test_comandos", "test_errores", "test_termux", "test_auditoria", "test_c1", "test_baneos", "test_cierre", "test_final", "test_f5", "test_correcciones", "test_cierre_h", "test_ultima_correccion", "test_f01_definitivo", "test_ytdlp_cookies", "test_ytdlp_temporales", "test_groq_actualizado", "test_integridad_final"];
const solicitadas = new Set(process.argv.slice(2));
let fallos = 0;

function copiarFuente(origen) {
  const rel = path.relative(raiz, origen);
  if (!rel) return true;
  if (fs.lstatSync(origen).isSymbolicLink()) return false;
  const partes = rel.split(path.sep);
  if (["node_modules", "auth", "data", "logs", "backups", "temp", ".git"].includes(partes[0])) return false;
  if (partes[0].startsWith(".env")) return false;
  if (partes[0] === "database" && rel.endsWith(".json")) return false;
  if (rel === path.join("config", "owners.json")) return false;
  return true;
}

function limpiarDatos() {
  for (const nombre of ["data", "logs", path.join("temp", "voz")]) {
    fs.rmSync(path.join(temporal, nombre), { recursive: true, force: true });
  }
  for (const nombre of ["data", "logs", "database", path.join("temp", "downloads")]) {
    fs.mkdirSync(path.join(temporal, nombre), { recursive: true });
  }
  for (const nombre of fs.readdirSync(path.join(temporal, "database"))) {
    if (nombre.endsWith(".json") || nombre.includes(".corrupto-")) fs.rmSync(path.join(temporal, "database", nombre), { force: true });
  }
  fs.writeFileSync(path.join(temporal, "database", "economia.json"), "{}");
}

function archivosJS(dir, resultado = []) {
  for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entrada.name === "node_modules") continue;
    const archivo = path.join(dir, entrada.name);
    if (entrada.isDirectory()) archivosJS(archivo, resultado);
    else if (entrada.isFile() && entrada.name.endsWith(".js")) resultado.push(archivo);
  }
  return resultado;
}

try {
  if ([...solicitadas].some((nombre) => !suites.includes(nombre))) {
    throw new Error("Se solicitó una suite desconocida.");
  }
  const seleccion = solicitadas.size ? suites.filter((nombre) => solicitadas.has(nombre)) : suites;
  fs.cpSync(raiz, temporal, { recursive: true, filter: copiarFuente });
  fs.cpSync(path.join(temporal, "harness5", "stubs"), path.join(temporal, "node_modules"), { recursive: true });
  fs.copyFileSync(path.join(raiz, ".env.example"), path.join(temporal, ".env.example"));
  fs.writeFileSync(path.join(temporal, "config", "owners.json"),
    '{"owners":[],"owner_lids":[],"admin2_phones":[],"admin2_lids":[]}\n');
  for (const nombre of seleccion) fs.copyFileSync(path.join(temporal, "harness5", `${nombre}.js`), path.join(temporal, `${nombre}.js`));
  if (salidaDir) fs.mkdirSync(salidaDir, { recursive: true });

  const entorno = { ...process.env };
  for (const clave of Object.keys(entorno)) {
    if (/^(OWNER|OWNER_LID|ADMIN2|ADMIN2_LID|NEXA_PAIRING_NUMBER|NUMERO_SOPORTE_PUBLICO|VOZ_PREDETERMINADA)$/.test(clave) ||
        /(?:KEY|TOKEN|PASSWORD|SECRET|CREDENTIAL|COOKIE)/i.test(clave)) delete entorno[clave];
  }
  process.stdout.write(`Node ${process.version} · copia desechable: ${temporal}\n`);
  for (const nombre of seleccion) {
    limpiarDatos();
    const resultado = spawnSync(process.execPath, [`${nombre}.js`], {
      cwd: temporal, env: entorno, encoding: "utf8", timeout: 300000, maxBuffer: 16 * 1024 * 1024,
    });
    const salida = `${resultado.stdout || ""}${resultado.stderr || ""}`;
    if (salidaDir) fs.writeFileSync(path.join(salidaDir, `${nombre}.txt`), salida);
    const contar = (prefijo) => (salida.match(new RegExp(`^${prefijo}`, "gm")) || []).length;
    const pass = contar("PASS "), fail = contar("FAIL "), skip = contar("SKIP ");
    const codigo = resultado.status === null ? (resultado.error?.code || resultado.signal || "sin estado") : resultado.status;
    process.stdout.write(`${nombre.padEnd(17)} PASS=${String(pass).padEnd(4)} FAIL=${String(fail).padEnd(3)} SKIP=${String(skip).padEnd(3)} exit=${codigo}\n`);
    if (fail || resultado.status !== 0) {
      fallos++;
      process.stdout.write(salida.split(/\r?\n/).filter((linea) => /^(FAIL|EXCEPCI|ERR HARNESS)/.test(linea)).slice(0, 15).join("\n") + "\n");
    }
  }
  const js = archivosJS(temporal);
  let sintaxis = 0;
  for (const archivo of js) {
    const r = spawnSync(process.execPath, ["--check", archivo], { encoding: "utf8" });
    if (r.status !== 0) { sintaxis++; process.stdout.write(`FALLA ${path.relative(temporal, archivo)}\n`); }
  }
  process.stdout.write(`node --check: ${js.length} archivos, ${sintaxis} con error\n`);
  if (sintaxis) fallos++;
  process.stdout.write(fallos ? `RESULTADO GLOBAL: HAY FALLOS (${fallos})\n` : "RESULTADO GLOBAL: OK\n");
  process.exitCode = fallos ? 1 : 0;
} catch (error) {
  process.stderr.write(`Error en arnés: ${error.stack || error}\n`);
  process.exitCode = 1;
} finally {
  if (process.env.KEEP === "1") process.stdout.write(`Copia conservada para depuración: ${temporal}\n`);
  else fs.rmSync(temporal, { recursive: true, force: true });
}
