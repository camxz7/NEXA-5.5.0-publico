// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 💡 ALMACENAMIENTO DE SUGERENCIAS — Nexa Completo V5
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const path = require("path");
const { leerJson, esObjeto, escribirJsonAtomico } = require("../../utils/jsonSeguro");

const DATA_DIR = path.join(__dirname, "..", "..", "database");
const ARCH = path.join(DATA_DIR, "sugerencias.json");

const validarSugerencias = (valor) => esObjeto(valor) && Array.isArray(valor.comandos) &&
  Array.isArray(valor.cambios) && Array.isArray(valor.mejoras) && (valor.generales === undefined || Array.isArray(valor.generales));

function leer() {
  return leerJson(ARCH, () => ({ comandos: [], cambios: [], mejoras: [] }), validarSugerencias);
}

function agregar(tipo, usuario, texto) {
  const db = leer();
  const fecha = new Date().toLocaleDateString("es-CO");
  if (!["comandos", "cambios", "mejoras", "generales"].includes(tipo)) throw new Error("Tipo de sugerencia inválido");
  (db[tipo] ||= []).push({ usuario, texto, fecha });
  escribirJsonAtomico(ARCH, db);
}

function listar() { return leer(); }

module.exports = { agregar, listar, validarSugerencias };
