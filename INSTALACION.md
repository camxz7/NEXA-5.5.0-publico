# Instalar Nexa 5.5.0

Nexa es un bot no oficial para WhatsApp. Usa un número que controles y una sola instancia por sesión. Los comandos básicos no necesitan claves de IA; cada persona configura sus propios proveedores si quiere usarlos.

## 1. Prepara el proyecto

Clona este repositorio con Git o descarga el ZIP desde **Code → Download ZIP**, extráelo y abre la carpeta que contiene `package.json`.

```sh
git clone https://github.com/camxz7/NEXA-5.5.0-publico.git
cd NEXA-5.5.0-publico
```

 No mezcles archivos de 5.0.0 y 5.5.0. Usa una versión mantenida de [Node.js](https://nodejs.org/en/download), por ejemplo Node.js 22 LTS (mínimo 22.12 dentro de esa rama). Comprueba con `node --version` y `npm --version`.

| Plataforma | Desde la carpeta del proyecto |
|---|---|
| Linux | Instala Git y Node.js. Ejecuta `cp .env.example .env` y `npm ci`. Para multimedia, instala FFmpeg con el gestor de tu distribución; en Debian/Ubuntu, `sudo apt install ffmpeg`. |
| macOS | Instala Node.js y ejecuta `cp .env.example .env` y `npm ci`. Si usas [Homebrew](https://brew.sh/), `brew install ffmpeg yt-dlp` habilita las herramientas multimedia. |
| Windows | Instala Node.js y, en PowerShell, ejecuta `Copy-Item .env.example .env` y `npm.cmd ci`. Para multimedia, instala [FFmpeg](https://ffmpeg.org/download.html) y [yt-dlp](https://github.com/yt-dlp/yt-dlp#installation), y verifica que estén en el PATH. |
| Termux | Instala [Termux desde un canal oficial](https://github.com/termux/termux-app#installation) y guarda el proyecto bajo `$HOME`, no en el almacenamiento compartido. Ejecuta `pkg update`, `pkg install git nodejs-lts ffmpeg`, `cp .env.example .env` y `npm ci --ignore-scripts`. El FFmpeg de Termux sustituye al binario de npm. Consulta [la guía detallada de Termux](INSTALAR_TERMUX.md). |
| Servidor | En un VPS Linux con disco persistente, sigue los pasos de Linux. La primera vez inicia en una terminal privada (por ejemplo, por SSH); luego usa el supervisor de procesos de tu sistema, con una sola instancia y el directorio del proyecto como directorio de trabajo. |

## 2. Configura tu propia instancia

- Edita **solo tu copia local de `.env`**. `OWNER` es opcional para probar los comandos públicos; para las funciones del propietario, introduce tu número con código de país y solo dígitos. Deja en blanco los campos que no uses.
- Para el primer arranque, deja `NEXA_PAIRING_NUMBER` vacío si prefieres el QR. Si prefieres código de vinculación, pon tu número en ese campo y sigue lo que indique la terminal. Nunca compartas el QR o el código.
- Para IA, añade únicamente las claves de tus proveedores a sus campos `*_KEY`. Para multimedia comprueba `ffmpeg -version` y `yt-dlp --version`; si no están en el PATH, configura `FFMPEG_BIN` y `YTDLP_BIN` con las rutas correctas. Las voces locales requieren un motor compatible; no son necesarias para arrancar.
- No subas `.env`, `auth/`, copias de seguridad, cookies, bases de datos de uso ni registros. No pegues credenciales en issues. Mantén tus archivos de estado fuera de copias públicas.

## 3. Arranca y vincula

En Linux, macOS y Termux ejecuta `npm start`. En PowerShell puedes usar `npm.cmd start`. Para QR, abre WhatsApp → **Dispositivos vinculados** → **Vincular un dispositivo** y escanea el que muestra la terminal. Cuando esté conectado, prueba `!ping` y `!menu`. Si el repositorio incluye funciones experimentales, compruébalas primero con un número de pruebas.

Para diagnóstico local: `node scripts/verificar_entorno.js` y `npm test` (en PowerShell: `npm.cmd test`). En Termux, los comandos que dependan de binarios nativos pueden requerir pasos adicionales. No hace falta un token para ejecutar el conjunto local de pruebas.

## 4. Notas para hosting administrado

El bot mantiene una conexión de larga duración, así que no lo despliegues como función que termina después de cada petición. El repositorio incluye un `Dockerfile`; puedes crear un servicio Docker desde tu propia copia. Configura las variables en el panel del proveedor, usa el `PORT` que este asigne y configura la comprobación HTTP en `/healthz`. Una respuesta saludable no sustituye comprobar la vinculación por WhatsApp.

Con Docker, persiste como mínimo `/app/auth` y `/app/data` si quieres conservar la sesión y los datos de uso. No montes una carpeta vacía encima de `/app` o `/app/database`: ocultaría parte del código. Revisa los permisos de escritura del usuario del contenedor. Si usas el Dockerfile, no sobreescribas las rutas de herramientas que trae la imagen salvo que también hayas instalado tus propias herramientas. Vincula desde registros de acceso privado y conserva la sesión fuera del repositorio.

Los servicios con almacenamiento efímero pueden perder la vinculación al reiniciarse; por ejemplo, [Render gratuito no conserva el sistema de archivos local](https://render.com/docs/free#ephemeral-filesystem). Para una instancia permanente, usa almacenamiento persistente o un VPS. Esta guía no crea servicios ni habilita planes de pago.
