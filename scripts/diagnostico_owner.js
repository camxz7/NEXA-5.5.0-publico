// Diagnóstico LOCAL de configuración de Owner/Admin2. Ejecutar en el equipo del bot:
//   node scripts/diagnostico_owner.js
// Solo informa estados (definida/vacía, nº de dígitos, avisos). NO imprime valores.
const fs = require("fs");
const path = require("path");
const { bytesRegulares, parsear, esObjeto } = require("../utils/jsonSeguro");
const raiz = path.join(__dirname, "..");
try { require("dotenv").config({ path: path.join(raiz, ".env") }); } catch { console.log("(dotenv no disponible: solo se leen variables ya exportadas)"); }

const hayEnv = fs.existsSync(path.join(raiz, ".env"));
console.log(`Archivo .env en la raíz del proyecto: ${hayEnv ? "encontrado" : "NO encontrado"}`);

function revisar(nombre, valor) {
  const crudo = String(valor || "");
  const d = crudo.replace(/\D/g, "");
  if (!d) return console.log(`  ${nombre}: VACÍA`);
  const avisos = [];
  const sinSufijo = crudo.replace(/@(lid|s\.whatsapp\.net)$/i, "");
  if (/[^\d\s+\-:]/.test(sinSufijo)) avisos.push("contiene caracteres no numéricos (se ignoran)");
  console.log(`  ${nombre}: definida, ${d.length} dígitos${avisos.length ? " — AVISO: " + avisos.join("; ") : ""}`);
}
console.log("Variables de entorno (sin mostrar valores):");
["OWNER", "OWNER_LID", "ADMIN2", "ADMIN2_LID"].forEach((k) => revisar(k, process.env[k]));

console.log("config/owners.json (solo cantidades):");
try {
  const j = parsear(bytesRegulares(path.join(raiz, "config", "owners.json")), esObjeto);
  for (const k of ["owners", "owner_lids", "admin2_phones", "admin2_lids"]) {
    console.log(`  ${k}: ${Array.isArray(j[k]) ? j[k].length + " entrada(s)" : "AUSENTE o inválida"}`);
  }
} catch (e) { console.log(`  no se pudo leer/interpretar el archivo (${e.code || e.name})`); }

const hayOwner = ["OWNER", "OWNER_LID"].some((k) => String(process.env[k] || "").replace(/\D/g, ""));
console.log(hayOwner ? "\nHay al menos una identidad de Owner por variable de entorno."
  : "\nNo hay Owner por variables de entorno; solo contaría owners.json.");
console.log("Nota: un número de teléfono (PN) y un LID son identificadores distintos. Si WhatsApp te presenta como LID, OWNER_LID debe contener ese LID, no tu teléfono.");
