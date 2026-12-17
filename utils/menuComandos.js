const { MENU_JUEGOS } = require("../commands/juegos/menu");

// Cada sección mantiene hasta seis accesos rápidos y una página de detalle.
const SECCIONES = {
  "grupos": {
    "titulo": "👥 Grupos",
    "muestra": [
      "!grupos",
      "!config",
      "!reglas",
      "!encuesta",
      "!actividad",
      "!notas"
    ],
    "detalle": "📢 Comunidad:\n• !grupos | !misgrupos | !unirme [ID] 🚧\n• !anuncio grupos [texto] | !anuncios\n• !anuncio registro — Estado y consentimiento de difusiones\n• !sugerencia [texto]\n• !encuesta pregunta | opción 1 | opción 2 — Un voto por persona en WhatsApp\n\n📊 Estadísticas y eventos:\n• !stats | !actividad | !topmensajes | !miinfo | !grupoinfo\n• !bienvenida / !despedida on/off | !cumple nombre DD/MM | !hoy 🚧\n• !cerrargrupo / !abrirgrupo | !config | !reglas | !nota / !notas\n\n📚 Académico:\n• !tarea materia descripción | !tareas\n• !examen materia fecha | !examenes\n• !recomendaciones | !agregar comando: / !cambiar comando: / !mejorar comando:"
  },
  "participar": {
    "titulo": "💬 Participar",
    "muestra": ["!rompehielo", "!armarequipos", "!eligeopcion", "!encuesta"],
    "detalle": "• !rompehielo [general | música | juegos] — Una pregunta para conversar.\n• !armarequipos 2 | Ana | Luis | Sara | Juan — Arma equipos al azar usando apodos diferentes.\n• !eligeopcion Película | Trivia | Música — Escoge una opción al azar.\n• !encuesta ¿Qué jugamos? | Trivia | Adivina — Vota en un grupo de WhatsApp."
  },
  "moderacion": {
    "titulo": "🛡️ Moderación y protección",
    "muestra": [
      "!banear",
      "!advertir",
      "!silenciar",
      "!antilink",
      "!antispam",
      "!antiraid"
    ],
    "detalle": "👑 Moderación:\n• !banear / !desbanear @usuario | !baneados | !expulsar @usuario\n• Owner: !banear global @usuario / !desbanear global @usuario | !baneados global\n• !advertir @usuario motivo | !advertencias / !silenciados\n• !silenciar / !quitarsilencio @usuario\n• !resetpuntos @usuario | !resetall | !historial\n• !kick / !add / !tagall / !hidetag (alias rápidos)\n\n🛡️ Protección:\n• !antilink / !antispam / !antiflood / !antipalabras on/off\n• !antibot / !antiraid / !antiaudio / !soloadmins on/off\n• !palabra agregar/quitar [texto] | !palabras"
  },
  "juegos": {
    "titulo": "🎮 Juegos",
    "muestra": [
      "!trivia",
      "!peliculas",
      "!memoria",
      "!ruleta",
      "!perfil",
      "!gaming"
    ],
    "detalle": "🛡️ Gaming en grupos:\n• !gaming | !clanes | !torneos | !eventosgaming | !escuadras"
  },
  "ia": {
    "titulo": "🧠 IA",
    "muestra": [
      "!preguntas:",
      "!resumir:",
      "!traducir:",
      "!codigo:",
      "!analizar:",
      "!proveedor"
    ],
    "detalle": "• !preguntas: [pregunta] | !resumir: / !traducir: [texto]\n• !codigo: [descripción] | !explicar: [concepto]\n• !analizar: [texto/situación]\n• !contexto | !limpiarcontexto | !proveedor"
  },
  "multimedia": {
    "titulo": "🎧 Multimedia",
    "muestra": [
      "!voces",
      "!voz David",
      "!voz",
      "!qr",
      "!video",
      "!audio"
    ],
    "detalle": "*🔊 Voces y notas de voz*\n• !voces · ver CarlFM, David, Bruno y Luna.\n• !voz David: escuchar una muestra.\n• !voz David Hola, equipo: convertir texto en nota de voz.\n• !voz [texto]: usar la voz predeterminada.\n• !voz: [texto]: usar la voz clásica.\n\n*📱 Códigos QR*\n• !qr texto o enlace · Genera una imagen local. No vincula WhatsApp.\n\n*⬇️ Descargas con permiso*\n• !audio URL: descargar audio en MP3.\n• !yt URL o !video URL: descargar video.\nReemplaza URL por el enlace. Descarga solo contenido que tengas permiso de guardar.\n\n*🚧 Aún no disponibles*\n• !imagenes: / !gemini-imagen: [descripción] 🚧\n• !sticker: [descripción] 🚧\n• !letra [artista] [canción] 🚧"
  },
  "utilidades": {
    "titulo": "🛠️ Utilidades",
    "muestra": [
      "!calcular:",
      "!ping",
      "!uptime",
      "!version",
      "!ayuda",
      "!cache"
    ],
    "detalle": "• !calcular: [expresión]\n• !ping | !uptime | !version | !ayuda | !cache"
  },
  "sistema": {
    "titulo": "🖥️ Sistema (Owner)",
    "muestra": [
      "!panel",
      "!diagnostico",
      "!rendimiento",
      "!errores",
      "!apis"
    ],
    "detalle": "• !panel — Panel privado y estado del bot\n• !diagnostico | !apis | !rendimiento | !errores | !eventos\n• !mantenimiento on/off | !apagar / !encender | !reiniciar 🚧\n• !archivos / !tree | !verarchivo | !buscararchivo 🚧 / !buscartexto 🚧\n• !backup\n• !debug owner|grupo|admin"
  }
};
const ALIAS = Object.freeze({ grupo: "grupos", administracion: "grupos", moderador: "moderacion", proteccion: "moderacion",
  interaccion: "participar",
  juego: "juegos", entretenimiento: "juegos", voces: "multimedia", audio: "multimedia",
  cancion: "multimedia", canciones: "multimedia", herramientas: "utilidades", owner: "sistema" });

function leerMenu(texto) {
  const original = String(texto ?? "").trim();
  if (!/^(?:!men[uú]|!?nexa)/i.test(original)) return null;
  const limpio = original.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (limpio === "nexa" || limpio === "!nexa") return { seccion: "" };
  const peticion = /^!menu(?:\s+([^\r\n]{1,80}))?$/.exec(limpio);
  if (!peticion) return null;
  const seccion = (peticion[1] || "").trim().replace(/^completo(?:\s+|$)/, "");
  return { seccion: Object.hasOwn(ALIAS, seccion) ? ALIAS[seccion] : seccion };
}

function visibles(ownerPrivado) {
  return Object.entries(SECCIONES).filter(([id]) => id !== "sistema" || ownerPrivado);
}

function generarMenu(seccion = "", { version, ownerPrivado = false, proveedores = "" } = {}) {
  const permitidas = visibles(ownerPrivado);
  if (!seccion) {
    return [
      "✦ *MENÚ NEXA" + (version ? " v" + version : "") + "*",
      "_Accesos rápidos. Escribe el comando ↳ de una sección para abrirla._",
      ...permitidas.map(([id, ficha]) => ["*" + ficha.titulo + "*",
        ficha.muestra.slice(0, 3).join(" · "), ficha.muestra.slice(3).join(" · "), "↳ *!menu " + id + "*"].join("\n")),
      "_Ejemplo: !menu multimedia_",
    ].join("\n\n");
  }
  if (seccion === "sistema" && !ownerPrivado) return "🔒 La sección Sistema es solo para el Owner en su chat privado. Usa *!menu* para las demás secciones.";
  const ficha = permitidas.find(([id]) => id === seccion)?.[1];
  if (!ficha) return "No encontré ese apartado. Usa *!menu " + permitidas.map(([id]) => id).join("*, *!menu ") + "*.";
  const partes = ["*NEXA · " + ficha.titulo + "*"];
  if (seccion === "ia" && proveedores) partes.push(proveedores);
  partes.push(ficha.detalle);
  // Para no duplicar el menú de minijuegos, el catálogo nativo se agrega al mostrar la página de Juegos.
  if (seccion === "juegos") partes.push(MENU_JUEGOS.split("\n\n_Escribe")[0]);
  if (ficha.detalle.includes("🚧")) partes.push("🚧 = anunciado, aún no disponible en esta versión.");
  partes.push("↩ *!menu* · Volver a las secciones");
  return partes.join("\n\n");
}

module.exports = { leerMenu, generarMenu, SECCIONES };
