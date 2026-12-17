const { redactar } = require("../../utils/redactar");
const { manejarDifusion } = require("../comunidad/difusion");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { createHash } = require("crypto");
const dbm = require("../../database/dbManager");
const { esOwnerAsync } = require("../../middlewares/owner");
const { esAdmin } = require("../../utils/adminCache");
const { identidadChatPrivado } = require("../../utils/chatPrivado");
const { diagnosticar } = require("../../utils/diagnosticoOwner");
const { estadoResolucion } = require("../../utils/jid");
const { ownerEnPrivado, AVISO_PRIVADO, limiteRegistros } = require("../../utils/operacionPrivada");

const PROJECT_ROOT = path.join(__dirname, "..", "..");
const RUTAS_BLOQUEADAS = ["auth", "node_modules", ".env", ".env.save", ".git", "data", "database", "backups", "logs"];
const LIMITE_ARCHIVO = 200 * 1024;
const realpath = fs.realpathSync.native || fs.realpathSync;
// SHA-256 del texto revisado (saltos LF). Volver a revisar antes de autorizar una edición.
const ARCHIVOS_PERMITIDOS = [
  ["GUIA.md", "77cb79b0856ebe9e386f80134d2a56b8d100d905a1306729ec35c7e2950023a2"],
  ["INSTALAR_WINDOWS.md", "24de500a5d4d30c362cd2d28aa081afdef44d99db0c501d9b93628ca7303435f"],
  ["commands/multimedia/ffmpeg.js", "e4c780aa943631492d74f306d9fc5c3b2f497b37ed75f9fb32af5476e9a20f07"],
  ["utils/plataforma.js", "9ba2ec793710e0cc9e9bef2904d596545c4af42bb2cfd688861a4a36c1f7b12b"],
];
const botActivoRef = { activo: true };
let mantenimiento = false;

function getMantenimiento() {
  return mantenimiento;
}

function archivoRegularPermitido(stat) {
  return stat.isFile() && stat.nlink === 1n && stat.size <= BigInt(LIMITE_ARCHIVO);
}

function leerArchivoPermitido(entrada) {
  const normalizada = entrada?.replace(/\\/g, "/");
  const permitido = ARCHIVOS_PERMITIDOS.find(([nombre]) => nombre === normalizada);
  if (!permitido) return null;

  const [nombre, hash] = permitido;
  const partes = nombre.split("/");
  const raiz = realpath(PROJECT_ROOT);
  let directorio = raiz;
  for (const parte of partes.slice(0, -1)) {
    directorio = path.join(directorio, parte);
    if (!fs.lstatSync(directorio).isDirectory()) return null;
  }

  const ruta = path.join(raiz, ...partes);
  const previo = fs.lstatSync(ruta, { bigint: true });
  if (!archivoRegularPermitido(previo) || realpath(ruta) !== ruta) return null;

  // Verificar y leer el mismo descriptor. O_NOFOLLOW protege el último
  // componente en plataformas que lo ofrecen.
  const { O_RDONLY, O_NOFOLLOW = 0, O_NONBLOCK = 0 } = fs.constants;
  const fd = fs.openSync(ruta, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  try {
    const abierto = fs.fstatSync(fd, { bigint: true });
    if (!archivoRegularPermitido(abierto) || abierto.dev !== previo.dev || abierto.ino !== previo.ino) return null;

    const bytes = Buffer.alloc(LIMITE_ARCHIVO + 1);
    let total = 0;
    while (total < bytes.length) {
      const leidos = fs.readSync(fd, bytes, total, bytes.length - total, null);
      if (leidos === 0) break;
      total += leidos;
    }
    if (total > LIMITE_ARCHIVO) return null;

    // Validar los bytes completos antes de mostrar la vista previa.
    const contenido = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
      .decode(bytes.subarray(0, total)).replace(/\r\n/g, "\n");
    if (createHash("sha256").update(contenido).digest("hex") !== hash) return null;
    return { nombre, contenido };
  } finally {
    fs.closeSync(fd);
  }
}

function lineasDeLog(nombre, limite) {
  try {
    const archivo = path.join(PROJECT_ROOT, "logs", nombre);
    return redactar(fs.readFileSync(archivo, "utf8").trim().split("\n").slice(-limite).join("\n")).slice(-14000);
  } catch {
    return "";
  }
}

async function manejar(t, text, from, sender, sock, isOwner) {
  const send = (txt) => sock.sendMessage(from, { text: txt });

  // Diagnóstico de identidad: disponible para cualquier remitente, solo informa
  // (ver utils/diagnosticoOwner.js). Va ANTES del guard de Owner a propósito, para
  // poder diagnosticar justo el caso en que el creador no es reconocido. No concede permisos.
  if (/^!(soyowner|debug\s+(owner|permisos))$/.test(t)) {
    const txt = await diagnosticar(sock, sender, from, isOwner);
    if (txt) await send(txt);
    return true;
  }

  if (!isOwner) return false;

  const operativo = /^!(?:panel|rendimiento|diagnostico|apis|errores|eventos|salirdelgrupo|entrar|archivos|tree)(?:\s|$)|^!debug\s+grupo(?:\s|$)/.test(t);
  if (operativo && !await ownerEnPrivado(sock, from, sender, isOwner)) return send(AVISO_PRIVADO);

  if (t === "!panel") {
    const grupos = dbm.todosLosGrupos();
    return send(
      `👑 *PANEL DE NEXA*\n\n` +
      `Estado: ${mantenimiento ? "🟡 Mantenimiento" : "🟢 Online"}\n` +
      `Bot: ${botActivoRef.activo ? "🟢 Activo" : "🔴 Apagado"}\n` +
      `Grupos registrados: *${Object.keys(grupos).length}*\n` +
      `Versión: *${require("../../config/config").VERSION}*\n\n` +
      `!diagnostico · !rendimiento · !archivos`
    );
  }

  if (t === "!apagar") {
    botActivoRef.activo = false;
    return send("🔴 Sistema apagado. El Owner conserva el acceso.");
  }
  if (t === "!encender") {
    botActivoRef.activo = true;
    return send("🟢 Sistema encendido.");
  }

  if (t.startsWith("!mantenimiento")) {
    const opcion = t.replace("!mantenimiento", "").trim();
    if (opcion === "on") mantenimiento = true;
    else if (opcion === "off") mantenimiento = false;
    else return send(`🟡 Mantenimiento: ${mantenimiento ? "🟢 Activo" : "🔴 Inactivo"}\nUso: !mantenimiento on/off`);
    return send(`🟡 Mantenimiento ${mantenimiento ? "activado" : "desactivado"}.`);
  }

  if (t === "!rendimiento") {
    const memoria = process.memoryUsage();
    return send(
      `⚙️ *Rendimiento*\n\n` +
      `🧮 Núcleos: ${os.cpus().length}\n` +
      `💾 Heap: ${Math.round(memoria.heapUsed / 1024 / 1024)}MB / ${Math.round(memoria.heapTotal / 1024 / 1024)}MB\n` +
      `📦 RSS: ${Math.round(memoria.rss / 1024 / 1024)}MB\n` +
      `⏱️ Uptime: ${Math.floor(process.uptime())}s`
    );
  }

  if (t === "!diagnostico") {
    const grupos = dbm.todosLosGrupos();
    let conexion = "🟡 Sin usuario";
    try {
      if (sock?.user) conexion = `🟢 Conectado (${sock.user.id?.split(":")[0] || "WhatsApp"})`;
    } catch {}
    return send(
      `🩺 *Diagnóstico de Nexa*\n\n` +
      `🤖 Bot: ${botActivoRef.activo ? "🟢 Activo" : "🔴 Apagado"}\n` +
      `🟡 Mantenimiento: ${mantenimiento ? "Sí" : "No"}\n` +
      `📡 Conexión: ${conexion}\n` +
      `🌐 Grupos: ${Object.keys(grupos).length}\n` +
      `💾 RAM: ${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)}MB\n` +
      `🟢 Node: ${process.version}`
    );
  }

  if (t === "!apis") {
    return send(`📡 *Estado de conexión WhatsApp*\n\n${sock?.user ? "🟢 Conectado" : "🟡 Sin sesión activa"}`);
  }

  if (/^!errores(?:\s|$)/.test(t)) {
    const n = limiteRegistros(t.slice("!errores".length).trim(), 10);
    return send(lineasDeLog("errores.log", n) || "✅ Sin errores registrados todavía.");
  }
  if (/^!eventos(?:\s|$)/.test(t)) {
    const n = limiteRegistros(t.slice("!eventos".length).trim());
    return send(lineasDeLog("acciones.log", n) || "📭 Sin eventos registrados todavía.");
  }

  if (t === "!infogrupo") {
    if (!from.endsWith("@g.us")) return send("❌ Solo en grupos.");
    try {
      const meta = await sock.groupMetadata(from);
      return send(`ℹ️ *Info del grupo*\n\n📛 Nombre: ${meta.subject}\n🆔 ID: \`${from}\`\n👥 Participantes: ${meta.participants.length}\n👑 Admins: ${meta.participants.filter((p) => p.admin).length}`);
    } catch {
      return send("❌ No pude obtener la información del grupo.");
    }
  }

  if (t.startsWith("!salirdelgrupo ")) {
    const gid = text.replace(/^!salirdelgrupo\s+/i, "").trim();
    try {
      await sock.groupLeave(gid);
      return send(`✅ Salí del grupo: \`${gid}\``);
    } catch {
      return send("❌ No pude salir de ese grupo.");
    }
  }

  if (t.startsWith("!entrar ")) {
    const codigo = text.replace(/^!entrar\s+/i, "").trim().split("/").pop();
    try {
      await sock.groupAcceptInvite(codigo);
      return send("✅ Me uní al grupo.");
    } catch {
      return send("❌ No pude unirme. Verifica el enlace.");
    }
  }

  if (/^!anuncioall(?:\s|$)/.test(t)) {
    return manejarDifusion(t, text, from, sender, sock, "anuncioall");
  }

  if (t.startsWith("!debug")) {
    const sub = t.replace("!debug", "").trim();
    if (/^grupo(?:\s|$)/.test(sub)) {
      const id = sub.split(/\s+/)[1];
      if (!id) return send("❌ Uso: !debug grupo <id>");
      const registrados = dbm.todosLosGrupos();
      if (!id.endsWith("@g.us") || !Object.hasOwn(registrados, id)) return send("❌ Grupo no registrado.");
      return send(`🔍 *Debug grupo*\n\n\`\`\`${JSON.stringify(registrados[id], null, 2).slice(0, 1800)}\`\`\``);
    }
    if (sub === "admin") {
      if (!from.endsWith("@g.us")) return send("❌ Solo en grupos.");
      return send(`🔍 *Debug admin*\n\n¿Eres admin?: ${await esAdmin(sock, from, sender) ? "✅ Sí" : "❌ No"}\nSender: oculto (tipo ${estadoResolucion(sender).tipo})`);
    }
  }

  if (t === "!archivos" || t === "!tree") {
    const listar = (dir, prefijo = "", profundidad = 0) => {
      if (profundidad > 2) return "";
      let salida = "";
      let items;
      try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return ""; }
      for (const item of items.filter((i) => !RUTAS_BLOQUEADAS.includes(i.name) && !i.name.startsWith(".")).slice(0, 30)) {
        salida += `${prefijo}${item.isDirectory() ? "📁" : "📄"} ${item.name}\n`;
        if (item.isDirectory()) salida += listar(path.join(dir, item.name), `${prefijo}  `, profundidad + 1);
      }
      return salida;
    };
    return send(`🗂️ *Estructura del proyecto:*\n\n\`\`\`${listar(PROJECT_ROOT).slice(0, 3500)}\`\`\``);
  }

  if (/^!verarchivo(?:\s|$)/.test(t)) {
    if (typeof from === "string" && from.endsWith("@g.us")) {
      return send("Usa este comando en tu chat privado con Nexa.");
    }
    const identidad = identidadChatPrivado(from, sender);
    if (!identidad) return true;

    // El permiso del despacho puede considerar el chat de origen. Aquí
    // se verifica también el remitente por sí solo antes de leer archivos.
    try {
      if (!await esOwnerAsync(sock, identidad, null)) return false;
    } catch {
      return false;
    }

    let archivo;
    try {
      const argumento = /^!verarchivo(?:[ \t]+([^\r\n]*))?$/i.exec(text.trimStart())?.[1];
      archivo = leerArchivoPermitido(argumento);
    } catch {}
    if (!archivo) return send("❌ Ruta no permitida.");
    return send(`📄 *${archivo.nombre}*\n\n\`\`\`${archivo.contenido.slice(0, 3500)}\`\`\``);
  }

  return false;
}

module.exports = { manejar, getMantenimiento, botActivoRef };
