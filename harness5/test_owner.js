// test_owner.js — Diagnóstico de identidad Owner/Admin (etapa Owner-diag). SIMULADO: identidades sintéticas.
// Ejecutar desde la raíz de una COPIA DESECHABLE del proyecto, con los stubs del arnés ya instalados.
// No valida el comportamiento de WhatsApp ni de Baileys reales.
const fs = require("fs"), crypto = require("crypto");
const say = (s) => process.stdout.write(s + "\n");
const cap = [];                                           // captura de console.* (para auditar fugas)
for (const m of ["log", "warn", "error", "info"]) console[m] = (...a) => { cap.push(a.map(String).join(" ")); };
process.env.OWNER = ""; process.env.OWNER_LID = ""; process.env.ADMIN2 = ""; process.env.ADMIN2_LID = ""; delete process.env.NEXA_DIAG_LOCAL;

let fails = 0, total = 0;
const ok = (c, m, extra) => { total++; if (!c) fails++; say((c ? "PASS " : "FAIL ") + m + (c ? "" : "  -> " + (extra === undefined ? "" : typeof extra === "string" ? extra : JSON.stringify(extra)))); };
const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const OWNERS_JSON = "config/owners.json", OWNERS_ORIG = fs.readFileSync(OWNERS_JSON), OWNERS_HASH = sha(OWNERS_JSON);

const dbm = require("./database/dbManager"), own = require("./middlewares/owner"), jid = require("./utils/jid");
const ownerCmd = require("./commands/owner/index");
const PN = "570000000001", PN2 = "570000000002";                 // identidades SINTÉTICAS
const SINTETICAS = [PN, PN2, "570000000050", "570000000051", "570000000052", "9000000000", "5700000000"];
const G = "g1@g.us";
const mkSock = (over = {}) => { const out = []; return Object.assign({ out, sendMessage: async (j, c) => { out.push(c.text); }, groupMetadata: async () => ({ participants: [] }) }, over); };
const sinDigitosLargos = (t) => !/\d{6,}/.test(t) && !t.includes("@") && SINTETICAS.every(x => !t.includes(x));

(async () => {
  say("═══ A. Owner PN válido y variantes de formato");
  for (const envv of ["+57 000 000 0001", "570000000001", "570000000001@s.whatsapp.net", "570000000001:5@s.whatsapp.net"]) {
    process.env.OWNER = envv;
    ok(own.esOwner(PN + "@s.whatsapp.net", G) === true, `A1 OWNER=${envv.replace(/\d(?=\d{2})/g, "#")} reconoce el PN`);
  }
  process.env.OWNER = "+57 000 000 0001";
  ok(own.esOwner("570000000001:12@s.whatsapp.net", G) && own.esOwner("570000000001@c.us", G) && own.esOwner(PN, PN), "A2 sender con sufijo de dispositivo, @c.us y número plano");

  say("═══ B. Owner no coincidente");
  ok(!own.esOwner(PN2 + "@s.whatsapp.net", G) && !own.esOwner("57000000000@s.whatsapp.net", G) && !own.esOwner("5700000000011@s.whatsapp.net", G), "B1 otro número, prefijo y sufijo del Owner: no coinciden");

  say("═══ C. Sender vacío, indefinido o mal formado (no lanza ni concede)");
  let lanzo = false, algunoSi = false;
  for (const v of [undefined, null, "", "abc", "abc@lid", "@lid", "@s.whatsapp.net", "status@broadcast", {}, 12345, []]) {
    try { if (own.esOwner(v, v) || own.esAdmin2(v, v) || await own.esOwnerAsync({}, v, v)) algunoSi = true; } catch { lanzo = true; }
  }
  ok(!lanzo && !algunoSi, "C1 11 valores inválidos: sin excepción y sin reconocimiento", { lanzo, algunoSi });

  say("═══ D. LID con y sin mapeo; fallos de groupMetadata / lidMapping");
  const L1 = "900000000001@lid";
  ok(own.esOwner(L1, G) === false && (await own.esOwnerAsync({}, L1, G)) === false, "D1 LID sin mapeo y OWNER solo PN: NO se reconoce (nunca se asume LID=PN)");
  jid.registrarEquivalencia(L1, PN + "@s.whatsapp.net");
  ok(own.esOwner(L1, G) === true, "D2 LID con mapeo registrado: reconocido");
  ok((await own.esOwnerAsync(mkSock({ groupMetadata: async () => ({ participants: [{ id: "900000000077@lid", phoneNumber: PN + "@s.whatsapp.net" }] }) }), "900000000077@lid", G)) === true, "D3 LID nuevo, groupMetadata expone phoneNumber: reconocido");
  ok((await own.esOwnerAsync(mkSock({ signalRepository: { lidMapping: { getPNForLID: async () => PN + "@s.whatsapp.net" } } }), "900000000099@lid", "900000000099@lid")) === true, "D4 LID en privado vía lidMapping: reconocido");
  ok((await own.esOwnerAsync(mkSock({ signalRepository: { lidMapping: { getPNForLID: async () => PN2 + "@s.whatsapp.net" } } }), "900000000098@lid", "900000000098@lid")) === false, "D5 LID que mapea a OTRO número: no reconocido");

  const falla = async (id, sockOver, grupo) => { await own.esOwnerAsync(mkSock(sockOver), id, grupo ? G : id); return jid.estadoResolucion(id); };
  let e;
  e = await falla("900000000002@lid", { groupMetadata: async () => { throw new Error("rate-overlimit para 900000000002@lid g=120363000000000000@g.us n=5700000000"); } }, true);
  ok(e.tipo === "LID" && e.mapeo === "no" && e.causa !== null, "D6 groupMetadata falla: sin reconocimiento y causa registrada", e);
  e = await falla("900000000003@lid", { signalRepository: { lidMapping: { getPNForLID: async () => { throw new Error("boom 900000000003@lid"); } } } }, false);
  ok(e.causa === "lidMapping_error", "D7 lidMapping lanza error → causa lidMapping_error", e);
  e = await falla("900000000004@lid", {}, false);
  ok(e.causa === "lidMapping_no_disponible", "D8 sin signalRepository → lidMapping_no_disponible", e);
  e = await falla("900000000005@lid", { signalRepository: { lidMapping: { getPNForLID: async () => null } } }, false);
  ok(e.causa === "lidMapping_sin_resultado", "D9 lidMapping sin resultado → lidMapping_sin_resultado", e);
  e = await falla("900000000006@lid", { groupMetadata: async () => ({ participants: [{ id: "900000000999@lid", phoneNumber: PN2 + "@s.whatsapp.net" }] }) }, true);
  ok(e.causa === "lidMapping_no_disponible" && e.mapeo === "no", "D10 grupo sin ese participante y sin lidMapping → no resuelto", e);
  ok(jid.sanitizarMensaje("fallo 900000000002@lid x 123456789 ok") === "fallo <jid> x # ok", "D11 sanitizarMensaje oculta JID y números largos", jid.sanitizarMensaje("fallo 900000000002@lid x 123456789 ok"));
  const eg = jid.estadoResolucion("120363000000000000@g.us"), ev = jid.estadoResolucion(undefined), epn = jid.estadoResolucion(PN + "@s.whatsapp.net");
  ok(eg.tipo === "desconocido" && ev.tipo === "desconocido" && epn.tipo === "PN" && epn.mapeo === "no aplica", "D12 estadoResolucion: grupo/indefinido = desconocido; PN = PN", { eg, ev, epn });

  say("═══ E. Sin Owner configurado / ADMIN2 distinto de Owner");
  process.env.OWNER = ""; process.env.OWNER_LID = "";
  ok(!own.esOwner(PN + "@s.whatsapp.net", G) && !own.estadoConfig().owner && !own.estadoConfig().ownerLid, "E1 sin OWNER ni OWNER_LID ni owners.json: nadie es Owner y estadoConfig lo refleja");
  fs.writeFileSync(OWNERS_JSON, JSON.stringify({ owners: [], owner_lids: ["900000000123"], admin2_phones: [PN2], admin2_lids: [] }));
  try { const c = own.estadoConfig(); ok(c.owner === true && c.ownerLid === true && c.admin2 === true && Object.values(c).every(v => typeof v === "boolean"), "E2 estadoConfig lee owners.json y devuelve solo booleanos", c); }
  finally { fs.writeFileSync(OWNERS_JSON, OWNERS_ORIG); }
  ok(sha(OWNERS_JSON) === OWNERS_HASH, "E2b owners.json restaurado byte a byte tras la prueba");
  process.env.OWNER = PN; process.env.ADMIN2 = PN2;
  ok(own.esAdmin2(PN2 + "@s.whatsapp.net", G) && !own.esOwner(PN2 + "@s.whatsapp.net", G) && !own.esAdmin2(PN + "@s.whatsapp.net", G), "E3 ADMIN2 es Admin2 y NO Owner; el Owner no es Admin2 por serlo");

  say("═══ F. Comandos de diagnóstico: sin privilegios, sin fuga, con límite de frecuencia");
  const hashAntesF = sha(OWNERS_JSON);
  const hCfg = { activo: ownerCmd.botActivoRef.activo, mant: ownerCmd.getMantenimiento() };
  const todas = [];
  const cmd = async (t, sender, isOwner, sock) => { sock = sock || mkSock(); const r = await ownerCmd.manejar(t, t, G, sender, sock, isOwner); todas.push(...sock.out); return { r, out: sock.out }; };
  let x = await cmd("!soyowner", "570000000050@s.whatsapp.net", false);
  ok(x.r === true && x.out.length === 1 && x.out[0].includes("Remitente reconocido: no") && x.out[0].includes("Tipo de identificador detectado: PN") && x.out[0].includes("OWNER configurado: sí"), "F1 !soyowner, usuario NO reconocido: informa 'no', tipo PN y OWNER configurado", x.out);
  ok(!x.out[0].includes("ADMIN2 configurado"), "F2 usuario no reconocido NO ve datos de ADMIN2 (sin enumeración de configuración)", x.out[0]);
  x = await cmd("!debug owner", "570000000051@s.whatsapp.net", false);
  ok(x.r === true && x.out.length === 1 && x.out[0].includes("Remitente reconocido: no"), "F3 !debug owner funciona sin ser Owner", x.out);
  x = await cmd("!debug   permisos", "570000000052@s.whatsapp.net", false);
  ok(x.r === true && x.out.length === 1 && x.out[0].includes("Diagnóstico de identidad"), "F4 !debug permisos (espacios extra) igual", x.out);
  x = await cmd("!soyowner", "570000000050@s.whatsapp.net", false);
  ok(x.r === true && x.out.length === 0, "F5 límite de frecuencia: segunda consulta inmediata del mismo remitente se ignora sin respuesta");
  x = await cmd("!soyowner", PN2 + "@s.whatsapp.net", false);
  ok(x.out[0].includes("sí (Admin2)") && x.out[0].includes("ADMIN2 configurado: sí"), "F6 Admin2 se ve como Admin2", x.out);
  x = await cmd("!soyowner", PN + "@s.whatsapp.net", true);
  ok(x.out[0].includes("sí (Owner)"), "F7 Owner se ve como Owner", x.out);

  const priv = ["!panel", "!debug grupo", "!debug admin", "!backup", "!apagar", "!reiniciar", "!mantenimiento on", "!archivos", "!tree", "!errores", "!apis", "!verarchivo .env"];
  const sinPriv = []; for (const t of priv) {
    const a = await cmd(t, "570000000050@s.whatsapp.net", false), b = await cmd(t, PN2 + "@s.whatsapp.net", false);   // no reconocido y Admin2
    if (a.r !== false || a.out.length || b.r !== false || b.out.length) sinPriv.push(t);
  }
  ok(sinPriv.length === 0, `F8 ${priv.length} comandos privilegiados siguen bloqueados para no-Owner (incluido Admin2) y el diagnóstico no abre ninguno`, sinPriv);
  ok(ownerCmd.botActivoRef.activo === hCfg.activo && ownerCmd.getMantenimiento() === hCfg.mant && sha(OWNERS_JSON) === hashAntesF && process.env.OWNER === PN && process.env.ADMIN2 === PN2, "F9 el diagnóstico no cambió estado del bot, mantenimiento ni variables de entorno");
  x = await cmd("!panel", PN + "@s.whatsapp.net", true);
  ok(x.out.length === 1 && x.out[0].includes("chat privado"), "F10 panel bloqueado en grupo", x.out);
  const sockPanel = mkSock(), pnPanel = PN + "@s.whatsapp.net";
  await ownerCmd.manejar("!panel", "!panel", pnPanel, pnPanel, sockPanel, true);
  ok(sockPanel.out.length === 1 && sockPanel.out[0].includes("PANEL DE NEXA"), "F10b el Owner puede usar panel en privado");

  // LID sin mapeo, con fallo de groupMetadata, no reconocido → causa genérica, sin identificadores
  x = await cmd("!soyowner", "900000000200@lid", false, mkSock({ groupMetadata: async () => { throw new Error("falló 900000000200@lid"); } }));
  ok(x.out[0].includes("Tipo de identificador detectado: LID") && x.out[0].includes("Mapeo PN/LID disponible: no") && x.out[0].includes("Último fallo de resolución:"), "F11 LID sin mapeo: tipo LID, mapeo no y causa genérica", x.out);
  jid.registrarEquivalencia("900000000001@lid", PN + "@s.whatsapp.net");
  x = await cmd("!soyowner", "900000000001@lid", false);
  ok(x.out[0].includes("Tipo de identificador detectado: LID") && x.out[0].includes("Mapeo PN/LID disponible: sí") && x.out[0].includes("Remitente reconocido: no"), "F12 LID con mapeo conocido pero llamado con isOwner=false: informa mapeo sí y NO se auto-concede Owner", x.out);

  ok(todas.length >= 8 && todas.every(sinDigitosLargos), "F13 NINGUNA respuesta de diagnóstico contiene JID, '@' ni números de 6+ dígitos ni las identidades sintéticas", todas.filter(t => !sinDigitosLargos(t)));

  say("═══ G. No existe modo que imprima identificadores completos (ni chat, ni logs, ni consola)");
  process.env.NEXA_DIAG_LOCAL = "1";                     // aunque alguien la defina, ya no hace nada
  const antesCap = cap.length;
  x = await cmd("!soyowner", "570000000060@s.whatsapp.net", false);
  delete process.env.NEXA_DIAG_LOCAL;
  ok(x.out.length === 1 && !/consola|local del bot/i.test(x.out[0]) && sinDigitosLargos(x.out[0]), "G1 con NEXA_DIAG_LOCAL=1 la respuesta es idéntica en forma y sin identificadores", x.out);
  ok(cap.slice(antesCap).every(l => !l.includes("570000000060")), "G2 con NEXA_DIAG_LOCAL=1 NADA se imprime en consola con el remitente", cap.slice(antesCap));
  const src = (f) => fs.readFileSync(f, "utf8");
  const proyecto = ["utils/diagnosticoOwner.js", "utils/jid.js", "middlewares/owner.js", "commands/owner/index.js", ".env.example"].map(src).join("\n");
  ok(!/NEXA_DIAG_LOCAL|DIAG LOCAL|debugOwner/.test(proyecto), "G3 no quedan NEXA_DIAG_LOCAL, '[DIAG LOCAL]' ni debugOwner en el código del proyecto");
  ok(!/console\./.test(src("utils/diagnosticoOwner.js")) && own.debugOwner === undefined, "G4 diagnosticoOwner.js no usa console.* y debugOwner ya no se exporta");

  say("═══ H. Integración con index.js (stub de Baileys): permisos y compuertas");
  process.env.OWNER = "999"; process.env.ADMIN2 = "777";
  const b = require("@whiskeysockets/baileys"); const app = require("./index.js"); await app.startBot();
  const ahoraReal = Date.now; let desfase = 0; Date.now = () => ahoraReal() + desfase;   // sortea el límite de 10 s entre llamadas
  let n = 0; const env = async (who, text, grupo = G) => { desfase += 11000; b.__out.length = 0;
    await b.__h["messages.upsert"]({ type: "notify", messages: [{ key: { remoteJid: grupo, participant: who + "@s.whatsapp.net", fromMe: false, id: "O" + (++n) }, message: { conversation: text } }] });
    return b.__out.map(o => o.c); };
  const textos = (r) => r.map(c => String(c.text || ""));
  const hayDiag = (r) => textos(r).some(t => t.includes("Diagnóstico de identidad"));
  let r = textos(await env("555", "!soyowner")); ok(r.length === 1 && r[0].includes("Remitente reconocido: no"), "H1 usuario cualquiera, !soyowner vía index.js", r);
  r = textos(await env("999", "!soyowner")); ok(r.length === 1 && r[0].includes("sí (Owner)"), "H2 Owner, !soyowner vía index.js", r);
  r = textos(await env("777", "!debug owner")); ok(r.length === 1 && r[0].includes("sí (Admin2)"), "H3 Admin2, !debug owner vía index.js", r);
  r = textos(await env("555", "!panel")); ok(!r.some(t => t.includes("PANEL DE NEXA")), "H4 usuario cualquiera sigue sin acceso a !panel", r);
  r = textos(await env("555", "!onbot")); ok(r.length === 1 && r[0].includes("Solo el creador"), "H5 !onbot sigue exigiendo Owner", r);
  r = textos(await env("555", "!DEBUG   Permisos")); ok(r.length === 1 && r[0].includes("Diagnóstico de identidad"), "H5b mayúsculas y espacios extra también llegan al diagnóstico", r);

  say("═══ H2. Filtros normales del bot que pueden impedir la respuesta (control positivo tras cada uno)");
  const ref = ownerCmd.botActivoRef;
  ref.activo = false;
  ok(!hayDiag(await env("551", "!soyowner")), "J1 bot APAGADO: el usuario no recibe diagnóstico (silencio)");
  ok(hayDiag(await env("999", "!soyowner")), "J1b bot apagado: el Owner reconocido SÍ lo recibe");
  ref.activo = true;
  ok(hayDiag(await env("551", "!soyowner")), "J1c control: bot encendido de nuevo, el usuario sí lo recibe");

  await env("999", "!mantenimiento on");
  r = await env("552", "!soyowner");
  ok(!hayDiag(r) && textos(r).some(t => t.includes("mantenimiento")), "J2 MANTENIMIENTO: el usuario recibe el aviso de mantenimiento, no el diagnóstico", textos(r));
  ok(hayDiag(await env("999", "!soyowner")), "J2b mantenimiento: el Owner sí recibe el diagnóstico");
  await env("999", "!mantenimiento off");
  ok(hayDiag(await env("552", "!soyowner")), "J2c control: fuera de mantenimiento, el usuario sí lo recibe");

  const G2 = "777@g.us", cfgG2 = dbm.getGrupo(G2); cfgG2.adminsOnly = true; dbm.saveGrupo(G2, cfgG2);
  r = await env("553", "!soyowner", G2);
  ok(!hayDiag(r), "J3 grupo SOLO-ADMINS: un miembro no admin no recibe diagnóstico (el mensaje se borra)", textos(r));
  ok(hayDiag(await env("111", "!soyowner", G2)), "J3b grupo solo-admins: un admin del grupo sí lo recibe");
  ok(hayDiag(await env("999", "!soyowner", G2)), "J3c grupo solo-admins: el Owner sí lo recibe");

  const G3 = "888@g.us", cfgG3 = dbm.getGrupo(G3); cfgG3.silencedUsers = ["554@s.whatsapp.net"]; dbm.saveGrupo(G3, cfgG3);
  ok(!hayDiag(await env("554", "!soyowner", G3)), "J4 usuario SILENCIADO en el grupo: no recibe diagnóstico");
  ok(hayDiag(await env("556", "!soyowner", G3)), "J4b control: otro usuario del mismo grupo sí lo recibe");

  r = await env("557", "!soyowner", "557@s.whatsapp.net");   // chat privado
  ok(hayDiag(r) && textos(r).every(sinDigitosLargos), "J5 chat PRIVADO: responde y sin identificadores", textos(r));
  Date.now = ahoraReal;

  say("═══ K. !debug admin: JID enmascarado y control de acceso intacto");
  const metaAdmin = (id, admin) => async () => ({ participants: [{ id, admin: admin ? "admin" : null }] });
  const GK = "kadmin@g.us", SK = "570000000070@s.whatsapp.net", LK = "900000000070@lid";
  const dbg = async (sender, isOwner, sock, from = GK) => { sock = sock || mkSock(); const r = await ownerCmd.manejar("!debug admin", "!debug admin", from, sender, sock, isOwner); return { r, out: sock.out }; };
  let k = await dbg(SK, true, mkSock({ groupMetadata: metaAdmin(SK, true) }));
  ok(k.out.length === 1 && k.out[0].includes("Debug admin") && k.out[0].includes("¿Eres admin?: ✅ Sí") && k.out[0].includes("Sender: oculto (tipo PN)"), "K1 Owner PN admin: el comando funciona, sigue informando admin y muestra solo el tipo", k.out);
  ok(sinDigitosLargos(k.out[0]) && !k.out[0].includes(SK) && !k.out[0].includes("570000000070"), "K2 la respuesta no contiene JID, '@' ni números largos", k.out);
  k = await dbg(LK, true, mkSock({ groupMetadata: metaAdmin(LK, false) }), "kadmin2@g.us");
  ok(k.out.length === 1 && k.out[0].includes("¿Eres admin?: ❌ No") && k.out[0].includes("Sender: oculto (tipo LID)") && sinDigitosLargos(k.out[0]), "K3 Owner LID no admin: informa No, tipo LID y sin identificadores", k.out);
  k = await dbg(SK, true, mkSock(), SK);
  ok(k.out.length === 1 && k.out[0] === "❌ Solo en grupos.", "K4 en chat privado el mensaje sigue siendo '❌ Solo en grupos.'", k.out);
  // control de acceso: igual que antes (exige isOwner; Admin2 y usuarios no reconocidos quedan fuera)
  for (const [quien, sd] of [["usuario no reconocido", "570000000071@s.whatsapp.net"], ["Admin2", PN2 + "@s.whatsapp.net"], ["admin del grupo", SK]]) {
    const sk = mkSock({ groupMetadata: metaAdmin(sd, true) }); const q = await dbg(sd, false, sk);
    ok(q.r === false && q.out.length === 0, `K5 !debug admin con isOwner=false (${quien}): sigue sin responder`, q);
  }
  r = await env("999", "!debug admin", G); ok(r.length === 1 && String(r[0].text).includes("Debug admin") && String(r[0].text).includes("Sender: oculto (tipo PN)") && sinDigitosLargos(String(r[0].text)), "K6 vía index.js: el Owner recibe la respuesta enmascarada", r.map(c => c.text));
  r = await env("558", "!debug admin", G); ok(!r.some(c => String(c.text).includes("Debug admin")), "K7 vía index.js: un usuario cualquiera sigue sin respuesta de !debug admin", r.map(c => c.text));
  const srcOwner = src("commands/owner/index.js");
  ok(!/Sender:\s*\\`\$\{sender\}/.test(srcOwner) && !/\$\{sender\}/.test(srcOwner), "K8 el módulo owner ya no interpola ${sender} en ningún mensaje");

  say("═══ I. Auditoría final de logs y consola");
  const logs = ["logs/errores.log", "logs/acciones.log", "logs/comandos.log"].map(f => fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "").join("\n");
  const consola = cap.filter(l => !l.startsWith("[DIAG LOCAL]")).join("\n");
  const fuga = (t) => /\d{9,}/.test(t.replace(/\[\d.*?\]/g, "")) || SINTETICAS.concat(["900000000"]).some(x => t.includes(x));
  ok(logs.includes("groupMetadata_error") && logs.includes("lidMapping_error") && logs.includes("lidMapping_no_disponible"), "I1 los fallos de resolución quedaron registrados con su causa");
  ok(!fuga(logs), "I2 logs/*.log no contienen identificadores completos ni números largos", (logs.match(/\d{9,}/g) || []).slice(0, 3));
  ok(!fuga(consola), "I3 la consola (salvo el detalle local explícito) tampoco", consola.split("\n").filter(fuga).slice(0, 2));
  ok((logs.match(/groupMetadata_error \(tipo=LID, contexto=grupo\)/g) || []).length === 1, "I4 anti-spam: varios fallos iguales seguidos generan 1 sola línea de log", (logs.match(/groupMetadata_error/g) || []).length);
  ok(sha(OWNERS_JSON) === OWNERS_HASH, "I5 config/owners.json idéntico al original al terminar");

  say(`\nRESULTADO: ${total - fails}/${total} PASS` + (fails ? `, ${fails} FALLOS` : " — TODAS LAS PRUEBAS PASAN"));
  process.exit(fails ? 1 : 0);
})().catch(e => { say("ERR HARNESS " + (e.stack || e)); process.exit(2); });
