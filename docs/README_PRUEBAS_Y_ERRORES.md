# Nexa V5 · Bitácora de pruebas y errores

Usa este archivo para retomar el trabajo con otra IA con acceso autorizado. El [README principal](../README.md) conserva el historial previo y los enlaces al PR. Esta bitácora separa problemas verificados de hipótesis. Añadir fecha, versión, entorno, evidencia, qué cambió y qué queda por hacer. No publicar cookies, números, QR ni credenciales.

## Estado al iniciar esta bitácora

| Área | Verificado | Pendiente |
| --- | --- | --- |
| Menú | el mantenedor confirmó que el resumen por secciones se muestra en WhatsApp. | Ningún fallo nuevo reportado. |
| WhatsApp | Tras aviso 515 de Baileys al vincular, el candidato se reconectó en unos 11 s. | Confirmar `OWNER` en el candidato antes de probar cookies. |
| Voces | Render generó Ogg Opus mono con las cuatro selecciones Piper y dos voces clásicas. | Una prueba de envío real por cada voz no está documentada. |
| YouTube en Render | `!video`, ref. `0205b3`: `YTDLP_AUTENTICACION` durante metadatos, `modo=anonimo`. No se presentó ninguna cookie y no hubo error TLS en esa línea. | `!soyowner` y `!ytestado` en privado; luego probar con un video autorizado. |
| Cookies | yt-dlp 2026.11.23 y Nexa aceptaron Netscape LF/CRLF con archivos sintéticos; se rechazaron JSON y SQLite. | La validez de la sesión real no está confirmada. |

## 2026-12-05 UTC · Consulta real de YouTube sin descargar

- **Entorno:** computadora de prueba, no el contenedor de Render. Binario `yt-dlp 2026.11.23`, mismo pin que Nexa, con SHA-256 comprobado. Consulta de un video público sin cookies ni descarga. El entorno no tenía Deno disponible, a diferencia del Dockerfile de Nexa.
- **Conexión inicial:** el sitio respondió HTTP 200 con curl. La primera consulta de yt-dlp falló con `CERTIFICATE_VERIFY_FAILED` por una cadena no confiable en el entorno de prueba.
- **Repetición:** con el almacén de confianza del sistema y sin desactivar TLS, yt-dlp llegó a YouTube. YouTube respondió `Sign in to confirm you’re not a bot`; no devolvió metadatos completos. También apareció una advertencia por falta de motor JavaScript en el entorno de prueba.
- **Render:** la consulta de logs no mostró un intento posterior al fallo anónimo ya documentado. No se verificó un error TLS en Render; el error observado allí fue autenticación requerida sin cookies. No se modificó Render ni se probó la sesión privada.

## 2026-12-05 UTC · ¿Son obligatorias las cookies?

- La suite `test_ytdlp_cookies` pasó 25 comprobaciones. Con el extractor simulado aceptando el acceso público, `!yt`, `!video` y `!audio` completaron sus flujos sin `--cookies` cuando no se configuró ningún archivo. Otra prueba verificó que un reto de inicio de sesión en modo anónimo se registra como `YTDLP_AUTENTICACION`, no como un archivo inválido.
- **Conclusión:** Nexa y yt-dlp no exigen cookies en todos los casos. En la consulta real documentada arriba, fue YouTube el que exigió inicio de sesión. No hay un requisito de cookies que quitar del código, y omitirlas otra vez no resuelve ese intento. No se cambiaron código, configuración ni despliegue.

## 2026-12-05 UTC · Revisión de MP3 y navegación del menú

- `!audio URL` elige `bestaudio/best` antes de descargar, convierte a MP3 a 128 kbps y envía el archivo como audio normal de WhatsApp, no como nota de voz. El archivo se elimina al terminar o fallar el envío. Por defecto: máximo 10 minutos y 50 MiB. 
- **Prueba real de conversión:** con yt-dlp 2026.11.23 (hash verificado) y FFmpeg, un archivo AAC sintético servido en loopback se convirtió en MP3 de 128 000 bps y 3,06 s, comprobado con ffprobe. yt-dlp retiró el original. No se usaron cookies ni una canción real de YouTube. Las suites simuladas de cookies y temporales aprobaron 29 comprobaciones.
- **Render:** el último fallo observado sigue siendo `YTDLP_AUTENTICACION` en la consulta anónima. El audio local correcto no prueba que YouTube acepte la sesión ni que WhatsApp reciba una canción real. Probar desde el chat privado del Owner con un enlace autorizado.
- **Menú:** `nexa` y `!menu` agrupan los accesos en dos filas por apartado; `!menu canciones` abre Multimedia, donde se distinguen descargas y notas de voz. Se preservaron los permisos y los límites. El cambio de menú no se desplegó en Render.

## 2026-12-05 UTC · Opciones gratuitas para la IA de texto

- El valor por defecto de Nexa para Groq sigue siendo `llama-3.3-70b-versatile`; [Groq indica que lo retiró](https://console.groq.com/docs/deprecations). Si el propietario ya configuró `GROQ_MODEL`, el valor del entorno tiene prioridad. Primer cambio recomendado: probar `openai/gpt-oss-20b` para respuestas cortas o `openai/gpt-oss-120b` como alternativa de mayor capacidad. Los [límites publicados de Groq](https://console.groq.com/docs/rate-limits) incluyen 30 solicitudes/minuto, 1000/día y límites de tokens para ambos en el plan gratuito.
- [Gemini 3.5 Flash-Lite](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite): ya tenemos integración Gemini. Existe un nivel sin cargo; Google indica que puede usar datos de ese nivel para mejorar sus productos. Usarlo para pruebas no sensibles, no como respaldo automático de texto privado.
- [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) ofrece 10 000 unidades de cómputo por día en Workers Free. [Qwen3 30B A3B](https://developers.cloudflare.com/workers-ai/models/qwen3-30b-a3b-fp8/) permite una integración REST con clave y modelo fijo. Evaluar español, tiempos y política de datos antes de habilitarlo.
- [OpenRouter Free](https://openrouter.ai/collections/free-models) documenta modelos `:free` con un máximo inicial de 50 solicitudes al día; las opciones y políticas de proveedor pueden variar. Solo lo consideraría como opción manual de pruebas.
- No se hicieron llamadas con credenciales ni se agregó o activó ningún proveedor en esta revisión. Antes de integrar un respaldo, probar con texto sintético y definir qué mensajes pueden enviarse a terceros.

## 2026-12-05 UTC · Comprobación de configuración antes de vincular

- El candidato sigue en `ab650c6`. En los logs consultados, el último fallo de YouTube es `YTDLP_AUTENTICACION` en modo anónimo: no demuestra rechazo de cookies.
- El arranque del candidato actualizado emitirá una línea `NEXA_YOUTUBE_CONFIG` con tres estados: si hay Owner configurado, si el archivo está ausente/no es legible/tiene formato inválido/es válido y que la sesión no se ha probado. No registra teléfonos, contenido ni rutas, no crea copias, no contacta a YouTube y no espera que WhatsApp se vincule.
- Un formato válido no confirma sesión válida ni identidad de WhatsApp reconocida. Si falta Owner, configurar el número remitente; si el archivo falla, corregir Secret Files y la ruta. Si ambos están listos y YouTube todavía rechaza la sesión, renovar solo cookies propias de YouTube siguiendo la guía oficial. No omitir las restricciones de grupo ni usar cookies de terceros.
- Render Free no ofrece una consola SSH para lanzar una consulta autenticada dentro del candidato. La prueba real puede hacerse desde un equipo propio con una copia privada y un video autorizado, sin WhatsApp, o tras vincular con el Owner verificado. Como alternativa para contenido propio, descargar la fuente desde YouTube Studio y convertirla localmente. No se aplicaron cambios a Render ni se leyó el archivo real durante esta revisión.
- Pasaron 50 comprobaciones de arranque/cierre y cookies con datos ficticios. La revisión oficial de versiones confirmó que `2026.11.23` seguía siendo la última versión estable disponible.

## 2026-12-05 UTC · Despliegue del diagnóstico y URL del monitor

- Render confirmó el candidato activo con `1ac54d8`, sin tocar el servicio principal. [`/healthz`](https://tu-servicio.example.invalid/healthz) respondió HTTP 200 y la ruta principal devolvió HTTP 503 por falta de vinculación de WhatsApp. Para un monitor HTTP de UptimeRobot que mida solo el proceso web, usar `/healthz`; el monitor lo configura el mantenedor.
- El registro de arranque `NEXA_YOUTUBE_CONFIG` informó `owner=no_configurado`, `archivo=formato_invalido` y `sesion=no_probada`. Ese resultado distingue un archivo legible que no pasó la validación de un rechazo remoto de YouTube. Pendiente registrar el Owner en el candidato y sustituir el archivo mediante Secret Files; no se inspeccionaron las cookies ni se cambió ninguna variable.

## 2026-12-05 UTC · Servicio principal y horas de Render

- El servicio principal seguía desplegado con `c36d68e`, pero la ruta principal devolvió HTTP 503 e indicó que WhatsApp no estaba conectado. Sus logs contenían solicitudes de vinculación. La causa de la desvinculación no se confirmó. El hallazgo corresponde al principal, no al candidato. No se reinició, redesplegó ni vinculó ningún servicio.
- El principal y el candidato comparten el cupo de 750 horas mensuales de su workspace en [Render Free](https://render.com/docs/free#free-instance-hours). No mantener los dos despiertos continuamente con monitores. Se avisó a el mantenedor; no se cambiaron los monitores.

## 2026-12-05 UTC · Reauditoría previa al próximo servicio principal

- **Dependencias:** actualizadas y fijadas en el lockfile: [Baileys 7.0.2](https://github.com/WhiskeySockets/Baileys/releases/tag/v7.0.2) (versión estable de seguridad), libsignal 6.0.1 y [Sharp 0.35.6](https://github.com/lovell/sharp/releases/tag/v0.35.6). Los mínimos de dotenv y ffmpeg-static coinciden con las versiones que ya usaba el lockfile. La instalación limpia y `npm audit --omit=dev` terminaron con cero avisos; importación real, sesión Baileys sintética y pruebas básicas de imagen/FFmpeg pasaron. No hubo vinculación real.
- **Groq:** reemplazado el predeterminado retirado por `openai/gpt-oss-20b` según la [guía de migración](https://console.groq.com/docs/deprecations) y la [API de razonamiento](https://console.groq.com/docs/reasoning). `GROQ_MODEL` sigue teniendo prioridad; quien tenga el identificador retirado escrito en su entorno debe cambiarlo. Validación con respuesta simulada; no se usaron claves reales ni se agregó otro proveedor.
- **Media:** si el MP3 ya se entregó, un fallo del aviso posterior queda registrado sin decir al usuario que falló el archivo. También se bloquea el doble procesamiento del mismo ID entre enlaces cortos, normales y formatos equivalentes, sin cambiar los límites.
- **Verificación:** 718 comprobaciones exitosas y una omitida. El flujo de la imagen candidata ahora se activa también al cambiar el manifiesto o el lockfile. Pendiente una prueba real con un solo servicio: `/healthz`, vinculación, reconocimiento Owner, `!audio` autorizado y una llamada de IA de prueba. El estado de YouTube y la prueba real de vinculación no se dieron por resueltos.
- **Mejoras siguientes:** migrar el adaptador `fluent-ffmpeg` (deprecado) en un cambio aislado y conservar las pruebas de audio; mantener el chequeo de salud separado de la sesión de WhatsApp; diseñar persistencia de sesión antes de depender de Render Free para un bot permanente. No se creó ni desplegó un nuevo principal.

## 2026-12-05 UTC · Voces más naturales y verificación previa a Render

- Docker pasa a [Piper 1.9.0](https://github.com/OHF-Voice/piper1-gpl/releases/tag/v1.9.0), con dependencias y archivos verificados por SHA-256. Los modelos no cambiaron. En Docker, `!voz texto` usa CarlFM por defecto, la opción Piper de menor consumo entre las probadas. David, Bruno y Luna siguen disponibles por nombre. `!voz: texto` reserva eSpeak para quien lo elija; también es el respaldo si falta el modelo o binario predeterminado. Si alguien elige un nombre explícito y falta, Nexa avisa en lugar de sustituirlo.
- Se compararon alternativas: [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) tiene variante española pero aumentaría los componentes; [sherpa-onnx con Davefx](https://k2-fsa.github.io/sherpa/onnx/tts/all/Spanish/vits-piper-es_ES-davefx-medium.html) usa los mismos pesos, no otra voz; [Marcia](https://huggingface.co/bookbot/OptiSpeech-ConvNext-TTS-es-CO-Marcia-v1) es una opción colombiana para un piloto aparte, no un reemplazo directo del motor. No se añadieron esos modelos.
- Instalación de Piper con Python 3.11 y arquitectura del candidato verificada, con los tres modelos y cuatro salidas Ogg Opus mono. La prueba del comando con Node 22.23.5, Piper y FFmpeg reales y WhatsApp simulado pasó para CarlFM y David, incluido borrado de temporales. La suite de Nexa pasó con 722 comprobaciones y una omitida. El Dockerfile ahora corre la prueba del comando sin red durante el build; la imagen completa y vinculación real aún no se probaron aquí.
- `yt-dlp` y Deno conservan sus versiones estables comprobadas. Próximo ciclo, fuera del alcance de V5: QR local, traducción y metadatos/enlaces de Spotify sin descargar audio de Spotify (la [API de Spotify](https://developer.spotify.com/documentation/web-api/reference/get-track) no autoriza esa descarga). No se creó, actualizó ni borró un servicio de Render con este cambio.

## 2026-12-05 UTC · Separación de versiones


## 2026-12-05 21:53 UTC · Un solo servicio activo para Nexa 5.0.0

- Tras la limpieza del workspace se verificó que quedaba un solo servicio. Se reutilizó el candidato gratuito con Docker y despliegue automático desactivado; no se creó un servicio para 5.5.0.
- Se configuró `OWNER` en Render sin modificar las otras variables ni copiar archivos secretos. El despliegue de `a8d620b` quedó `live`; una petición a `/healthz` respondió HTTP 200. La ruta comprueba el proceso web, no WhatsApp.
- Diagnóstico de arranque: `owner=configurado`, `archivo=formato_invalido`, `sesion=no_probada`. No se observaron registros de aplicación de nivel error en la consulta inicial. El archivo no pasó la validación local, por lo que aún no se puede atribuir el fallo a la cuenta o a YouTube.
- Pendiente: vincular WhatsApp, confirmar `!soyowner` y `!ytestado` en privado, reemplazar el archivo secreto por un Netscape válido de YouTube y probar `!audio` con contenido autorizado. No compartir códigos de vinculación, números ni cookies en esta bitácora.
