#!/bin/sh
# Solo en la fase de construcción. La voz en ejecución no descarga archivos.
set -eu
umask 022
scripts=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
modelos=/opt/nexa/piper
entorno=/opt/nexa/piper-runtime
revision=0e65c26a78e9a841beb05f417d0240aca74d38cb
repositorio="https://huggingface.co/rhasspy/piper-voices/resolve/$revision/es/es_ES"
install -d -m 0755 "$modelos" "$modelos/avisos"

descargar() {
  curl --proto '=https' --proto-redir '=https' --fail --silent --show-error \
    --location --retry 3 --connect-timeout 20 --max-time 240 "$1" -o "$2"
  printf '%s  %s\n' "$3" "$2" | sha256sum -c -
  chmod 0644 "$2"
}

modelo() {
  nombre=$1
  calidad=$2
  base="$repositorio/$nombre/$calidad"
  artefacto="es_ES-$nombre-$calidad.onnx"
  descargar "$base/$artefacto?download=true" "$modelos/$nombre.onnx" "$3"
  descargar "$base/$artefacto.json" "$modelos/$nombre.onnx.json" "$4"
  descargar "$base/MODEL_CARD" "$modelos/avisos/$nombre.MODEL_CARD" "$5"
}

modelo carlfm x_low \
  d69677323a907cd4963f42b29c20a98b5d6bfa7f3e64df339915e4650c00d125 \
  d9bdfa9ff01eb2bc9e62e7d2593939d1e4c4d8eb7cf75f972731539d12399966 \
  a6e62a3d36c37c7702d877f784001208b952e2bf4d17c72a6b5da442fbefb4b3
modelo davefx medium \
  d2c9224e122321aac3c33343957fff4d0f465226cb74c66b0f520ca3f8c0dd07 \
  7d82d069eccca0f87963bd23c33166fe1ef6d24a6b231543931bfe692397f256 \
  2d55d0d84100cde9d9ed88866c2625c89d333a45507d88aa8bae40f6de94c134
modelo sharvard medium \
  234dc4cf0fdb53ccb76b9b2c4d7ef1330364762674c1b78c1b62d8608c528a54 \
  c3d92a576c2fb5ac5120c9feeb6dd09e6577a564e20c75b91981ee1ceb441a90 \
  05d80690fb21967f301e69a86c61b3c2320002f941a0d7f9423c805ae653b59f

python3 -m venv "$entorno"
"$entorno/bin/python" -m pip --isolated --disable-pip-version-check install \
  --index-url https://pypi.org/simple --no-cache-dir --only-binary=:all: --require-hashes \
  -r "$scripts/piper-docker-requirements.txt"
"$entorno/bin/python" -m pip --isolated --disable-pip-version-check check
install -m 0755 "$scripts/piper_cli_docker.py" /usr/local/bin/piper

# Se conserva el sdist oficial y los avisos de las voces junto a los binarios.
descargar 'https://files.pythonhosted.org/packages/8f/c5/a7ad5a343065be47223a1b2b9475f69aa638ed2be0badd2e2d227aece649/piper_tts-1.9.0.tar.gz' \
  "$modelos/avisos/piper_tts-1.9.0.tar.gz" 1934ffb206587cf19503dfb3f80d9ff6d85504bce28c452cbd7c04dceab15f6c
install -m 0644 "$scripts/piper-docker-requirements.txt" "$modelos/avisos/requisitos-fijados.txt"
cat > "$modelos/avisos/PROCEDENCIA.txt" <<EOF
Motor: Piper 1.9.0 (OHF-Voice), GPL-3.0; se conserva el fuente publicado en PyPI.
https://github.com/OHF-Voice/piper1-gpl
https://pypi.org/project/piper-tts/1.9.0/
Modelos y fichas: https://huggingface.co/rhasspy/piper-voices/tree/$revision/es/es_ES
CarlFM (es_ES-carlfm-x_low): conjunto de datos en dominio público.
David (es_ES-davefx-medium): conjunto de datos CC0.
Sharvard (es_ES-sharvard-medium, hablantes 0 y 1): Sharvard Corpus, consorcio LISTA.
Descrito por V. Aubanel, M. L. García Lecumberri y M. Cooke.
https://datashare.ed.ac.uk/handle/10283/574
Licencia de la fuente de Sharvard: CC BY 3.0, https://creativecommons.org/licenses/by/3.0/
Los archivos de modelo no están modificados: solo se cambian sus nombres locales.
EOF
