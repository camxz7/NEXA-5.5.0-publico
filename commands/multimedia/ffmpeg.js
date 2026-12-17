const ffmpeg = require("fluent-ffmpeg");
const fs = require("fs");
const { esTermux, buscarEnPath } = require("../../utils/plataforma");

function resolverFfmpeg() {
  if (process.env.FFMPEG_BIN) {
    const configurado = buscarEnPath(process.env.FFMPEG_BIN);
    if (configurado) return configurado;
  }
  if (!esTermux()) {
    try {
      const estatico = require("ffmpeg-static");
      if (estatico && fs.existsSync(estatico) && buscarEnPath(estatico)) return estatico;
    } catch {}
  }
  return buscarEnPath("ffmpeg");
}

const ffmpegPath = resolverFfmpeg();

if (ffmpegPath) ffmpeg.setFfmpegPath(ffmpegPath);

module.exports = { ffmpeg, ffmpegPath, resolverFfmpeg };
