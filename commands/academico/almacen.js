const path = require("node:path");
const { leerJson, esObjeto, escribirJsonAtomico } = require("../../utils/jsonSeguro");

const ARCH = path.join(__dirname, "..", "..", "database", "academico_por_chat.json");
const vacio = () => ({ tareas: [], examenes: [] });

const validarAcademico = (item) => esObjeto(item) && ["tareas", "examenes"].every(
  (k) => Array.isArray(item[k]) && item[k].every(esObjeto));
const validarAcademicoPorChat = (datos) => esObjeto(datos) && Object.values(datos).every(validarAcademico);

function leer() { return leerJson(ARCH, () => ({}), validarAcademicoPorChat); }

function listar(chat, clase) {
  const db = leer();
  return Object.hasOwn(db, chat) ? db[chat][clase] : [];
}

function agregar(chat, clase, item) {
  const db = leer();
  if (!Object.hasOwn(db, chat)) db[chat] = vacio();
  db[chat][clase].push(item);
  escribirJsonAtomico(ARCH, db);
}

function borrar(chat, clase, indice) {
  const db = leer();
  const lista = Object.hasOwn(db, chat) ? db[chat][clase] : [];
  if (!Number.isSafeInteger(indice) || indice < 1 || indice > lista.length) return null;
  const [borrado] = lista.splice(indice - 1, 1);
  escribirJsonAtomico(ARCH, db);
  return borrado;
}

module.exports = {
  validarAcademicoPorChat,
  agregarTarea: (chat, materia, desc) => agregar(chat, "tareas", { materia, desc, fecha: new Date().toLocaleDateString("es-CO") }),
  listarTareas: (chat) => listar(chat, "tareas"),
  borrarTarea: (chat, indice) => borrar(chat, "tareas", indice),
  agregarExamen: (chat, materia, fecha) => agregar(chat, "examenes", { materia, fecha }),
  listarExamenes: (chat) => listar(chat, "examenes"),
  borrarExamen: (chat, indice) => borrar(chat, "examenes", indice),
};
