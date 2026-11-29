// Condição de lançamento da página do Expert iFood (página de vendas v2, 28/11/2026).
// O cronômetro conta até uma data fixa, igual para todo visitante. Nunca reinicia por visita.
// Antes do prazo: mostra o que tem [data-lancamento] (preço riscado, cronômetro, "termina em").
// Depois do prazo, ou com data inválida: esconde tudo isso e a página só mostra o preço atual.
// Sem JS, os blocos [data-lancamento] ficam escondidos (atributo hidden no HTML): nada fala em "acaba".

// DECIDIDO POR VINÍCIUS (28/11/2026): fim do lançamento em 20/12/2026, às 23h59.
var PRAZO = "2026-12-20T23:59:00-03:00";
// DECIDIDO POR VINÍCIUS (28/11/2026): R$ 97 a partir de 21/12/2026. O preço muda de fato no Mercado Pago e no Vini nesse dia.
// Em 21/12 a virada é sozinha: aqui, todo [data-preco-atual] vira PRECO_DEPOIS e o data-valor do formulário vira o data-valor-depois;
// no Vini, precoExpertIfood() cobra R$ 97 pelo mesmo prazo.
var PRECO_DEPOIS = "R$ 97";

(function (raiz, fabrica) {
  var api = fabrica();
  if (typeof module === "object" && module.exports) module.exports = api;
  else {
    raiz.ZattiOferta = api;
    if (raiz.document) raiz.document.addEventListener("DOMContentLoaded", function () { api.iniciar(raiz.document); });
  }
})(typeof window !== "undefined" ? window : this, function () {
  function prazoMs(prazo) {
    var t = Date.parse(prazo);
    return isFinite(t) ? t : null;
  }

  // Quanto falta, em partes inteiras. null quando o prazo é inválido ou já passou.
  function restante(agora, prazo) {
    var fim = prazoMs(prazo);
    if (fim === null) return null;
    var ms = fim - agora;
    if (ms <= 0) return null;
    var s = Math.floor(ms / 1000);
    return { dias: Math.floor(s / 86400), horas: Math.floor((s % 86400) / 3600), minutos: Math.floor((s % 3600) / 60), segundos: s % 60 };
  }

  // "20/12, às 23h59", lido direto da constante (o horário já vem no fuso de Brasília).
  function prazoTexto(prazo) {
    var m = /^\d{4}-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(prazo));
    return m ? m[2] + "/" + m[1] + ", às " + m[3] + "h" + m[4] : "";
  }

  function dois(n) { return (n < 10 ? "0" : "") + n; }

  function aplicar(doc, agora, prazo, precoDepois) {
    var r = restante(agora, prazo);
    var ativo = r !== null;
    doc.querySelectorAll("[data-lancamento]").forEach(function (el) { el.hidden = !ativo; });
    doc.querySelectorAll("[data-pos-lancamento]").forEach(function (el) { el.hidden = ativo; });
    if (!ativo) {
      // Depois do prazo (21/12 em diante): todo preço marcado vira o novo e o formulário manda o valor novo ao Pixel.
      doc.querySelectorAll("[data-preco-atual]").forEach(function (el) { el.textContent = precoDepois; });
      doc.querySelectorAll("form[data-valor-depois]").forEach(function (f) { f.setAttribute("data-valor", f.getAttribute("data-valor-depois")); });
      return false;
    }
    doc.querySelectorAll("[data-preco-depois]").forEach(function (el) { el.textContent = precoDepois; });
    doc.querySelectorAll("[data-prazo-texto]").forEach(function (el) { el.textContent = prazoTexto(prazo); });
    doc.querySelectorAll("[data-contador]").forEach(function (el) {
      var partes = { d: r.dias, h: dois(r.horas), m: dois(r.minutos), s: dois(r.segundos) };
      Object.keys(partes).forEach(function (k) {
        var alvo = el.querySelector("[data-" + k + "]");
        if (alvo) alvo.textContent = String(partes[k]);
      });
    });
    return true;
  }

  function iniciar(doc) {
    // Barra fixa com preço e botão: aparece depois que o topo sai da tela (com ou sem prazo ativo).
    var barra = doc.querySelector(".rx-barra");
    var topo = doc.getElementById("topo");
    if (barra && topo && typeof IntersectionObserver !== "undefined") {
      new IntersectionObserver(function (entradas) {
        var mostrar = !entradas[0].isIntersecting;
        barra.classList.toggle("is-on", mostrar);
        doc.body.classList.toggle("rx-barra-on", mostrar);
      }).observe(topo);
    }
    var tick = function () { return aplicar(doc, Date.now(), PRAZO, PRECO_DEPOIS); };
    if (!tick()) return;
    var timer = setInterval(function () { if (!tick()) clearInterval(timer); }, 1000);
  }

  return { PRAZO: PRAZO, PRECO_DEPOIS: PRECO_DEPOIS, restante: restante, prazoTexto: prazoTexto, aplicar: aplicar, iniciar: iniciar };
});
