const { comprobarArchivoCookies } = require("./cookies");
const { estadoConfig } = require("../../middlewares/owner");

// Diagnóstico local: no crea copias, no invoca yt-dlp, no usa WhatsApp ni red.
function informarYoutubeAlArrancar(ruta, emitir = console.info) {
  let owner = "no_configurado";
  let archivo = "no_configurado";
  try {
    if (estadoConfig().owner) owner = "configurado";
  } catch {
    owner = "no_verificado";
  }

  if (ruta) {
    try {
      comprobarArchivoCookies(ruta);
      archivo = "formato_valido";
    } catch (error) {
      switch (error?.code) {
        case "YTDLP_COOKIES_ARCHIVO": archivo = "no_legible"; break;
        case "YTDLP_COOKIES_FORMATO": archivo = "formato_invalido"; break;
        default: archivo = "no_verificado";
      }
    }
  }
  emitir("NEXA_YOUTUBE_CONFIG " + JSON.stringify({ owner, archivo, sesion: "no_probada" }));
}

module.exports = { informarYoutubeAlArrancar };
