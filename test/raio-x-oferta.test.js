// Testes do cronômetro da condição de lançamento (assets/raio-x-oferta.js). Rodar: node --test test/raio-x-oferta.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const O = require("../assets/raio-x-oferta.js");

const INICIO = Date.parse("2026-12-01T10:00:00-03:00");

function el() {
  const filhos = {};
  return {
    hidden: true, textContent: "",
    filho(k) { return (filhos[k] = filhos[k] || el()); },
    querySelector(sel) { const m = /^\[data-(\w)\]$/.exec(sel); return m ? this.filho(m[1]) : null; },
  };
}

function documento() {
  const grupos = { lancamento: [el(), el()], pos: [el()], contador: [el()] };
  return {
    grupos,
    querySelectorAll(sel) {
      return { "[data-lancamento]": grupos.lancamento, "[data-pos-lancamento]": grupos.pos, "[data-contador]": grupos.contador }[sel] || [];
    },
  };
}

test("cronômetro de 15 minutos a partir da abertura da página", () => {
  assert.deepEqual(O.restante(INICIO, INICIO), { minutos: 15, segundos: 0, zerou: false });
  assert.deepEqual(O.restante(INICIO + 61000, INICIO), { minutos: 13, segundos: 59, zerou: false });
  assert.deepEqual(O.restante(INICIO + 16 * 60000, INICIO), { minutos: 0, segundos: 0, zerou: true });
});

test("aplicar mostra os blocos da condição e escreve mm:ss", () => {
  const d = documento();
  assert.equal(O.aplicar(d, INICIO + 61000, INICIO), true);
  d.grupos.lancamento.forEach((e) => assert.equal(e.hidden, false));
  assert.equal(d.grupos.pos[0].hidden, true);
  const c = d.grupos.contador[0];
  assert.deepEqual([c.filho("m").textContent, c.filho("s").textContent], ["13", "59"]);
  assert.equal(O.aplicar(d, INICIO + 20 * 60000, INICIO), false, "zerado para o relógio");
});

test("página: tudo que fala em prazo nasce escondido e o formulário de checkout continua igual", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "raio-x-delivery", "index.html"), "utf8");
  const tags = html.match(/<[^>]*data-lancamento[^>]*>/g) || [];
  assert.ok(tags.length >= 5);
  tags.forEach((t) => assert.match(t, /\bhidden\b/, t));
  assert.match(html, /<form class="checkout-form" data-produto="raio-x-delivery" data-valor="47.00" data-valor-bump="4.90"/);
  assert.match(html, /<input type="checkbox" name="atualizacoes" value="sim">/);
  assert.match(html, /<input type="checkbox" name="aceite" value="sim" required>/);
  assert.match(html, /id="modal-raio-x"/);
  assert.ok((html.match(/data-open="modal-raio-x"/g) || []).length >= 3, "CTA que abre o formulário repetido");
  assert.match(html, /src="\/assets\/zatti-hub.js\?v=20261127"/);
  assert.match(html, /src="\/assets\/rastreio.js"/);
});
