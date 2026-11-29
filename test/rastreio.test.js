// Testes do rastreio e da integração com o formulário de venda. Rodar: node --test test/rastreio.test.js
// Sem dependências: um DOM mínimo falso basta para assets/rastreio.js e assets/zatti-hub.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const R = require("../assets/rastreio.js");

const DIA = 24 * 60 * 60 * 1000;

function armazenamento() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

// Navegador que já clicou em "Aceitar" no aviso de cookies.
function comAceite() {
  const st = armazenamento();
  st.setItem("zatti_consentimento", JSON.stringify({ escolha: "aceito", em: Date.now() }));
  return st;
}

function documentoFalso() {
  const jar = {};
  const escritos = [];
  const scripts = [];
  const doc = {
    escritos, scripts,
    get cookie() { return Object.keys(jar).map((k) => k + "=" + jar[k]).join("; "); },
    set cookie(v) { escritos.push(v); const par = v.split(";")[0]; const i = par.indexOf("="); jar[par.slice(0, i)] = par.slice(i + 1); },
    createElement: (tag) => ({ tag }),
    getElementsByTagName: () => [{ parentNode: { insertBefore: (el) => scripts.push(el) } }],
  };
  return doc;
}

function janela(url, config, storage) {
  const u = new URL(url);
  return {
    location: { href: u.href, search: u.search, hostname: u.hostname, protocol: u.protocol, pathname: u.pathname },
    document: documentoFalso(),
    localStorage: storage || armazenamento(),
    ZATTI_RASTREIO: config || { pixelId: "", ativo: false },
  };
}

test("sem pixelId ou com ativo false: nada da Meta carrega", () => {
  for (const cfg of [{ pixelId: "", ativo: true }, { pixelId: "123", ativo: false }, undefined]) {
    const w = janela("https://zatticonsultoria.com.br/raio-x-delivery/?utm_source=ig", cfg);
    if (!cfg) delete w.ZATTI_RASTREIO;
    const z = R.criar(w).iniciar();
    assert.equal(w.fbq, undefined);
    assert.equal(w.document.scripts.length, 0);
    assert.equal(z.ativo(), false);
    assert.equal(z.evento("Lead", {}, "lead-1"), false);
    assert.equal(z.dados().utm_source, "ig", "captura de UTM funciona mesmo desligado");
  }
});

test("captura e persiste UTM, fbclid e origem por 30 dias", () => {
  const st = armazenamento();
  const t0 = 1_700_000_000_000;
  const url = "https://zatticonsultoria.com.br/raio-x-delivery/?utm_source=facebook&utm_medium=paid&utm_campaign=mini-expert&utm_content=video1&utm_term=ifood&fbclid=ABC123&origem=reels";
  R.criar(janela(url, null, st), { agora: () => t0 }).iniciar();
  const w2 = janela("https://zatticonsultoria.com.br/zatti-hub/", null, st);
  const d = R.criar(w2, { agora: () => t0 + 29 * DIA }).iniciar().dados();
  assert.deepEqual(
    { ...d, fbc: undefined },
    { utm_source: "facebook", utm_medium: "paid", utm_campaign: "mini-expert", utm_content: "video1", utm_term: "ifood", fbclid: "ABC123", origem: "reels", fbc: undefined, fbp: null, pagina_url: "https://zatticonsultoria.com.br/zatti-hub/", consentimento: "pendente" }
  );
  assert.equal(d.fbc, "fb.1." + t0 + ".ABC123", "fbc guardado vale mesmo sem o cookie");
  const vencido = R.criar(janela("https://zatticonsultoria.com.br/", null, st), { agora: () => t0 + 31 * DIA }).iniciar().dados();
  assert.equal(vencido.utm_source, null, "depois de 30 dias some");
});

test("último toque com valor vence e visita direta não apaga", () => {
  const st = armazenamento();
  let t = 1_700_000_000_000;
  const relogio = { agora: () => t };
  R.criar(janela("https://zatticonsultoria.com.br/?utm_source=ig&utm_campaign=a&utm_term=x", null, st), relogio).iniciar();
  t += DIA;
  R.criar(janela("https://zatticonsultoria.com.br/", null, st), relogio).iniciar();
  t += DIA;
  const d = R.criar(janela("https://zatticonsultoria.com.br/?utm_source=facebook&utm_campaign=b&utm_medium=", null, st), relogio).iniciar().dados();
  assert.equal(d.utm_source, "facebook");
  assert.equal(d.utm_campaign, "b");
  assert.equal(d.utm_term, "x", "campo que não veio fica");
  assert.equal(d.utm_medium, null, "valor vazio não grava");
});

test("fbc no formato oficial, cookie de 90 dias no domínio do site só com aceite; lê _fbp", () => {
  const t0 = 1_700_000_000_123;
  const w = janela("https://www.zatticonsultoria.com.br/raio-x-delivery/?fbclid=IwAR0xyz", { pixelId: "999", ativo: true }, comAceite());
  w.document.cookie = "_fbp=fb.1.1690000000000.987654";
  const z = R.criar(w, { agora: () => t0 }).iniciar();
  const escrito = w.document.escritos.find((c) => c.startsWith("_fbc="));
  assert.ok(escrito, "gravou _fbc");
  assert.match(escrito, /^_fbc=fb\.1\.1700000000123\.IwAR0xyz; max-age=7776000; path=\/; SameSite=Lax; domain=\.zatticonsultoria\.com\.br; Secure$/);
  const d = z.dados();
  assert.equal(d.fbc, "fb.1.1700000000123.IwAR0xyz");
  assert.equal(d.fbp, "fb.1.1690000000000.987654");
  // Mesma fbclid de novo: não troca o timestamp nem regrava o cookie.
  R.criar(w, { agora: () => t0 + 5000 }).iniciar();
  assert.equal(w.document.escritos.filter((c) => c.startsWith("_fbc=")).length, 1);
  assert.equal(R.montarFbc("abc", 5), "fb.1.5.abc");
  assert.equal(R.dominioCookie("localhost"), null);
});

test("LGPD: antes do Aceitar o fbclid fica só no localStorage; o cookie sai no Aceitar com o timestamp da chegada", () => {
  const t0 = 1_700_000_000_000;
  let t = t0;
  const w = janela("https://zatticonsultoria.com.br/raio-x-delivery/?fbclid=CHEGOU", { pixelId: "999", ativo: true });
  const z = R.criar(w, { agora: () => t }).iniciar();
  assert.equal(w.document.escritos.length, 0, "nenhum cookie antes da escolha");
  const guardado = JSON.parse(w.localStorage.getItem("zatti_rastreio"));
  assert.equal(guardado.campos.fbclid, "CHEGOU");
  assert.equal(guardado.fbc, "fb.1." + t0 + ".CHEGOU");
  assert.equal(z.dados().fbc, "fb.1." + t0 + ".CHEGOU", "fbc vai ao Vini a partir do localStorage");
  t = t0 + 60000;
  z.escolher("aceito");
  const escritos = w.document.escritos.filter((c) => c.startsWith("_fbc="));
  assert.equal(escritos.length, 1);
  assert.match(escritos[0], new RegExp("^_fbc=fb\\.1\\." + t0 + "\\.CHEGOU;"), "timestamp da chegada, não do clique");
  // Recusou: nunca grava.
  const w2 = janela("https://zatticonsultoria.com.br/raio-x-delivery/?fbclid=NAO", { pixelId: "999", ativo: true });
  R.criar(w2).iniciar().escolher("recusado");
  assert.equal(w2.document.escritos.length, 0);
});

test("pixel desligado na config: não grava _fbc nem com aceite", () => {
  for (const cfg of [{ pixelId: "", ativo: false }, { pixelId: "999", ativo: false }, { pixelId: "", ativo: true }]) {
    const w = janela("https://zatticonsultoria.com.br/raio-x-delivery/?fbclid=DESL", cfg, comAceite());
    const z = R.criar(w).iniciar();
    z.escolher("aceito");
    assert.equal(w.document.escritos.length, 0);
    assert.match(z.dados().fbc, /^fb\.1\.\d+\.DESL$/);
  }
});

test("ativo: carrega o Pixel, PageView e ViewContent nas páginas de produto", () => {
  const w = janela("https://zatticonsultoria.com.br/raio-x-delivery/", { pixelId: "999", ativo: true }, comAceite());
  R.criar(w).iniciar();
  assert.equal(typeof w.fbq, "function");
  assert.equal(w.document.scripts[0].src, "https://connect.facebook.net/en_US/fbevents.js");
  const fila = w.fbq.queue.map((a) => Array.from(a));
  assert.deepEqual(fila[0], ["init", "999"]);
  assert.deepEqual(fila[1], ["track", "PageView"]);
  assert.equal(fila[2][1], "ViewContent");
  assert.equal(fila[2][2].content_name, "Expert iFood");
  assert.match(fila[2][3].eventID, /^vc-/);
  const w2 = janela("https://zatticonsultoria.com.br/blog/", { pixelId: "999", ativo: true }, comAceite());
  R.criar(w2).iniciar();
  assert.equal(w2.fbq.queue.length, 2, "fora de produto: só init e PageView");
  assert.equal(R.normalizarCaminho("/livro/index.html"), "/livro/");
  assert.equal(R.normalizarCaminho("/zatti-hub"), "/zatti-hub/");
});

test("novoId gera ids distintos com prefixo", () => {
  const z = R.criar(janela("https://zatticonsultoria.com.br/"));
  const a = z.novoId("lead");
  assert.match(a, /^lead-[0-9a-f-]{36}$/);
  assert.notEqual(z.novoId(), z.novoId());
});

// ---------- Integração com assets/zatti-hub.js (fluxo do formulário) ----------

const CODIGO_HUB = fs.readFileSync(path.join(__dirname, "..", "assets", "zatti-hub.js"), "utf8");

function montarPagina({ url, rastreio, checkoutOk = true, campos, atributos, bump, bump99 }) {
  const chamadas = [];
  const fbq = [];
  const ouvintes = {};
  const u = new URL(url);
  const location = { href: u.href, search: u.search, pathname: u.pathname, hostname: u.hostname, protocol: u.protocol };
  const attrs = Object.assign({ "data-produto": "raio-x-delivery", "data-valor": "47.00", "data-redirect": "https://wa.me/fallback" }, atributos);
  const btn = { textContent: "Continuar", disabled: false };
  const form = {
    _campos: Object.assign({ produto: "Raio-X do Delivery", nome: "Ana", whatsapp: "11999999999", email: "a@b.com" }, campos),
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    querySelector: (sel) => (sel === "button[type=submit]" ? btn : sel === 'input[name="atualizacoes"]' && bump !== undefined ? { checked: bump } : sel === 'input[name="expert99"]' && bump99 !== undefined ? { checked: bump99 } : null),
    addEventListener: (ev, fn) => { form["on" + ev] = fn; },
  };
  class FormDataFalso {
    constructor(f) { this.m = new Map(Object.entries((f && f._campos) || {})); }
    get(k) { return this.m.has(k) ? this.m.get(k) : null; }
    delete(k) { this.m.delete(k); }
    append(k, v) { this.m.set(k, v); }
  }
  const resposta = (ok, json) => Promise.resolve({ ok, json: () => Promise.resolve(json) });
  const ctx = {
    console, URLSearchParams, setTimeout, clearTimeout, Promise, JSON,
    AbortController, FormData: FormDataFalso,
    fetch: (u2, op) => {
      chamadas.push({ url: u2, op });
      if (u2.includes("formspree")) return resposta(true, {});
      if (u2.endsWith("/site/lead")) return resposta(true, { id: "L1" });
      if (u2.endsWith("/site/checkout")) return checkoutOk ? resposta(true, { init_point: "https://mp.test/ip" }) : Promise.reject(new Error("fora"));
      return resposta(false, null);
    },
    document: {
      addEventListener: (ev, fn) => { ouvintes[ev] = fn; },
      querySelectorAll: (sel) => (sel === ".checkout-form" ? [form] : []),
      getElementById: () => null,
    },
  };
  ctx.window = ctx;
  ctx.location = location;
  ctx.window.location = location;
  if (rastreio) {
    const w = janela(url, rastreio.config, comAceite());
    if (rastreio.config && rastreio.config.ativo) w.fbq = (...a) => fbq.push(a);
    ctx.ZattiRastreio = R.criar(w).iniciar();
  }
  vm.createContext(ctx);
  vm.runInContext(CODIGO_HUB, ctx);
  ouvintes.DOMContentLoaded();
  return {
    chamadas, fbq, location, form,
    enviar: async () => {
      form.onsubmit({ preventDefault() {} });
      for (let i = 0; i < 40 && location.href === u.href; i++) await new Promise((r) => setTimeout(r, 20));
    },
  };
}

const corpo = (p, fim) => JSON.parse(p.chamadas.find((c) => c.url.endsWith(fim)).op.body);

test("sem rastreio na página: fluxo igual ao de antes", async () => {
  const p = montarPagina({ url: "https://zatticonsultoria.com.br/raio-x-delivery/?origem=reels" });
  await p.enviar();
  assert.deepEqual(p.chamadas.map((c) => c.url.split("/").pop()), ["mzdnkdbv", "lead", "checkout"]);
  const lead = corpo(p, "/site/lead");
  assert.equal(lead.origem, "reels");
  assert.equal(lead.produto, "Raio-X do Delivery");
  assert.equal("rastreio" in lead, false);
  assert.deepEqual(corpo(p, "/site/checkout"), { produto: "raio-x-delivery", lead_id: "L1" });
  assert.equal(p.location.href, "https://mp.test/ip");
});

test("checkout do Vini falha: cai no data-redirect", async () => {
  const p = montarPagina({ url: "https://zatticonsultoria.com.br/raio-x-delivery/", checkoutOk: false, rastreio: { config: { pixelId: "1", ativo: true } } });
  await p.enviar();
  assert.equal(p.location.href, "https://wa.me/fallback");
});

test("corpo do lead e do checkout recebem rastreio; desligado não chama fbq", async () => {
  const p = montarPagina({ url: "https://zatticonsultoria.com.br/raio-x-delivery/?utm_source=facebook&utm_campaign=mx&fbclid=F1", rastreio: { config: { pixelId: "", ativo: false } } });
  await p.enviar();
  const r = corpo(p, "/site/lead").rastreio;
  assert.deepEqual(Object.keys(r).sort(), ["consentimento", "event_id_checkout", "event_id_lead", "fbc", "fbclid", "fbp", "origem", "pagina_url", "utm_campaign", "utm_content", "utm_medium", "utm_source", "utm_term"]);
  assert.equal(r.utm_source, "facebook");
  assert.equal(r.fbclid, "F1");
  assert.match(r.fbc, /^fb\.1\.\d+\.F1$/);
  const id = r.event_id_lead.replace(/^lead-/, "");
  assert.equal(r.event_id_checkout, "ic-" + id);
  assert.deepEqual(corpo(p, "/site/checkout").rastreio, r);
  assert.equal(p.fbq.length, 0);
  assert.equal(p.location.href, "https://mp.test/ip");
});

test("ativo: Lead e InitiateCheckout chamam fbq com eventID e valor BRL", async () => {
  const p = montarPagina({ url: "https://zatticonsultoria.com.br/raio-x-delivery/?utm_source=facebook", rastreio: { config: { pixelId: "777", ativo: true } } });
  const r0 = p.fbq.length;
  await p.enviar();
  const r = corpo(p, "/site/lead").rastreio;
  const eventos = p.fbq.slice(r0);
  const simples = (v) => JSON.parse(JSON.stringify(v)); // objetos vêm de outro contexto do vm
  const lead = simples(eventos.find((e) => e[1] === "Lead"));
  const ic = simples(eventos.find((e) => e[1] === "InitiateCheckout"));
  assert.deepEqual(lead, ["track", "Lead", { content_name: "Raio-X do Delivery" }, { eventID: r.event_id_lead }]);
  assert.deepEqual(ic, ["track", "InitiateCheckout", { content_name: "Raio-X do Delivery", value: 47, currency: "BRL" }, { eventID: r.event_id_checkout }]);
  assert.equal(eventos.some((e) => e[1] === "Purchase"), false, "fora da página de obrigado não há Purchase");
  assert.equal(p.location.href, "https://mp.test/ip");
});

test("sem data-valor: InitiateCheckout sai sem value", async () => {
  const p = montarPagina({ url: "https://zatticonsultoria.com.br/zatti-hub/", atributos: { "data-valor": null, "data-produto": "zatti-hub" }, rastreio: { config: { pixelId: "777", ativo: true } } });
  await p.enviar();
  const ic = p.fbq.find((e) => e[1] === "InitiateCheckout");
  assert.equal("value" in ic[2], false);
  assert.equal("currency" in ic[2], false);
});

// Order bump das atualizações do Expert iFood (27/11/2026).
test("bump marcado: checkout leva atualizacoes=true; desmarcado ou ausente, o corpo não muda", async () => {
  const com = montarPagina({ url: "https://zatticonsultoria.com.br/raio-x-delivery/", bump: true });
  await com.enviar();
  assert.deepEqual(corpo(com, "/site/checkout"), { produto: "raio-x-delivery", lead_id: "L1", atualizacoes: true });
  const sem = montarPagina({ url: "https://zatticonsultoria.com.br/raio-x-delivery/", bump: false });
  await sem.enviar();
  assert.deepEqual(corpo(sem, "/site/checkout"), { produto: "raio-x-delivery", lead_id: "L1" });
});

test("bump marcado com Pixel ligado: InitiateCheckout soma o valor do bump do data-valor-bump", async () => {
  const p = montarPagina({ url: "https://zatticonsultoria.com.br/raio-x-delivery/", rastreio: { config: { pixelId: "777", ativo: true } }, bump: true, atributos: { "data-valor-bump": "4.90" } });
  const r0 = p.fbq.length;
  await p.enviar();
  const ic = JSON.parse(JSON.stringify(p.fbq.slice(r0).find((e) => e[1] === "InitiateCheckout")));
  assert.equal(ic[2].value, 51.9);
});

// Order bump do Expert 99 (Vinícius, 29/11/2026: "quer levar o Expert da 99 por mais 14,90").
test("Expert 99 marcado: checkout leva expert99=true; desmarcado, o corpo não muda", async () => {
  const com = montarPagina({ url: "https://zatticonsultoria.com.br/raio-x-delivery/", bump99: true });
  await com.enviar();
  assert.deepEqual(corpo(com, "/site/checkout"), { produto: "raio-x-delivery", lead_id: "L1", expert99: true });
  const sem = montarPagina({ url: "https://zatticonsultoria.com.br/raio-x-delivery/", bump99: false });
  await sem.enviar();
  assert.deepEqual(corpo(sem, "/site/checkout"), { produto: "raio-x-delivery", lead_id: "L1" });
});

test("os dois bumps com Pixel ligado: InitiateCheckout soma 47 + 4,90 + 14,90", async () => {
  const p = montarPagina({ url: "https://zatticonsultoria.com.br/raio-x-delivery/", rastreio: { config: { pixelId: "777", ativo: true } }, bump: true, bump99: true, atributos: { "data-valor-bump": "4.90", "data-valor-bump-99": "14.90" } });
  const r0 = p.fbq.length;
  await p.enviar();
  const ic = JSON.parse(JSON.stringify(p.fbq.slice(r0).find((e) => e[1] === "InitiateCheckout")));
  assert.equal(ic[2].value, 66.8);
});
