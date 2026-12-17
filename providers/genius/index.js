// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🎵 PROVEEDOR: GENIUS
// Solo metadata: título, artista, álbum, link oficial.
// NUNCA reproduce ni genera el texto completo de letras.
// Para activar: agrega GENIUS_KEY en .env
// Obtener en: https://genius.com/api-clients
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const cfg    = require("../../config/config");
const logger = require("../../utils/logger");
const cache  = require("../../cache/cache");

const habilitado = Boolean(cfg.GENIUS_KEY);

async function buscarCancion(query) {
  if (!habilitado) return { error: "nokey" };

  // Verificar caché primero (evita llamadas repetidas a la API)
  const cached = cache.getCancion(query);
  if (cached) {
    logger.api("Genius", "search (caché)", "OK");
    return cached;
  }

  const controller = new AbortController();
  const timeout    = setTimeout(() => controller.abort(), cfg.TIMEOUT_API);

  try {
    const res = await fetch(
      `https://api.genius.com/search?q=${encodeURIComponent(query)}`,
      {
        signal:  controller.signal,
        headers: { Authorization: `Bearer ${cfg.GENIUS_KEY}` },
      }
    );

    if (res.status === 401) return { error: "keyinvalida" };
    if (res.status === 429) return { error: "ratelimit" };
    if (!res.ok) return { error: "apierror" };

    const data = await res.json();
    const hits = data.response?.hits;
    if (!hits?.length) return null;

    const c = hits[0].result;
    // Solo guardamos metadata — NUNCA texto de letras
    const resultado = {
      titulo:  c.full_title || c.title,
      artista: c.primary_artist?.name || "Artista desconocido",
      url:     c.url,
      portada: c.song_art_image_thumbnail_url || null,
      album:   c.album?.name || null,
      fecha:   c.release_date_for_display || null,
    };

    // Guardar en caché
    cache.setCancion(query, resultado);
    logger.api("Genius", "search", "OK");
    return resultado;

  } catch (e) {
    if (e.name === "AbortError") return { error: "timeout" };
    logger.error("Genius error", e);
    return { error: "red" };
  } finally { clearTimeout(timeout); }
}

const ERRORES = {
  nokey:      "⚠️ *Genius no configurado.*\nAgrega `GENIUS_KEY` en tu `.env`.\nObtén tu key en: https://genius.com/api-clients",
  keyinvalida:"❌ GENIUS_KEY inválida. Verifica en genius.com/api-clients.",
  ratelimit:  "⏳ Límite de Genius alcanzado. Intenta en unos minutos.",
  timeout:    "⏳ Genius tardó demasiado. Intenta de nuevo.",
  apierror:   "❌ Error en Genius. Intenta de nuevo.",
  red:        "❌ Sin conexión a internet.",
};

function mensajeError(resultado) {
  return ERRORES[resultado.error] || "❌ Error desconocido en Genius.";
}

function mensajeNoConfigurado() { return ERRORES.nokey; }

module.exports = { nombre: "Genius", habilitado, buscarCancion, mensajeError, mensajeNoConfigurado };
