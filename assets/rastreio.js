// Rastreio de anúncios do site (ver README-rastreio.md).
// 1. Guarda no navegador, por 30 dias, os parâmetros de campanha da chegada (UTM, fbclid, origem).
// 2. Com fbclid, guarda no mesmo localStorage o fbc montado (fb.1.<timestamp_ms da chegada>.<fbclid>).
//    O cookie _fbc só é gravado depois do "Aceitar" e com o Pixel ligado na config (LGPD).
// 3. Só com window.ZATTI_RASTREIO = { pixelId: "...", ativo: true } E com o "Aceitar" do aviso de
//    cookies (guardado 180 dias) carrega o Pixel da Meta. Recusou: o Pixel não carrega.
// 4. Na página de obrigado com payment_id e status=approved do Mercado Pago, manda Purchase com
//    eventID "compra-<payment_id>", o mesmo que o servidor Vini manda pela Conversions API.
(function (raiz, fabrica) {
  var api = fabrica();
  if (typeof module === "object" && module.exports) module.exports = api;
  else if (raiz && raiz.document) {
    raiz.ZattiRastreio = api.criar(raiz);
    raiz.ZattiRastreio.iniciar();
  }
})(typeof window !== "undefined" ? window : this, function () {
  var CHAVE = "zatti_rastreio";
  var VALIDADE_MS = 30 * 24 * 60 * 60 * 1000;
  var FBC_SEGUNDOS = 90 * 24 * 60 * 60;
  var PARAMETROS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid", "origem"];
  var CHAVE_CONSENTIMENTO = "zatti_consentimento";
  var CONSENTIMENTO_MS = 180 * 24 * 60 * 60 * 1000;
  var CHAVE_COMPRAS = "zatti_compras";
  // Páginas de obrigado (back_url do checkout do Vini) com o produto e o preço de tabela.
  // Mudou o preço no Vini, mude aqui também.
  var COMPRAS = {
    "/raio-x-delivery/obrigado/": { id: "raio-x-delivery", nome: "Expert iFood", valor: Date.now() > Date.parse("2026-12-20T23:59:59-03:00") ? 97.00 : 47.00 }, // preço do lançamento até 20/12 23h59
    "/zatti-hub/obrigado/": { id: "zatti-hub", nome: "Zatti Hub - plano anual", valor: 718.80 },
    "/zatti-hub/renovar/obrigado/": { id: "zatti-hub-renovacao", nome: "Zatti Hub - renovação anual", valor: 718.80 },
    "/livro/obrigado/": { id: "livro", nome: "Livro Restaurante no Controle", valor: 37.00 },
  };
  // Páginas de produto que disparam ViewContent (caminho normalizado com barra no fim).
  var PRODUTOS = {
    "/raio-x-delivery/": "Expert iFood",
    "/zatti-hub/": "Zatti Hub",
    "/livro/": "Livro Restaurante no Controle",
  };

  function limpar(v) {
    if (v === null || v === undefined) return null;
    v = String(v).trim();
    return v ? v.slice(0, 500) : null;
  }

  // Lê os parâmetros de campanha de uma query string (pura).
  function lerParametros(busca) {
    var saida = {};
    var p;
    try { p = new URLSearchParams(busca || ""); } catch (e) { return saida; }
    PARAMETROS.forEach(function (nome) { var v = limpar(p.get(nome)); if (v) saida[nome] = v; });
    return saida;
  }

  function valido(reg, agora) {
    return !!(reg && reg.salvo_em && agora - reg.salvo_em <= VALIDADE_MS);
  }

  // Último toque com valor não vazio vence; campo ausente na visita mantém o guardado (pura).
  function mesclar(guardado, novos, agora) {
    var base = valido(guardado, agora) ? guardado : null;
    var campos = {};
    if (base) PARAMETROS.forEach(function (n) { if (base.campos && base.campos[n]) campos[n] = base.campos[n]; });
    var mudou = false;
    Object.keys(novos || {}).forEach(function (n) { if (novos[n]) { campos[n] = novos[n]; mudou = true; } });
    if (!mudou) return base;
    var reg = { campos: campos, salvo_em: agora };
    // fbc montado na chegada do fbclid; a mesma fbclid de novo mantém o timestamp da primeira chegada.
    if (novos && novos.fbclid && !(base && base.fbc && fbclidDoFbc(base.fbc) === novos.fbclid)) reg.fbc = montarFbc(novos.fbclid, agora);
    else if (base && base.fbc) reg.fbc = base.fbc;
    return reg;
  }

  function montarFbc(fbclid, agora) { return "fb.1." + agora + "." + fbclid; }
  function fbclidDoFbc(fbc) { return String(fbc || "").split(".").slice(3).join("."); }

  function lerCookie(texto, nome) {
    var partes = String(texto || "").split(/;\s*/);
    for (var i = 0; i < partes.length; i++) {
      var k = partes[i].indexOf("=");
      if (k > 0 && partes[i].slice(0, k) === nome) {
        try { return decodeURIComponent(partes[i].slice(k + 1)); } catch (e) { return partes[i].slice(k + 1); }
      }
    }
    return null;
  }

  // Domínio do cookie: o domínio raiz do site (vale com e sem www); fora dele, sem domínio.
  function dominioCookie(host) {
    host = String(host || "");
    if (host === "zatticonsultoria.com.br" || /\.zatticonsultoria\.com\.br$/.test(host)) return ".zatticonsultoria.com.br";
    return null;
  }

  function normalizarCaminho(caminho) {
    caminho = String(caminho || "/").replace(/index\.html?$/, "");
    return caminho.slice(-1) === "/" ? caminho : caminho + "/";
  }

  // Compra aprovada na volta do Mercado Pago (pura). Sem status approved ou sem id: null.
  function compraDaUrl(busca, caminho) {
    var produto = COMPRAS[normalizarCaminho(caminho)];
    if (!produto) return null;
    var p;
    try { p = new URLSearchParams(busca || ""); } catch (e) { return null; }
    var status = p.get("status") || p.get("collection_status");
    var id = limpar(p.get("payment_id")) || limpar(p.get("collection_id"));
    if (status !== "approved" || !id || !/^\d{1,30}$/.test(id)) return null;
    return {
      eventId: "compra-" + id,
      params: { value: produto.valor, currency: "BRL", content_name: produto.nome, content_ids: [produto.id], content_type: "product" },
    };
  }

  // Escolha do aviso de cookies ainda válida (pura): "aceito", "recusado" ou null.
  function escolhaValida(reg, agora) {
    if (!reg || (reg.escolha !== "aceito" && reg.escolha !== "recusado")) return null;
    return reg.em && agora - reg.em <= CONSENTIMENTO_MS ? reg.escolha : null;
  }

  var CSS_AVISO = [
    "#zatti-aviso-cookies{position:fixed;left:16px;right:16px;bottom:16px;z-index:40;max-width:440px;",
    "box-sizing:border-box;background:#0D1F2D;color:#F5F0E8;border:1px solid #1A3A52;border-radius:6px;",
    "padding:14px 16px;font:14px/1.45 'DM Sans',-apple-system,'Segoe UI',Roboto,Arial,sans-serif;",
    "box-shadow:0 12px 28px -12px #0D1F2Dcc;}",
    "#zatti-aviso-cookies p{margin:0 0 10px;color:#F5F0E8;}",
    "#zatti-aviso-cookies a{color:#C9882A;text-decoration:underline;}",
    "#zatti-aviso-cookies .zac-botoes{display:flex;gap:8px;justify-content:flex-end;}",
    "#zatti-aviso-cookies button{font:inherit;font-weight:700;border-radius:4px;padding:8px 16px;cursor:pointer;min-height:40px;}",
    "#zatti-aviso-cookies .zac-recusar{background:transparent;color:#F5F0E8;border:1px solid #F5F0E880;}",
    "#zatti-aviso-cookies .zac-aceitar{background:#C9882A;color:#0D1F2D;border:1px solid #C9882A;}",
    "#zatti-aviso-cookies button:focus-visible{outline:2px solid #F5F0E8;outline-offset:2px;}",
    "html.zac-digitando #zatti-aviso-cookies{display:none;}",
    "html.zac-aberto body{padding-bottom:var(--zac-altura,150px);}",
  ].join("");

  function uuid() {
    try { if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID(); } catch (e) { /* segue */ }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
    });
  }

  function criar(win, opcoes) {
    opcoes = opcoes || {};
    var doc = win.document;
    var relogio = opcoes.agora || function () { return Date.now(); };
    var memoria = null; // reserva quando o localStorage não está disponível

    function config() {
      var c = win.ZATTI_RASTREIO || {};
      var id = limpar(c.pixelId);
      return { pixelId: id, ativo: c.ativo === true && !!id };
    }

    function lerGuardado() {
      try {
        var t = win.localStorage.getItem(CHAVE);
        return t ? JSON.parse(t) : null;
      } catch (e) { return memoria; }
    }

    function gravar(reg) {
      memoria = reg;
      if (!reg) return;
      try { win.localStorage.setItem(CHAVE, JSON.stringify(reg)); } catch (e) { /* fica só na memória */ }
    }

    // Cookie _fbc a partir do fbc guardado na chegada. Só é chamado com aceite e Pixel ligado.
    function gravarCookieFbc() {
      var reg = lerGuardado();
      if (!valido(reg, relogio()) || !reg.fbc) return null;
      var valor = reg.fbc;
      var atual = lerCookie(doc.cookie, "_fbc");
      if (atual && fbclidDoFbc(atual) === fbclidDoFbc(valor)) return atual;
      var dom = dominioCookie(win.location.hostname);
      var cookie = "_fbc=" + valor + "; max-age=" + FBC_SEGUNDOS + "; path=/; SameSite=Lax";
      if (dom) cookie += "; domain=" + dom;
      if (win.location.protocol === "https:") cookie += "; Secure";
      try { doc.cookie = cookie; } catch (e) { /* segue */ }
      return valor;
    }

    function capturar() {
      var novos = lerParametros(win.location.search);
      var reg = mesclar(lerGuardado(), novos, relogio());
      gravar(reg);
      return reg;
    }

    function carregarPixel(id) {
      if (typeof win.fbq !== "function") {
        // Código base oficial do Pixel da Meta.
        !function (f, b, e, v, n, t, s) {
          if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
          if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = "2.0"; n.queue = [];
          t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0];
          if (s && s.parentNode) s.parentNode.insertBefore(t, s); else (b.head || b.documentElement).appendChild(t);
        }(win, doc, "script", "https://connect.facebook.net/en_US/fbevents.js");
      }
      win.fbq("init", id);
      win.fbq("track", "PageView");
    }

    function lerJson(chave) {
      try { var t = win.localStorage.getItem(chave); return t ? JSON.parse(t) : null; } catch (e) { return null; }
    }
    function gravarJson(chave, valor) {
      try { win.localStorage.setItem(chave, JSON.stringify(valor)); return true; } catch (e) { return false; }
    }

    var escolhaMemoria = null; // reserva quando o localStorage não está disponível
    function escolha() {
      return escolhaValida(lerJson(CHAVE_CONSENTIMENTO), relogio()) || escolhaMemoria;
    }

    var pixelLigado = false;
    function ligarPixel(c) {
      if (pixelLigado) return;
      pixelLigado = true;
      try { gravarCookieFbc(); } catch (e) { /* segue sem o cookie */ }
      try { carregarPixel(c.pixelId); } catch (e) { return; }
      var produto = PRODUTOS[normalizarCaminho(win.location.pathname)];
      if (produto) api.evento("ViewContent", { content_name: produto, content_type: "product" }, api.novoId("vc"));
      api.compra();
    }

    function classe(acao, nome) {
      var html = doc.documentElement;
      if (html && html.classList) html.classList[acao](nome);
    }

    var aviso = null;
    function fecharAviso() {
      if (aviso && aviso.parentNode) aviso.parentNode.removeChild(aviso);
      aviso = null;
      classe("remove", "zac-aberto");
    }

    function mostrarAviso() {
      if (aviso || !doc.body) return;
      var estilo = doc.createElement("style");
      estilo.textContent = CSS_AVISO;
      (doc.head || doc.body).appendChild(estilo);
      aviso = doc.createElement("div");
      aviso.id = "zatti-aviso-cookies";
      aviso.setAttribute("role", "region");
      aviso.setAttribute("aria-label", "Aviso de cookies");
      var texto = doc.createElement("p");
      texto.appendChild(doc.createTextNode("Usamos o Pixel da Meta para medir os anúncios. Ele só roda se você aceitar. "));
      var link = doc.createElement("a");
      link.setAttribute("href", "/privacidade/");
      link.textContent = "Política de privacidade";
      texto.appendChild(link);
      var botoes = doc.createElement("div");
      botoes.className = "zac-botoes";
      function botao(rotulo, nome, valor) {
        var b = doc.createElement("button");
        b.setAttribute("type", "button");
        b.className = nome;
        b.textContent = rotulo;
        b.addEventListener("click", function () { api.escolher(valor); });
        botoes.appendChild(b);
      }
      botao("Recusar", "zac-recusar", "recusado");
      botao("Aceitar", "zac-aceitar", "aceito");
      aviso.appendChild(texto);
      aviso.appendChild(botoes);
      doc.body.appendChild(aviso);
      // Espaço no fim da página: o aviso nunca esconde de vez o botão de compra.
      classe("add", "zac-aberto");
      var html = doc.documentElement;
      var alt = aviso.offsetHeight;
      if (alt && html && html.style && html.style.setProperty) html.style.setProperty("--zac-altura", alt + 32 + "px");
    }

    // Com o teclado aberto no celular, o aviso sai da frente do formulário.
    function ouvirDigitacao() {
      function campo(ev) { var t = ev && ev.target && ev.target.tagName; return t === "INPUT" || t === "TEXTAREA" || t === "SELECT"; }
      doc.addEventListener("focusin", function (ev) { if (campo(ev)) classe("add", "zac-digitando"); });
      doc.addEventListener("focusout", function () { classe("remove", "zac-digitando"); });
    }

    var api = {
      ativo: function () { return pixelLigado && config().ativo && typeof win.fbq === "function"; },

      dados: function () {
        var reg = lerGuardado();
        if (!valido(reg, relogio())) reg = null;
        var c = (reg && reg.campos) || {};
        var e = escolha();
        var recusou = e === "recusado"; // recusou: nenhum identificador da Meta vai ao Vini
        return {
          utm_source: c.utm_source || null,
          utm_medium: c.utm_medium || null,
          utm_campaign: c.utm_campaign || null,
          utm_content: c.utm_content || null,
          utm_term: c.utm_term || null,
          fbclid: c.fbclid || null,
          origem: c.origem || null,
          fbc: recusou ? null : lerCookie(doc.cookie, "_fbc") || (reg && reg.fbc) || null,
          fbp: recusou ? null : lerCookie(doc.cookie, "_fbp"),
          pagina_url: String((win.location && win.location.href) || ""),
          consentimento: e === "aceito" ? "aceitou" : recusou ? "recusou" : "pendente",
        };
      },

      // Dispara um evento no Pixel. Devolve true se o Pixel estava ativo e recebeu o evento.
      evento: function (nome, params, eventId) {
        if (!api.ativo()) return false;
        try {
          if (eventId) win.fbq("track", nome, params || {}, { eventID: eventId });
          else win.fbq("track", nome, params || {});
          return true;
        } catch (e) { return false; }
      },

      novoId: function (prefixo) { var id = uuid(); return prefixo ? prefixo + "-" + id : id; },

      // "aceito", "recusado" ou null (ainda não escolheu ou passou de 180 dias).
      consentimento: function () { return escolha(); },

      escolher: function (valor) {
        if (valor !== "aceito" && valor !== "recusado") return;
        escolhaMemoria = valor;
        gravarJson(CHAVE_CONSENTIMENTO, { escolha: valor, em: relogio() });
        fecharAviso();
        var c = config();
        if (valor === "aceito" && c.ativo) ligarPixel(c);
      },

      // Purchase da volta do Mercado Pago, uma vez por payment_id neste navegador.
      compra: function () {
        var info = compraDaUrl(win.location.search, win.location.pathname);
        if (!info) return false;
        var feitas = lerJson(CHAVE_COMPRAS) || {};
        if (feitas[info.eventId]) return false;
        if (!api.evento("Purchase", info.params, info.eventId)) return false;
        feitas[info.eventId] = relogio();
        gravarJson(CHAVE_COMPRAS, feitas);
        return true;
      },

      iniciar: function () {
        try { capturar(); } catch (e) { /* captura nunca quebra a página */ }
        var c = config();
        if (!c.ativo) return api;
        var e = escolha();
        if (e === "aceito") ligarPixel(c);
        else if (e === null) {
          try {
            if (doc.body) mostrarAviso();
            else doc.addEventListener("DOMContentLoaded", function () { mostrarAviso(); });
            ouvirDigitacao();
          } catch (err) { /* aviso nunca quebra a página */ }
        }
        return api;
      },
    };
    return api;
  }

  return {
    criar: criar,
    lerParametros: lerParametros,
    mesclar: mesclar,
    montarFbc: montarFbc,
    lerCookie: lerCookie,
    dominioCookie: dominioCookie,
    normalizarCaminho: normalizarCaminho,
    compraDaUrl: compraDaUrl,
    escolhaValida: escolhaValida,
    COMPRAS: COMPRAS,
    CONSENTIMENTO_MS: CONSENTIMENTO_MS,
    PRODUTOS: PRODUTOS,
    VALIDADE_MS: VALIDADE_MS,
  };
});
