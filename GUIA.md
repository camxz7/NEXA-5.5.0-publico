# Guía de instalación — Nexa Completo V5

## Requisitos

- Node.js 22.12 o superior (rama 22 recomendada); 20.19 o superior es compatible con el rango del paquete, pero no se probó aquí.
- npm.
- Un número de WhatsApp para la sesión del bot.
- En Windows/Linux, `npm ci` instala `ffmpeg-static`; verifica el binario con `node scripts/verificar_entorno.js`.
- Para `!voz` (texto a voz local, sin IA) instala `espeak-ng` en el sistema (`sudo apt install espeak-ng`).

## Instalación

1. Descomprime el proyecto.
2. Copia `.env.example` a `.env` y agrega solamente tus valores locales.
3. Instala dependencias (Windows/Linux):

   ```bash
   npm ci
   ```

4. Inicia Nexa:

   ```bash
   npm start
   ```

5. Escanea el QR desde WhatsApp → Dispositivos vinculados → Vincular un dispositivo.

La sesión queda en `auth/`; no compartas esa carpeta. Los datos persistentes se guardan en
`data/` y `database/`.
En Windows sigue también `INSTALAR_WINDOWS.md`; en Termux, `INSTALAR_TERMUX.md`.

## Configuración mínima

```env
OWNER=0000000000000
OWNER_LID=000000000000000@lid
ADMIN2=0000000000000
ADMIN2_LID=000000000000000@lid
PORT=3000
```

Las variables de proveedores de IA son opcionales. Si una API no tiene clave, ese
proveedor aparece desactivado y el resto del bot continúa funcionando.

## Cobertura disponible

Las pruebas automatizadas usan Baileys simulado. La conexión y el envío a un WhatsApp real siguen sin verificarse en esta entrega.

- Lógica de eventos y reconexión con Baileys simulado.
- Identificación básica del Owner por número o LID.
- Administración y moderación de grupos.
- Estadísticas, comunidad, juegos y proveedores de IA.
- Persistencia JSON con escrituras atómicas y backups.
- Multimedia local: calculadora y resolución de FFmpeg; conversión con motor de voz simulado.
- Flujo de `!yt URL`, `!video URL` y `!audio URL` simulado. Requiere `yt-dlp` real en `PATH`.

La primera versión se limita a videos públicos de YouTube; no incluye todavía
otras plataformas ni playlists.

## Comandos útiles

- `!menu` y `!ayuda`
- `!ping`, `!uptime`, `!version`
- `!config`, `!stats`, `!grupoinfo`
- `!antilink on`, `!antispam on`, `!antiflood on`
- `!antipalabras on` para activar la lista gestionada con `!palabra agregar/quitar`
- `!calcular: (25 * 4) + 10`
- `!yt https://youtu.be/...`
- `!video https://youtu.be/...`
- `!audio https://youtu.be/...`
- `!debug owner`, `!diagnostico` (Owner)

En grupos, el bot debe ser administrador para ejecutar acciones como expulsar,
borrar mensajes o cambiar la configuración del grupo.

## Seguridad

- No incluyas `.env` en ZIPs ni repositorios.
- No compartas `auth/`, `data/` ni los logs.
- `yt-dlp` debe estar disponible en el entorno y se ejecuta con argumentos
  separados, validación de URL, timeout, límite de duración, límite de tamaño,
  concurrencia limitada y limpieza automática.
- La administración se basa en Owner, administradores del grupo y moderadores
  globales; el acceso no depende de activación comercial.
- `!numero admin` solo publica el valor de `NUMERO_SOPORTE_PUBLICO` si el operador lo configura explícitamente.

## Pruebas

`npm test` ejecuta la batería simulada en una copia temporal sin `.env`, sesiones ni datos operativos. Los resultados y límites de esta entrega están en `RESULTADOS_TESTS.md` junto al ZIP.

## Termux / Android
Ver `INSTALAR_TERMUX.md`. Resumen: `pkg install nodejs-lts ffmpeg espeak python python-pip unzip`, `pip install -U "yt-dlp[default]"`, `npm ci --ignore-scripts`, `node scripts/verificar_entorno.js`, `bash scripts/iniciar_termux.sh`.
