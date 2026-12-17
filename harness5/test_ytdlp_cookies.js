const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const cp = require("node:child_process");

process.env.OWNER = "100";
process.env.ADMIN2 = "200";
const owner = "100@s.whatsapp.net";
const admin2 = "200@s.whatsapp.net";
const url = "https://youtu.be/aaaaaaaaaaa";
const marca = "VALOR_SINTETICO_NO_REGISTRAR";
const cabecera = "# Netscape HTTP Cookie File\r\n";
const cookie = `#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t0\tNEXA_PRUEBA\t${marca}\r\n`;
const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "nexa-cookies-prueba-"));
const origen = path.join(tmp, "cookies de prueba.txt");
const llamadas = [];
const logs = [];
const casos = [];
const caso = (nombre, prueba) => casos.push({ nombre, prueba });
let simular;

cp.spawn = (_bin, args, opciones) => {
  const archivo = args.includes("--cookies") ? args[args.indexOf("--cookies") + 1] : undefined;
  const llamada = { args, archivo, metadata: args.includes("--dump-single-json"), ...opciones };
  llamadas.push(llamada);
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => queueMicrotask(() => child.emit("close", null));
  queueMicrotask(() => simular(llamada, child));
  return child;
};

const cfg = require("./config/config");
const logger = require("./utils/logger");
logger.error = (...args) => logs.push(args);
const { manejar } = require("./commands/multimedia");
const { informarYoutubeAlArrancar } = require("./commands/multimedia/estadoYoutube");
const { descargarMedia, limpiarDescarga, estadoDescargas } = require("./commands/multimedia/downloader");
const { DOWNLOADS_DIR } = require("./commands/multimedia/utils");
const { detenerProcesosMultimedia } = require("./utils/procesosMultimedia");

function exito(llamada, child) {
  if (llamada.archivo) {
    llamada.contenido = fs.readFileSync(llamada.archivo, "utf8");
    llamada.modo = fs.statSync(llamada.archivo).mode & 0o777;
    llamada.modoDir = fs.statSync(path.dirname(llamada.archivo)).mode & 0o777;
  }
  if (llamada.metadata) {
    if (llamada.archivo) fs.appendFileSync(llamada.archivo, "# actualizado por el hijo\n");
    child.stdout.emit("data", Buffer.from(JSON.stringify({ duration: 2, id: "prueba", webpage_url: llamada.args.at(-1) })));
  } else {
    const ext = llamada.args.includes("--audio-format") ? ".mp3" : ".mp4";
    fs.writeFileSync(path.join(llamada.cwd, "resultado" + ext), "multimedia sintético");
  }
  child.emit("close", 0);
}

function diagnostico(texto, codigo = 1) {
  return (_llamada, child) => {
    child.stderr.emit("data", Buffer.from(`${texto} ${marca} ${origen} SUPERFICIE_PRIVADA`));
    child.emit("close", codigo);
  };
}

async function comando(nombre, { from = owner, sender = from, isOwner = true, lidMapping, alEnviar } = {}) {
  const mensajes = [];
  const sock = {
    signalRepository: { lidMapping },
    sendMessage: async (_chat, mensaje) => { mensajes.push(mensaje); alEnviar?.(mensaje); },
  };
  const texto = nombre === "ytestado" ? "!ytestado" : `!${nombre} ${url}`;
  assert.equal(await manejar(texto, texto, {}, from, sender, sock, isOwner), true);
  return mensajes;
}

function sinFiltraciones(mensajes = []) {
  assert.doesNotMatch(JSON.stringify({ mensajes, logs }), /VALOR_SINTETICO|cookies de prueba|\.yt-dlp-|SUPERFICIE_PRIVADA/);
  assert.ok(logs.every((args) => args.length === 1));
}

caso("sin configuración, !yt, !video y !audio conservan el modo anónimo y sus opciones", async () => {
  cfg.YTDLP_COOKIES_FILE = "";
  for (const nombre of ["yt", "video", "audio"]) {
    const mensajes = await comando(nombre);
    assert.ok(mensajes.some((m) => nombre === "audio" ? m.audio : m.video));
  }
  assert.equal(llamadas.length, 6);
  assert.ok(llamadas.every((i) => !i.archivo && i.shell === false && i.args.includes("--ignore-config") &&
    i.args.includes("--no-playlist") && !i.args.includes("--extractor-args")));
});

caso("Owner en privado usa una copia escribible de modo privado y la retira antes de enviar", async () => {
  const mensajes = await comando("audio", { alEnviar: (m) => {
    if (m.audio) {
      assert.equal(fs.existsSync(llamadas[0].archivo), false);
      assert.equal(fs.readFileSync(m.audio.url, "utf8"), "multimedia sintético");
    }
  } });
  assert.ok(mensajes.some((m) => m.audio));
  const [meta, descarga] = llamadas;
  assert.ok(meta.metadata && !descarga.metadata);
  assert.equal(meta.archivo, descarga.archivo);
  assert.notEqual(meta.archivo, origen);
  assert.equal(meta.contenido, cabecera + cookie);
  assert.ok(descarga.contenido.includes("# actualizado por el hijo"));
  assert.equal(fs.readFileSync(origen, "utf8"), cabecera + cookie);
  assert.ok(llamadas.every((i) => !i.args.includes("--extractor-args") && !i.args.includes("--no-warnings") &&
    i.args.includes("--ignore-config") && i.args.includes("--no-cache-dir") && i.args.includes("--no-plugin-dirs")));
  if (process.platform !== "win32") {
    assert.equal(meta.modo, 0o600);
    assert.equal(meta.modoDir, 0o700);
  }
  sinFiltraciones(mensajes);
});

caso("Admin2, Owner en grupo, remitente distinto y LID sin equivalencia no leen cookies", async () => {
  cfg.YTDLP_COOKIES_FILE = path.join(tmp, "inexistente.txt");
  for (const identidad of [{ from: admin2, isOwner: false }, { from: admin2 },
    { from: "100@g.us", sender: owner }, { from: owner, sender: admin2 }, { from: "100@lid" }]) {
    assert.ok((await comando("yt", identidad)).some((m) => m.video));
  }
  assert.equal(llamadas.length, 10);
  assert.ok(llamadas.every((i) => !i.archivo));
});

caso("un LID con equivalencia verificada usa cookies en su chat privado", async () => {
  const mensajes = await comando("video", { from: "501@lid", lidMapping: { getPNForLID: async () => owner } });
  assert.ok(mensajes.some((m) => m.video));
  assert.equal(llamadas.filter((i) => i.archivo).length, 2);
});

caso("archivo ausente, ruta relativa, directorio y enlace simbólico se rechazan antes de ejecutar", async () => {
  const rutas = [path.join(tmp, "inexistente.txt"), "cookies-relativas.txt", tmp];
  if (process.platform !== "win32") {
    const enlace = path.join(tmp, "enlace.txt");
    fs.symlinkSync(origen, enlace);
    rutas.push(enlace);
  }
  for (const ruta of rutas) {
    cfg.YTDLP_COOKIES_FILE = ruta;
    const mensajes = await comando("video");
    assert.match(mensajes.at(-1).text, /Revisa su formato y permisos/);
  }
  assert.equal(llamadas.length, 0);
  assert.equal(logs.length, rutas.length);
  assert.ok(logs.every(([linea]) => /etapa=preparar_cookies .*código=YTDLP_COOKIES_ARCHIVO/.test(linea)));
});

caso("formato inválido, dominio ajeno o exceso de 1 MiB se rechazan", async () => {
  const ruta = path.join(tmp, "invalido.txt");
  cfg.YTDLP_COOKIES_FILE = ruta;
  for (const contenido of [cabecera, marca, cabecera + cookie.replace(".youtube.com", ".otro.invalid"),
    cabecera + cookie.replace(".youtube.com", ".youtube.com.otro.invalid"),
    cabecera + cookie.replace("\t/\t", "\t\t"), Buffer.alloc(1024 * 1024 + 1, "x")]) {
    fs.writeFileSync(ruta, contenido, { mode: 0o600 });
    await assert.rejects(descargarMedia(url, { usarCookies: true }), { code: "YTDLP_COOKIES_FORMATO" });
  }
  assert.equal(llamadas.length, 0);
  sinFiltraciones();
});

caso("exportación de navegador Netscape LF o CRLF se acepta; JSON, SQLite y exportación mixta se rechazan", async () => {
  const ruta = path.join(tmp, "exportacion-sintetica.txt");
  cfg.YTDLP_COOKIES_FILE = ruta;
  for (const contenido of [
    "# HTTP Cookie File\n" + cookie.replace(/\r\n/g, "\n"),
    cabecera + cookie + "www.youtube.com\tFALSE\t/\tTRUE\t0\tPRUEBA\tsintetica\r\n",
  ]) {
    fs.writeFileSync(ruta, contenido, { mode: 0o600 });
    const mensajes = await comando("yt");
    assert.ok(mensajes.some((m) => m.video));
  }
  const antes = llamadas.length;
  for (const contenido of [
    JSON.stringify([{ domain: ".youtube.com", name: "NEXA_PRUEBA", value: "sintetico" }]),
    Buffer.from("SQLite format 3\0"),
    cabecera + cookie + cookie.replace(".youtube.com", ".otro.invalid"),
  ]) {
    fs.writeFileSync(ruta, contenido, { mode: 0o600 });
    const mensajes = await comando("yt");
    assert.match(mensajes.at(-1).text, /formato y permisos/);
  }
  assert.equal(llamadas.length, antes);
});

caso("se normaliza el BOM UTF-8 de un export Netscape sin tocar el original", async () => {
  const ruta = path.join(tmp, "con-bom.txt");
  fs.writeFileSync(ruta, "\ufeff" + cabecera + cookie, { mode: 0o600 });
  cfg.YTDLP_COOKIES_FILE = ruta;
  const mensajes = await comando("yt");
  assert.ok(mensajes.some((m) => m.video));
  assert.equal(llamadas[0].contenido, cabecera + cookie);
  assert.equal(fs.readFileSync(ruta, "utf8"), "\ufeff" + cabecera + cookie);
});

caso("una cookie local de lectura pública se rechaza en POSIX", async () => {
  if (process.platform === "win32") return "Windows requiere verificar ACL";
  const ruta = path.join(tmp, "expuesta.txt");
  fs.writeFileSync(ruta, cabecera + cookie, { mode: 0o644 });
  cfg.YTDLP_COOKIES_FILE = ruta;
  await assert.rejects(descargarMedia(url, { usarCookies: true }), { code: "YTDLP_COOKIES_ARCHIVO" });
  assert.equal(llamadas.length, 0);
});

caso("la configuración Android histórica vuelve a los clientes predeterminados y los ajustes explícitos se respetan", () => {
  for (const [valor, esperado] of [["youtube:player_client=android,formats=missing_pot", ""], ["youtube:lang=es", "youtube:lang=es"]]) {
    const prueba = cp.spawnSync(process.execPath, ["-e", "process.stdout.write(require('./config/config').YTDLP_EXTRACTOR_ARGS)"], {
      encoding: "utf8", env: { ...process.env, YTDLP_EXTRACTOR_ARGS: valor },
    });
    assert.equal(prueba.status, 0, prueba.stderr);
    assert.equal(prueba.stdout, esperado);
  }
});

caso("yt-dlp recibe PATH y certificados del sistema, sin variables de aplicación o de proxy", async () => {
  const cambios = { YTDLP_COOKIES_FILE: origen, GROQ_KEY: marca, HTTPS_PROXY: marca, FUTURO_SECRETO: marca, SSL_CERT_FILE: "/fixture.pem" };
  const anterior = Object.fromEntries(Object.keys(cambios).map((clave) => [clave, process.env[clave]]));
  Object.assign(process.env, cambios);
  try {
    await comando("yt");
    assert.equal(llamadas.length, 2);
    for (const { env } of llamadas) {
      assert.equal(env.PATH || env.Path, process.env.PATH || process.env.Path);
      assert.equal(env.SSL_CERT_FILE, cambios.SSL_CERT_FILE);
      assert.ok(!Object.values(env).includes(marca));
      assert.equal(env.YTDLP_COOKIES_FILE, undefined);
    }
  } finally {
    for (const [clave, valor] of Object.entries(anterior)) {
      if (valor === undefined) delete process.env[clave];
      else process.env[clave] = valor;
    }
  }
});

caso("la autenticación requerida se avisa y se registra una vez sin copiar stderr", async () => {
  simular = diagnostico("ERROR: [youtube] Sign in to confirm you’re not a bot.");
  const mensajes = await comando("yt", { from: admin2, isOwner: false });
  assert.match(mensajes.at(-1).text, /YouTube requiere autenticación/);
  assert.equal(llamadas.length, 1);
  assert.equal(logs.length, 1);
  assert.match(logs[0][0], /etapa=metadata .*modo=anonimo código=YTDLP_AUTENTICACION salida=1/);
  sinFiltraciones(mensajes);
});

caso("la sesión revocada se distingue incluso si el hijo terminó la descarga con código 0", async () => {
  simular = (llamada, child) => {
    if (!llamada.metadata) child.stderr.emit("data", Buffer.from("WARNING: The provided YouTube account cookies are no longer valid. " + marca));
    exito(llamada, child);
  };
  const mensajes = await comando("yt");
  assert.match(mensajes.at(-1).text, /sesión de YouTube configurada ya no es válida/);
  assert.equal(logs.length, 1);
  assert.match(logs[0][0], /etapa=descarga .*modo=cookies código=YTDLP_COOKIES_SESION salida=0/);
  sinFiltraciones(mensajes);
});

caso("un 403, un 429 y un fallo genérico conservan códigos distintos y datos privados fuera del error", async () => {
  for (const [detalle, code] of [["HTTP Error 403: Forbidden", "YTDLP_HTTP_403"],
    ["HTTP Error 429: Too Many Requests", "YTDLP_HTTP_429"], ["Connection reset by peer", "YTDLP_RED"],
    ["Algo inesperado", "YTDLP_FALLO"]]) {
    simular = diagnostico(detalle);
    await assert.rejects(descargarMedia(url, { usarCookies: true }), (error) => {
      assert.equal(error.code, code);
      assert.doesNotMatch(error.stack, /SUPERFICIE_PRIVADA|VALOR_SINTETICO|cookies de prueba/);
      return true;
    });
    assert.match(logs.at(-1)[0], new RegExp(`código=${code} salida=1`));
  }
  sinFiltraciones();
});

caso("errores internos y de envío indican etapa y clase sin exponer el mensaje de la excepción", async () => {
  await assert.rejects(descargarMedia(url, { obtenerMetadata: () => { throw new TypeError(marca); } }), TypeError);
  assert.match(logs[0][0], /etapa=metadata .*código=NEXA_MULTIMEDIA_INTERNO .*clase=TypeError origen=downloader\.js:/);
  const mensajes = await comando("video", { alEnviar: (m) => { if (m.video) throw new TypeError(marca); } });
  assert.match(mensajes.at(-1).text, /No se pudo enviar el archivo/);
  assert.match(logs[1][0], /etapa=entrega clase=TypeError origen=index\.js:/);
  sinFiltraciones(mensajes.map(({ text }) => text));
});

caso("si falla el aviso posterior, el audio entregado no se reporta como fallido", async () => {
  const anteriores = console.error;
  const eventos = [];
  let mensajes;
  console.error = (linea) => eventos.push(linea);
  try {
    mensajes = await comando("audio", { alEnviar: (m) => {
      if (m.text?.startsWith("✅")) throw new TypeError(marca);
    } });
  } finally { console.error = anteriores; }
  const enviados = mensajes.filter((m) => m.audio);
  assert.equal(enviados.length, 1);
  assert.equal(fs.existsSync(enviados[0].audio.url), false);
  assert.ok(!mensajes.some((m) => m.text?.startsWith("❌")));
  assert.equal(logs.length, 0);
  assert.equal(eventos.length, 1);
  assert.match(eventos[0], /^NEXA_ERROR /);
  const evento = JSON.parse(eventos[0].slice("NEXA_ERROR ".length));
  assert.equal(evento.comando, "!audio");
  assert.equal(evento.etapa, "entrega");
  assert.equal(evento.clase, "TypeError");
  assert.ok(!eventos[0].includes(marca));
});

caso("la consulta usa el mismo formato que la descarga y elimina el archivo tras enviarlo", async () => {
  simular = (llamada, child) => {
    if (!llamada.metadata) return exito(llamada, child);
    child.stdout.emit("data", Buffer.from(JSON.stringify({ duration: 2, filesize_approx: 200 })));
    child.emit("close", 0);
  };
  for (const tipo of ["video", "audio"]) {
    const mensajes = await comando(tipo);
    assert.ok(mensajes.some((m) => m[tipo]));
    const [meta, descarga] = llamadas.slice(-2);
    const formato = (l) => l.args[l.args.indexOf("-f") + 1];
    assert.equal(formato(meta), formato(descarga));
    assert.equal(formato(meta).startsWith("bestaudio"), tipo === "audio");
    assert.equal(fs.existsSync(mensajes.find((m) => m[tipo])[tipo].url), false);
  }
});

caso("el tamaño estimado excesivo conserva el bloqueo y se distingue de un tamaño comprobado", async () => {
  simular = (_llamada, child) => {
    child.stdout.emit("data", Buffer.from(JSON.stringify({ duration: 2, filesize_approx: cfg.YTDLP_MAX_BYTES + 1 })));
    child.emit("close", 0);
  };
  const mensajes = await comando("yt");
  assert.match(mensajes.at(-1).text, /tamaño estimado del archivo supera el límite/);
  assert.equal(llamadas.length, 1);
  assert.match(logs.at(-1)[0], /etapa=metadata .*código=YTDLP_TAMANO_ESTIMADO/);
});

caso("el tamaño exacto excesivo se informa por WhatsApp y no inicia la descarga", async () => {
  simular = (_llamada, child) => {
    child.stdout.emit("data", Buffer.from(JSON.stringify({ duration: 2, filesize: cfg.YTDLP_MAX_BYTES + 1 })));
    child.emit("close", 0);
  };
  const mensajes = await comando("yt");
  assert.match(mensajes.at(-1).text, /límite de tamaño/);
  assert.equal(llamadas.length, 1);
  assert.match(logs.at(-1)[0], /etapa=metadata .*código=YTDLP_LIMITE/);
});

caso("un archivo real demasiado grande se elimina en vez de enviarlo", async () => {
  simular = (llamada, child) => {
    if (llamada.metadata) return exito(llamada, child);
    const archivo = path.join(llamada.cwd, "grande.mp4");
    fs.writeFileSync(archivo, "");
    fs.truncateSync(archivo, cfg.YTDLP_MAX_BYTES + 1);
    child.emit("close", 0);
  };
  const mensajes = await comando("video");
  assert.match(mensajes.at(-1).text, /límite de tamaño/);
  assert.ok(!mensajes.some((m) => m.video || m.document));
  assert.match(logs.at(-1)[0], /etapa=descarga .*código=YTDLP_LIMITE/);
});

caso("el aviso de binario ausente se conserva sin los argumentos del proceso hijo", async () => {
  simular = (llamada, child) => child.emit("error", Object.assign(new Error(marca), { code: "ENOENT", spawnargs: llamada.args }));
  const mensajes = await comando("yt");
  assert.match(mensajes.at(-1).text, /no encuentro \*yt-dlp\*/);
  assert.match(logs[0][0], /código=YTDLP_BIN_AUSENTE/);
  sinFiltraciones(mensajes);
});

caso("dos trabajos simultáneos tienen copias independientes y el original queda intacto", async () => {
  const resultados = await Promise.all([url, "https://youtu.be/bbbbbbbbbbb"].map((u) => descargarMedia(u, { usarCookies: true })));
  try {
    assert.equal(new Set(llamadas.map((i) => i.archivo)).size, 2);
    assert.ok(llamadas.every((i) => i.archivo && !fs.existsSync(i.archivo)));
    assert.equal(fs.readFileSync(origen, "utf8"), cabecera + cookie);
  } finally { resultados.forEach(limpiarDescarga); }
});

caso("el diagnóstico privado distingue variable ausente, ruta ilegible y formato válido sin conectar", async () => {
  for (const [ruta, aviso] of [["", /no tiene configurada/], [path.join(tmp, "no-existe.txt"), /no puede abrir/], [origen, /Netscape válido.*No contacté a YouTube/]]) {
    cfg.YTDLP_COOKIES_FILE = ruta;
    const mensajes = await comando("ytestado");
    assert.equal(mensajes.length, 1);
    assert.match(mensajes[0].text, aviso);
    sinFiltraciones(mensajes);
  }
  assert.equal(llamadas.length, 0);
  assert.equal(fs.readFileSync(origen, "utf8"), cabecera + cookie);
});

caso("el diagnóstico rechaza contenido no Netscape y no cambia el archivo", async () => {
  const ruta = path.join(tmp, "estado-formato.txt");
  fs.writeFileSync(ruta, marca, { mode: 0o400 });
  cfg.YTDLP_COOKIES_FILE = ruta;
  const mensajes = await comando("ytestado");
  assert.match(mensajes[0].text, /debe estar en texto Netscape/);
  assert.equal(fs.readFileSync(ruta, "utf8"), marca);
  assert.equal(llamadas.length, 0);
  sinFiltraciones(mensajes);
});

caso("el diagnóstico no revela el estado al grupo ni a usuarios sin permiso", async () => {
  for (const opciones of [{ from: "grupo@g.us", sender: owner }, { from: admin2, isOwner: false }, { from: owner, sender: admin2 }]) {
    const mensajes = await comando("ytestado", opciones);
    assert.equal(mensajes.length, 1);
    assert.match(mensajes[0].text, /solo para el Owner en su chat privado/);
    assert.doesNotMatch(mensajes[0].text, /YTDLP_COOKIES_FILE|Netscape/);
  }
  assert.equal(llamadas.length, 0);
  sinFiltraciones();
});

caso("el diagnóstico de arranque separa Owner y archivo sin red ni datos privados", async () => {
  const estados = [];
  const captura = (linea) => {
    assert.match(linea, /^NEXA_YOUTUBE_CONFIG /);
    assert.doesNotMatch(linea, /VALOR_SINTETICO|cookies de prueba|100@s|\/etc\//);
    estados.push(JSON.parse(linea.slice("NEXA_YOUTUBE_CONFIG ".length)));
  };
  const antes = process.env.OWNER;
  delete process.env.OWNER;
  try {
    informarYoutubeAlArrancar("", captura);
    informarYoutubeAlArrancar(origen, captura);
  } finally { process.env.OWNER = antes; }
  informarYoutubeAlArrancar(path.join(tmp, "ausente.txt"), captura);
  const archivo = path.join(tmp, "arranque-invalido.txt");
  fs.writeFileSync(archivo, marca, { mode: 0o400 });
  informarYoutubeAlArrancar(archivo, captura);
  assert.deepEqual(estados, [
    { owner: "no_configurado", archivo: "no_configurado", sesion: "no_probada" },
    { owner: "no_configurado", archivo: "formato_valido", sesion: "no_probada" },
    { owner: "configurado", archivo: "no_legible", sesion: "no_probada" },
    { owner: "configurado", archivo: "formato_invalido", sesion: "no_probada" },
  ]);
  assert.equal(llamadas.length, 0);
  assert.equal(fs.readFileSync(origen, "utf8"), cabecera + cookie);
  sinFiltraciones();
});

caso("el cierre cancela el proceso activo y elimina la copia de cookies", async () => {
  const iniciado = new Promise((resolve) => { simular = resolve; });
  const resultado = assert.rejects(descargarMedia(url, { usarCookies: true }), { code: "NEXA_MULTIMEDIA_CIERRE" });
  const { archivo } = await iniciado;
  assert.ok(fs.existsSync(archivo));
  await detenerProcesosMultimedia();
  await resultado;
  assert.equal(fs.existsSync(archivo), false);
  assert.equal(logs.length, 0);
});

(async () => {
  fs.writeFileSync(origen, cabecera + cookie, { mode: 0o400 });
  let fallos = 0;
  for (const { nombre, prueba } of casos) {
    cfg.YTDLP_COOKIES_FILE = origen;
    llamadas.length = 0;
    logs.length = 0;
    simular = exito;
    try {
      const motivo = await prueba();
      assert.deepEqual(fs.readdirSync(DOWNLOADS_DIR), []);
      assert.equal(estadoDescargas().activas, 0);
      console.log(motivo ? `SKIP ${nombre}: ${motivo}` : `PASS ${nombre}`);
    } catch (error) {
      console.error(`FAIL ${nombre}: ${error.stack}`);
      fallos++;
    }
  }
  process.exitCode = fallos ? 1 : 0;
})().finally(() => fs.rmSync(tmp, { recursive: true, force: true }));
