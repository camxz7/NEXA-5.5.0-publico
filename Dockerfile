# syntax=docker/dockerfile:1

FROM node:22.23.5-bookworm-slim AS herramientas

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl unzip python3-venv \
    && rm -rf /var/lib/apt/lists/*

# Los hashes corresponden a los binarios de las dos versiones fijadas.
RUN set -eu; \
    case "$(dpkg --print-architecture)" in \
      amd64) \
        yt_asset=yt-dlp_linux; \
        yt_sha=249ddb058234276bc449b9cd9492aad9f133bda5923c61a9e39983ae114ef17d; \
        deno_asset=deno-x86_64-unknown-linux-gnu.zip; \
        deno_sha=e890975bc2549807bbcc0b584ffafda72cc7c93349dd99c80483dd784f6c4609 ;; \
      arm64) \
        yt_asset=yt-dlp_linux_aarch64; \
        yt_sha=fb847a2e4a9ddc8cf5fcfb4bb7f42ba8969ecf72068def0278074f9d300bd13c; \
        deno_asset=deno-aarch64-unknown-linux-gnu.zip; \
        deno_sha=d49596c20b9788cf8f5d8ddf644103d4bde56ed239753f0bdb92ba9361d51905 ;; \
      *) echo "Arquitectura sin binarios de Nexa disponibles" >&2; exit 1 ;; \
    esac; \
    mkdir -p /herramientas; \
    curl --proto '=https' --proto-redir '=https' --fail --silent --show-error --location --retry 3 \
      "https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.23/$yt_asset" -o /tmp/yt-dlp; \
    printf '%s  %s\n' "$yt_sha" /tmp/yt-dlp | sha256sum -c -; \
    install -m 0755 /tmp/yt-dlp /herramientas/yt-dlp; \
    curl --proto '=https' --proto-redir '=https' --fail --silent --show-error --location --retry 3 \
      "https://github.com/denoland/deno/releases/download/v2.9.8/$deno_asset" -o /tmp/deno.zip; \
    printf '%s  %s\n' "$deno_sha" /tmp/deno.zip | sha256sum -c -; \
    unzip -q /tmp/deno.zip deno -d /tmp; \
    install -m 0755 /tmp/deno /herramientas/deno; \
    rm -f /tmp/yt-dlp /tmp/deno.zip /tmp/deno

# El entorno y los modelos se instalan sin secretos y se copian como solo lectura.
COPY --chmod=0644 scripts/piper-docker-requirements.txt scripts/instalar_piper_docker.sh scripts/piper_cli_docker.py /tmp/nexa-piper/
RUN sh /tmp/nexa-piper/instalar_piper_docker.sh

FROM node:22.23.5-bookworm-slim

WORKDIR /app

ENV NODE_ENV=production \
    YTDLP_BIN=/app/bin/yt-dlp \
    FFMPEG_BIN=/usr/bin/ffmpeg \
    ESPEAK_BIN=/usr/bin/espeak-ng \
    PIPER_BIN=/usr/local/bin/piper \
    PIPER_MODEL_DIR=/opt/nexa/piper \
    VOZ_PREDETERMINADA=carlfm

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl ffmpeg espeak-ng espeak-ng-data python3 tini \
    && rm -rf /var/lib/apt/lists/*

# Deno se detecta por PATH. Nexa ejecuta yt-dlp con --ignore-config.
COPY --from=herramientas /herramientas/yt-dlp /app/bin/yt-dlp
COPY --from=herramientas /herramientas/deno /usr/local/bin/deno
COPY --from=herramientas /opt/nexa/piper /opt/nexa/piper
COPY --from=herramientas /opt/nexa/piper-runtime /opt/nexa/piper-runtime
COPY --from=herramientas /usr/local/bin/piper /usr/local/bin/piper

COPY --chmod=0644 package.json package-lock.json ./
RUN npm ci --engine-strict --omit=dev --no-audit --no-fund \
    && npm cache clean --force

COPY . .
# Acceso explícito a la prueba de voz sin cambiar el usuario de ejecución.
RUN chmod 0755 /app /app/scripts \
    && chmod 0644 /app/scripts/comprobar_voz_docker.sh /app/scripts/comprobar_voz_nexa.js \
    && install -d -o node -g node -m 0750 /app/auth /app/backups /app/data /app/database /app/logs \
      /app/temp /app/temp/downloads /app/temp/voz \
      /app/assets/gestures /app/assets/profile /app/assets/system

USER node
RUN --network=none test -x /app/scripts \
    && test -r /app/scripts/comprobar_voz_docker.sh \
    && sh /app/scripts/comprobar_voz_docker.sh \
    && node /app/scripts/comprobar_voz_nexa.js

RUN test ! -e .env && test ! -e .env.save && test ! -e .git && test ! -e config/owners.json \
    && test -z "$(find auth backups data logs -type f -print -quit)" \
    && test -z "$(find database -type f -name '*.json' -print -quit)" \
    && node --check index.js \
    && node --version \
    && "$YTDLP_BIN" --ignore-config --version \
    && ffmpeg -version \
    && ffprobe -version \
    && espeak-ng --version \
    && deno --version

EXPOSE 10000
ENTRYPOINT ["/usr/bin/tini", "-g", "--"]
CMD ["npm", "start"]
