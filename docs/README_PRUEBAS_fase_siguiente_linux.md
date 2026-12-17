# Nexa v5.0.0 — build "Fase siguiente": juegos, voz local, auditoría de comandos y errores

> Documento histórico de una fase anterior. Para la entrega actual, consulta `RESULTADOS_TESTS.md` junto a `NEXA_FINAL.zip`.

> **Estado de verificación:** todo lo verificado es **simulado** (Baileys falso) salvo lo indicado como REAL en
> `RESULTADOS_TESTS.md`. **No** se probó WhatsApp real ni `espeak-ng` real. Probado en Node v22.22.2, no en v24.19.0.

## 1. Instalación (Linux, Node v24.19.0)
```bash
mkdir nexa && unzip nexa-clean-fase-siguiente.zip -d nexa && cd nexa
node --version                 # debe mostrar v24.19.0
npm ci                         # usa package-lock.json (no cambió)
sudo apt install espeak-ng     # solo para !voz (Fedora: dnf install espeak-ng · Arch: pacman -S espeak-ng)
cp .env.example .env           # completa OWNER / OWNER_LID con TUS valores; no lo compartas
node scripts/diagnostico_owner.js
npm start
```
`!voz` necesita `espeak-ng` en el sistema. Sin él, `!voz` responde cómo instalarlo y el resto del bot funciona igual.

## 2. Pruebas (copia desechable automática; no toca `.env`, `auth/`, `data/` ni tu `node_modules`)
```bash
bash harness5/ejecutar_pruebas.sh            # SALIDA=/ruta para guardar la salida cruda de cada prueba
node harness5/test_logger_real.js            # usa el Baileys REAL de node_modules (tras npm ci); sin red
```
Archivos: `test_fase1`, `test_fase1b`, `test_reconexion`, `test_owner` (anteriores) y nuevos `test_juegos`, `test_voz`,
`test_comandos`, `test_errores`, `test_logger_real`. Las líneas `INV` de `test_comandos` son el inventario de comandos.
Niveles de `test_voz`: `[UNIT]` spawn falso · `[INTEG]` motor **simulado** `harness5/bin/espeak-ng-sim` + ffmpeg real
(SKIP explícito si no hay ffmpeg con libopus) · `[DISP]` despachador con Baileys falso.
Si ya tienes `espeak-ng` real, prueba a mano: `echo 'Hola' | espeak-ng -v es --stdin -w /tmp/x.wav`.

## 3. Prueba manual en WhatsApp real (pendiente de ti)
1. `!juegos` y `!menujuegos` → deben mostrar el menú. 2. `!trivia`, `!apuesta 10`, `!responder …`, `!rendirse`.
3. `!voz Hola, ¿cómo estás?` y `!voz: Hola` → nota de voz; sin espeak-ng → aviso de instalación.
4. `!sticker`, `!letra`, `!hoy`… → aviso 🚧 (no implementados). 5. `!comandoinexistente` → ayuda breve.
6. Si ves "Ocurrió un error (ref xxxxxx)", busca esa ref en `logs/errores.log`. El Owner ve además la causa.

## 4. Variables nuevas (opcionales, sin secretos; ver `.env.example`)
`ESPEAK_BIN` (def. `espeak-ng`), `VOZ_VOZ` (def. `es`; prueba `es-419`), `VOZ_VELOCIDAD` (150), `VOZ_MAX_CHARS` (300),
`VOZ_TIMEOUT_MS` (20000), `VOZ_MAX_CONCURRENT` (2), `FFMPEG_BIN` (opcional; por defecto ffmpeg-static).

Historial: `docs/README_PRUEBAS_fase2a.md` (README de la entrega anterior).

