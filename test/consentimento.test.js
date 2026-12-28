// Testes do aviso de cookies e do Purchase da página de obrigado. Rodar: node --test test/rastreio.test.js test/consentimento.test.js
// Sem dependências: DOM mínimo falso, só o que assets/rastreio.js usa.
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../assets/rastreio.js");

const DIA = 24 * 60 * 60 * 1000;

function armazenamento(inicial) {
  const m = new Map(Object.entries(inicial || {}));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

function elemento(tag) {
  const el = {
    tag, children: [], attrs: {}, ouvintes: {}, parentNode: null, textContent: "", className: "", id: "", offsetHeight: 0,
    appendChild(c) { c.parentNode = el; el.children.push(c); return c; },
    removeChild(c) { el.children = el.children.filter((x) => x !== c); c.parentNode = null; },
    setAttribute(k, v) { el.attrs[k] = v; },
    addEventListener(ev, fn) { el.ouvintes[ev] = fn; },
  };
  return el;
}

function todos(el, fora = []) { fora.push(el); (el.children || []).forEach((c) => todos(c, fora)); return fora; }

function janela(url, config, storage) {
  const u = new URL(url);
  const classes = new Set();
  const html = { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) }, style: { setProperty() {} } };
  const doc = {
    cookie: "", body: elemento("body"), head: elemento("head"), documentElement: html, classes, ouvintes: {},
    createElement: (tag) => elemento(tag),
    createTextNode: (t) => ({ tag: "#text", textContent: t }),
    getElementsByTagName: () => [{ parentNode: { insertBefore() {} } }],
    addEventListener(ev, fn) { doc.ouvintes[ev] = fn; },
  };
  return {
    location: { href: u.href, search: u.search, hostname: u.hostname, protocol: u.protocol, pathname: u.pathname },
    document: doc, localStorage: storage || armazenamento(), ZATTI_RASTREIO: config,
  };
}

const LIGADO = { pixelId: "555", ativo: true };
const aviso = (w) => todos(w.document.body).find((e) => e.id === "zatti-aviso-cookies");
const botao = (w, rotulo) => todos(w.document.body).find((e) => e.tag === "button" && e.textContent === rotulo);
const eventos = (w, nome) => (w.fbq ? w.fbq.queue.map((a) => Array.from(a)).filter((a) => a[1] === nome) : []);

test("pixel desligado na config: o aviso não aparece", () => {
  for (const cfg of [{ pixelId: "", ativo: false }, { pixelId: "555", ativo: false }, { pixelId: "", ativo: true }]) {
    const w = janela("https://zatticonsultoria.com.br/raio-x-delivery/", cfg);
    R.criar(w).iniciar();
    assert.equal(aviso(w), undefined);
    assert.equal(w.fbq, undefined);
  }
});

test("pixel ligado e sem escolha: aviso com link, Aceitar e Recusar; Pixel ainda não carrega", () => {
  const w = janela("https://zatticonsultoria.com.br/raio-x-delivery/?utm_source=ig", LIGADO);
  const z = R.criar(w).iniciar();
  const a = aviso(w);
  assert.ok(a, "aviso na página");
  assert.match(todos(a).map((e) => e.textContent).join(" "), /Pixel da Meta/);
  assert.equal(todos(a).find((e) => e.tag === "a").attrs.href, "/privacidade/");
  assert.ok(botao(w, "Aceitar") && botao(w, "Recusar"));
  assert.equal(w.fbq, undefined, "nada da Meta antes da escolha");
  assert.ok(w.document.classes.has("zac-aberto"), "reserva espaço no fim da página");
  assert.equal(z.dados().utm_source, "ig");
});

test("recusar: some o aviso, fbq não existe e eventos não saem; vale nas próximas páginas", () => {
  const st = armazenamento();
  const w = janela("https://zatticonsultoria.com.br/raio-x-delivery/?utm_source=ig", LIGADO, st);
  const z = R.criar(w).iniciar();
  botao(w, "Recusar").ouvintes.click();
  assert.equal(aviso(w), undefined);
  assert.equal(w.fbq, undefined);
  assert.equal(z.evento("Lead", {}, "lead-1"), false);
  assert.equal(z.consentimento(), "recusado");
  const w2 = janela("https://zatticonsultoria.com.br/zatti-hub/", LIGADO, st);
  const z2 = R.criar(w2).iniciar();
  assert.equal(aviso(w2), undefined, "não pergunta de novo");
  assert.equal(w2.fbq, undefined);
  assert.equal(z2.dados().utm_source, "ig", "captura de UTM continua");
});

test("aceitar: carrega o Pixel na hora e nas próximas páginas; escolha vence em 180 dias", () => {
  const st = armazenamento();
  let t = 1_700_000_000_000;
  const relogio = { agora: () => t };
  const w = janela("https://zatticonsultoria.com.br/raio-x-delivery/", LIGADO, st);
  R.criar(w, relogio).iniciar();
  botao(w, "Aceitar").ouvintes.click();
  assert.equal(aviso(w), undefined);
  assert.equal(typeof w.fbq, "function");
  assert.deepEqual(Array.from(w.fbq.queue[0]), ["init", "555"]);
  assert.equal(eventos(w, "ViewContent").length, 1);
  t += 179 * DIA;
  const w2 = janela("https://zatticonsultoria.com.br/", LIGADO, st);
  R.criar(w2, relogio).iniciar();
  assert.equal(aviso(w2), undefined);
  assert.equal(eventos(w2, "PageView").length, 1);
  t += 2 * DIA;
  const w3 = janela("https://zatticonsultoria.com.br/", LIGADO, st);
  R.criar(w3, relogio).iniciar();
  assert.ok(aviso(w3), "passou de 180 dias: pergunta de novo");
  assert.equal(w3.fbq, undefined);
});

const OBRIGADO = "https://zatticonsultoria.com.br/raio-x-delivery/obrigado/?collection_id=123456&collection_status=approved&payment_id=123456&status=approved&external_reference=L1&payment_type=credit_card&merchant_order_id=9&preference_id=P1";
const aceito = () => armazenamento({ zatti_consentimento: JSON.stringify({ escolha: "aceito", em: Date.now() }) });

test("Purchase no obrigado: eventID compra-<payment_id>, 97 BRL (preço desde 21/12), uma vez por payment_id", () => {
  const st = aceito();
  const w = janela(OBRIGADO, LIGADO, st);
  R.criar(w).iniciar();
  const compras = eventos(w, "Purchase");
  assert.equal(compras.length, 1);
  assert.deepEqual(compras[0][2], { value: 97, currency: "BRL", content_name: "Expert iFood", content_ids: ["raio-x-delivery"], content_type: "product" });
  assert.deepEqual(compras[0][3], { eventID: "compra-123456" });
  const w2 = janela(OBRIGADO, LIGADO, st); // recarregou a página
  R.criar(w2).iniciar();
  assert.equal(eventos(w2, "Purchase").length, 0, "não repete o mesmo payment_id");
});

test("Purchase não sai sem status approved, sem id, fora do obrigado ou com Pixel recusado", () => {
  for (const url of [
    "https://zatticonsultoria.com.br/raio-x-delivery/obrigado/?payment_id=1&status=pending",
    "https://zatticonsultoria.com.br/raio-x-delivery/obrigado/?payment_id=1&status=rejected&collection_status=approved",
    "https://zatticonsultoria.com.br/raio-x-delivery/obrigado/?status=approved",
    "https://zatticonsultoria.com.br/raio-x-delivery/obrigado/",
    "https://zatticonsultoria.com.br/raio-x-delivery/?payment_id=1&status=approved",
  ]) {
    const w = janela(url, LIGADO, aceito());
    R.criar(w).iniciar();
    assert.equal(eventos(w, "Purchase").length, 0, url);
  }
  const st = armazenamento({ zatti_consentimento: JSON.stringify({ escolha: "recusado", em: Date.now() }) });
  const w = janela(OBRIGADO, LIGADO, st);
  R.criar(w).iniciar();
  assert.equal(w.fbq, undefined);
  assert.equal(st.m.has("zatti_compras"), false);
});

test("Purchase espera o Aceitar quando a escolha ainda não foi feita", () => {
  const w = janela(OBRIGADO, LIGADO);
  R.criar(w).iniciar();
  assert.equal(w.fbq, undefined);
  botao(w, "Aceitar").ouvintes.click();
  assert.equal(eventos(w, "Purchase").length, 1);
  assert.equal(R.compraDaUrl("?collection_id=77&collection_status=approved", "/zatti-hub/obrigado/").eventId, "compra-77");
  assert.equal(R.compraDaUrl("?payment_id=77&status=approved", "/zatti-hub/obrigado/").params.value, 718.8);
});

test("dados(): recusou manda fbc e fbp nulos e mantém UTM e fbclid; consentimento no objeto", () => {
  const url = "https://zatticonsultoria.com.br/raio-x-delivery/?utm_source=facebook&fbclid=F9";
  const comCookies = (w) => { w.document.cookie = "_fbc=fb.1.1.F9; _fbp=fb.1.2.3"; return w; };
  const w = janela(url, LIGADO);
  const z = R.criar(w).iniciar();
  assert.equal(z.dados().consentimento, "pendente");
  botao(w, "Recusar").ouvintes.click();
  comCookies(w);
  const d = z.dados();
  assert.equal(d.consentimento, "recusou");
  assert.equal(d.fbc, null);
  assert.equal(d.fbp, null);
  assert.equal(d.utm_source, "facebook");
  assert.equal(d.fbclid, "F9");
  const w2 = comCookies(janela(url, LIGADO, aceito()));
  const d2 = R.criar(w2).iniciar().dados();
  assert.equal(d2.consentimento, "aceitou");
  assert.equal(d2.fbc, "fb.1.1.F9");
  assert.equal(d2.fbp, "fb.1.2.3");
});
