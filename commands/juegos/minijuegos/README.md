# 🎰 Minijuegos futuros — estructura preparada

Esta carpeta está lista para agregar, sin tocar el resto del proyecto:

- `casino.js` — Tragamonedas avanzado, dados de apuesta múltiple
- `blackjack.js` — 21 contra el bot
- `poker.js` — Poker simplificado (1 contra el bot, o entre usuarios del grupo)
- `pesca.js` — Minijuego de pescar con cooldown, vender el pescado por monedas
- `granja.js` — Plantar/cosechar con tiempo de espera, vender cosecha

## Cómo conectar un minijuego nuevo

1. Crea el archivo aquí, ej: `minijuegos/blackjack.js`, exportando `manejar(t, text, msg, from, sender, sock)`.
2. **Usa siempre `economia.js`** (`../economia`) para tocar monedas/xp del
   usuario — nunca leas o escribas el saldo directamente. Así el balance
   nunca queda inconsistente entre trivia, ppt, ruleta y el minijuego nuevo.
   - `economia.getPerfil(sender)` — leer saldo/xp/inventario
   - `economia.sumar(sender, { monedas, xp, partida, acierto })` — premiar
   - `economia.quitar(sender, monedas)` — cobrar una apuesta (devuelve `false` si no alcanza)
3. Si el minijuego necesita guardar estado propio (cartas en mano, inventario
   de pesca, parcelas de la granja...), guárdalo dentro de
   `perfil.inventario.<nombreJuego>` (ya existe ese campo en cada perfil,
   pensado exactamente para esto) en vez de crear un archivo de base de
   datos nuevo.
4. Importa y despacha el nuevo módulo desde `commands/juegos/index.js`,
   siguiendo el mismo patrón `if (t === "!blackjack") { ... return true; }`.
5. Agrega el comando al `MENU_JUEGOS` en `commands/juegos/index.js`.

## Por qué no se construyeron ya

Se pidieron explícitamente como "minijuegos futuros" — la prioridad de
esta versión es dejar el terreno preparado (economía centralizada,
estructura de carpetas, perfil con campo `inventario`) sin inflar el
alcance de esta entrega.
