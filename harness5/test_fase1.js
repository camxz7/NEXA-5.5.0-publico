process.env.OWNER="999";
const b = require("@whiskeysockets/baileys");
const app = require("./index.js");
const dbm = require("./database/dbManager");
const sesiones = require("./commands/juegos/sesiones");
const eco = require("./commands/juegos/economia");
const G="555@g.us"; let n=0;
const send = async (who,text,g=G)=>{ b.__out.length=0;
  await b.__h["messages.upsert"]({type:"notify",messages:[{key:{remoteJid:g,participant:who,fromMe:false,id:"M"+(++n)},message:{conversation:text}}]});
  return b.__out.map(o=>JSON.stringify(o.c).slice(0,90)); };
const ok=(c,m)=>console.log((c?"PASS ":"FAIL ")+m);
(async()=>{
  await app.startBot();
  // A
  const cfg = require("./config/config");
  const flushAnterior = cfg.FLUSH_INTERVALO;
  cfg.FLUSH_INTERVALO = 10;
  let r=await send("222@s.whatsapp.net","hola");
  ok(dbm.getGrupo(G).adminsOnly===false && r.length===0,"A grupo nuevo: adminsOnly=false, 'hola' sin borrado ni respuesta "+JSON.stringify(r));
  await new Promise((resolve) => setTimeout(resolve, 50));
  cfg.FLUSH_INTERVALO = flushAnterior;
  const actividad = JSON.parse(require("node:fs").readFileSync("data/db.json", "utf8")).grupos[G]?.actividad;
  ok(Object.values(actividad || {}).some((usuario) => usuario.mensajes === 1), "A1 un solo mensaje se guarda sin esperar otros mensajes");
  const old="777@g.us"; const c=dbm.getGrupo(old); c.adminsOnly=true; dbm.saveGrupo(old,c);
  r=await send("222@s.whatsapp.net","hola",old);
  ok(dbm.getGrupo(old).adminsOnly===true && r.length===1 && r[0].includes("delete"),"A2 grupo existente con adminsOnly:true conserva su config (sigue borrando)");
  // B
  let all=[]; for(const m of ["hola","hola","hola"]) all.push(...await send("333@s.whatsapp.net",m));
  ok(all.length===0,"B 'hola' x3 sin cooldown "+JSON.stringify(all));
  const r1=await send("334@s.whatsapp.net","!calcular: 1+1"); const r2=await send("334@s.whatsapp.net","!calcular: 2+2");
  ok(r1[0].includes("= *2*") && r2[0].includes("Espera"),"B2 comando seguido sí tiene cooldown: "+r2[0]);
  // C
  r=await send("222@s.whatsapp.net","!backup"); ok(r.length===1&&r[0].includes("Solo el creador"),"C usuario normal rechazado");
  r=await send("111@s.whatsapp.net","!backup"); ok(r.length===1&&r[0].includes("Solo el creador"),"C admin de grupo rechazado");
  b.__out.length=0; await b.__h["messages.upsert"]({type:"notify",messages:[{key:{remoteJid:G,participant:"999@s.whatsapp.net",fromMe:false,id:"O1"},message:{conversation:"!backup"}}]});
  ok(b.__out.length === 1 && /chat privado/.test(b.__out[0].c.text) && !b.__out[0].c.document, "C Owner en grupo no recibe el backup");
  const ownerChat = "999@s.whatsapp.net";
  b.__out.length=0; await b.__h["messages.upsert"]({type:"notify",messages:[{key:{remoteJid:ownerChat,fromMe:false,id:"O2"},message:{conversation:"!backup"}}]});
  ok(b.__out.some(o=>o.jid===ownerChat && o.c.document&&o.c.fileName.startsWith("nexa-backup")),"C Owner recibe el documento solo en privado");
  // D: deja transcurrir el cooldown real entre comandos de juego.
  const ahora = Date.now; let salto = 0;
  Date.now = () => ahora() + salto;
  const juego = (u,t) => { salto += 4001; return send(u,t); };
  const U="444@s.whatsapp.net";
  await juego(U,"!daily"); await juego(U,"!trivia"); const inicial=eco.getPerfil(U).monedas; await juego(U,"!apuesta 50");
  const antes=eco.getPerfil(U).monedas;
  r=await juego(U,"!rendirse");
  ok(r.length===1&&r[0].includes("La respuesta era")&&!r[0].includes("Ocurri"),"D !rendirse responde sin error "+r[0]);
  ok(!sesiones.obtener(G),"D sesión cerrada");
  const desp=eco.getPerfil(U).monedas; ok(inicial-desp===50&&antes===desp,"D (regla 1B) la apuesta se descuenta al apostar y rendirse no cobra de nuevo ("+inicial+"→"+antes+"→"+desp+")");
  r=await juego(U,"!rendirse"); ok(eco.getPerfil(U).monedas===desp&&r[0].includes("No hay ningún juego"),"D repetir !rendirse no cobra de nuevo");
  await juego(U,"!trivia"); r=await juego(U,"!rendirse"); ok(!sesiones.obtener(G)&&eco.getPerfil(U).monedas===desp,"D rendirse sin apuesta: cierra y no cobra");
  process.exit(0);
})().catch(e=>{console.error("ERR",e);process.exit(1)});
