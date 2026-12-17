// La validación es el modo por defecto. Ejecutar con Nexa detenida.
const fs = require("node:fs");
const path = require("node:path");
const { bloquear } = require("../utils/bloqueoInstancia");
const { validarRespaldo, restaurarFueraDeLinea, MAX } = require("../database/respaldo");

const [archivo, opción, ...extra] = process.argv.slice(2);
try {
  if (!archivo || extra.length || (opción && opción !== "--aplicar")) throw new Error("Uso: node scripts/restaurar_nexa.js archivo.json [--aplicar]");
  if (!fs.statSync(archivo).isFile() || fs.statSync(archivo).size > MAX) throw new Error("Respaldo inválido o demasiado grande");
  const bytes = fs.readFileSync(archivo);
  const entradas = validarRespaldo(bytes);
  console.log("Respaldo válido:", entradas.size, "entradas inventariadas.");
  if (opción === "--aplicar") {
    const raiz = path.resolve(__dirname, "..");
    const soltar = bloquear(path.join(raiz, "data"));
    try { console.log("Restauración:", restaurarFueraDeLinea(bytes, raiz)); }
    finally { soltar(); }
  } else console.log("Validación completada sin cambios. Para aplicar, usa --aplicar con Nexa detenida.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
