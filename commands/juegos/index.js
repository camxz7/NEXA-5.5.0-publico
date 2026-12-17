// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 🎮 COMANDOS DE JUEGOS — Nexa Juegos V5
//
// Basado en Nexa Simple V5. Se limita a la lógica de juegos —
// esos sistemas se mantienen exactamente iguales. Este módulo solo
// agrega entretenimiento.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const {
  peliculas, trivias, retos, yonunca, verdades,
  chistes, frases, frasesAmorosas, palabrasJuego,
} = require("./datos");
const economia  = require("./economia");
const sesiones  = require("./sesiones");
const gaming    = require("./gaming");
const { consultarIA } = require("./ia");
const { MENU_JUEGOS } = require("./menu");
const { mencionados, jidNumero } = require("../../utils/helpers");

const { coincide } = require("../../utils/jid");
const { participantesEvento } = require("../../utils/mensajeWhatsApp");
const { identidadChatPrivado } = require("../../utils/chatPrivado");

const MAX_INTENTOS_APUESTA = 3;

function aleatorio(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function normalizar(s) {
  return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

// Función auxiliar para validar y procesar apuestas
function manejarApuesta(sesion, sender, cantidadTexto, economia, send) {
  if (!sesion) {
    return { success: false, message: "❌ Primero inicia un juego con !trivia, !peliculas, !adivina o !palabra." };
  }

  if (sesion.apuesta) {
    return { success: false, message: coincide(sesion.apostador, sender)
      ? "⚠️ Ya apostaste en esta ronda."
      : "⚠️ Ya hay una apuesta en esta ronda." };
  }

  const cantidad = /^\d+$/.test(cantidadTexto) ? Number(cantidadTexto) : 0;
  if (!Number.isSafeInteger(cantidad) || cantidad <= 0 || cantidad > Number.MAX_SAFE_INTEGER / 2) {
    return { success: false, message: "❌ Uso: !apuesta [número]\nEjemplo: !apuesta 50" };
  }

  // quitar() verifica saldo y descuenta en una sola operación síncrona
  if (!economia.quitar(sender, cantidad)) {
    const perfil = economia.getPerfil(sender);
    return { success: false, message: `❌ No tienes suficientes monedas. Tienes *${perfil.monedas}* 🪙.` };
  }

  sesion.apuesta     = cantidad;
  sesion.apostador   = sender;
  sesion.intentos    = 0;
  sesion.maxIntentos = MAX_INTENTOS_APUESTA;
  sesion.liquidada   = false;
  // Si la apuesta vence por el temporizador, avisa al grupo con el mismo mecanismo de envío.
  sesion.alExpirar   = () => { const m = mensajeExpiracion(sesion, true); return send(m.txt, m.opts); };
  return {
    success: true,
    message: `🎰 Apostaste *${cantidad} 🪙* (ya descontadas de tu saldo).\n✍️ Responde con *!responder tu respuesta* — tienes *${MAX_INTENTOS_APUESTA} intentos* (solo cuentan los !responder).\n🏆 Si aciertas recibes *${cantidad * 2} 🪙* (incluye tu apuesta). Si agotas los intentos, te rindes o se acaba el tiempo, *pierdes la apuesta*.`
  };
}

// Función auxiliar para manejar rendición en juegos activos
function manejarRendirse(sesion, sender, economia, jidNumero, send, from) {
  // `sesion` pudo quedar obsoleta si otro evento simultáneo ya la cerró: no liquidar dos veces.
  if (!sesion || sesiones.obtener(from) !== sesion) {
    return { success: false, message: "❌ No hay ningún juego activo." };
  }

  if (sesion.apuesta && !coincide(sesion.apostador, sender)) {
    return { success: false, message: "❌ Solo quien apostó puede rendirse en esta ronda." };
  }

  const resp = sesion.respuesta;
  const apuesta = sesion.apuesta;
  // La apuesta ya se descontó al aceptarla: rendirse = perderla (no se devuelve).
  if (apuesta) { sesion.liquidada = true; sesion.resultado = { tipo: "perdida", motivo: "rendicion" }; }
  sesiones.cerrar(from);

  return {
    success: true,
    message: `🏳️ La respuesta era: *${resp}*${apuesta ? `\n😔 Perdiste ${apuesta} 🪙 apostadas.` : ""}`
  };
}

function esRespuestaCorrecta(sesion, intento) {
  if (sesion.lista === false) return false;
  const normalizado = normalizar(intento);
  const esperado    = normalizar(String(sesion.respuesta));
  return normalizado === esperado;
}

// Paga el acierto (con o sin apuesta) y cierra la sesión. Idempotente para apuestas:
// la sesión se marca liquidada ANTES de pagar y se cierra justo después.
async function resolverAcierto(sesion, from, sender, send) {
  if (sesiones.obtener(from) !== sesion || (sesion.apuesta && sesion.liquidada)) return; // ya resuelta: nunca pagar dos veces
  // Pago total = 2× la apuesta (incluye la devolución; ya se descontó al apostar).
  const premioMonedas = sesion.apuesta ? sesion.apuesta * 2 : 15;
  const premioXp      = sesion.apuesta ? 20 : 10;
  if (sesion.apuesta) { sesion.liquidada = true; sesion.resultado = { tipo: "ganada" }; }
  let resultadoPago;
  try {
    resultadoPago = economia.sumar(sender, {
      monedas: premioMonedas, xp: premioXp, partida: true, acierto: true,
    });
  } catch (e) {
    // Si el pago falló, la apuesta sigue viva para poder reintentar la respuesta.
    if (sesion.apuesta) { sesion.liquidada = false; delete sesion.resultado; }
    throw e;
  }
  const { subioNivel, nivel } = resultadoPago;
  sesiones.cerrar(from);
  let txt = `🎉 ¡Correcto, @${jidNumero(sender)}! +${premioMonedas} 🪙 +${premioXp} XP`;
  if (subioNivel) txt += `\n\n🆙 *¡Subiste a nivel ${nivel}!*`;
  await send(txt, { mentions: [sender] });
}

// Texto del aviso de vencimiento (lo usan el temporizador y la detección por mensaje).
function mensajeExpiracion(sesion, conApuesta) {
  let txt = `⏰ El tiempo se acabó. La respuesta era: *${sesion.respuesta}*`;
  const opts = {};
  if (conApuesta && sesion.apuesta) {
    txt += `\n😔 @${jidNumero(sesion.apostador)} perdió su apuesta de ${sesion.apuesta} 🪙.`;
    opts.mentions = [sesion.apostador];
  }
  return { txt, opts };
}

// Sesión vencida: cierra (liquida la apuesta como pérdida, sin reembolso) y avisa.
async function perderPorExpiracion(sesion, from, send) {
  // Si otra ruta (p. ej. el temporizador) ya cerró esta sesión, no avisar por segunda vez.
  if (sesiones.obtener(from) !== sesion) return;
  const perdida = !!(sesion.apuesta && !sesion.liquidada);
  sesiones.cerrar(from); // liquida la apuesta como pérdida (sin reembolso)
  const m = mensajeExpiracion(sesion, perdida);
  await send(m.txt, m.opts);
}

async function manejar(t, text, msg, from, sender, sock, tienePermiso, isOwner = false) {
  const send = (txt, opts = {}) => sock.sendMessage(from, { text: txt, ...opts });
  const ms   = mencionados(msg);

  // ── RESPUESTA A SESIÓN ACTIVA (trivia/películas/adivina/palabra) ───────
  // Se evalúa primero: si hay una sesión de juego abierta en este chat y
  // el mensaje no es un comando, se interpreta como un intento de respuesta.
  const sesion = sesiones.obtener(from);
  if (sesion && !t.startsWith("!")) {
    if (sesiones.haExpirado(from)) {
      await perderPorExpiracion(sesion, from, send);
      return true;
    }
    // Rondas con apuesta: la conversación normal NUNCA cuenta como intento;
    // solo !responder (ver más abajo) gana o consume intentos.
    if (sesion.apuesta) return false;

    if (esRespuestaCorrecta(sesion, t)) {
      await resolverAcierto(sesion, from, sender, send);
      return true;
    }
    // Si no coincide, dejamos pasar el mensaje (puede ser charla normal del grupo)
    return false;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 🎮 MENÚ DE JUEGOS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (t === "!juegos" || t === "!menujuegos") {
    await send(MENU_JUEGOS);
    return true;
  }

  const fueGaming = await gaming.manejar(t, text, from, sender, sock, tienePermiso);
  if (fueGaming !== false) return true;

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 🎮 JUEGOS CON SESIÓN (trivia, películas, adivina, palabra)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (/^!(?:peliculas|trivia|adivina|palabra|math|memoria|emoji)(?:\s|$)/.test(t)) {
    const activa = sesiones.obtener(from);
    if (activa?.apuesta && !activa.liquidada && !sesiones.haExpirado(from) && !coincide(activa.apostador, sender)) {
      await send("⚠️ Hay una apuesta ajena en curso. Espera a que termine antes de abrir otra ronda.");
      return true;
    }
  }

  if (t === "!peliculas") {
    const p = aleatorio(peliculas);
    sesiones.crear(from, { tipo: "pelicula", respuesta: p.r, pista: `Tiene ${p.r.length} letras y ${p.r.split(" ").length} palabra(s).`, apuesta: null });
    await send(`🎬 *Adivina la película:*\n\n${p.emoji}\n\n_Tienes 90 segundos. Escribe !pista si necesitas ayuda._`);
    return true;
  }

  if (t === "!trivia") {
    const tr = aleatorio(trivias);
    sesiones.crear(from, { tipo: "trivia", respuesta: tr.r, pista: `Empieza con "${tr.r[0].toUpperCase()}" y tiene ${tr.r.length} caracteres.`, apuesta: null });
    await send(`🧠 *Trivia:*\n\n${tr.p}\n\n_Tienes 90 segundos. Escribe !pista si necesitas ayuda._`);
    return true;
  }

  if (t === "!adivina") {
    const num = Math.floor(Math.random() * 50) + 1;
    sesiones.crear(from, { tipo: "adivina", respuesta: String(num), pista: `Está entre ${Math.max(1,num-10)} y ${Math.min(50,num+10)}.`, apuesta: null });
    await send(`🔢 *Adivina el número* (entre 1 y 50)\n\n_Tienes 90 segundos. Escribe !pista si necesitas ayuda._`);
    return true;
  }

  if (t === "!palabra") {
    const palabra = aleatorio(palabrasJuego);
    const oculta = palabra.replace(/[a-z]/gi, "_ ").trim();
    sesiones.crear(from, { tipo: "palabra", respuesta: palabra, pista: `Tiene ${palabra.length} letras y empieza con "${palabra[0].toUpperCase()}".`, apuesta: null });
    await send(`🔤 *Adivina la palabra:*\n\n${oculta}\n\n_Tienes 90 segundos. Escribe !pista si necesitas ayuda._`);
    return true;
  }

  if (t === "!pista") {
    if (!sesion) {
      await send("❌ No hay ningún juego activo. Usa !trivia, !peliculas, !adivina o !palabra.");
      return true;
    }
    await send(`💡 *Pista:* ${sesion.pista}`);
    return true;
  }

  if (t === "!apuesta" || t.startsWith("!apuesta ")) {
    // Sesión vencida pero aún no limpiada por su temporizador: no se acepta la apuesta (no cobrar sin opción de ganar).
    if (sesion && sesiones.obtener(from) === sesion && sesiones.haExpirado(from)) {
      await perderPorExpiracion(sesion, from, send);
      return true;
    }
    if (sesion?.lista === false) { await send("⏳ Espera a que se retire la secuencia antes de apostar."); return true; }
    const cantidadTexto = t.replace(/^!apuesta\s*/, "");
    const resultado = manejarApuesta(sesion, sender, cantidadTexto, economia, send);
    if (!resultado.success) {
      await send(resultado.message);
    } else {
      await send(resultado.message);
    }
    return true;
  }

  // ── !responder <respuesta> — intento explícito en una ronda con apuesta ──
  if (t === "!responder" || t.startsWith("!responder ")) {
    // `sesion` puede estar obsoleta si otro evento (p. ej. el temporizador) ya la cerró.
    if (!sesion || sesiones.obtener(from) !== sesion) { await send("❌ No hay ningún juego activo."); return true; }
    if (!sesion.apuesta) {
      await send("ℹ️ *!responder* solo se usa en rondas con apuesta. En esta ronda escribe la respuesta directamente.");
      return true;
    }
    if (sesiones.haExpirado(from)) { await perderPorExpiracion(sesion, from, send); return true; }
    if (sesion.liquidada) { await send("❌ Esta apuesta ya fue resuelta."); return true; }
    if (!coincide(sender, sesion.apostador)) {
      await send("❌ Solo quien apostó puede responder en esta ronda.");
      return true;
    }
    const intento = text.replace(/^!responder\s*/i, "").trim();
    if (!intento) { await send("❌ Uso: *!responder tu respuesta* (no consume intento)."); return true; }

    if (esRespuestaCorrecta(sesion, intento)) {
      await resolverAcierto(sesion, from, sender, send);
      return true;
    }
    sesion.intentos = (sesion.intentos || 0) + 1;
    const max = sesion.maxIntentos || MAX_INTENTOS_APUESTA;
    if (sesion.intentos >= max) {
      const perdida = sesion.apuesta;
      const resp = sesion.respuesta;
      sesion.liquidada = true;
      sesion.resultado = { tipo: "perdida", motivo: "intentos" };
      sesiones.cerrar(from);
      await send(`❌ Incorrecto. Sin intentos: perdiste tu apuesta de ${perdida} 🪙.\nLa respuesta era: *${resp}*`);
      return true;
    }
    const quedan = max - sesion.intentos;
    await send(`❌ Incorrecto. Te quedan *${quedan}* intento${quedan === 1 ? "" : "s"}.`);
    return true;
  }

  if (t === "!rendirse") {
    const resultado = manejarRendirse(sesion, sender, economia, jidNumero, send, from);
    if (!resultado.success) {
      await send(resultado.message);
    } else {
      await send(resultado.message);
    }
    return true;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 🎮 JUEGOS INSTANTÁNEOS (sin sesión)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (t === "!reto")    { await send(`🎯 *Reto:*\n\n${aleatorio(retos)}`); return true; }
  if (t === "!yonunca") { await send(`🙊 ${aleatorio(yonunca)}`); return true; }
  if (t === "!verdad")  { await send(`🎭 *Verdad:*\n\n${aleatorio(verdades)}`); return true; }
  if (t === "!chiste")  { await send(`😂 ${aleatorio(chistes)}`); return true; }
  if (t === "!frase")   { await send(`✨ ${aleatorio(frases)}`); return true; }
  if (t === "!amor")    { await send(`💕 ${aleatorio(frasesAmorosas)}`); return true; }

  if (t.startsWith("!ship")) {
    if (ms.length < 2) { await send("❌ Uso: !ship @usuario1 @usuario2"); return true; }
    const pct = Math.floor(Math.random() * 101);
    let emoji;
    if      (pct > 85) emoji = "💘 ¡Son el uno para el otro!";
    else if (pct > 60) emoji = "💕 Buena conexión";
    else if (pct > 35) emoji = "🤔 Podría funcionar...";
    else if (pct > 15) emoji = "😬 Difícil...";
    else                emoji = "💔 No hay química.";
    await send(`💘 *Ship:* @${jidNumero(ms[0])} + @${jidNumero(ms[1])}\n📊 Compatibilidad: *${pct}%*\n${emoji}`, { mentions: ms });
    return true;
  }

  if (t.startsWith("!dado")) {
    const partes = t.split(/\s+/);
    const caras  = parseInt(partes[1]) || 6;
    if (caras < 2 || caras > 100) { await send("❌ El dado debe tener entre 2 y 100 caras."); return true; }
    await send(`🎲 Dado de ${caras} caras: *${Math.floor(Math.random() * caras) + 1}*`);
    return true;
  }

  if (t === "!moneda") {
    await send(Math.random() < 0.5 ? "🪙 *Cara*" : "🪙 *Sello*");
    return true;
  }

  if (t.startsWith("!elegir ")) {
    const opciones = text.replace(/^!elegir\s+/i, "").split(",").map(o => o.trim()).filter(Boolean);
    if (opciones.length < 2) { await send("❌ Uso: !elegir opción1, opción2, ...\nEjemplo: !elegir pizza, sushi, hamburguesa"); return true; }
    await send(`🤔 Elijo: *${aleatorio(opciones)}*`);
    return true;
  }

  if (t === "!ppt" || t.startsWith("!ppt ")) {
    const opciones = ["piedra", "papel", "tijera"];
    const elegida   = (t.replace("!ppt", "").trim() || "").toLowerCase();
    if (!opciones.includes(elegida)) { await send("❌ Uso: !ppt piedra/papel/tijera"); return true; }
    const bot = aleatorio(opciones);
    let resultado;
    if (bot === elegida) resultado = "🤝 ¡Empate!";
    else if (
      (elegida === "piedra" && bot === "tijera") ||
      (elegida === "papel"  && bot === "piedra") ||
      (elegida === "tijera" && bot === "papel")
    ) {
      economia.sumar(sender, { monedas: 10, xp: 5, partida: true, acierto: true });
      resultado = "🎉 ¡Ganaste! +10 🪙";
    } else {
      economia.sumar(sender, { partida: true });
      resultado = "😔 Perdiste.";
    }
    const emojis = { piedra: "🪨", papel: "📄", tijera: "✂️" };
    await send(`${emojis[elegida]} vs ${emojis[bot]}\n\nTú: *${elegida}* | Yo: *${bot}*\n\n${resultado}`);
    return true;
  }

  if (t === "!ruleta") {
    const opciones = ["🍒","🍋","🍇","🔔","💎","7️⃣"];
    const r = [aleatorio(opciones), aleatorio(opciones), aleatorio(opciones)];
    const ganó = r[0] === r[1] && r[1] === r[2];
    if (ganó) {
      economia.sumar(sender, { monedas: 100, xp: 15, partida: true, acierto: true });
      await send(`🎰 [ ${r.join(" | ")} ]\n\n🎉 *¡JACKPOT!* +100 🪙`);
    } else {
      economia.sumar(sender, { partida: true });
      await send(`🎰 [ ${r.join(" | ")} ]\n\n😔 Sin suerte esta vez.`);
    }
    return true;
  }

  if (/^!math(?:\s|$)/.test(t)) {
    const dificultad = t.replace("!math", "").trim();
    const max = dificultad === "dificil" ? 100 : dificultad === "media" ? 30 : 10;
    const a = Math.floor(Math.random() * max) + 1;
    const b = Math.floor(Math.random() * max) + 1;
    const ops = ["+", "-", "x"];
    const op  = aleatorio(ops);
    const resultado = op === "+" ? a + b : op === "-" ? a - b : a * b;
    sesiones.crear(from, { tipo: "math", respuesta: String(resultado), pista: "Es una operación matemática simple, ¡usa calculadora si quieres!", apuesta: null });
    await send(`🧮 *Resuelve:*\n\n${a} ${op} ${b} = ?\n\n_Tienes 90 segundos._`);
    return true;
  }

  if (t === "!memoria") {
    const emojisDisponibles = ["🍎","🍌","🍇","🍉","🍓","🍒","🥝","🍑"];
    const secuencia = Array.from({ length: 5 }, () => aleatorio(emojisDisponibles));
    const rondaMemoria = sesiones.crear(from, { tipo: "memoria", respuesta: secuencia.join(""), pista: "Tienes que escribir los emojis exactamente en ese orden, sin espacios.", apuesta: null, lista: false });
    const mostrado = await send("🧠 *Memoriza esta secuencia:*\n\n" + secuencia.join(" ") +
      "\n\n_La retiraré antes de aceptar respuestas._");
    setTimeout(async () => {
      try {
        if (!mostrado?.key) throw new Error("Falta la clave de la secuencia");
        const borrado = await sock.sendMessage(from, { delete: mostrado.key });
        if (!borrado?.key) throw new Error("No se confirmó la solicitud de borrado");
        if (sesiones.obtener(from) !== rondaMemoria) return;
        rondaMemoria.lista = true;
        await send("✍️ *¡Ahora escribe la secuencia!* (los emojis, sin espacios)");
      } catch {
        if (sesiones.obtener(from) !== rondaMemoria) return;
        sesiones.cerrar(from);
        try { await send("❌ No pude retirar la secuencia. Ronda cancelada, sin premio."); } catch {}
      }
    }, 10000);
    return true;
  }

  if (t === "!emoji") {
    const p = aleatorio(peliculas);
    sesiones.crear(from, { tipo: "emoji", respuesta: p.r, pista: `Tiene ${p.r.length} letras.`, apuesta: null });
    await send(`🎭 *¿Qué representa esto?*\n\n${p.emoji}\n\n_Tienes 90 segundos. Escribe !pista si necesitas ayuda._`);
    return true;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 💰 ECONOMÍA: monedas, experiencia, niveles, ranking
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (t === "!coins" || t === "!puntos") {
    const p = economia.getPerfil(sender);
    await send(`🪙 *Tus monedas:* ${p.monedas}\n✨ XP: ${p.xp} (Nivel ${economia.calcularNivel(p.xp)})`);
    return true;
  }

  if (t === "!perfil" || t === "!estadisticas") {
    const p = economia.getPerfil(sender);
    const nivel = economia.calcularNivel(p.xp);
    const xpSiguiente = Math.round(economia.xpParaNivel(nivel + 1));
    const precision = p.partidas > 0 ? Math.round((p.aciertos / p.partidas) * 100) : 0;
    await send(
  `📊 *Perfil de @${jidNumero(sender)}*

  🏆 Nivel: *${nivel}* (${p.xp}/${xpSiguiente} XP)
  🪙 Monedas: *${p.monedas}*
  🎮 Partidas: *${p.partidas}*
  ✅ Aciertos: *${p.aciertos}*
  🎯 Precisión: *${precision}%*
  🔥 Racha daily: *${p.racha} día(s)*`,
      { mentions: [sender] }
    );
    return true;
  }

  if (t === "!rank" || t === "!top" || t === "!ranking") {
    let miembros = [];
    if (from.endsWith("@g.us")) {
      try {
        const meta = await sock.groupMetadata(from);
        miembros = participantesEvento(meta.participants);
      } catch {}
    } else if (identidadChatPrivado(from, sender)) miembros = [sender];
    const top = economia.ranking(10, "monedas", miembros);
    if (!top.length) { await send("📭 Aún no hay monedas registradas. ¡Juega para ganar!"); return true; }
    const medallas = ["🥇","🥈","🥉","4️⃣","5️⃣","6️⃣","7️⃣","8️⃣","9️⃣","🔟"];
    let txt = "🏆 *Top 10 — Ranking de monedas:*\n\n";
    top.forEach(([id, p], i) => {
      txt += `${medallas[i]} *${coincide(id, sender) ? "Tú" : "@" + jidNumero(id)}* — ${p.monedas} 🪙 (Nivel ${economia.calcularNivel(p.xp)})\n`;
    });
    await send(txt, { mentions: top.map(([id]) => id).filter((id) => !coincide(id, sender)) });
    return true;
  }

  if (t === "!daily") {
    const r = economia.reclamarDaily(sender);
    await send(r.msg);
    return true;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // 💕 AMOR Y RELACIONES (con IA opcional)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (t.startsWith("!iaamorosa:")) {
    const consulta = text.replace(/^!iaamorosa:/i, "").trim();
    if (!consulta) { await send("❌ Uso: !iaamorosa: [tu situación o duda]"); return true; }
    await send("💕 Pensando un consejo...");
    const resp = await consultarIA(consulta,
      "Eres Nexa, una IA experta en relaciones. Responde en español con calidez y empatía. Da consejos sanos que promuevan el respeto y la comunicación. Máximo 150 palabras.", sender, isOwner);
    await send(`💌 *Consejo de amor:*\n\n${resp}`);
    return true;
  }

  if (t.startsWith("!consejoamistad")) {
    const contexto = text.replace(/^!consejoamistad\s*/i, "").trim();
    await send("🤝 Pensando un consejo...");
    const prompt = contexto
      ? `Dame un consejo de amistad sobre esta situación: ${contexto}`
      : "Dame un consejo práctico sobre cómo ser mejor amigo/a y mantener amistades duraderas.";
    const resp = await consultarIA(prompt,
      "Eres Nexa, una IA experta en relaciones de amistad. Responde en español, con calidez, brevedad y emojis. Máximo 120 palabras.", sender, isOwner);
    await send(`🤝 *Consejo de amistad:*\n\n${resp}`);
    return true;
  }

  if (t === "!mensajecrush") {
    await send("💘 Generando mensaje...");
    const resp = await consultarIA(
      "Genera un mensaje corto (máximo 3 líneas), dulce y original para enviarle a un crush. Que sea sincero y no demasiado cursi.",
      "Eres Nexa. Generas mensajes originales para mandarle a un crush. Solo el mensaje, en español, sin explicaciones.", sender, isOwner
    );
    await send(`💘 *Para tu crush:*\n\n${resp}`);
    return true;
  }

  if (t === "!reconciliar") {
    await send("🕊️ Pensando un consejo...");
    const resp = await consultarIA(
      "Dame un consejo breve y empático sobre cómo reconciliarse con alguien tras una pelea, promoviendo la comunicación honesta.",
      "Eres Nexa. Das consejos de reconciliación en español, cortos, empáticos y que nunca promuevan presión o manipulación.", sender, isOwner
    );
    await send(`🕊️ *Consejo de reconciliación:*\n\n${resp}`);
    return true;
  }

  if (t.startsWith("!dedicatoria")) {
    const frase = aleatorio(frasesAmorosas);
    if (ms.length) await send(`💌 Para @${jidNumero(ms[0])}:\n\n${frase}`, { mentions: ms });
    else            await send(`💌 ${frase}`);
    return true;
  }

  return false;
}

module.exports = { manejar };