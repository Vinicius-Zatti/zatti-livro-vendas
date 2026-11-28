// Condição especial da página do Mini Expert iFood (página de vendas v2, 28/11/2026).
// Ordem de Vinícius (28/11, 13h33): cronômetro de 15 minutos que começa toda vez que a pessoa abre a página.
// Mostra o que tem [data-lancamento] (preço riscado, cronômetro). Ao zerar, fica em 00:00.
// Sem JS, os blocos [data-lancamento] ficam escondidos (atributo hidden no HTML).
var DURACAO_MS = 15 * 60 * 1000;

(function (raiz, fabrica) {
  var api = fabrica();
  if (typeof module === "object" && module.exports) module.exports = api;
  else {
    raiz.ZattiOferta = api;
    if (raiz.document) raiz.document.addEventListener("DOMContentLoaded", function () { api.iniciar(raiz.document); });
  }
})(typeof window !== "undefined" ? window : this, function () {
  // Quanto falta dos 15 minutos contados desde a abertura da página. Nunca negativo.
  function restante(agora, inicio) {
    var ms = Math.max(0, inicio + DURACAO_MS - agora);
    var s = Math.ceil(ms / 1000);
    return { minutos: Math.floor(s / 60), segundos: s % 60, zerou: ms === 0 };
  }

  function dois(n) { return (n < 10 ? "0" : "") + n; }

  function aplicar(doc, agora, inicio) {
    var r = restante(agora, inicio);
    doc.querySelectorAll("[data-lancamento]").forEach(function (el) { el.hidden = false; });
    doc.querySelectorAll("[data-pos-lancamento]").forEach(function (el) { el.hidden = true; });
    doc.querySelectorAll("[data-contador]").forEach(function (el) {
      var m = el.querySelector("[data-m]"), s = el.querySelector("[data-s]");
      if (m) m.textContent = dois(r.minutos);
      if (s) s.textContent = dois(r.segundos);
    });
    return !r.zerou;
  }

  function iniciar(doc) {
    // Barra fixa com preço e botão: aparece depois que o topo sai da tela.
    var barra = doc.querySelector(".rx-barra");
    var topo = doc.getElementById("topo");
    if (barra && topo && typeof IntersectionObserver !== "undefined") {
      new IntersectionObserver(function (entradas) {
        var mostrar = !entradas[0].isIntersecting;
        barra.classList.toggle("is-on", mostrar);
        doc.body.classList.toggle("rx-barra-on", mostrar);
      }).observe(topo);
    }
    var inicio = Date.now();
    var tick = function () { return aplicar(doc, Date.now(), inicio); };
    if (!tick()) return;
    var timer = setInterval(function () { if (!tick()) clearInterval(timer); }, 1000);
  }

  return { DURACAO_MS: DURACAO_MS, restante: restante, aplicar: aplicar, iniciar: iniciar };
});
