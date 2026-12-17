const path = require("path");
const { jidNumero } = require("../../utils/helpers");
const { leerJson, esObjeto, escribirJsonAtomico } = require("../../utils/jsonSeguro");

const DATA_DIR = path.join(__dirname, "..", "..", "database");
const ARCH = path.join(DATA_DIR, "gaming.json");

function validarGaming(db) {
  return esObjeto(db) && Object.values(db).every((g) => esObjeto(g) &&
    ["torneos", "eventos", "horarios"].every((k) => g[k] === undefined || Array.isArray(g[k])) &&
    ["clanes", "escuadras"].every((k) => g[k] === undefined || esObjeto(g[k])));
}

function leer() { return leerJson(ARCH, () => ({}), validarGaming); }

function guardar(data) { escribirJsonAtomico(ARCH, data); }

function grupo(db, groupId) {
  return db[groupId] = { clanes: {}, torneos: [], eventos: [], escuadras: {}, horarios: [], ...db[groupId] };
}

function partes(text, cmd) {
  return text.replace(new RegExp(`^${cmd}\\s*`, "i"), "").split("|").map(p => p.trim()).filter(Boolean);
}

function nombreReservado(nombre) {
  const valor = nombre.normalize("NFKC").toLowerCase();
  return Object.hasOwn(Object.prototype, valor) || ["__proto__", "constructor", "prototype"].includes(valor);
}

function listarMapa(titulo, mapa, vacio) {
  const entradas = Object.entries(mapa);
  if (!entradas.length) return vacio;
  return `*${titulo}*\n\n` + entradas.map(([nombre, data], i) => {
    const miembros = data.miembros || [];
    return `${i + 1}. *${nombre}* (${miembros.length})\n   Lider: ${data.lider ? jidNumero(data.lider) : "sin lider"}`;
  }).join("\n");
}

async function manejar(t, text, from, sender, sock, tienePermiso) {
  const send = txt => sock.sendMessage(from, { text: txt });
  if (!from.endsWith("@g.us")) {
    if (["!clanes", "!torneos", "!eventosgaming", "!escuadras", "!horarios"].includes(t)) {
      await send("Estos comandos estan pensados para grupos gaming.");
      return true;
    }
    return false;
  }

  const db = leer();
  const g = grupo(db, from);

  if (t === "!gaming" || t === "!menugaming") {
    await send(`*Nexa Gaming*

*Clanes*
- !clan crear nombre
- !clan unirme nombre
- !clanes

*Torneos*
- !torneo crear nombre | fecha | premio
- !torneos

*Eventos y horarios*
- !evento crear titulo | fecha | detalle
- !eventosgaming
- !horario agregar actividad | hora
- !horarios

*Escuadras*
- !escuadra crear nombre
- !escuadra unirme nombre
- !escuadras`);
    return true;
  }

  if (t.startsWith("!clan crear")) {
    if (!tienePermiso) { await send("Solo admins o moderadores pueden crear clanes."); return true; }
    const nombre = text.replace(/^!clan crear\s*/i, "").trim();
    if (!nombre) { await send("Uso: !clan crear nombre"); return true; }
    if (nombreReservado(nombre)) { await send("Nombre reservado."); return true; }
    if (Object.hasOwn(g.clanes, nombre)) { await send("Ese clan ya existe."); return true; }
    g.clanes[nombre] = { lider: sender, miembros: [sender], creadoEn: new Date().toISOString() };
    guardar(db);
    await send(`Clan creado: *${nombre}*\nLider: ${jidNumero(sender)}`);
    return true;
  }

  if (t.startsWith("!clan unirme")) {
    const nombre = text.replace(/^!clan unirme\s*/i, "").trim();
    const clan = Object.hasOwn(g.clanes, nombre) ? g.clanes[nombre] : null;
    if (!clan) { await send("No encontre ese clan. Revisa !clanes."); return true; }
    if (!clan.miembros.includes(sender)) clan.miembros.push(sender);
    guardar(db);
    await send(`Te uniste al clan *${nombre}*.`);
    return true;
  }

  if (t === "!clanes") {
    await send(listarMapa("Clanes del grupo", g.clanes, "No hay clanes. Crea uno con !clan crear nombre"));
    return true;
  }

  if (t.startsWith("!torneo crear")) {
    if (!tienePermiso) { await send("Solo admins o moderadores pueden crear torneos."); return true; }
    const [nombre, fecha = "por definir", premio = "sin premio"] = partes(text, "!torneo crear");
    if (!nombre) { await send("Uso: !torneo crear nombre | fecha | premio"); return true; }
    g.torneos.push({ nombre, fecha, premio, creador: sender, creadoEn: new Date().toISOString() });
    guardar(db);
    await send(`Torneo creado: *${nombre}*\nFecha: ${fecha}\nPremio: ${premio}`);
    return true;
  }

  if (t === "!torneos") {
    if (!g.torneos.length) { await send("No hay torneos registrados."); return true; }
    await send("*Torneos activos*\n\n" + g.torneos.map((x, i) => `${i + 1}. *${x.nombre}*\n   Fecha: ${x.fecha}\n   Premio: ${x.premio}`).join("\n"));
    return true;
  }

  if (t.startsWith("!evento crear")) {
    if (!tienePermiso) { await send("Solo admins o moderadores pueden crear eventos."); return true; }
    const [titulo, fecha = "por definir", detalle = "sin detalle"] = partes(text, "!evento crear");
    if (!titulo) { await send("Uso: !evento crear titulo | fecha | detalle"); return true; }
    g.eventos.push({ titulo, fecha, detalle, creador: sender, creadoEn: new Date().toISOString() });
    guardar(db);
    await send(`Evento creado: *${titulo}*\nFecha: ${fecha}\nDetalle: ${detalle}`);
    return true;
  }

  if (t === "!eventosgaming") {
    if (!g.eventos.length) { await send("No hay eventos gaming registrados."); return true; }
    await send("*Eventos gaming*\n\n" + g.eventos.map((x, i) => `${i + 1}. *${x.titulo}*\n   Fecha: ${x.fecha}\n   ${x.detalle}`).join("\n"));
    return true;
  }

  if (t.startsWith("!escuadra crear")) {
    const nombre = text.replace(/^!escuadra crear\s*/i, "").trim();
    if (!nombre) { await send("Uso: !escuadra crear nombre"); return true; }
    if (nombreReservado(nombre)) { await send("Nombre reservado."); return true; }
    if (Object.hasOwn(g.escuadras, nombre)) { await send("Esa escuadra ya existe."); return true; }
    g.escuadras[nombre] = { lider: sender, miembros: [sender], creadoEn: new Date().toISOString() };
    guardar(db);
    await send(`Escuadra creada: *${nombre}*`);
    return true;
  }

  if (t.startsWith("!escuadra unirme")) {
    const nombre = text.replace(/^!escuadra unirme\s*/i, "").trim();
    const escuadra = Object.hasOwn(g.escuadras, nombre) ? g.escuadras[nombre] : null;
    if (!escuadra) { await send("No encontre esa escuadra. Revisa !escuadras."); return true; }
    if (!escuadra.miembros.includes(sender)) escuadra.miembros.push(sender);
    guardar(db);
    await send(`Te uniste a la escuadra *${nombre}*.`);
    return true;
  }

  if (t === "!escuadras") {
    await send(listarMapa("Escuadras del grupo", g.escuadras, "No hay escuadras. Crea una con !escuadra crear nombre"));
    return true;
  }

  if (t.startsWith("!horario agregar")) {
    if (!tienePermiso) { await send("Solo admins o moderadores pueden agregar horarios."); return true; }
    const [actividad, hora = "por definir"] = partes(text, "!horario agregar");
    if (!actividad) { await send("Uso: !horario agregar actividad | hora"); return true; }
    g.horarios.push({ actividad, hora, creador: sender });
    guardar(db);
    await send(`Horario agregado: *${actividad}* - ${hora}`);
    return true;
  }

  if (t === "!horarios") {
    if (!g.horarios.length) { await send("No hay horarios registrados."); return true; }
    await send("*Horarios gaming*\n\n" + g.horarios.map((x, i) => `${i + 1}. *${x.actividad}* - ${x.hora}`).join("\n"));
    return true;
  }

  return false;
}

module.exports = { manejar, validarGaming };
