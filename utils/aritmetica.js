function calcular(expresion) {
  const tokens = expresion.match(/\d+(?:\.\d*)?|\.\d+|[()+\-*/%]/g) || [];
  if (tokens.join("") !== expresion.replace(/\s/g, "")) throw new Error("Expresión inválida");
  let i = 0;
  function factor() {
    const t = tokens[i++];
    if (t === "+" || t === "-") return (t === "-" ? -1 : 1) * factor();
    if (t === "(") {
      const v = suma();
      if (tokens[i++] !== ")") throw new Error("Falta un paréntesis");
      return v;
    }
    if (t === undefined || !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(t)) throw new Error("Se esperaba un número");
    return Number(t);
  }
  function producto() {
    let valor = factor();
    while (["*", "/", "%"].includes(tokens[i])) {
      const op = tokens[i++];
      const siguiente = factor();
      valor = op === "*" ? valor * siguiente : op === "/" ? valor / siguiente : valor % siguiente;
    }
    return valor;
  }
  function suma() {
    let valor = producto();
    while (["+", "-"].includes(tokens[i])) {
      const op = tokens[i++];
      const siguiente = producto();
      valor = op === "+" ? valor + siguiente : valor - siguiente;
    }
    return valor;
  }
  const valor = suma();
  if (i !== tokens.length || !Number.isFinite(valor)) throw new Error("Resultado inválido");
  return valor;
}

module.exports = { calcular };
