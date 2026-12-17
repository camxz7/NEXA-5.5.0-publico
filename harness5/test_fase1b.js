process.env.COOLDOWN_MS = "100"; process.env.LIMITE_MIN = "1000";
process.env.OWNER="999"; process.env.ADMIN2="777";
process.env.GROQ_KEY="k"; process.env.GROK_KEY="k"; process.env.GLM_KEY="k"; process.env.GEMINI_KEY="k";
const fs=require("fs"), crypto=require("crypto");
const calls=[];
global.fetch = async (url, opts) => { const body=JSON.parse(opts.body); calls.push({url, body});
  return { ok:true, status:200, text:async()=>"",
    json: async()=>({ choices:[{message:{content:"RESP#"+calls.length}}], candidates:[{content:{parts:[{text:"RESP#"+calls.length}]}}] }) }; };
const b=require("@whiskeysockets/baileys"); const app=require("./index.js");
const dbm=require("./database/dbManager"), sesiones=require("./commands/juegos/sesiones"), eco=require("./commands/juegos/economia");
let n=0, fails=0; let unh=0; process.on("unhandledRejection",()=>unh++);
const ok=(c,m,extra)=>{ if(!c) fails++; console.log((c?"PASS ":"FAIL ")+m+(c?"":"  -> "+(extra===undefined?"":typeof extra==="string"?extra:JSON.stringify(extra)))); };
let avance = Date.now();
Date.now = () => avance;
const send=async(who,text,g)=>{ b.__out.length=0;
  avance += 150;
  await b.__h["messages.upsert"]({type:"notify",messages:[{key:{remoteJid:g,participant:who+"@s.whatsapp.net",fromMe:false,id:"M"+(++n)},message:{conversation:text}}]});
  return b.__out.map(o=>o.c.text!==undefined?o.c.text:JSON.stringify(o.c)); };
const readDB=(g)=>{ const d=JSON.parse(fs.readFileSync("data/db.json","utf8")); return (d.grupos||d.groups||{})[g]||{}; };
const msgsOf=(i)=>calls[i].body.messages;
(async()=>{
  await app.startBot();
  const OWN="999";
  console.log("═══ 1. systemOverride — mensajes que recibe el proveedor (Groq vía !comandos)");
  const GI="1@g.us";
  await send("301","!preguntas: que es una api",GI);
  const base=msgsOf(0)[0].content;
  ok(msgsOf(0).length===2 && msgsOf(0)[0].role==="system" && msgsOf(0)[1].role==="user","I0 sin override: [system, user] y system = prompt base", msgsOf(0).map(m=>m.role));
  const casos=[["!codigo: ordenar lista","experto programador","302"],["!traducir: hello world","traductor preciso","303"],["!resumir: texto largo de prueba","Devuelve solo el resumen","304"],["!explicar: que es una promesa","profesor experto","305"]];
  for(const [cmd,frag,u] of casos){ const i=calls.length; await send(u,cmd,GI); const m=msgsOf(i);
    const sys=m[0].content;
    ok(m.length===2&&m[0].role==="system"&&sys.startsWith(base)&&sys.includes(frag)&&sys.indexOf(base)<sys.indexOf(frag)&&sys.slice(base.length,base.length+2)==="\n\n"&&m[1].role==="user",
      `I1 ${cmd.split(":")[0]}: system = base + override (en ese orden) y luego la pregunta`, {roles:m.map(x=>x.role),sys:sys.slice(0,40)}); }
  { const i=calls.length; await send(OWN,"!preguntas: mi primera pregunta con contexto",GI);   // Owner: sin cooldown
    const j=calls.length; await send(OWN,"!codigo: segunda pregunta tipo codigo",GI); const m=msgsOf(j);
    ok(m.map(x=>x.role).join()==="system,user,assistant,user" && m[0].content.startsWith(base)&&m[0].content.includes("experto programador")&&m[1].content.includes("mi primera pregunta")&&m[3].content.includes("segunda pregunta"),
      "I2 orden completo con historial: base+override → historial → pregunta actual", m.map(x=>x.role+":"+x.content.slice(0,20))); }
  { const i=calls.length; await send("306","!preguntas: otra sin override",GI);
    ok(msgsOf(i)[0].content===base,"I3 sin override el system prompt es EXACTAMENTE el base anterior"); }
  console.log("── 1b. Otros proveedores (llamada directa a llamar())");
  const hist=[{role:"user",content:"h1"},{role:"assistant",content:"a1"}];
  for(const [nom,path] of [["grok","./providers/grok"],["glm","./providers/glm"]]){ const P=require(path); const i=calls.length;
    await P.llamar("Q",100,hist,"OVR"); const m=msgsOf(i); const sys=m[0].content;
    ok(m.map(x=>x.role).join()==="system,user,assistant,user"&&sys.includes("\n\nOVR")&&sys.endsWith("OVR")&&m[3].content==="Q",`P-${nom} con override: base+OVR → historial → pregunta`);
    const j=calls.length; await P.llamar("Q",100,hist); ok(!msgsOf(j)[0].content.includes("OVR"),`P-${nom} sin override: solo base`); }
  { const P=require("./providers/gemini"); const i=calls.length; await P.llamar("Q",100,hist,"OVR"); const bd=calls[i].body;
    ok(bd.system_instruction.parts.length===2&&bd.system_instruction.parts[1].text==="OVR"&&bd.contents.map(c=>c.role).join()==="user,model,user"&&bd.contents[2].parts[0].text==="Q","P-gemini con override: [base, OVR] y contents historial→pregunta");
    const j=calls.length; await P.llamar("Q",100,hist); ok(calls[j].body.system_instruction.parts.length===1,"P-gemini sin override: solo base"); }

  console.log("\n═══ 2. Caché IA");
  const GC="2@g.us";
  let i0=calls.length;
  const r1=await send("311","!codigo: hola mundo",GC); const r2=await send("312","!preguntas: hola mundo",GC);
  ok(calls.length-i0===2,"K1 !codigo: hola mundo → !preguntas: hola mundo = 2 llamadas (no se reutiliza)", calls.length-i0);
  ok(r1.at(-1).includes("💻")&&r2.at(-1).includes("🧠")&&r1.at(-1).split("RESP#")[1]!==r2.at(-1).split("RESP#")[1],"K1b respuestas distintas, cada una con su formato");
  i0=calls.length; await send("313","!codigo: hola mundo",GC);
  ok(calls.length===i0,"K2 misma consulta idéntica (mismo tipo, sin contexto) SÍ se reutiliza");
  i0=calls.length; await send("314","!traducir: hola mundo",GC); await send("315","!resumir: hola mundo",GC);
  ok(calls.length-i0===2,"K3 !traducir vs !resumir con mismo texto → no colisionan");
  // historiales diferentes
  i0=calls.length;
  await send("321","!preguntas: tema alfa",GC);                      // X sin historial previo → llamada
  await send("322","!preguntas: tema alfa",GC);                      // Y sin historial → cache hit
  ok(calls.length-i0===1,"K4 misma pregunta, ambos sin historial → se reutiliza (1 llamada)", calls.length-i0);
  ok(require("./database/contextos").getContexto(GC, "322@s.whatsapp.net").length === 2,
    "K4b un acierto de caché también guarda pregunta y respuesta en el contexto del usuario");
  const src=fs.readFileSync("commands/ia/index.js","utf8");
  const frag=src.slice(src.indexOf("function _hash"),src.indexOf("async function ejecutarIA"));
  const claveCacheIA=new Function("crypto",frag+"; return claveCacheIA;")(crypto);
  const pa={nombre:"Groq"}, pb={nombre:"Grok"};
  const H1=[{role:"user",content:"a"},{role:"assistant",content:"b"}], H2=[{role:"user",content:"c"},{role:"assistant",content:"d"}];
  const K=(t,p,q,o,h)=>claveCacheIA(t,p,q,o,h);
  ok(K("preguntas",pa,"Hola  ",null,[])===K("preguntas",pa,"hola",null,[]),"K6 pregunta normalizada (mayúsculas/espacios exteriores) → misma clave");
  ok(K("preguntas",pa,"x",null,H1)!==K("preguntas",pa,"x",null,H2),"K7 misma pregunta con historiales distintos → claves distintas");
  ok(K("preguntas",pa,"x",null,H1)!==K("preguntas",pa,"x",null,[]),"K8 con historial vs sin historial → claves distintas");
  ok(K("preguntas",pa,"x",null,[])!==K("preguntas",pb,"x",null,[]),"K9 distinto proveedor → claves distintas");
  ok(K("codigo",pa,"x","O",[])!==K("preguntas",pa,"x",null,[]),"K10 distinto tipo/override → claves distintas");
  ok(K("preguntas",pa,"x",null,H1)===K("preguntas",pa,"x",null,H1.map(m=>({...m}))),"K11 mismo historial → misma clave (estable)");
  // Prueba end-to-end con historiales distintos: dos Owners no existen; se fuerza con 2 llamadas del mismo Owner
  await send(OWN,"!limpiarcontexto",GC); i0=calls.length;
  await send(OWN,"!preguntas: igual pregunta e2e",GC);                 // sin historial → llamada 1
  await send(OWN,"!limpiarcontexto",GC);
  await send(OWN,"!preguntas: relleno para crear historial distinto",GC); // llamada 2 (crea historial)
  await send(OWN,"!preguntas: igual pregunta e2e",GC);                  // con historial → NO reutiliza → llamada 3
  ok(calls.length-i0===3,"K12 e2e: misma pregunta con historial distinto vuelve a consultar al proveedor", calls.length-i0);
  await send(OWN,"!limpiarcontexto",GC); i0=calls.length; await send(OWN,"!preguntas: igual pregunta e2e",GC);
  ok(calls.length===i0,"K13 e2e: con el historial vacío otra vez, reutiliza la respuesta sin contexto");

  console.log("\n═══ 3. autoAdvertir (antilink)");
  const prep=async(g)=>{ await send(OWN,"!antilink on",g); };   // Owner: sin cooldown
  const infr=(u,g,k=1)=>send(u,"mira https://spam.example.com/"+(++n),g);
  const removesDe=(g)=>b.__removes.filter(r=>r.jid===g);
  // W1 bot admin
  const W1="w1@g.us"; await prep(W1);
  let r=await infr("222",W1); let d=readDB(W1);
  ok(r.some(x=>x.includes("1/3")) && d.advertencias?.["222@s.whatsapp.net"]?.length===1,"W1.1 infracción 1 → 1/3, sin expulsión", r);
  const h0=d.historial?.[0]; ok(h0&&h0.admin==="BOT"&&h0.accion==="ADVERTIR"&&h0.objetivo==="222"&&h0.motivo==="Enviar enlaces no permitidos","W1.2 historial con argumentos en su orden", h0);
  r=await infr("222",W1); ok(r.some(x=>x.includes("2/3"))&&removesDe(W1).length===0,"W1.3 infracción 2 → 2/3, sin expulsión", r);
  r=await infr("222",W1); d=readDB(W1);
  ok(r.some(x=>x.includes("3/3")&&x.includes("Expulsado"))&&removesDe(W1).length===1&&removesDe(W1)[0].action==="remove"&&removesDe(W1)[0].ids[0]==="222@s.whatsapp.net","W1.4 infracción 3 → expulsión (1 llamada remove)", [r,removesDe(W1).length]);
  ok(d.historial?.[0]?.accion==="AUTO-EXPULSAR"&&!d.advertencias?.["222@s.whatsapp.net"],"W1.5 historial AUTO-EXPULSAR y advertencias reiniciadas", d.historial?.[0]);
  r=await infr("222",W1); ok(removesDe(W1).length===1&&r.some(x=>x.includes("1/3")),"W1.6 4.ª infracción (usuario que vuelve) → vuelve a 1/3, sin segunda expulsión");
  // W2 bot NO admin
  const W2="w2@g.us"; b.__cfg.botAdmin[W2]=false; await prep(W2);
  for(let k=0;k<3;k++) r=await infr("222",W2);
  ok(removesDe(W2).length===0&&r.some(x=>x.includes("no es administrador")),"W2.1 bot sin admin: 3.ª infracción NO intenta expulsar y lo comunica", r);
  r=await infr("222",W2); d=readDB(W2);
  ok(removesDe(W2).length===0&&d.advertencias["222@s.whatsapp.net"].length===4,"W2.2 4.ª infracción: sigue sin expulsar, 4 advertencias registradas");
  // W3 remove lanza error
  const W3="w3@g.us"; b.__cfg.failRemove[W3]=true; await prep(W3);
  for(let k=0;k<3;k++) r=await infr("222",W3); d=readDB(W3);
  ok(removesDe(W3).length===1&&r.some(x=>x.includes("No pude completar"))&&d.advertencias["222@s.whatsapp.net"].length===3,"W3.1 error al expulsar: se informa, advertencias se conservan", r);
  // W3b status 403
  const W3b="w3b@g.us"; b.__cfg.statusRemove[W3b]="403"; await prep(W3b);
  for(let k=0;k<3;k++) r=await infr("222",W3b); d=readDB(W3b);
  ok(r.some(x=>x.includes("No pude completar"))&&!r.some(x=>x.includes("Expulsado"))&&d.advertencias["222@s.whatsapp.net"].length===3,"W3.2 status 403 devuelto sin excepción: se trata como fallo", r);
  const elog=fs.existsSync("logs/errores.log")?fs.readFileSync("logs/errores.log","utf8"):"";
  ok(elog.includes("autoAdvertir: falló la expulsión")&&elog.includes("autoAdvertir: no se expulsó"),"W3.3 los fallos quedan registrados en logs/errores.log");
  // W4 exentos
  const W4="w4@g.us"; await prep(W4);
  for(let k=0;k<4;k++) r=await infr("777",W4);   // Admin2
  ok(removesDe(W4).length===0&&r.length===0&&!readDB(W4).advertencias?.["777@s.whatsapp.net"],"W4.1 Admin2 no recibe advertencia ni se expulsa", r);
  for(let k=0;k<4;k++) await infr("111",W4); for(let k=0;k<4;k++) await infr(OWN,W4); d=readDB(W4);
  ok(removesDe(W4).length===0&&!d.advertencias?.["111@s.whatsapp.net"]&&!d.advertencias?.[OWN+"@s.whatsapp.net"],"W4.2 admin de grupo y Owner no reciben advertencias ni expulsión");
  // W5 concurrencia
  const W5="w5@g.us"; await prep(W5); await infr("222",W5); await infr("222",W5);
  const up=(id)=>b.__h["messages.upsert"]({type:"notify",messages:[{key:{remoteJid:W5,participant:"222@s.whatsapp.net",fromMe:false,id},message:{conversation:"https://a.example.com/"+id}}]});
  await Promise.all([up("c1"),up("c2")]);
  ok(removesDe(W5).length===1,"W5 dos infracciones simultáneas en el umbral → UNA sola expulsión", removesDe(W5).length);

  console.log("\n═══ 4. Apuestas de tres intentos (!responder) — regla: vencer/reemplazar/agotar = PÉRDIDA, sin reembolso");
  fs.writeFileSync("database/economia.json","{}");
  let seq=0; const nuevo=(saldo)=>{ const id=String(7000+(++seq)); eco.sumar(id+"@s.whatsapp.net",{monedas:saldo}); return id; };
  const J=(id)=>id+"@s.whatsapp.net"; const sal=(id)=>eco.getPerfil(J(id)).monedas;
  const mk=()=>"g"+(++seq)+"@g.us";
  const bet=async(u,g,monto=50,cmd="!trivia")=>{ await send(u,cmd,g); await send(u,"!apuesta "+monto,g); return sesiones.obtener(g); };
  const mala=(k)=>"respuesta_incorrecta_"+k;
  const capturaTimer=async(fn)=>{ const cap=[]; const st=global.setTimeout; global.setTimeout=(f,ms,...a)=>{ if(ms===90000) cap.push(f); return st(()=>{},0); }; try{ await fn(); } finally { global.setTimeout=st; } return cap; };
  const espiar=()=>{ const llamadas=[]; const os=eco.sumar, oq=eco.quitar; eco.sumar=(...a)=>{llamadas.push(["sumar",a[1]]);return os.apply(eco,a)}; eco.quitar=(...a)=>{llamadas.push(["quitar",a[1]]);return oq.apply(eco,a)}; return {llamadas,fin:()=>{eco.sumar=os;eco.quitar=oq;}}; };

  { // T1 mensajes normales no consumen intentos
    const g=mk(), u=nuevo(100), o=nuevo(100); const ses=await bet(u,g);
    const resp=String(ses.respuesta);
    const r=[]; for(const m of ["hola a todos","jaja "+mala(1),mala(2),"cualquier cosa"]) r.push(...await send(u,m,g)); r.push(...await send(o,"buenas",g));
    ok(ses.intentos===0&&r.length===0&&sal(u)===50,"T1 conversación normal (bettor y otros): 0 intentos consumidos, sin respuestas del bot", {i:ses.intentos,r});
    r.length=0; r.push(...await send(u,resp,g));
    ok(sesiones.obtener(g)===ses&&ses.intentos===0&&sal(u)===50&&r.length===0,"T1b respuesta correcta SIN !responder en ronda apostada: se ignora (ni paga ni consume)", {r,s:sal(u)});
  }
  { // T2 otro usuario no puede responder
    const g=mk(), u=nuevo(100), o=nuevo(100); const ses=await bet(u,g); const resp=String(ses.respuesta);
    let r=await send(o,"!responder "+resp,g);
    ok(r[0].includes("Solo quien apostó")&&ses.intentos===0&&!!sesiones.obtener(g)&&sal(o)===100&&sal(u)===50,"T2 otro usuario no puede responder por el apostador (correcta)", r);
    r=await send(o,"!responder "+mala(1),g); ok(ses.intentos===0&&r[0].includes("Solo quien apostó"),"T2b otro usuario con respuesta incorrecta tampoco consume intentos");
    r=await send(o,"!rendirse",g); ok(!!sesiones.obtener(g)&&sal(u)===50,"T2c otro usuario no puede rendirse por él");
  }
  { // T3 primer intento
    const g=mk(), u=nuevo(100); const ses=await bet(u,g); const resp=String(ses.respuesta);
    ok(sal(u)===50,"T14a la apuesta se descuenta al aceptarla (100→50)");
    const r=await send(u,"!responder "+resp,g);
    ok(sal(u)===150&&r[0].includes("+100")&&!sesiones.obtener(g)&&ses.resultado?.tipo==="ganada","T3 acierto en el 1.er intento: pago total 2× (50→150; neto +50) y cierra", {s:sal(u),r});
  }
  { // T4 segundo intento
    const g=mk(), u=nuevo(100); const ses=await bet(u,g); const resp=String(ses.respuesta);
    let r=await send(u,"!responder "+mala(1),g); r=await send(u,"!responder "+resp,g);
    ok(sal(u)===150&&r[0].includes("+100")&&!sesiones.obtener(g),"T4 acierto en el 2.º intento: paga 2×", {s:sal(u),r});
  }
  { // T5 tercer intento
    const g=mk(), u=nuevo(100); const ses=await bet(u,g); const resp=String(ses.respuesta);
    await send(u,"!responder "+mala(1),g); await send(u,"!responder "+mala(2),g);
    ok(ses.intentos===2&&!!sesiones.obtener(g),"T5a tras 2 fallos quedan vivos (2 intentos usados)");
    const r=await send(u,"!responder "+resp,g);
    ok(sal(u)===150&&r[0].includes("+100")&&!sesiones.obtener(g),"T5 acierto en el 3.er intento: paga 2×", {s:sal(u),r});
  }
  { // T6 un fallo consume exactamente uno
    const g=mk(), u=nuevo(100); const ses=await bet(u,g);
    let r=await send(u,"!responder "+mala(1),g); ok(ses.intentos===1&&r[0].includes("Te quedan *2*"),"T6 1.er fallo → exactamente 1 intento consumido", {i:ses.intentos,r});
    r=await send(u,"!responder "+mala(2),g); ok(ses.intentos===2&&r[0].includes("Te quedan *1* intento"),"T6b 2.º fallo → 2 consumidos", {i:ses.intentos,r});
    r=await send(u,"!responder",g); ok(ses.intentos===2&&r[0].includes("Uso"),"T6c !responder vacío no consume intento");
    ok(sal(u)===50,"T6d el saldo no cambia durante los fallos");
  }
  { // T7 y T8 tres fallos = pérdida; no más respuestas
    const g=mk(), u=nuevo(100); const ses=await bet(u,g); const resp=String(ses.respuesta); const esp=espiar();
    await send(u,"!responder "+mala(1),g); await send(u,"!responder "+mala(2),g); const r=await send(u,"!responder "+mala(3),g);
    ok(r[0].includes("Sin intentos")&&r[0].includes("perdiste")&&!sesiones.obtener(g)&&sal(u)===50&&ses.resultado?.motivo==="intentos","T7 tres fallos → pierde la apuesta (saldo 50, sin reembolso) y cierra", {s:sal(u),r});
    const r2=await send(u,"!responder "+resp,g); const r3=await send(u,"!responder "+mala(4),g);
    ok(r2[0].includes("No hay ningún juego")&&r3[0].includes("No hay ningún juego")&&sal(u)===50,"T8 tras agotar intentos NO se aceptan respuestas (ni la correcta); saldo intacto", {r2,r3,s:sal(u)});
    esp.fin(); ok(esp.llamadas.length===0,"T7b la pérdida no hace ninguna operación de economía (ni reembolso ni cobro extra)", esp.llamadas);
  }
  { // T9 rendirse
    const g=mk(), u=nuevo(100); const ses=await bet(u,g); const esp=espiar();
    let r=await send(u,"!rendirse",g);
    ok(r[0].includes("Perdiste 50")&&sal(u)===50&&!sesiones.obtener(g)&&ses.resultado?.motivo==="rendicion","T9 !rendirse → pérdida única (saldo 50) y cierra", {s:sal(u),r});
    r=await send(u,"!rendirse",g); esp.fin();
    ok(r[0].includes("No hay ningún juego")&&sal(u)===50&&esp.llamadas.length===0,"T9b segundo !rendirse no cobra ni devuelve nada", {s:sal(u),l:esp.llamadas});
  }
  { // T10 expiración por temporizador (controlado)
    const g=mk(), u=nuevo(100); let ses;
    const cap=await capturaTimer(async()=>{ await send(u,"!trivia",g); });
    await send(u,"!apuesta 50",g); ses=sesiones.obtener(g); const esp=espiar();
    ok(cap.length===1&&sal(u)===50,"T10a apostó y se capturó el temporizador de 90 s", cap.length);
    cap[0]();
    ok(sal(u)===50&&!sesiones.obtener(g)&&ses.resultado?.tipo==="perdida"&&ses.resultado?.motivo==="expirada","T10 vencimiento por temporizador → pérdida (saldo 50, SIN reembolso) y limpia la sesión", {s:sal(u),res:ses.resultado});
    esp.fin(); ok(esp.llamadas.length===0,"T10b el vencimiento no toca la economía", esp.llamadas);
    const r=await send(u,"!responder x",g); ok(r[0].includes("No hay ningún juego"),"T16a sesión vencida no acepta respuestas");
  }
  { // T11 varias rutas de cierre: una sola liquidación
    const g=mk(), u=nuevo(100); let ses;
    const cap=await capturaTimer(async()=>{ await send(u,"!trivia",g); }); await send(u,"!apuesta 50",g); ses=sesiones.obtener(g);
    const esp=espiar();
    sesiones.cerrar(g); cap[0](); sesiones.cerrar(g); await send(u,"hola",g); cap[0]();
    ok(ses.resultado.motivo==="cerrada"&&sal(u)===50&&!sesiones.obtener(g),"T11 cerrar+temporizador+cerrar+mensaje: gana la primera ruta ('cerrada'), saldo 50", {res:ses.resultado,s:sal(u)});
    esp.fin(); ok(esp.llamadas.filter(c=>c[0]==="sumar").length===0,"T11c.1 rutas cerrar/temporizador/mensaje: ninguna invocó economia.sumar (no hay reembolsos)", esp.llamadas);
    // ruta por mensaje primero, temporizador después
    const g2=mk(), u2=nuevo(100); let ses2;
    const cap2=await capturaTimer(async()=>{ await send(u2,"!trivia",g2); }); await send(u2,"!apuesta 50",g2); ses2=sesiones.obtener(g2);
    const esp2=espiar(); ses2.expira=Date.now()-1; const r=await send(u,"hola",g2); cap2[0](); cap2[0](); esp2.fin();
    ok(r.length===1&&r[0].includes("perdió su apuesta de 50")&&!r[0].includes("devolvi")&&sal(u2)===50&&ses2.resultado.tipo==="perdida","T11b vencimiento detectado por mensaje y luego el temporizador x2 → una pérdida, un aviso 'perdió su apuesta', saldo 50", {r,s:sal(u2)});
    ok(esp2.llamadas.length===0,"T11c.2 vencimiento por mensaje + temporizador x2: cero operaciones de economía", esp2.llamadas);
  }
  { // T12 reemplazo
    const g=mk(), u=nuevo(100), o=nuevo(100); const ses=await bet(u,g); const esp=espiar();
    const ajeno=await send(o,"!adivina",g);
    ok(/apuesta ajena/i.test(ajeno[0])&&sesiones.obtener(g)===ses&&sal(u)===50,"T12a otro usuario no puede reemplazar una apuesta activa");
    await send(u,"!adivina",g); const nueva=sesiones.obtener(g);
    ok(ses.resultado?.motivo==="reemplazada"&&ses.liquidada===true&&sal(u)===50&&nueva!==ses&&!nueva.apuesta,"T12 el propio apostador reemplaza la sesión apostada → pérdida única (saldo 50), nueva sesión sin apuesta", {res:ses.resultado,s:sal(u)});
    esp.fin(); ok(esp.llamadas.length===0,"T12b el reemplazo no toca la economía");
    const r=await send(u,"!responder x",g); ok(r[0].includes("solo se usa en rondas con apuesta"),"T12c el apostador ya no tiene apuesta en la sesión nueva");
  }
  { // T13 sin apuesta: comportamiento anterior
    const g=mk(), u=nuevo(100); await send(u,"!trivia",g); const ses=sesiones.obtener(g); const resp=String(ses.respuesta);
    let r=await send(u,mala(1),g); ok(r.length===0&&!!sesiones.obtener(g),"T13a texto incorrecto sin apuesta: se ignora como charla");
    r=await send(u,"!responder "+resp,g); ok(r[0].includes("solo se usa en rondas con apuesta")&&!!sesiones.obtener(g)&&sal(u)===100,"T13b !responder en ronda sin apuesta: informa y no hace nada");
    r=await send("999999",resp,g); ok(r[0].includes("+15")&&sal("999999")===15&&!sesiones.obtener(g),"T13c cualquiera acierta escribiendo la respuesta: +15 como antes");
    await send(u,"!trivia",g); sesiones.obtener(g).expira=Date.now()-1; r=await send(u,"hola",g);
    ok(r[0].includes("El tiempo se acabó")&&!r[0].includes("Perdiste")&&!r[0].includes("devolvi"),"T13d vencimiento sin apuesta: mensaje de siempre, sin menciones de apuesta", r);
    r=await send(u,"!pista",g); ok(r[0].includes("No hay ningún juego"),"T13e !pista sin sesión sigue igual");
  }
  { // T14 descuento único
    const g=mk(), u=nuevo(100); await send(u,"!trivia",g); await send(u,"!apuesta 50",g);
    let r=await send(u,"!apuesta 30",g);
    ok(sal(u)===50&&r[0].includes("Ya apostaste"),"T14 segunda !apuesta rechazada: no se descuenta de nuevo (queda 50)", {s:sal(u),r});
    const r2=await send(u,"!apuesta 500",g); ok(sal(u)===50,"T14b sigue en 50");
    sesiones.cerrar(g);
  }
  { // T15 eventos duplicados/concurrentes
    const g=mk(), u=nuevo(100); const ses=await bet(u,g); const resp=String(ses.respuesta);
    const up=(txt,id)=>b.__h["messages.upsert"]({type:"notify",messages:[{key:{remoteJid:g,participant:J(u),fromMe:false,id},message:{conversation:txt}}]});
    avance += 150; b.__out.length=0; await Promise.all([up("!responder "+resp,"d1"),up("!responder "+resp,"d2"),up("!responder "+resp,"d3")]);
    const pagos=b.__out.filter(o=>String(o.c.text).includes("Correcto")).length;
    ok(sal(u)===150&&pagos===1,"T15a 3 !responder correctos simultáneos → UN solo pago (saldo 150)", {s:sal(u),pagos});
    const g2=mk(), u2=nuevo(100); await bet(u2,g2);
    const up2=(txt,id)=>b.__h["messages.upsert"]({type:"notify",messages:[{key:{remoteJid:g2,participant:J(u2),fromMe:false,id},message:{conversation:txt}}]});
    avance += 150; b.__out.length=0; await Promise.all([up2("!rendirse","r1"),up2("!rendirse","r2")]);
    ok(sal(u2)===50&&b.__out.filter(o=>String(o.c.text).includes("Perdiste 50")).length===1,"T15b 2 !rendirse simultáneos → una sola pérdida (saldo 50)", sal(u2));
    // El Owner conserva su exención. Así todas las llamadas llegan al juego y
    // la prueba sigue verificando concurrencia del juego, no el limitador.
    const g3=mk(), u3=OWN;
    eco.sumar(J(u3), { monedas: 100 - sal(u3) });
    const s3=await bet(u3,g3);
    const up3=(txt,id)=>b.__h["messages.upsert"]({type:"notify",messages:[{key:{remoteJid:g3,participant:J(u3),fromMe:false,id},message:{conversation:txt}}]});
    b.__out.length=0; await Promise.all([1,2,3,4,5].map(k=>up3("!responder "+mala(k),"w"+k)));
    const txts=b.__out.map(o=>String(o.c.text));
    ok(txts.filter(x=>x.includes("Sin intentos")).length===1&&txts.filter(x=>x.includes("Te quedan")).length===2&&sal(u3)===50&&s3.intentos<=3,"T15c 5 respuestas incorrectas simultáneas → exactamente 3 intentos útiles y 1 pérdida", {txts:txts.map(x=>x.slice(0,25)),i:s3.intentos});
  }
  { // T17 conversación y comandos desconocidos
    const g=mk(), u=nuevo(100); await bet(u,g);
    let r=await send(u,"!comandoquenoexiste 123",g); ok(r.length===1&&/No reconozco el comando \*!comandoquenoexiste\*/.test(r[0])&&!/Ocurrió un error/.test(r[0]),"T17a comando desconocido: ayuda breve (CAMBIO DELIBERADO Fase 5: antes era silencio)", r);
    r=await send("888001","buenos días a todos",g); ok(r.length===0,"T17b conversación ordinaria: sin respuesta");
    r=await send(u,"!pista",g); ok(r[0].includes("Pista"),"T17c !pista sigue funcionando en ronda apostada");
    r=await send(u,"!juegos",g); ok(r.length===1&&!/Ocurrió un error/.test(r[0])&&/!trivia/.test(r[0]),"T17d !juegos responde con el menú (antes pasaba aunque respondiera el error genérico)", r);
    sesiones.cerrar(g);
  }
  { // T18 sesiones independientes
    const g1=mk(), g2=mk(), u=nuevo(300); const s1=await bet(u,g1,50); const s2=await bet(u,g2,50); const resp2=String(s2.respuesta);
    ok(s1!==s2&&sal(u)===200,"T18a mismo usuario con dos apuestas en dos chats: 2 descuentos independientes (300→200)");
    await send(u,"!responder "+mala(1),g1); await send(u,"!responder "+mala(2),g1); await send(u,"!responder "+mala(3),g1);
    ok(s1.resultado?.motivo==="intentos"&&!sesiones.obtener(g1)&&s2.intentos===0&&s2.liquidada===false&&!!sesiones.obtener(g2),"T18b perder en el chat 1 no afecta intentos ni liquidación del chat 2");
    const r=await send(u,"!responder "+resp2,g2); ok(sal(u)===300&&r[0].includes("+100"),"T18c el chat 2 sigue pagando 2× (200→300)", {s:sal(u),r});
  }
  { // Extra: fallo de pago al acertar → se puede reintentar, sin pérdida ni doble pago
    const g=mk(), u=nuevo(100); const ses=await bet(u,g); const resp=String(ses.respuesta);
    const orig=eco.sumar; let tirada=false; eco.sumar=function(...a){ if(!tirada){ tirada=true; throw new Error("fallo simulado"); } return orig.apply(this,a); };
    let r=await send(u,"!responder "+resp,g);
    ok(sal(u)===50&&!!sesiones.obtener(g)&&ses.liquidada===false&&ses.intentos===0,"X1 si el pago falla: apuesta viva, sin liquidar, sin intento consumido", {s:sal(u),l:ses.liquidada,i:ses.intentos});
    r=await send(u,"!responder "+resp,g); eco.sumar=orig;
    ok(sal(u)===150&&!sesiones.obtener(g),"X2 el reintento paga una sola vez (150)", sal(u));
  }
  { // Extra: !responder tras vencer por tiempo detectado en el propio !responder
    const g=mk(), u=nuevo(100); const ses=await bet(u,g); ses.expira=Date.now()-1;
    const r=await send(u,"!responder "+String(ses.respuesta),g);
    ok(r[0].includes("perdió su apuesta")&&sal(u)===50&&!sesiones.obtener(g),"X3 !responder llegando tras los 90 s (aunque sea correcta) → pérdida, no paga", {r,s:sal(u)});
  }

  console.log("\n═══ 5. Aviso al grupo cuando la apuesta vence por el temporizador de 90 s");
  const tick=()=>new Promise(r=>setImmediate(r));
  const avisos=()=>b.__out.filter(o=>String(o.c.text).includes("El tiempo se acabó"));
  const upG=(g,u,txt,id)=>b.__h["messages.upsert"]({type:"notify",messages:[{key:{remoteJid:g,participant:J(u),fromMe:false,id},message:{conversation:txt}}]});
  { // E1 aviso con contenido correcto
    const g=mk(), u=nuevo(100); const cap=await capturaTimer(async()=>{ await send(u,"!trivia",g); }); await send(u,"!apuesta 50",g);
    const ses=sesiones.obtener(g); const resp=String(ses.respuesta); const esp=espiar();
    b.__out.length=0; cap[0](); await tick(); esp.fin(); const av=avisos();
    ok(av.length===1&&av[0].jid===g,"E1a el temporizador envía UN aviso al grupo correcto", av.length);
    ok(av[0]&&av[0].c.text.includes("La respuesta era: *"+resp+"*")&&av[0].c.text.includes("perdió su apuesta de 50")&&JSON.stringify(av[0].c.mentions)===JSON.stringify([J(u)]),"E1b el aviso indica tiempo agotado, respuesta correcta, apostador (mención) y apuesta perdida", av[0]&&av[0].c);
    ok(sal(u)===50&&esp.llamadas.length===0&&!sesiones.obtener(g)&&ses.resultado?.motivo==="expirada","E1c sin reembolso: saldo 50, cero operaciones de economía, sesión limpiada, resultado 'expirada'", {s:sal(u),l:esp.llamadas});
  }
  { // E2 temporizador primero, mensaje después
    const g=mk(), u=nuevo(100), o=nuevo(100); const cap=await capturaTimer(async()=>{ await send(u,"!trivia",g); }); await send(u,"!apuesta 50",g);
    b.__out.length=0; cap[0](); await tick(); const n1=avisos().length;
    const r=await send(o,"hola",g); const r2=await send(u,"!responder lo que sea",g);
    ok(n1===1&&r.length===0&&!r2.some(x=>x.includes("El tiempo se acabó")),"E2 temporizador y luego mensajes: el aviso no se repite", {n1,r,r2});
  }
  { // E3 mensaje primero, temporizador después (x2)
    const g=mk(), u=nuevo(100), o=nuevo(100); const cap=await capturaTimer(async()=>{ await send(u,"!trivia",g); }); await send(u,"!apuesta 50",g);
    sesiones.obtener(g).expira=Date.now()-1; const r=await send(o,"hola",g);
    b.__out.length=0; cap[0](); cap[0](); await tick();
    ok(r.length===1&&r[0].includes("perdió su apuesta de 50")&&b.__out.length===0&&sal(u)===50,"E3 vencimiento detectado por mensaje y luego el temporizador x2: un solo aviso en total", {r,extra:b.__out.length});
  }
  { // E4 coincidencia real: el temporizador dispara mientras un !responder está en curso (sesión obsoleta)
    const g=mk(), u=nuevo(100); const cap=await capturaTimer(async()=>{ await send(u,"!trivia",g); }); await send(u,"!apuesta 50",g);
    const resp=String(sesiones.obtener(g).respuesta); const gaming=require("./commands/juegos/gaming"); const origG=gaming.manejar;
    gaming.manejar=async(...a)=>{ gaming.manejar=origG; cap[0](); return origG(...a); };
    avance += 150; b.__out.length=0; await upG(g,u,"!responder "+resp,"co1"); await tick(); gaming.manejar=origG;
    const textos=b.__out.map(o=>String(o.c.text));
    ok(textos.filter(x=>x.includes("El tiempo se acabó")).length===1&&sal(u)===50&&textos.some(x=>x.includes("No hay ningún juego"))&&!textos.some(x=>x.includes("Correcto")),"E4 temporizador + !responder coincidentes: un solo aviso de expiración, sin pago (saldo 50)", textos.map(x=>x.slice(0,30)));
  }
  { // E5 sesión sin apuesta: el temporizador sigue en silencio (comportamiento previo)
    const g=mk(), u=nuevo(100); const cap=await capturaTimer(async()=>{ await send(u,"!trivia",g); });
    b.__out.length=0; cap[0](); await tick();
    ok(b.__out.length===0&&!sesiones.obtener(g),"E5 sesión sin apuesta: vence sin aviso (como antes)");
  }
  { // E6 si el envío falla, no hay caída ni rechazo no manejado y la liquidación se mantiene
    const g=mk(), u=nuevo(100); const cap=await capturaTimer(async()=>{ await send(u,"!trivia",g); }); await send(u,"!apuesta 50",g); const ses=sesiones.obtener(g);
    const sk=b.default(); const origSend=sk.sendMessage; const u0=unh; sk.sendMessage=async()=>{ throw new Error("sin red"); };
    cap[0](); await tick(); await tick(); sk.sendMessage=origSend;
    ok(unh===u0&&ses.liquidada===true&&sal(u)===50&&!sesiones.obtener(g),"E6 fallo al enviar el aviso: sin rechazo no manejado; apuesta liquidada y sesión cerrada", {unh:unh-u0});
  }
  { // E7 reemplazo: el temporizador de la sesión vieja no avisa
    const g=mk(), u=nuevo(100); const cap=await capturaTimer(async()=>{ await send(u,"!trivia",g); }); await send(u,"!apuesta 50",g);
    await send(u,"!adivina",g); b.__out.length=0; cap[0](); await tick();
    ok(b.__out.length===0&&sal(u)===50,"E7 sesión reemplazada: su temporizador ya no avisa ni liquida de nuevo");
  }
  { // E9 liquidación ya hecha por otra ruta pero la sesión aún presente: el temporizador no avisa
    const g=mk(), u=nuevo(100); const cap=await capturaTimer(async()=>{ await send(u,"!trivia",g); }); await send(u,"!apuesta 50",g);
    const ses=sesiones.obtener(g); ses.liquidada=true; ses.resultado={tipo:"perdida",motivo:"intentos"};
    b.__out.length=0; cap[0](); await tick();
    ok(b.__out.length===0&&ses.resultado.motivo==="intentos"&&sal(u)===50,"E9 apuesta ya liquidada por otra ruta: el temporizador no avisa ni sobrescribe el resultado", {n:b.__out.length,res:ses.resultado});
  }
  { // E8 desacoplamiento: sesiones.js no conoce Baileys
    const src=fs.readFileSync("commands/juegos/sesiones.js","utf8").split("\n").map(l=>l.replace(/\/\/.*$/,"")).join("\n");   // sin comentarios
    ok(!/baileys|sock|require\(/i.test(src),"E8 el código de sesiones.js no importa nada ni referencia Baileys/'sock' (el envío llega por el callback de la sesión)");
  }
  console.log("\nRESULTADO: "+(fails?fails+" FALLOS":"TODAS LAS PRUEBAS PASAN"));
  process.exit(fails?1:0);
})().catch(e=>{console.error("ERR HARNESS",e);process.exit(2)});
