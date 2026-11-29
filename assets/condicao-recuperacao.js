// Página da condição da recuperação de checkout (Vinícius, 28/11/2026 23h54): quem abriu o pagamento e não pagou recebe no
// WhatsApp um link para esta página, com o preço especial e o cronômetro dos 15 minutos rodando. O prazo vem do Vini
// (GET /site/oferta?o=<token>), contado pelo relógio do servidor; o botão leva ao Mercado Pago, que também vence no mesmo horário.
// Vencida, token desconhecido ou Vini fora: a página mostra que terminou e leva à página normal. Nunca reinicia o cronômetro.

// VSL do Mini Expert: quando o vídeo existir, coloque aqui a URL de incorporação (ex.: https://www.youtube.com/embed/ID).
var VSL_URL = "";
var VINI_OFERTA_URL = "https://vini-production-33a6.up.railway.app/site/oferta";

(function (raiz, fabrica) {
  var api = fabrica();
  if (typeof module === "object" && module.exports) module.exports = api;
  else if (raiz.document) raiz.document.addEventListener("DOMContentLoaded", function () { api.iniciar(raiz); });
})(typeof window !== "undefined" ? window : this, function () {
  function reais(v) { return "R$ " + (Number(v) % 1 === 0 ? String(Number(v)) : Number(v).toFixed(2).replace(".", ",")); }
  function hora(ms) {
    return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms)).replace(":", "h");
  }
  // "mm:ss" que falta; null quando acabou.
  function relogio(restanteMs) {
    if (!(restanteMs > 0)) return null;
    var s = Math.ceil(restanteMs / 1000), m = Math.floor(s / 60);
    return (m < 10 ? "0" : "") + m + ":" + (s % 60 < 10 ? "0" : "") + (s % 60);
  }
  function mostrar(doc, estado) {
    ["carregando", "valendo", "encerrada"].forEach(function (e) { doc.querySelector('[data-estado="' + e + '"]').hidden = e !== estado; });
  }
  function encerrar(doc, o) {
    if (o && o.ate) doc.querySelector("[data-fim-hora]").textContent = " às " + hora(o.ate);
    if (o && /^https:\/\//.test(String(o.pagina || ""))) doc.querySelector("[data-pagina]").href = o.pagina;
    mostrar(doc, "encerrada");
  }
  function iniciar(win) {
    var doc = win.document;
    var token = new URLSearchParams(win.location.search).get("o") || "";
    if (!/^[0-9a-f]{32}$/.test(token)) return encerrar(doc, null);
    var tentativas = 0;
    // Só 404 ou valendo:false dizem que terminou. Vini fora, limite ou rede caída: tenta de novo, nunca diz "terminou" por engano (revisão 29/11).
    function falhaPassageira() {
      tentativas++;
      doc.querySelector('[data-estado="carregando"] p').textContent = tentativas < 6 ? "Não consegui carregar a sua condição. Tentando de novo..." : "Não consegui carregar a sua condição. Confira a sua internet e abra o link de novo.";
      mostrar(doc, "carregando");
      if (tentativas < 6) win.setTimeout(buscar, 3000);
    }
    function buscar() {
    win.fetch(VINI_OFERTA_URL + "?o=" + token, { cache: "no-store" })
      .then(function (r) { if (r.status === 404) return { naoExiste: true }; return r.ok ? r.json() : null; })
      .then(function (o) {
        if (!o) return falhaPassageira();
        if (o.naoExiste) return encerrar(doc, null);
        if (!o.valendo || !/^https:\/\//.test(String(o.pagamento || ""))) return encerrar(doc, o);
        var desvio = o.agora - Date.now(); // relógio do servidor manda
        doc.querySelector("[data-ate]").textContent = hora(o.ate);
        doc.querySelector("[data-preco]").textContent = reais(o.preco);
        if (o.precoCheio) doc.querySelector("[data-preco-cheio]").textContent = reais(o.precoCheio);
        var pagar = doc.querySelector("[data-pagar]");
        pagar.href = o.pagamento;
        pagar.textContent = "Garantir por " + reais(o.preco);
        if (VSL_URL) {
          var caixa = doc.querySelector("[data-vsl]");
          var f = doc.createElement("iframe");
          f.src = VSL_URL; f.title = "Mini Expert iFood"; f.allow = "autoplay; fullscreen"; f.setAttribute("allowfullscreen", "");
          caixa.appendChild(f); caixa.hidden = false;
        }
        mostrar(doc, "valendo");
        var el = doc.querySelector("[data-relogio]");
        (function passo() {
          var t = relogio(o.ate - (Date.now() + desvio));
          if (!t) return encerrar(doc, o);
          el.textContent = t;
          win.setTimeout(passo, 250);
        })();
      })
      .catch(falhaPassageira);
    }
    buscar();
  }
  return { iniciar: iniciar, relogio: relogio, reais: reais };
});
