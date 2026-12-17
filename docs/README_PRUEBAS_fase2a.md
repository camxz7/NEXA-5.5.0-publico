# Nexa v5.0.0 — build de pruebas: Fase 2A + diagnóstico Owner + `!debug admin` enmascarado

> Documento histórico de una fase anterior. Para la entrega actual, consulta `RESULTADOS_TESTS.md` junto a `NEXA_FINAL.zip`.

**Nombre del paquete:** `nexa-clean-fase2a-owner-diag-debugadmin.zip`
**Base:** `nexa-clean-fase2a.zip` (MD5 `fe4daa55fcef4d0a4aabbadd451be7eb`, sin modificar).
**Parches integrados, en este orden:** 1) `owner-diag.diff`  2) `debug-admin-mask.diff` (depende del 1).

> **Estado de verificación:** todo lo verificado aquí es **simulado** (stubs de Baileys, **Node v22.22.2**).
> **No** se ha probado WhatsApp real, ni Baileys 7.0.0-rc14 real, ni Node v24.19.0. Esas comprobaciones son las que
> se hacen con este paquete.

## 1. Qué contiene (y qué no)
Incluye la reconexión de la Fase 2A (sin cambios respecto a la base: backoff 5-10-20-40-60-60 s, tope 60 s; los códigos
401 y 440 no reintentan), el diagnóstico Owner y el enmascarado de `!debug admin`. **No** incluye el parche del menú de
juegos. No contiene `.env`, credenciales, sesiones (`auth`), `node_modules`, logs ni datos operativos.

### Archivos modificados respecto a la base
- `utils/jid.js` — `resolverPN` registra la causa de cada fallo de resolución (sin identificadores, con anti-spam) y expone
  `estadoResolucion`/`sanitizarMensaje`. **La lógica de resolución no cambió.**
- `middlewares/owner.js` — añade `estadoConfig()` (solo booleanos); elimina `debugOwner` (mostraba el remitente crudo).
  La autorización no cambió.
- `commands/owner/index.js` — `!soyowner`, `!debug owner` y `!debug permisos` van antes del guard de Owner y solo informan;
  `!debug admin` muestra `Sender: oculto (tipo PN|LID|desconocido)` en lugar del JID. El control de acceso es el original.
### Archivos añadidos
- `utils/diagnosticoOwner.js` — respuesta del diagnóstico (límite de 10 s por remitente).
- `scripts/diagnostico_owner.js` — diagnóstico LOCAL de variables y `owners.json` (no imprime valores).
- `harness5/` — arnés de pruebas: `test_owner.js` (nuevo), `test_fase1.js`, `test_fase1b.js`, `test_reconexion.js`, `stubs/` y
  su `README.md` (los del arnés original, sin modificar).
- `README_PRUEBAS.md` — este archivo.

## 2. Qué hacen los comandos de diagnóstico
`!soyowner`, `!debug owner`, `!debug permisos` (cualquier usuario que pase los filtros normales del bot) informan solo de:
remitente reconocido (Owner/Admin2/no), tipo de identificador, mapeo PN/LID disponible, OWNER y OWNER_LID configurados
(sí/no) y, solo a quien ya es Owner/Admin2, ADMIN2 configurado. No muestran JID, teléfonos ni longitudes; no conceden
permisos, no cambian roles ni configuración y no abren ningún comando privilegiado. Los logs `PN/LID: <causa>` van
sanitizados (sin JID ni números largos).
**Filtros que pueden impedir la respuesta** (probados): usuario baneado (solo por lectura), bot apagado, modo
mantenimiento (responde el aviso de mantenimiento), grupo solo-admins para no-admins, usuario silenciado, y antiflood/
antispam (estos dos solo por lectura). El Owner reconocido no está sujeto a la protección.

## 3. Resultados de pruebas (reales, simuladas)
Entorno: copia separada, stubs del arnés, base reiniciada según `harness5/README.md`, **Node v22.22.2**.

| Prueba | Ejecutadas | Aprobadas | Fallidas |
|---|---|---|---|
| `test_fase1.js` | 12 | 12 | 0 |
| `test_fase1b.js` | 101 | 101 | 0 |
| `test_reconexion.js` | 31 | 31 | 0 |
| `test_owner.js` | 73 | 73 | 0 |
| `node --check` (62 archivos `.js`, con pruebas y arnés) | 62 | 62 | 0 |

`test_owner.js` cubre: Owner PN y variantes de formato, no coincidentes, sender vacío/mal formado, LID con y sin mapeo,
fallos de `groupMetadata`/`lidMapping`, sin Owner configurado, ADMIN2 distinto de Owner, ausencia de privilegios vía
diagnóstico, ausencia de identificadores en respuestas/logs/consola, filtros del bot, y `!debug admin` enmascarado con
control de acceso intacto (chat privado: `❌ Solo en grupos.`).
Mutaciones deliberadas (detección de fallos de las propias pruebas) se hicieron en las etapas anteriores, sobre las copias
de trabajo; no se repitieron sobre este paquete.

## 4. FALLO CONOCIDO, NO CORREGIDO: menú `!juegos` / `!menujuegos`
`commands/juegos/index.js:165` usa `MENU_JUEGOS`, que no está definido ni importado. Ambos comandos responden
`❌ Ocurrió un error. Intenta de nuevo.` (comprobado con una sonda directa en la copia de pruebas).
**`test_fase1b.js` NO lo detecta:** T17d solo cuenta un envío y pasa (`PASS T17d`) aunque el log muestre
`Error procesando comando MENU_JUEGOS is not defined`. Existe un parche separado (`fix-menu-juegos.diff`) que **no** está
integrado aquí por indicación del propietario.

## 5. Limitaciones y pendientes
- Sin evidencia de Baileys 7 real: resolución PN/LID, `groupMetadata`, `signalRepository.lidMapping`.
- Sin Node v24.19.0 ni `npm ci` real (no hubo red en el entorno de pruebas).
- No incluidos (otras etapas): moderación con `status: 403`, persistencia que puede sobrescribir con datos vacíos, ciclo de
  vida/puerto HTTP, eventos tardíos de sockets, `!modlogs`, `!debug grupo` (vuelca configuración del grupo).
- Observado, no corregido: `resolverPN` puede llamar a `groupMetadata` más de una vez por mensaje de un LID no mapeado.

## 6. Instalación en Linux con Node v24.19.0 (sin asumir PM2, Docker ni systemd)
```
mkdir nexa-clean && unzip nexa-clean-fase2a-owner-diag-debugadmin.zip -d nexa-clean && cd nexa-clean
node --version            # debe mostrar v24.19.0
npm ci                    # usa package-lock.json; descarga dependencias (requiere red)
cp .env.example .env      # edita .env con tus valores; NO lo compartas
node scripts/diagnostico_owner.js   # revisa OWNER/OWNER_LID/ADMIN2 sin mostrar valores
npm start                 # = node index.js ; la primera vez pide vincular con QR
```
Pruebas simuladas (opcional, en una COPIA desechable, nunca sobre la instalación con tu sesión):
```
cp -r nexa-clean nexa-clean-test && cd nexa-clean-test
mkdir -p node_modules && cp -r harness5/stubs/. node_modules/ && cp harness5/test_*.js .
rm -rf data logs; echo '{}' > database/economia.json; rm -f database/groups.json database/stats.json
node test_fase1.js; node test_fase1b.js; node test_reconexion.js; node test_owner.js
```
En WhatsApp real prueba `!soyowner` en privado y en grupo, y `!debug admin` en un grupo (como Owner).
Para ver Baileys/PN-LID reales envía: salida de `npm ls @whiskeysockets/baileys`, la respuesta de `!soyowner` y las líneas
`PN/LID:` de `logs/errores.log` (ya sanitizadas).

## 7. Reversión
- Volver al base: restaura `nexa-clean-fase2a.zip`.
- O revertir los parches sobre este árbol (desde su raíz): `patch -R -E -p1 < owner-diag-debugadmin-acumulado.diff`.

