# Arnés de pruebas de Nexa v5.0.0

Desde la raíz del proyecto, ejecuta `npm test` en Windows, Linux o Termux.
`harness5/ejecutar_pruebas.js` crea una copia temporal, instala los stubs locales de Baileys y demás módulos,
ejecuta diez suites y comprueba la sintaxis JavaScript. Nunca copia `.env*`, sesiones, datos operativos,
logs, respaldos ni la configuración real de Owner. El wrapper `ejecutar_pruebas.sh` llama al mismo ejecutor.

`test_voz.js` usa un motor de voz simulado; la conversión real con FFmpeg se omite si el binario no existe.
`test_termux.js` simula Android. `test_termux_real.js` y `test_logger_real.js` usan paquetes reales instalados,
pero tampoco se conectan a WhatsApp. No se ha probado el bot en un WhatsApp ni en Termux reales.

Para guardar la salida completa: define `SALIDA` con una carpeta externa y ejecuta `npm test`.
