// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🎮 MENÚ DE JUEGOS — texto de !juegos y !menujuegos
//
// Solo lista comandos que existen en commands/juegos/index.js y gaming.js.
// harness5/test_juegos.js compara este texto con los comandos implementados:
// si añades o quitas un comando de juegos, actualiza este menú y esa prueba.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const MENU_JUEGOS = `🎮 *JUEGOS DE NEXA*

🧩 *Rondas con respuesta* (90 s)
• !trivia — pregunta de cultura general
• !peliculas — adivina la película por emojis
• !emoji — ¿qué representan estos emojis?
• !adivina — número entre 1 y 50
• !palabra — adivina la palabra
• !math [media|dificil] — operación matemática
• !memoria — repite la secuencia de emojis
• !pista — ayuda en la ronda activa
• !rendirse — mostrar la respuesta y terminar

🎰 *Apuestas* (sobre una ronda activa)
• !apuesta [monedas] — apuesta en la ronda
• !responder [respuesta] — tu intento (3 intentos)
Aciertas = recibes el doble. Si agotas los intentos, te rindes o se acaba el tiempo, pierdes lo apostado (sin reembolso).

🎲 *Rápidos*
• !ppt piedra|papel|tijera • !ruleta
• !dado [caras] • !moneda • !elegir a, b, c
• !ship @usuario1 @usuario2
• !reto • !verdad • !yonunca
• !chiste • !frase

💕 *Amor y amistad*
• !amor • !dedicatoria [@usuario]
• !iaamorosa: [situación] • !consejoamistad
• !mensajecrush • !reconciliar
_(los comandos con IA requieren una clave de IA en el .env)_

💰 *Economía*
• !perfil (!estadisticas) • !coins (!puntos)
• !rank (!top, !ranking) • !daily

🛡️ *Gaming* (grupos)
• !gaming — clanes, torneos, escuadras y horarios

_Escribe !menu para ver todos los comandos de Nexa._`;

module.exports = { MENU_JUEGOS };
