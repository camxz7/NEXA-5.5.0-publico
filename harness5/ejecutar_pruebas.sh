#!/usr/bin/env bash
# Compatibilidad con el comando histórico; la implementación portable vive en ejecutar_pruebas.js.
set -eu
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
exec node "$RAIZ/harness5/ejecutar_pruebas.js"
