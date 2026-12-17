// Limpia credenciales y rutas absolutas antes de registrar o mostrar errores.
function redactar(valor) {
  return String(valor ?? "")
    .replace(/\b(Bearer\s+)[^\s,;]+/gi, "$1<oculto>")
    .replace(/(\b(?:[\w-]*(?:token|secret|password|api[_-]?key|_key)|authorization)\b["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s&,;]+)/gi, "$1<oculto>")
    .replace(/(https?:\/\/)[^/\s@]+:[^/\s@]+@/gi, "$1<oculto>@")
    .replace(/https?:\/\/[^\s<>"']+/gi, (url) => url.replace(/[?#].*$/, "?<oculto>"))
    .replace(/(?:file:\/\/\/?|[A-Za-z]:[\\/]|(?<![/:])\/)(?:[^/\r\n\\:()]+[\\/])+([^/\r\n\\:()]+)/g, "<ruta>/$1");
}

module.exports = { redactar };
