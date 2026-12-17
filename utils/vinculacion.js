// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🔗 Vinculación por CÓDIGO de emparejamiento (opcional)
//
// Por defecto Nexa vincula escaneando un QR (sin cambios). En un teléfono con Termux no se puede
// escanear el QR del propio teléfono, así que, SOLO si defines NEXA_PAIRING_NUMBER en .env,
// se pide a Baileys un código de 8 caracteres para WhatsApp > Dispositivos vinculados >
// "Vincular con el número de teléfono". No toca credenciales existentes: si la sesión ya está
// registrada no hace nada, y si falla vuelve al QR.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const path = require("node:path");
const { bytesRegulares, esObjeto } = require("./jsonSeguro");

// rc14 escribe "me" al pedir un código, antes de completar la vinculación.
// Si se conserva ese marcador, el socket nuevo intenta un login ya existente.
function retirarVinculacionProvisional(creds) {
  if (!creds || creds.registered || creds.account || creds.me?.name !== "~" ||
      typeof creds.pairingCode !== "string" || creds.pairingCode.length !== 8) return false;
  delete creds.me;
  delete creds.pairingCode;
  return true;
}

function verificarCredencialesLocales(directorio) {
  try {
    const texto = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
      .decode(bytesRegulares(path.join(directorio, "creds.json")));
    if (!esObjeto(JSON.parse(texto))) throw new Error("Estructura inválida");
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw Object.assign(new Error("La sesión local existente no se puede leer o no es JSON válido. Se conserva para revisión."),
      { code: "NEXA_AUTH_INVALIDA" });
  }
}

function normalizarNumero(crudo) {
  const digitos = String(crudo ?? "").replace(/\D/g, "");
  return digitos.length >= 8 && digitos.length <= 15 ? digitos : null;     // formato internacional sin "+"
}

function enmascarar(numero) { return `••••${String(numero).slice(-4)}`; }

function formatearCodigo(codigo) {
  const c = String(codigo ?? "").trim();
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

// Devuelve "codigo" (se mostró un código), "omitido" (no aplica) o "fallo" (usar QR).
async function solicitarCodigoSiAplica({ sock, estado, numeroCrudo, log = console.log, error = console.error }) {
  if (numeroCrudo === undefined || numeroCrudo === null || String(numeroCrudo).trim() === "") return "omitido";
  if (estado?.creds?.registered) return "omitido";                            // ya vinculado: no se toca
  const numero = normalizarNumero(numeroCrudo);
  if (!numero) { error("⚠️  NEXA_PAIRING_NUMBER no es válido (usa solo dígitos con código de país, sin +). Se usará el QR."); return "fallo"; }
  if (typeof sock?.requestPairingCode !== "function") { error("⚠️  Esta versión de Baileys no ofrece código de emparejamiento. Se usará el QR."); return "fallo"; }
  try {
    const codigo = await sock.requestPairingCode(numero);
    log(`\n🔗 Código de vinculación para ${enmascarar(numero)}:  ${formatearCodigo(codigo)}\n` +
        "   En ese teléfono: WhatsApp > Ajustes > Dispositivos vinculados > Vincular dispositivo >\n" +
        "   «Vincular con el número de teléfono» y escribe el código. Caduca en pocos minutos.\n");
    return "codigo";
  } catch {
    error("⚠️  No se pudo pedir el código de vinculación. Se usará el QR.");
    return "fallo";
  }
}

module.exports = { normalizarNumero, enmascarar, formatearCodigo, solicitarCodigoSiAplica, verificarCredencialesLocales,
  retirarVinculacionProvisional };
