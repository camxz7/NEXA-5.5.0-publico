// Ejecutar con npm test -- test_c1. El arnés crea una copia desechable del proyecto.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const owner = require("./commands/owner");

const pn = "999@s.whatsapp.net", lid = "8888@lid", otro = "777@s.whatsapp.net";
const grupo = "c1@g.us", guia = "GUIA.md", fuente = "utils/plataforma.js";
const secreto = "MARCADOR_SINTETICO_C1";
const rechazo = "❌ Ruta no permitida.";
const avisoGrupo = "Usa este comando en tu chat privado con Nexa.";
const sinSoporte = new Set(["EPERM", "EACCES", "ENOSYS", "ENOTSUP", "EOPNOTSUPP"]);
const permitidos = [guia, "INSTALAR_WINDOWS.md", "commands/multimedia/ffmpeg.js", fuente];
let fallos = 0;

process.env.OWNER = "999";
process.env.OWNER_LID = "8888";
process.env.ADMIN2 = "777";
process.env.ADMIN2_LID = "";

async function prueba(nombre, ejecutar) {
  try {
    const omision = await ejecutar();
    console.log(omision ? `SKIP ${nombre}: ${omision}` : `PASS ${nombre}`);
  } catch (error) {
    fallos++;
    console.log(`FAIL ${nombre}: ${error.stack}`);
  }
}

async function invocar(ruta, { chat = pn, sender = chat, rol = true, sock = {} } = {}) {
  const respuestas = [];
  const texto = ruta === undefined ? "!verarchivo" : `!verarchivo ${ruta}`;
  await owner.manejar(texto.toLowerCase().trim(), texto, chat, sender, {
    ...sock,
    sendMessage: async (id, cuerpo) => { respuestas.push({ id, ...cuerpo }); },
  }, rol);
  return respuestas;
}

async function conRutaRechazada(ruta, opciones) {
  const respuestas = await invocar(ruta, opciones);
  assert.deepEqual(respuestas, [{ id: opciones?.chat || pn, text: rechazo }]);
}

async function sinAbrirArchivosDelComando(ejecutar) {
  const original = fs.openSync;
  const aperturas = [];
  fs.openSync = function (ruta, ...args) {
    // Solo se permite leer la configuración sintética para comprobar el rol.
    if (path.basename(String(ruta)) !== "owners.json") aperturas.push(ruta);
    return original.call(this, ruta, ...args);
  };
  try {
    await ejecutar();
    assert.deepEqual(aperturas, []);
  } finally {
    fs.openSync = original;
  }
}

async function sustituir(ruta, preparar, ejecutar) {
  const original = `${ruta}.original-c1`;
  fs.renameSync(ruta, original);
  try {
    preparar(original);
    await ejecutar();
  } finally {
    fs.rmSync(ruta, { recursive: true, force: true });
    fs.renameSync(original, ruta);
  }
}

function comprobarVista(respuestas, ruta, chat = pn) {
  const esperado = fs.readFileSync(ruta, "utf8").replace(/\r\n/g, "\n").slice(0, 3500);
  assert.deepEqual(respuestas, [{ id: chat, text: `📄 *${ruta}*\n\n\`\`\`${esperado}\`\`\`` }]);
}

(async () => {
  await prueba("los cuatro archivos aprobados entregan solo texto al chat privado del Owner PN", async () => {
    for (const ruta of permitidos) comprobarVista(await invocar(ruta), ruta);
  });

  await prueba("se aceptan separadores de Windows y CRLF sin cambiar el archivo autorizado", async () => {
    comprobarVista(await invocar("commands\\multimedia\\ffmpeg.js"), permitidos[2]);
    await sustituir(guia, (original) => {
      fs.writeFileSync(guia, fs.readFileSync(original, "utf8").replace(/\r?\n/g, "\r\n"));
    }, async () => comprobarVista(await invocar(guia), guia));
  });

  await prueba("Owner LID, sufijos de dispositivo y dominios privados equivalentes", async () => {
    comprobarVista(await invocar(guia, { chat: lid, sender: "8888:3@lid" }), guia, lid);
    comprobarVista(await invocar(guia, { chat: "999@c.us", sender: pn }), guia, "999@c.us");
    comprobarVista(await invocar(guia, { chat: "999@hosted", sender: pn }), guia, "999@hosted");
    comprobarVista(await invocar(guia, { chat: "8888@hosted.lid", sender: lid }), guia, "8888@hosted.lid");
  });

  await prueba("LID con número igual al PN no recibe Owner; un mapeo verificado sí lo reconoce", async () => {
    const sinMapa = "999@lid";
    assert.deepEqual(await invocar(guia, { chat: sinMapa, sock: {
      signalRepository: { lidMapping: { getPNForLID: async () => null } },
    } }), []);
    const mapeado = "9999@lid";
    comprobarVista(await invocar(guia, { chat: mapeado, sock: {
      signalRepository: { lidMapping: { getPNForLID: async (jid) => jid === mapeado ? pn : null } },
    } }), guia, mapeado);
  });

  await prueba("sin Owner configurado y con indicadores de rol falsos o insuficientes no se abre el archivo", async () => {
    await sinAbrirArchivosDelComando(async () => {
      assert.deepEqual(await invocar(guia, { rol: false }), []);
      assert.deepEqual(await invocar(guia, { chat: otro }), []);
      process.env.OWNER = "";
      process.env.OWNER_LID = "";
      try { assert.deepEqual(await invocar(guia), []); }
      finally { process.env.OWNER = "999"; process.env.OWNER_LID = "8888"; }
    });
  });

  await prueba("grupo, difusión, boletín, datos ausentes y remitente distinto no leen ni entregan archivos", async () => {
    await sinAbrirArchivosDelComando(async () => {
      for (const sender of [pn, lid]) {
        assert.deepEqual(await invocar(secreto, { chat: grupo, sender }), [{ id: grupo, text: avisoGrupo }]);
      }
      assert.deepEqual(await invocar(guia, { chat: grupo, sender: otro, rol: false }), []);
      for (const chat of [null, "", "status@broadcast", "1@broadcast", "1@newsletter", "999@bot", "999@s.whatsapp.net\n"]) {
        assert.deepEqual(await invocar(guia, { chat, sender: pn }), []);
      }
      for (const sender of [null, "", otro, "999@lid", "999@hosted.lid", "999"]) {
        assert.deepEqual(await invocar(guia, { sender }), []);
      }
    });
  });

  await prueba("nombres fuera de lista, copias, cambios de mayúsculas y rutas alternativas no se abren", async () => {
    const copia = "temp/copia-sintetica-c1.txt";
    fs.writeFileSync(copia, secreto);
    try {
      await sinAbrirArchivosDelComando(async () => {
        for (const ruta of [undefined, ".env", ".env.save", "database/groups.json", "package.json", copia, "guia.md",
          "./GUIA.md", "utils/../GUIA.md", "../GUIA.md", "utils//plataforma.js", path.resolve(guia),
          "C:\\Nexa\\GUIA.md", "\\\\servidor\\carpeta\\GUIA.md", "GUIA.md::$DATA", "GUIA.md:otro:$DATA",
          "GUIA.md.", "GUIA.md ", "GUIA.md\0", "GUIA.md\n", "INSTAL~1.MD", "utils", "no-existe.md", "__proto__"]) {
          await conRutaRechazada(ruta);
        }
      });
    } finally { fs.rmSync(copia, { force: true }); }
  });

  await prueba("alias 8.3 generado por Windows", async () => {
    if (process.platform !== "win32") return "requiere Windows real";
    const alias = execFileSync("cmd.exe", ["/d", "/c", "for %I in (INSTALAR_WINDOWS.md) do @echo %~snxI"],
      { encoding: "utf8", windowsHide: true }).trim();
    if (!alias || alias.toLowerCase() === "instalar_windows.md") return "el volumen no generó un alias corto";
    await sinAbrirArchivosDelComando(() => conRutaRechazada(alias));
  });

  await prueba("un archivo permitido ausente, convertido en directorio o mayor de 200 KiB se rechaza sin abrir", async () => {
    for (const preparar of [() => {}, () => fs.mkdirSync(guia),
      () => fs.writeFileSync(guia, Buffer.alloc(200 * 1024 + 1, "x"))]) {
      await sustituir(guia, preparar, () => sinAbrirArchivosDelComando(() => conRutaRechazada(guia)));
    }
  });

  await prueba("una copia con un secreto falso bajo un nombre permitido se rechaza por contenido", async () => {
    await sustituir(guia, () => fs.writeFileSync(guia, secreto), () => conRutaRechazada(guia));
  });

  await prueba("archivo permitido sustituido por enlace simbólico a un secreto fuera de la raíz", async () => {
    const exterior = fs.mkdtempSync(path.join(path.dirname(process.cwd()), "nexa-c1-exterior-"));
    const destino = path.join(exterior, "secreto.txt");
    fs.writeFileSync(destino, secreto);
    try {
      await sustituir(guia, () => fs.symlinkSync(destino, guia, "file"),
        () => sinAbrirArchivosDelComando(() => conRutaRechazada(guia)));
    } catch (error) {
      if (sinSoporte.has(error.code)) return `enlace simbólico no disponible (${error.code})`;
      throw error;
    } finally { fs.rmSync(exterior, { recursive: true, force: true }); }
  });

  await prueba("directorio intermedio sustituido por enlace aunque contenga bytes aprobados", async () => {
    try {
      await sustituir("utils", (original) => fs.symlinkSync(path.resolve(original), "utils",
        process.platform === "win32" ? "junction" : "dir"),
      () => sinAbrirArchivosDelComando(() => conRutaRechazada(fuente)));
    } catch (error) {
      if (sinSoporte.has(error.code)) return `enlace de directorio no disponible (${error.code})`;
      throw error;
    }
  });

  await prueba("archivo permitido sustituido por enlace duro y archivo aprobado con segunda entrada", async () => {
    const copia = "temp/duro-sintetico-c1.txt";
    fs.writeFileSync(copia, secreto);
    try {
      await sustituir(guia, () => {
        fs.linkSync(copia, guia);
        assert.ok(fs.lstatSync(guia).nlink > 1);
      }, () => sinAbrirArchivosDelComando(() => conRutaRechazada(guia)));
      fs.rmSync(copia);
      fs.linkSync(guia, copia);
      await sinAbrirArchivosDelComando(() => conRutaRechazada(guia));
    } catch (error) {
      if (sinSoporte.has(error.code)) return `enlace duro no disponible (${error.code})`;
      throw error;
    } finally { fs.rmSync(copia, { force: true }); }
  });

  await prueba("el despachador permite Owner en privado, avisa en grupo y deniega Admin2 y usuario común", async () => {
    const b = require("@whiskeysockets/baileys");
    await require("./index").startBot();
    async function mensaje(remoteJid, participant) {
      b.__out.length = 0;
      await b.__h["messages.upsert"]({ type: "notify", messages: [{
        key: { remoteJid, participant, fromMe: false, id: "C1" },
        message: { conversation: `!verarchivo ${guia}` },
      }] });
      return b.__out.map(({ jid, c }) => ({ id: jid, ...c }));
    }
    comprobarVista(await mensaje(pn), guia);
    comprobarVista(await mensaje(lid), guia, lid);
    assert.deepEqual(await mensaje(grupo, pn), [{ id: grupo, text: avisoGrupo }]);
    for (const chat of [otro, "555@s.whatsapp.net"]) {
      const respuestas = await mensaje(chat);
      assert.equal(respuestas.length, 1);
      assert.equal(respuestas[0].id, chat);
      assert.deepEqual(Object.keys(respuestas[0]), ["id", "text"]);
      assert.match(respuestas[0].text, /^🔒 .*comando exclusivo del creador/);
      assert.ok(!respuestas[0].text.includes(guia));
    }
  });

  process.exit(fallos ? 1 : 0);
})();
