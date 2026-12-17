const { identidadChatPrivado } = require("./chatPrivado");
const { esOwnerAsync } = require("../middlewares/owner");

const AVISO_PRIVADO = "Usa este comando en tu chat privado con Nexa.";

async function ownerEnPrivado(sock, from, sender, isOwner) {
  const id = isOwner === true && identidadChatPrivado(from, sender);
  return Boolean(id && await esOwnerAsync(sock, id, null));
}

function limiteRegistros(argumento, defecto = 15) {
  if (!argumento) return defecto;
  if (!/^\d+$/.test(argumento)) return 1;
  return Math.max(1, Math.min(Number(argumento), 40));
}

module.exports = { AVISO_PRIVADO, ownerEnPrivado, limiteRegistros };
