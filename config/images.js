const fs = require("fs");
const path = require("path");

const BASE = path.join(__dirname, "..", "assets");
const MAPA = {
  gestures: {
    hello: path.join(BASE, "gestures", "hello.png"),
    announcement: path.join(BASE, "gestures", "announcement.png"),
    thinking: path.join(BASE, "gestures", "thinking.png"),
    working: path.join(BASE, "gestures", "working.png"),
  },
  profile: {
    owner: path.join(BASE, "profile", "profile_owner.jpg"),
  },
  default: path.join(BASE, "default-safe.png"),
};

const GESTO_POR_COMANDO = {
  "!menu": "hello",
  "!ayuda": "thinking",
  "!anuncio": "announcement",
  "!stats": "working",
  "!panel": "working",
};

function verificarImagenes() {
  const faltantes = [];
  function revisar(valor) {
    for (const item of Object.values(valor)) {
      if (typeof item === "string" && !fs.existsSync(item)) {
        faltantes.push(item.replace(`${BASE}${path.sep}`, "assets/"));
      } else if (item && typeof item === "object") {
        revisar(item);
      }
    }
  }
  revisar(MAPA);
  if (faltantes.length) {
    console.warn(`⚠️ Imágenes opcionales faltantes (${faltantes.length}); se usará texto como fallback.`);
  }
  return faltantes.length === 0;
}

function getImagen(categoria, nombre) {
  const imagen = MAPA[categoria]?.[nombre];
  if (imagen && fs.existsSync(imagen)) return imagen;
  return fs.existsSync(MAPA.default) ? MAPA.default : null;
}

function getGestoComando(comando) {
  const nombre = GESTO_POR_COMANDO[comando];
  return nombre ? getImagen("gestures", nombre) : null;
}

async function enviarImagen(sock, chatId, categoria, nombre, caption = "") {
  const ruta = getImagen(categoria, nombre);
  if (ruta) {
    try {
      const buffer = fs.readFileSync(ruta);
      const mimetype = ruta.endsWith(".png") ? "image/png" : "image/jpeg";
      await sock.sendMessage(chatId, { image: buffer, mimetype, caption });
      return true;
    } catch (error) {
      console.error(`Error enviando imagen ${ruta}:`, error.message);
    }
  }
  if (caption) await sock.sendMessage(chatId, { text: caption });
  return false;
}

module.exports = { MAPA, GESTO_POR_COMANDO, verificarImagenes, getImagen, getGestoComando, enviarImagen };
