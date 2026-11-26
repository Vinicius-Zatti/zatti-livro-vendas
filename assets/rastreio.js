// Rastreio de anúncios do site (ver README-rastreio.md).
// 1. Guarda no navegador, por 30 dias, os parâmetros de campanha da chegada (UTM, fbclid, origem).
// 2. Gera o cookie _fbc (fb.1.<timestamp_ms>.<fbclid>) quando a visita chega com fbclid.
// 3. Só com window.ZATTI_RASTREIO = { pixelId: "...", ativo: true } carrega o Pixel da Meta.
// A compra (Purchase) não sai daqui: o servidor Vini envia pela Conversions API.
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
  // Páginas de produto que disparam ViewContent (caminho normalizado com barra no fim).
  var PRODUTOS = {
    "/raio-x-delivery/": "Mini Expert iFood",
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
    if (base && base.fbc) reg.fbc = base.fbc;
    return reg;
  }

  function montarFbc(fbclid, agora) { return "fb.1." + agora + "." + fbclid; }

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

    function gravarFbc(fbclid) {
      var atual = lerCookie(doc.cookie, "_fbc");
      if (atual && atual.split(".").slice(3).join(".") === fbclid) return atual;
      var valor = montarFbc(fbclid, relogio());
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
      if (reg && novos.fbclid) reg.fbc = gravarFbc(novos.fbclid);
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

    var api = {
      ativo: function () { return config().ativo && typeof win.fbq === "function"; },

      dados: function () {
        var reg = lerGuardado();
        if (!valido(reg, relogio())) reg = null;
        var c = (reg && reg.campos) || {};
        return {
          utm_source: c.utm_source || null,
          utm_medium: c.utm_medium || null,
          utm_campaign: c.utm_campaign || null,
          utm_content: c.utm_content || null,
          utm_term: c.utm_term || null,
          fbclid: c.fbclid || null,
          origem: c.origem || null,
          fbc: lerCookie(doc.cookie, "_fbc") || (reg && reg.fbc) || null,
          fbp: lerCookie(doc.cookie, "_fbp"),
          pagina_url: String((win.location && win.location.href) || ""),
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

      iniciar: function () {
        try { capturar(); } catch (e) { /* captura nunca quebra a página */ }
        var c = config();
        if (!c.ativo) return api;
        try { carregarPixel(c.pixelId); } catch (e) { return api; }
        var produto = PRODUTOS[normalizarCaminho(win.location.pathname)];
        if (produto) api.evento("ViewContent", { content_name: produto, content_type: "product" }, api.novoId("vc"));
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
    PRODUTOS: PRODUTOS,
    VALIDADE_MS: VALIDADE_MS,
  };
});
