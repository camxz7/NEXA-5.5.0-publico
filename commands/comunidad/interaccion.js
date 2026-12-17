"use strict";

const { randomInt } = require("node:crypto");
const { identidadChatPrivado } = require("../../utils/chatPrivado");

const TEMAS = Object.freeze({
  general: Object.freeze([
    "¿Qué habilidad te gustaría aprender en un día?",
    "¿Qué invento sencillo mejoraría tu semana?",
    "¿Qué animal sería el mejor compañero en una aventura?",
    "Si tu día tuviera título de película, ¿cuál sería?"
  ]),
  musica: Object.freeze([
    "¿Con qué canción empezarías un viaje por carretera?",
    "¿Qué instrumento probarías si pudieras aprenderlo al instante?",
    "¿Qué dos estilos musicales juntarías en una canción?",
    "¿Qué canción pondrías para cerrar una fiesta?"
  ]),
  juegos: Object.freeze([
    "¿Qué poder absurdo añadirías a un videojuego?",
    "¿Qué juego puede enseñar alguien en menos de un minuto?",
    "Si inventaras un juego de mesa, ¿de qué trataría?",
    "¿Qué personaje elegirías para construir un equipo?"
  ])
});

const USOS = Object.freeze({
  rompehielo: "💬 Uso: !rompehielo [general | música | juegos].",
  armarequipos: "🤝 Uso: !armarequipos 2 | Ana | Luis | Sara | Juan",
  eligeopcion: "🎯 Uso: !eligeopcion Película | Trivia | Música"
});

const COMANDO = /^!(rompehielo|armarequipos|eligeopcion)(?=$|\s)/iu;
const FORMATO_INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
const VISIBLE = /[\p{L}\p{N}\p{S}]/u;
const invalidas = /[<>@]|:\/\/|\b(?:www\.|[\p{L}\p{N}-]+\.[\p{L}]{2,}\b)|^![^\s]/iu;

const normalizar = (txt) => txt.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

function listaValida(valores, maximo, largo, etiqueta) {
  if (valores.length < 2 || valores.length > maximo) return `Usa de 2 a ${maximo} ${etiqueta}.`;
  if (valores.some(v => !VISIBLE.test(v))) return `No dejes ${etiqueta} vacías o sin texto visible.`;
  if (valores.some(v => [...v].length > largo)) return `Cada entrada admite hasta ${largo} caracteres.`;
  if (valores.some(v => invalidas.test(v.normalize("NFKC")))) return "Usa texto simple, sin menciones, enlaces ni comandos.";
  if (new Set(valores.map(normalizar)).size !== valores.length) return `Usa ${etiqueta} distintas.`;
  return null;
}

function mezclar(valores, azar) {
  const mezcla = [...valores];
  for (let i = mezcla.length - 1; i > 0; i--) {
    const j = azar(i + 1);
    [mezcla[i], mezcla[j]] = [mezcla[j], mezcla[i]];
  }
  return mezcla;
}

function responder(nombre, argumento, azar) {
  if (nombre === "rompehielo") {
    const tema = normalizar(argumento || "general");
    if (!Object.hasOwn(TEMAS, tema)) return "Elige general, música o juegos. " + USOS[nombre];
    const preguntas = TEMAS[tema];
    return "💬 *Rompehielo*\n" + preguntas[azar(preguntas.length)];
  }

  if (!argumento || !argumento.includes("|")) return USOS[nombre];
  const campos = argumento.split("|").map(x => x.trim().replace(/\p{Zs}+/gu, " "));
  if (nombre === "eligeopcion") {
    const error = listaValida(campos, 12, 50, "opciones");
    if (error) return error;
    return "🎯 Salió: " + campos[azar(campos.length)];
  }

  const [cantidad, ...personas] = campos;
  if (!/^[2-6]$/.test(cantidad)) return "Elige entre 2 y 6 equipos con un número entero.";
  const error = listaValida(personas, 24, 32, "personas");
  if (error) return error;
  const n = Number(cantidad);
  if (personas.length < n) return "Debe haber al menos una persona por equipo.";
  const equipos = Array.from({ length: n }, () => []);
  mezclar(personas, azar).forEach((persona, i) => equipos[i % n].push(persona));
  return "🤝 *Equipos al azar*\n" + equipos
    .map((equipo, i) => `Equipo ${i + 1}: ${equipo.join(" · ")}`).join("\n");
}

async function manejarInteraccion({ text, from, sock, azar = randomInt }) {
  const original = typeof text === "string" ? text.replace(/^ +/, "") : "";
  const encontrado = COMANDO.exec(original);
  if (!encontrado) return false;
  const nombre = encontrado[1].toLowerCase();
  const esGrupo = /^[\w-]+@g\.us$/u.test(from);
  const esPrivado = Boolean(identidadChatPrivado(from, from));
  if (!esGrupo && !esPrivado) return false;
  const bruto = original.slice(encontrado[0].length);
  let respuesta;
  if (bruto.length > 1500) respuesta = "La entrada es demasiado larga.";
  else if (FORMATO_INVISIBLE.test(bruto)) respuesta = "Usa una sola línea sin caracteres de control.";
  else respuesta = responder(nombre, bruto.trim(), azar);
  await sock.sendMessage(from, { text: respuesta });
  return true;
}

module.exports = { manejarInteraccion };
