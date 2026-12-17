#!/usr/bin/env bash
# Arranca Nexa en Termux (o Linux): comprueba el entorno y lanza node index.js.
# NO reinicia el bot automáticamente: la política de reconexión de Nexa decide cuándo reintentar
# (401 y 440 no se reintentan; un bucle externo la anularía).
cd "$(dirname "$0")/.." || exit 1
node scripts/verificar_entorno.js || { echo "Corrige los errores marcados con ❌ y vuelve a ejecutar este script."; exit 1; }
if command -v termux-wake-lock >/dev/null 2>&1; then termux-wake-lock; trap 'termux-wake-unlock' EXIT; fi
node index.js
