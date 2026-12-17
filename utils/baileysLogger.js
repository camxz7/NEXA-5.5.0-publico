// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🪵 Logger de Baileys con errores legibles
//
// Problema demostrado: el logger pino por defecto de Baileys serializa un Error bajo la clave
// `error` como `{}` (o solo `{"code":"ERR_..."}`), por eso el log
// "transaction failed, rolling back" no permitía saber qué falló. Este envoltorio SOLO convierte
// los Error de los argumentos de error()/warn()/fatal() en objetos planos {name, message, code, stack}
// antes de delegar en el logger original. No cambia niveles, destino ni comportamiento de Baileys.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const { redactar } = require("./redactar");
const MAX_MENSAJE = 300;
const MAX_LINEAS_PILA = 6;

function aplanarError(e) {
  const salida = { name: e.name, message: redactar(e.message).slice(0, MAX_MENSAJE) };
  if (e.code !== undefined) salida.code = e.code;
  if (e.statusCode !== undefined) salida.statusCode = e.statusCode;
  if (e.stack) salida.stack = redactar(e.stack).split("\n").slice(0, MAX_LINEAS_PILA).join("\n");
  return salida;
}

function convertir(obj) {
  if (obj instanceof Error) return { err: aplanarError(obj) };
  if (obj && typeof obj === "object") {
    let copia = null;
    for (const clave of ["error", "err"]) {
      if (obj[clave] instanceof Error) { copia = copia || { ...obj }; copia[clave] = aplanarError(obj[clave]); }
    }
    return copia || obj;
  }
  return obj;
}

const tipoTexto = (v) => typeof v === "string" ? redactar(v) : convertir(v);

const NIVELES_CON_ERROR = new Set(["error", "warn", "fatal"]);

function envolverLogger(base) {
  if (!base || (typeof base !== "object" && typeof base !== "function")) return base;
  return new Proxy(base, {
    get(target, prop) {
      const valor = Reflect.get(target, prop, target);
      if (typeof valor !== "function") return valor;
      if (prop === "child") return (...args) => envolverLogger(valor.apply(target, args));
      if (NIVELES_CON_ERROR.has(prop)) return (obj, ...resto) => valor.call(target, tipoTexto(obj), ...resto.map(tipoTexto));
      return valor.bind(target);
    },
    set(target, prop, valor) { target[prop] = valor; return true; },
  });
}

module.exports = { envolverLogger, aplanarError, convertir };
