// Páginas de venda: abre o formulário em modal, manda o lead ao Formspree (e-mail) e ao Vini
// (WhatsApp de Vinícius + CRM) em paralelo, e só depois segue para o pagamento.
// Pagamento: o Vini cria o Checkout Pro do Mercado Pago (volta para a página de obrigado). Se o
// Vini falhar ou demorar mais de ~3 s, cai no link fixo do Mercado Pago (data-redirect).
// Nenhuma falha bloqueia a venda.
// Rastreio (assets/rastreio.js, opcional): manda o campo "rastreio" ao Vini e dispara Lead e
// InitiateCheckout no Pixel da Meta quando ligado. Sem o rastreio na página, o fluxo é o mesmo.
var VINI_URL = "https://vini-production-33a6.up.railway.app";
var VINI_LEADS_URL = VINI_URL + "/site/lead";
var VINI_CHECKOUT_URL = VINI_URL + "/site/checkout";
// email e termos: compra do app com cadastro automático (15/10/2026). O e-mail vira o login no app.
var CAMPOS_LEAD = ["nome", "whatsapp", "faturamento_atual", "faturamento_desejado", "produto", "negocio", "faturamento", "cmv", "dre", "dependencia", "dificuldade", "email", "termos", "aceite"];

// Formulário com confirmação de e-mail: os dois campos precisam bater antes de seguir.
function emailConfere(form) {
  var email = form.querySelector("[name=email]");
  var confirmacao = form.querySelector("[name=email_confirmacao]");
  if (!email || !confirmacao) return true;
  var igual = email.value.trim().toLowerCase() === confirmacao.value.trim().toLowerCase();
  confirmacao.setCustomValidity(igual ? "" : "Os dois e-mails precisam ser iguais.");
  if (!igual) confirmacao.reportValidity();
  return igual;
}

function origemDaVisita() {
  try { return new URLSearchParams(window.location.search).get("origem") || "site"; } catch (e) { return "site"; }
}

// Dados de campanha do envio (UTM, fbclid, fbc, fbp) + os event_id que o servidor reaproveita
// na Conversions API. Devolve null se o rastreio não estiver na página.
function rastreioDoEnvio() {
  var r = window.ZattiRastreio;
  if (!r || typeof r.dados !== "function") return null;
  try {
    var id = r.novoId();
    var d = r.dados();
    d.event_id_lead = "lead-" + id;
    d.event_id_checkout = "ic-" + id;
    return d;
  } catch (e) { return null; }
}

// Dispara um evento no Pixel, se o rastreio estiver ligado. Devolve true se disparou.
function eventoPixel(nome, params, eventId) {
  var r = window.ZattiRastreio;
  if (!r || typeof r.evento !== "function") return false;
  try { return r.evento(nome, params, eventId) === true; } catch (e) { return false; }
}

// Valor do produto para o InitiateCheckout: atributo data-valor do formulário (ex.: "19.90").
function valorDoForm(form) {
  var v = parseFloat(String(form.getAttribute("data-valor") || "").replace(",", "."));
  return isFinite(v) && v > 0 ? v : null;
}

// Envia o lead ao Vini. Devolve uma promessa que nunca rejeita: o id do lead, ou null.
function enviarLeadVini(form, produtoPadrao, signal, rastreio) {
  var dados = new FormData(form);
  var corpo = { origem: origemDaVisita(), pagina: window.location.pathname };
  CAMPOS_LEAD.forEach(function (c) { var v = dados.get(c); if (v) corpo[c] = String(v); });
  if (!corpo.produto) corpo.produto = produtoPadrao || "Site";
  if (rastreio) corpo.rastreio = rastreio;
  return fetch(VINI_LEADS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
    signal: signal,
  })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) { return (j && j.id) || null; })
    .catch(function () { return null; });
}

// Pede ao Vini o link do Checkout Pro. Devolve o init_point, ou null em até ~3 s.
// atualizacoes: order bump do Expert iFood (27/11/2026), caixa "atualizacoes" marcada no formulário.
// expert99: order bump do Expert 99 (29/11/2026, R$ 14,90), caixa "expert99" marcada no formulário.
function criarCheckout(produto, leadId, rastreio, atualizacoes, expert99) {
  var controller = "AbortController" in window ? new AbortController() : null;
  var timer = setTimeout(function () { if (controller) controller.abort(); }, 3000);
  return fetch(VINI_CHECKOUT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ produto: produto, lead_id: leadId || undefined, rastreio: rastreio || undefined, atualizacoes: atualizacoes ? true : undefined, expert99: expert99 ? true : undefined }),
    signal: controller ? controller.signal : undefined,
  })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) { clearTimeout(timer); return (j && j.init_point) || null; })
    .catch(function () { clearTimeout(timer); return null; });
}

document.addEventListener("DOMContentLoaded", function () {
  var LEADS_URL = "https://formspree.io/f/mzdnkdbv";

  document.querySelectorAll("[data-open]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var modal = document.getElementById(btn.getAttribute("data-open"));
      if (modal && modal.showModal) modal.showModal();
    });
  });

  document.querySelectorAll(".lead-modal").forEach(function (modal) {
    modal.querySelector(".modal-close").addEventListener("click", function () { modal.close(); });
    modal.addEventListener("click", function (e) { if (e.target === modal) modal.close(); });
  });

  document.querySelectorAll(".checkout-form").forEach(function (form) {
    var confirmacao = form.querySelector("[name=email_confirmacao]");
    if (confirmacao) confirmacao.addEventListener("input", function () { confirmacao.setCustomValidity(""); });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!emailConfere(form)) return;
      var btn = form.querySelector("button[type=submit]");
      var originalText = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Enviando...";

      var data = new FormData(form);
      data.delete("email_confirmacao");
      data.append("origem", window.location.search || "direto");
      var controller = "AbortController" in window ? new AbortController() : null;
      var timer = setTimeout(function () { if (controller) controller.abort(); }, 2500);
      var signal = controller ? controller.signal : undefined;

      var formspree = fetch(LEADS_URL, {
        method: "POST",
        body: data,
        headers: { Accept: "application/json" },
        signal: signal,
      })
        .then(function (r) { return r.ok; })
        .catch(function () { return false; });
      var rastreio = rastreioDoEnvio();
      var nomeProduto = data.get("produto") || form.getAttribute("data-produto") || "Site";
      eventoPixel("Lead", { content_name: String(nomeProduto) }, rastreio && rastreio.event_id_lead);
      var vini = enviarLeadVini(form, null, signal, rastreio);

      Promise.all([formspree, vini]).then(function (res) {
        clearTimeout(timer);
        var ok = res[0] || !!res[1];
        var leadId = res[1];
        var redirect = form.getAttribute("data-redirect");
        var produto = form.getAttribute("data-produto");
        if (redirect) {
          btn.textContent = "Abrindo o pagamento...";
          var caixaBump = form.querySelector('input[name="atualizacoes"]');
          var comBump = !!(caixaBump && caixaBump.checked);
          var caixa99 = form.querySelector('input[name="expert99"]');
          var com99 = !!(caixa99 && caixa99.checked);
          var checkout = produto ? criarCheckout(produto, leadId, rastreio, comBump, com99) : Promise.resolve(null);
          checkout.then(function (url) {
            var ic = { content_name: String(nomeProduto) };
            var valor = valorDoForm(form);
            var valorBump = parseFloat(String(form.getAttribute("data-valor-bump") || "").replace(",", "."));
            if (valor && comBump && valorBump > 0) valor = Math.round((valor + valorBump) * 100) / 100;
            var valor99 = parseFloat(String(form.getAttribute("data-valor-bump-99") || "").replace(",", "."));
            if (valor && com99 && valor99 > 0) valor = Math.round((valor + valor99) * 100) / 100;
            if (valor) { ic.value = valor; ic.currency = "BRL"; }
            var disparou = eventoPixel("InitiateCheckout", ic, rastreio && rastreio.event_id_checkout);
            // Com o Pixel ligado, uma pausa curta para o evento sair antes de trocar de página.
            var ir = function () { window.location.href = url || redirect; };
            if (disparou) setTimeout(ir, 300); else ir();
          });
          return;
        }
        if (!ok) {
          btn.disabled = false;
          btn.textContent = originalText;
          var erro = form.querySelector(".form-error") || document.createElement("p");
          erro.className = "form-note form-error";
          erro.textContent = "Não consegui enviar agora. Tenta de novo em instantes.";
          form.appendChild(erro);
          return;
        }
        var success = document.createElement("div");
        success.className = "form-success";
        success.textContent = form.getAttribute("data-success");
        form.replaceWith(success);
      });
    });
  });
});
