# Instalar y ejecutar Nexa en Termux (Android)

> Esta guía está hecha para usar **solo el teléfono**. Copia y pega los comandos **uno por uno** (o por bloque).
> **Estado:** lo que sigue se ha comprobado en Linux con simulaciones; **aún no en un Termux real**. Donde algo es una
> hipótesis lo verás marcado como *(sin verificar)*. Si un paso falla, no sigas: mira la sección 11.

**Nunca compartas** tu `.env`, la carpeta `auth/`, el código QR, el código de vinculación, ni logs que contengan números completos.

---

## 1. Instala Termux desde una fuente fiable
- Usa **F-Droid** (<https://f-droid.org/packages/com.termux/>) o los **APK de GitHub** (<https://github.com/termux/termux-app/releases>, elige el de tu arquitectura; en casi todos los móviles actuales es `arm64-v8a`, o el *universal*).
- **No uses la versión de Google Play**: las guías de la comunidad la desaconsejan (versión desactualizada).
- No mezcles fuentes (si instalaste desde F-Droid, actualiza solo desde F-Droid).

## 2. Actualiza e instala las herramientas (dentro de Termux)
```bash
pkg update -y && pkg upgrade -y
pkg install -y nodejs-lts unzip nano tmux ffmpeg espeak python python-pip
```
Qué es cada cosa: `nodejs-lts` (Node + npm), `unzip` (abrir el ZIP), `nano` (editor), `tmux` (dejarlo corriendo en segundo plano),
`ffmpeg` (audio/vídeo), `espeak` (voz local para `!voz`; es eSpeak NG), `python`/`python-pip` (para yt-dlp).

Si `pkg` da errores de descarga: `termux-change-repo` (elige otro espejo) y repite.

Instala **yt-dlp** (descargas de YouTube; método de la wiki oficial de yt-dlp para Termux):
```bash
pip install -U "yt-dlp[default]"
```

## 3. Comprueba las versiones
```bash
node --version
npm --version
yt-dlp --version
ffmpeg -version | head -1
command -v espeak-ng espeak
```
- **Node:** lo **probado en esta auditoría** es **22.23.5 en Linux**. El paquete exige **22.12 o superior** o **20.19 o superior**. Si tu Termux trae una versión anterior, actualiza Node antes de instalar.
- No hace falta Node v24.19.0 exacto.
- `command -v espeak-ng espeak` debe mostrar al menos una ruta (si no sale nada, `!voz` avisará pero el bot funcionará).

## 4. Pasa el ZIP a Termux (aquí sí hace falta el permiso de almacenamiento)
Descarga `NEXA_FINAL.zip` en la carpeta *Descargas* del teléfono. Luego:
```bash
termux-setup-storage
```
Android mostrará un aviso: pulsa **Permitir**. Esto **solo** sirve para leer el ZIP desde *Descargas*; Nexa no usa el almacenamiento compartido.
```bash
cp ~/storage/downloads/NEXA_FINAL.zip ~/
cd ~
unzip NEXA_FINAL.zip
cd Nexa
ls
```
Debes ver `index.js`, `package.json`, `INSTALAR_TERMUX.md`… **Trabaja siempre en `~/Nexa`**, nunca en `/sdcard` ni `~/storage/...` (ahí npm y Node no funcionan bien).

## 5. Instala las dependencias (sin tocar el lockfile)
```bash
npm ci --ignore-scripts
```
- `npm ci` instala **exactamente** lo que dice `package-lock.json` y **no lo modifica**. Tarda unos minutos.
- `--ignore-scripts` es **necesario en Termux**: el paquete `ffmpeg-static` intenta descargar un ffmpeg para tu plataforma (`android`), no existe y **hace fallar la instalación** (comprobado simulando la plataforma). Nexa usa el `ffmpeg` que instalaste con `pkg`. Además evita descargar ejecutables externos.
- `sharp` (usado solo opcionalmente por Baileys para miniaturas) **no tiene versión para Android**: es normal y no impide enviar imágenes (la miniatura se omite).
- Si falla por red, repite el comando. Si dice `EACCES`, revisa que estés en `~/Nexa` (sección 4).

## 6. Configura `.env` (Owner)
```bash
cp .env.example .env
nano .env
```
Rellena **solo esto** por ahora (sin comillas, sin espacios):
```
OWNER=570001234567
```
Tu número con código de país, **solo dígitos, sin “+”** (el ejemplo es ficticio). Las claves de IA (`GROQ_KEY`, etc.) son opcionales: déjalas vacías si no las usas.
Guardar en nano: `Ctrl+O`, `Enter`; salir: `Ctrl+X`. En el teclado de Termux, `Ctrl` es la tecla de la fila extra.

**Vincular con código en vez de QR** (recomendado en el móvil, ver sección 8): añade también
```
NEXA_PAIRING_NUMBER=570001234567
```
(el número de la cuenta de WhatsApp que quieres vincular, mismo formato).

No pongas valores en `OWNER_LID`: Nexa traduce número↔LID por sí mismo; lo comprobarás con `!soyowner` (sección 8).

## 7. Comprueba el entorno y ejecuta las pruebas
```bash
node scripts/verificar_entorno.js
```
Verás ✅/⚠️/❌ y **nunca** se muestran valores de tu `.env`. Los ❌ son bloqueos; los ⚠️ son funciones opcionales que faltan.
Pruebas (usan una copia temporal; no tocan tu `.env` ni tu sesión; pueden tardar unos minutos en un móvil):
```bash
npm test
node harness5/test_termux_real.js
node harness5/test_logger_real.js
```
Al final de la primera debe decir `RESULTADO GLOBAL: OK`. Si algún `FAIL` aparece, **cópiame esa línea** (sin números personales).

## 8. Inicia Nexa y vincula WhatsApp
```bash
bash scripts/iniciar_termux.sh
```
(equivale a `npm start` + comprobaciones + `termux-wake-lock` si existe *(sin verificar)*).

**Con código (si pusiste `NEXA_PAIRING_NUMBER`):** aparecerá `🔗 Código de vinculación … XXXX-XXXX`. En WhatsApp (el de esa cuenta):
*Ajustes → Dispositivos vinculados → Vincular dispositivo → «Vincular con el número de teléfono»* y escribe el código. Caduca en pocos minutos; si caduca, detén Nexa (`Ctrl+C`) y vuelve a iniciarlo.
**Con QR (si lo dejaste vacío):** sale un QR en la terminal; solo se puede escanear **desde otro dispositivo** (otro móvil/tablet). Es el método original de Nexa.

Cuando veas `✅ Nexa Completo … activa 👑`, escribe en WhatsApp: `!soyowner` (debe decir *Remitente reconocido: sí*), `!juegos`, `!voz Hola`.
Los códigos 401/440 detienen los reintentos a propósito: si ves *Sesión cerrada*, borra `auth/` (`rm -r auth`) y vincula de nuevo.
Tras vincular, en WhatsApp puedes **quitar el dispositivo antiguo del PC** que se dañó (*Dispositivos vinculados*).

> El puerto 3000 que Nexa abre solo responde el nombre y la versión; si lo quieres cambiar, pon `PORT=3100` (otro libre) en `.env`.

## 9. Detener, segundo plano y logs
- Detener: `Ctrl+C` en Termux.
- Dejarlo en segundo plano: `tmux new -s nexa` → `bash scripts/iniciar_termux.sh` → `Ctrl+B` y luego `D`. Volver: `tmux attach -t nexa`. Cerrar: dentro de tmux `Ctrl+C`, luego `exit`.
- Android puede cerrar Termux para ahorrar batería *(depende del fabricante, sin verificar)*: en Ajustes → Aplicaciones → Termux → Batería, elige «Sin restricciones».
- Logs: `tail -n 40 logs/errores.log`. Un mensaje del bot «Ocurrió un error (ref abc123)» se busca con `grep abc123 logs/errores.log`.
- **No** uses bucles que lo reinicien solos: anularían la política de reconexión.

## 10. Actualizar yt-dlp, mover o volver atrás
- yt-dlp: `pip install -U "yt-dlp[default]"`.
- Copia de tu sesión y datos: `cp -a auth data database backups ~/respaldo-nexa/` (primero `mkdir ~/respaldo-nexa`).
- **Volver a la versión anterior:** conserva los ZIP anteriores. Compara primero `auth/`, `.env`, `data/`, `database/` y `backups/` con tu respaldo operativo. No los sobrescribas con archivos vacíos de otra versión.

## 11. Problemas frecuentes
| Síntoma | Qué hacer |
|---|---|
| `npm ci` falla con *ffmpeg-static … No binary found* | Usaste `npm ci` sin `--ignore-scripts`. Repite: `npm ci --ignore-scripts` |
| `!voz` responde que falta el motor | `pkg install espeak ffmpeg` y reinicia Nexa |
| `!yt` responde «no encuentro yt-dlp» | `pip install -U "yt-dlp[default]"` |
| `Reconectando en 5s … código 408` | Sin Internet; Nexa reintenta (máx. 60 s entre intentos) |
| `EADDRINUSE` / puerto en uso | Pon `PORT=3100` en `.env` |
| Termux se cierra solo | Ajustes de batería (sección 9) + `termux-wake-lock` |
| Cualquier error raro | `node scripts/verificar_entorno.js` y envía su salida (no contiene valores secretos) |
