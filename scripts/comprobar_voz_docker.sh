#!/bin/sh
# Prueba local de voz sin WhatsApp, API ni datos privados.
set -eu
umask 077
temporal=$(mktemp -d)
trap 'rm -rf -- "$temporal"' EXIT
texto='Esta es una prueba local de Nexa.'

verificar_audio() {
  base=$1
  "${FFMPEG_BIN:-ffmpeg}" -nostdin -hide_banner -loglevel error -i "$base.wav" \
    -vn -ac 1 -ar 48000 -c:a libopus -b:a 32k -f ogg "$base.ogg"
  test -s "$base.ogg"
  codec=$(ffprobe -v error -select_streams a:0 -show_entries stream=codec_name \
    -of default=noprint_wrappers=1:nokey=1 "$base.ogg")
  canales=$(ffprobe -v error -select_streams a:0 -show_entries stream=channels \
    -of default=noprint_wrappers=1:nokey=1 "$base.ogg")
  duracion=$(ffprobe -v error -show_entries format=duration \
    -of default=noprint_wrappers=1:nokey=1 "$base.ogg")
  test "$codec" = opus
  test "$canales" = 1
  awk -v segundos="$duracion" 'BEGIN { exit !(segundos > 0.2) }'
  printf 'Voz local %s: Ogg/Opus mono verificado\n' "$(basename -- "$base")"
}

for voz in es es-419; do
  base="$temporal/$voz"
  printf '%s\n' "$texto" |
    "${ESPEAK_BIN:-espeak-ng}" -v "$voz" -s 150 -w "$base.wav" --stdin
  verificar_audio "$base"
done

modelos=${PIPER_MODEL_DIR:-/opt/nexa/piper}
for opcion in carlfm:0 davefx:0 sharvard:0 sharvard:1; do
  nombre=${opcion%:*}
  hablante=${opcion#*:}
  base="$temporal/$nombre-$hablante"
  modelo="$modelos/$nombre.onnx"
  test -r "$modelo"
  test -r "$modelo.json"
  printf '%s\n' "$texto" |
    "${PIPER_BIN:-piper}" --model "$modelo" --config "$modelo.json" \
      --output_file "$base.wav" --speaker "$hablante"
  verificar_audio "$base"
done
