// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 💾 CACHÉ EN MEMORIA CON TTL Y LRU IMPROVE
// Almacena metadata de canciones (título, artista, link)
// y resultados de IA para reducir llamadas a las APIs.
// NUNCA almacena texto de letras completas.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const TTL_CANCIONES = parseInt(process.env.CACHE_TTL_MIN || "60") * 60 * 1000; // default 60 min
const TTL_IA        = parseInt(process.env.CACHE_IA_MIN  || "5")  * 60 * 1000; // default 5 min
const MAX_ENTRADAS  = 200;

// Estructura para entrada LRU: { valor, expira, timestampAcceso }
class LRUCacheEntry {
  constructor(valor, ttlMs) {
    this.valor = valor;
    this.expira = Date.now() + ttlMs;
    this.timestampAcceso = Date.now(); // Para LRU
  }

  estaExpirado() {
    return Date.now() > this.expira;
  }

  actualizarAcceso() {
    this.timestampAcceso = Date.now();
  }
}

const store = new Map(); // key → LRUCacheEntry

// Limpiar entradas expiradas cada 15 minutos
setInterval(() => {
  const ahora = Date.now();
  for (const [k, v] of store) {
    if (v.estaExpirado()) {
      store.delete(k);
    }
  }
}, 15 * 60 * 1000).unref();

// Función para limpiar entradas expiradas y aplicar LRU si se supera el límite
function limpiarSiEsNecesario() {
  const ahora = Date.now();

  // Primero eliminar expirados
  for (const [k, v] of store) {
    if (v.estaExpirado()) {
      store.delete(k);
    }
  }

  // Si aún estamos sobre el límite, eliminar el menos recientemente usado
  if (store.size > MAX_ENTRADAS) {
    // Ordenar por timestamp de acceso (el más antiguo primero)
    const entradasOrdenadas = Array.from(store.entries())
      .sort(([, a], [, b]) => a.timestampAcceso - b.timestampAcceso);

    // Eliminar las entradas más antiguas hasta llegar al límite
    const eliminar = store.size - MAX_ENTRADAS;
    for (let i = 0; i < eliminar; i++) {
      store.delete(entradasOrdenadas[i][0]);
    }
  }
}

function set(key, valor, ttlMs) {
  // Limpiar si es necesario antes de agregar
  limpiarSiEsNecesario();

  const entrada = new LRUCacheEntry(valor, ttlMs);
  store.set(key, entrada);
}

function get(key) {
  const entrada = store.get(key);
  if (!entrada) return null;

  if (entrada.estaExpirado()) {
    store.delete(key);
    return null;
  }

  // Actualizar timestamp de acceso para LRU
  entrada.actualizarAcceso();
  return entrada.valor;
}

function del(key) {
  store.delete(key);
}

function stats() {
  const ahora = Date.now();
  let entradasValidas = 0;
  let entradasExpiradas = 0;

  for (const [, v] of store) {
    if (v.estaExpirado()) {
      entradasExpiradas++;
    } else {
      entradasValidas++;
    }
  }

  return {
    entradas: entradasValidas,
    expiradas: entradasExpiradas,
    max: MAX_ENTRADAS,
    utilization: Math.floor((entradasValidas / MAX_ENTRADAS) * 100)
  };
}

// Helpers específicos por tipo
const cache = {
  // Metadata de canción (solo título, artista, link — NUNCA letra completa)
  setCancion(query, data) {
    set(`cancion:${query.toLowerCase().trim()}`, data, TTL_CANCIONES);
  },
  getCancion(query) {
    return get(`cancion:${query.toLowerCase().trim()}`);
  },

  // Respuestas de IA (para consultas repetidas exactas)
  setIA(pregunta, respuesta) {
    set(`ia:${pregunta.toLowerCase().trim()}`, respuesta, TTL_IA);
  },
  getIA(pregunta) {
    return get(`ia:${pregunta.toLowerCase().trim()}`);
  },

  stats,
  del,
};

// Exportar también la función de limpieza explícita para uso externo si es necesario
cache.limpiarAhora = limpiarSiEsNecesario;

module.exports = cache;