# Instalar Nexa en Windows

Esta es la ruta principal de uso. La entrega se verificó en Linux con Node 22.23.5 y pruebas simuladas; aún requiere una prueba en Windows y con WhatsApp real.

## Requisitos

- Node.js 22.12 o superior (rama 22 recomendada) y npm. El paquete también admite Node 20.19 o superior.
- PowerShell para los comandos siguientes.
- Para `!yt`, `!video` y `!audio`: `yt-dlp` instalado y accesible desde `PATH` (por ejemplo, con `py -m pip install -U "yt-dlp[default]"` si ya tienes Python).
- Para `!voz`: eSpeak NG instalado y accesible desde `PATH` o definido con `ESPEAK_BIN`.

## Preparación

Extrae `NEXA_FINAL.zip` en una carpeta nueva. El ZIP contiene la carpeta `Nexa`; entra en ella y confirma que aparecen `package.json` e `index.js`. En PowerShell:

```powershell
node --version
npm --version
Copy-Item .env.example .env
notepad .env
npm ci
node scripts/verificar_entorno.js
npm test
npm start
```

Configura `OWNER` en `.env` con tu número de WhatsApp en formato internacional, solo dígitos. Si no hay Owner configurado, nadie recibe ese rol. `NUMERO_SOPORTE_PUBLICO` es independiente de Owner y se deja vacío salvo que quieras publicar un contacto al usar `!numero admin`.

`npm ci` instala las versiones del `package-lock.json` y ejecuta el instalador de `ffmpeg-static`; `node scripts/verificar_entorno.js` comprueba si el binario quedó disponible. Si FFmpeg ya está instalado por otro medio, puedes indicar la ruta de su ejecutable en `FFMPEG_BIN`. No uses `npm ci --ignore-scripts` en Windows salvo que tengas FFmpeg del sistema, porque ese modo omite la descarga del binario estático.

La sesión se crea en `auth/`. No compartas `.env`, `auth/`, `data/`, `database/`, `backups/` ni los logs. Para actualizar desde otra entrega, compara esos archivos y carpetas antes de copiarlos o sustituirlos. El ZIP de entrega no contiene una sesión ni datos operativos.

`npm test` usa stubs en una copia temporal y no contacta WhatsApp. Una conexión real y la prueba de los comandos multimedia requieren tu entorno local y una sesión vinculada.
