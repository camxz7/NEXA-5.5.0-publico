# Nexa 5.0.0 en Docker y Render

Esta guía cubre el candidato de segunda revisión de Nexa 5.0.0. La copia de trabajo partió de los 127 archivos públicos del ZIP anterior, comparados con el árbol de trabajo de Git en `18a1b10`. El Dockerfile aprobado se conserva byte a byte.

| Archivos de esta ronda | Cambios |
| --- | --- |
| `.env.example`, `config/config.js` | Selección automática de clientes por defecto y compatibilidad con la configuración histórica distribuida. |
| `commands/multimedia/cookies.js` | Permisos de origen, validación de enlaces bajo `/etc/secrets` y normalización de BOM. |
| `commands/multimedia/ytdlp.js`, `commands/multimedia/downloader.js`, `commands/multimedia/index.js` | Entorno del hijo, registro de procesos, diagnóstico de fallos y mensajes. |
| `commands/multimedia/utils.js`, `utils/procesosMultimedia.js`, `index.js` | Seguimiento de procesos y recuperación de trabajos temporales al arrancar. |
| `harness5/ejecutar_pruebas.js`, `harness5/test_f5.js`, `harness5/test_termux.js`, `harness5/test_ytdlp_cookies.js`, `harness5/test_ytdlp_temporales.js` | Adaptación del arnés y regresiones. `test_ytdlp_temporales.js` es nuevo. |
| `docs/DOCKER_RENDER.md` | Configuración y evidencias de esta ronda. |

## Imagen y compatibilidad

- Se usa la imagen oficial `node:22.23.5-bookworm-slim`. Node 22.23.5 cumple `^20.19.0 || >=22.12.0`, el rango de `package.json`. `npm ci --engine-strict` vuelve a comprobar el requisito al construir. [Etiquetas de la imagen oficial de Node](https://github.com/docker-library/official-images/blob/master/library/node)
- `apt-get` instala certificados CA, curl, FFmpeg, eSpeak NG y Tini en la fase de construcción. El arranque ejecuta `npm start` como usuario `node`. Tini envía las señales al grupo del proceso para que Nexa reciba SIGTERM y pueda guardar sus datos y liberar el bloqueo. [Tini](https://github.com/krallin/tini)
- Los ejecutables oficiales de yt-dlp 2026.11.23 y Deno 2.9.8 se fijan por versión y SHA-256 para Linux amd64 y arm64. Nexa pasa `--ignore-config` a yt-dlp. yt-dlp habilita Deno de forma predeterminada. El ejecutable de yt-dlp ya incluye EJS. Esto permite que yt-dlp use el runtime sin editar los comandos de Nexa. [Release de yt-dlp](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.11.23) · [Release de Deno](https://github.com/denoland/deno/releases/tag/v2.9.8) · [Guía EJS](https://github.com/yt-dlp/yt-dlp/wiki/EJS)
- Nexa lee `YTDLP_BIN=/app/bin/yt-dlp`, `ESPEAK_BIN=/usr/bin/espeak-ng` y `FFMPEG_BIN=/usr/bin/ffmpeg`. La última variable selecciona el FFmpeg de Debian y evita que la instalación de `ffmpeg-static` descargue otro binario. FFmpeg y ffprobe también quedan en el PATH. Las rutas de autenticación, datos y archivos del proyecto siguen siendo relativas al proyecto.
- El servidor HTTP usa `process.env.PORT` a través de la configuración existente. Devuelve HTTP 503 hasta que Baileys abre la conexión y 200 después. La imagen crea directorios operativos vacíos y escribibles para el usuario `node`. La copia del código normaliza los permisos de lectura para ese usuario y conserva los ejecutables. [Permisos en COPY](https://docs.docker.com/reference/dockerfile/#copy---chmod)

## Prueba local en un equipo con Docker

Ejecuta desde la raíz del repositorio:

```bash
docker build -t nexa:5.0.0-docker .
docker run --rm --entrypoint sh nexa:5.0.0-docker -ec '
  node --version
  npm ls --depth=0
  "$YTDLP_BIN" --ignore-config --version
  ffmpeg -version
  ffprobe -version
  "$ESPEAK_BIN" --version
  deno --version
  test -f /app/.env.example
  test ! -e /app/.env
  test ! -e /app/.env.save
  test ! -e /app/.git
  test ! -e /app/config/owners.json
  test -z "$(find /app/auth /app/data /app/backups /app/logs -type f -print -quit)"
  test -z "$(find /app/database -type f -name "*.json" -print -quit)"
'
```

Para comprobar el arranque sin conectar a WhatsApp, inicia un contenedor desechable con red deshabilitada y sin variables privadas. HTTP 503 es el resultado esperado mientras Baileys permanece desconectado.

```bash
contenedor="$(docker run -d --network none -e PORT=10000 nexa:5.0.0-docker)"
estado=""
for intento in 1 2 3 4 5 6 7 8 9 10; do
  estado="$(docker exec "$contenedor" curl --silent --output /dev/null --write-out '%{http_code}' http://127.0.0.1:10000/)" && break
  sleep 1
done
docker stop --timeout 20 "$contenedor"
docker rm "$contenedor"
test "$estado" = 503
```

## Configuración en Render

1. En un **Web Service** existente, abre **Settings > Build > Source > Edit**, conserva el repositorio conectado y selecciona `main` y el runtime **Docker**. En un servicio nuevo, selecciona **Web Service**, conecta el repositorio y elige **Docker**. Para este repositorio, deja **Root Directory** vacío, usa `./Dockerfile` como **Dockerfile Path** y `.` como **Docker Build Context Directory**. [Cambiar el runtime](https://render.com/docs/native-runtimes#changing-a-services-runtime) · [Docker en Render](https://render.com/docs/docker#building-from-a-dockerfile)
2. Deja **Docker Command** vacío para que se use el comando de la imagen. Retira del servicio cualquier instrucción nativa `apt-get` en Build o Pre-Deploy y deja que Render inyecte `PORT`. Si existían variables con rutas Windows o rutas del runtime nativo para multimedia, revisa sus valores frente a las rutas de la imagen. [Servicios web y puerto](https://render.com/docs/web-services#port-binding)
3. En **Environment**, configura las variables que uses, como `OWNER`, `OWNER_LID` y las claves de proveedores, usando `.env.example` como referencia de nombres. Mantén las claves y datos de vinculación fuera de Git y fuera de la imagen. [Variables y secretos](https://render.com/docs/configure-environment-variables)
4. Para una primera vinculación o prueba, deja **Health Check Path** vacío para usar la comprobación TCP. El endpoint HTTP responde 503 hasta que WhatsApp está conectado. Una comprobación HTTP de Render considera ese resultado un fallo. [Health checks de Render](https://render.com/docs/health-checks)
5. Revisa el plan de persistencia antes de pulsar **Deploy**. Aplicar un cambio de runtime mediante **Update Source** lanza un despliegue. [Cambiar el runtime](https://render.com/docs/native-runtimes#changing-a-services-runtime)

## Autenticación opcional de YouTube

`!yt`, `!video` y `!audio` funcionan en modo anónimo por defecto. Deja `YTDLP_EXTRACTOR_ARGS` vacío para que yt-dlp 2026.11.23 elija los clientes. Si el servicio aún tiene el valor histórico exacto `youtube:player_client=android,formats=missing_pot`, Nexa vuelve a la selección predeterminada. El cliente Android no admite cookies y pedir formatos sin el PO Token exigido puede dar HTTP 403. El código fijado selecciona inicialmente `tv_samsung` y `visionos` en anonimato con un runtime JS, y `tv_samsung`, `web_embedded` y `web` para la sesión autenticada estándar. Son decisiones del extractor, cuya disponibilidad depende de la respuesta de YouTube. Nexa no añade proveedores de tokens, cambios de identidad ni reintentos de autenticación. [Guía PO Token](https://github.com/yt-dlp/yt-dlp/wiki/PO-Token-Guide) · [Selección en la versión fijada](https://github.com/yt-dlp/yt-dlp/blob/2026.11.23/yt_dlp/extractor/youtube/_video.py)

### Configuración del archivo secreto

1. Usa un archivo Netscape UTF-8 con cookies únicamente de `youtube.com` y sus subdominios, de hasta 1 MiB. Nexa retira un posible BOM UTF-8 en la copia. Usa una cuenta dedicada, autorizada para el contenido y con acceso limitado. Mantén el original fuera del repositorio. [Cookies de YouTube según yt-dlp](https://github.com/yt-dlp/yt-dlp/wiki/Extractors#exporting-youtube-cookies)
2. En Render **Environment → Secret Files**, el nombre previsto es `cookies-youtube.txt`. La ruta de ejecución es `YTDLP_COOKIES_FILE=/etc/secrets/cookies-youtube.txt`. El patrón `cookies*.txt` lo excluye de Git y del contexto Docker. Render documenta la ruta y el acceso mediante el grupo 1000, al cual pertenece `node` en esta imagen. La documentación pública no especifica si el archivo de ejecución es un enlace ni el modo exacto que recibe. [Secret Files y Docker](https://render.com/docs/docker-secrets#accessing-secret-files-at-runtime)
3. En Docker local, monta el archivo como solo lectura. Un enlace bajo `/etc/secrets` en Linux se acepta si su destino real permanece bajo esa raíz y conserva el nombre del archivo. Los enlaces con destino externo, los archivos no regulares, los permisos que conceden acceso a otros usuarios o escritura al grupo y los archivos inaccesibles al proceso se rechazan. Para un archivo local usa `0600` o `0400`, o `0440` con un grupo autorizado. Verifica la lectura sin volcar el secreto con `test -r "$YTDLP_COOKIES_FILE"` como `node`. Windows utiliza ACL y requiere validación aparte.
4. Solo el Owner verificado en su chat privado usa la sesión. En grupos y para otros usuarios las solicitudes siguen siendo anónimas. Si el archivo o la sesión configurada falla, Nexa informa del problema al Owner. Para operar en modo anónimo desactiva la variable. Un 403 se registra como rechazo y un 429 como límite de solicitudes. La autenticación se identifica por señales explícitas del proveedor.

### Temporales y diagnóstico

Cada trabajo usa un directorio privado `0700`. yt-dlp puede reescribir su copia de cookies `0600` sin cambiar el archivo original. Nexa retira la copia antes de enviar el resultado. Ante error, timeout o cancelación se ejecuta la limpieza del trabajo. En un arranque bajo el bloqueo de instancia, se retiran los trabajos reconocidos cuyos grupos ya no existen. Si un grupo sigue activo o la creación del proceso quedó en un estado ambiguo, se conserva el trabajo. También se conservan los directorios históricos sin marcas y, en Windows, los trabajos con procesos registrados cuyo árbol no se puede comprobar. Un SIGKILL puede dejar un hijo activo y restos hasta que termine y se ejecute otro arranque. Mantén `temp/downloads` fuera de volúmenes compartidos y respaldos.

El proceso de yt-dlp conserva solo variables de plataforma, rutas de ejecutables, temporales, configuración regional y certificados. Las claves de aplicación, la ruta original de cookies y las variables de proxy del bot no se heredan. El modo con cookies mantiene `--no-cache-dir`. El límite `YTDLP_TIMEOUT_MS` se aplica por invocación. Los registros contienen códigos, etapa, tipo, host, modo, duración y salida o señal conocida. Las excepciones internas incluyen la clase y ubicaciones limitadas a nombres y líneas de módulos multimedia. El registro de entrega tiene su propia etapa. Las rutas privadas, argumentos, URLs completas y texto del proveedor quedan fuera de estos registros.

## Persistencia y Render Free

Render apaga un Web Service Free tras 15 minutos sin tráfico entrante. Se reactiva con la siguiente solicitud; Render estima alrededor de un minuto de arranque. Los cambios del sistema de archivos efímero se pierden al apagarse, reiniciarse o volver a desplegarse. En Nexa eso afecta a `/app/auth`, `/app/data`, a los JSON de `/app/database` y a `/app/backups`. El plan Free no admite discos persistentes. Los Secret Files se provisionan como configuración del servicio y no resuelven la persistencia de Baileys o los JSON operativos. [Render Free y almacenamiento](https://render.com/docs/free#local-files-lost-on-redeploy)

El Dockerfile conserva las rutas del proyecto. Montar un disco vacío sobre `/app` ocultaría código y dependencias. Montar sobre `/app/database` también ocultaría módulos JavaScript. La protección de datos operativos sigue pendiente de un almacenamiento persistente y una migración verificada.

## Verificación del candidato

La suite puede ejecutarse dentro de la imagen con red deshabilitada:

```sh
docker run --rm --init --network none --read-only \
  --tmpfs /tmp:rw,exec,nosuid,nodev,mode=1777 \
  -e npm_config_cache=/tmp/npm -e ESPEAK_BIN=espeak-ng -e XDG_CONFIG_HOME=/tmp/config \
  --entrypoint npm nexa:5.0.0-claude2 test
```

La comprobación de voz usa `ESPEAK_BIN=espeak-ng` solo para la prueba que simula el respaldo del ejecutable. Repite las regresiones puntuales con `npm test -- test_ytdlp_cookies test_ytdlp_temporales`. El informe de entrega detalla las pruebas de construcción, inspección de capas, montaje sintético de secretos y HTTP aislado.

| Comprobación local del 3 de diciembre de 2026 | Resultado |
| --- | --- |
| Referencia de Claude | 644 PASS, 0 FAIL, 1 SKIP informados. |
| Suite Docker amd64 con Node 22.23.5 | **652 PASS, 0 FAIL, 1 SKIP**. El alias 8.3 requiere Windows real. Se añadieron cinco casos de cookies y diagnóstico y tres de limpieza y procesos. |
| Suite en el host Linux x86-64 | **641 PASS, 0 FAIL, 3 SKIP**. El alias 8.3 y dos casos dependientes de FFmpeg con `libopus` quedaron omitidos. |
| Sintaxis | 103 archivos JavaScript comprobados directamente y 123 en la copia que genera el arnés, sin errores. |
| Docker | Construcción desde una extracción limpia con Dockerfile intacto. Inspección de 14 capas y cuatro archivos sintéticos de cookies excluidos. |
| Secret Files simulado y HTTP aislado | `node` leyó el enlace interno en un montaje local de solo lectura y rechazó los enlaces externos y los modos inseguros. El yt-dlp real reescribió solo la copia sintética y distinguió 403 y 429 en loopback. La salud HTTP de Nexa pasó de 503 a 200 con Baileys simulado y el cierre liberó el bloqueo. |

Quedan pendientes el formato real del montaje y los permisos de lectura en Render, la respuesta real de YouTube con y sin sesión, WhatsApp real, Windows, Termux y Docker arm64.
