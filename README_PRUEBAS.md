# Nexa v5.0.0 — build Termux: pruebas

**Qué se comprobó y dónde:** ver `RESULTADOS_TESTS.md` (entrega aparte). Resumen: la batería principal usa **Baileys simulado**
(Baileys falso) salvo `test_termux_real.js` y `test_logger_real.js` (paquetes reales, plataforma Android *simulada*). **No se ha probado
en Termux real ni contra WhatsApp real.** Instalación en el teléfono: `INSTALAR_TERMUX.md`.

```bash
npm ci --ignore-scripts              # Termux; en Linux/Windows normales usa `npm ci`
node scripts/verificar_entorno.js    # diagnóstico del equipo, sin mostrar valores del .env
npm test                             # suites en copia desechable (+ node --check)
npm test -- test_c1                   # solo pruebas de seguridad de !verarchivo
node harness5/test_termux_real.js    # ffmpeg-static/sharp/Baileys REALES con plataforma android simulada
node harness5/test_logger_real.js    # pino real de Baileys
```
La suite crea una **copia desechable** (con los stubs de `harness5/stubs`) y no copia `.env*`, `auth/`, `data/`, `logs/`, `backups/`, `config/owners.json` ni `node_modules/`.
`bash harness5/ejecutar_pruebas.sh` sigue disponible como alias del ejecutor en Node. En Windows usa `npm test` desde PowerShell.
Historial: `docs/README_PRUEBAS_fase_siguiente_linux.md` y `docs/README_PRUEBAS_fase2a.md`.
