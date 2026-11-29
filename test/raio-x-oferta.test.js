// Testes do cronômetro da condição de lançamento (assets/raio-x-oferta.js). Rodar: node --test test/raio-x-oferta.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const O = require("../assets/raio-x-oferta.js");

const PRAZO = "2026-12-20T23:59:00-03:00";
const FIM = Date.parse(PRAZO);

function el(attrs) {
  const filhos = {};
  return {
    attrs, hidden: true, textContent: "",
    filho(k) { return (filhos[k] = filhos[k] || el({})); },
    querySelector(sel) { const m = /^\[data-(\w)\]$/.exec(sel); return m ? this.filho(m[1]) : null; },
  };
}

function documento() {
  const grupos = { lancamento: [el(), el()], pos: [el()], preco: [el()], prazo: [el()], contador: [el()] };
  return {
    grupos,
    querySelectorAll(sel) {
      return {
        "[data-lancamento]": grupos.lancamento, "[data-pos-lancamento]": grupos.pos, "[data-preco-depois]": grupos.preco,
        "[data-prazo-texto]": grupos.prazo, "[data-contador]": grupos.contador,
      }[sel] || [];
    },
  };
}

test("o prazo é uma data fixa: o restante só depende do relógio, não da visita", () => {
  assert.deepEqual(O.restante(FIM - (2 * 86400 + 3 * 3600 + 4 * 60 + 5) * 1000, PRAZO), { dias: 2, horas: 3, minutos: 4, segundos: 5 });
  assert.equal(O.restante(FIM, PRAZO), null);
  assert.equal(O.restante(FIM + 1000, PRAZO), null);
  assert.equal(O.restante(Date.now(), "data errada"), null, "data inválida nunca mostra urgência");
});

test("antes do prazo: mostra preço riscado, prazo e cronômetro", () => {
  const d = documento();
  assert.equal(O.aplicar(d, FIM - 90061000, PRAZO, "R$ 97"), true);
  d.grupos.lancamento.forEach((e) => assert.equal(e.hidden, false));
  assert.equal(d.grupos.pos[0].hidden, true);
  assert.equal(d.grupos.preco[0].textContent, "R$ 97");
  assert.equal(d.grupos.prazo[0].textContent, "20/12, às 23h59");
  const c = d.grupos.contador[0];
  assert.deepEqual(["d", "h", "m", "s"].map((k) => c.filho(k).textContent), ["1", "01", "01", "01"]);
});

test("depois do prazo: some tudo que fala em acabar", () => {
  const d = documento();
  d.grupos.lancamento.forEach((e) => { e.hidden = false; });
  assert.equal(O.aplicar(d, FIM + 1, PRAZO, "R$ 97"), false);
  d.grupos.lancamento.forEach((e) => assert.equal(e.hidden, true));
  assert.equal(d.grupos.pos[0].hidden, false);
});

test("constante do prazo é a única fonte e está marcada como pendente", () => {
  assert.equal(O.PRAZO, PRAZO);
  const src = fs.readFileSync(path.join(__dirname, "..", "assets", "raio-x-oferta.js"), "utf8");
  assert.match(src, /DECIDIDO POR VINÍCIUS[^\n]*\nvar PRAZO = /);
});

test("página: tudo que fala em prazo nasce escondido e o formulário de checkout continua igual", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "raio-x-delivery", "index.html"), "utf8");
  const tags = html.match(/<[^>]*data-lancamento[^>]*>/g) || [];
  assert.ok(tags.length >= 5);
  tags.forEach((t) => assert.match(t, /\bhidden\b/, t));
  assert.match(html, /<form class="checkout-form" data-produto="raio-x-delivery" data-valor="47.00" data-valor-bump="4.90"/);
  assert.match(html, /<input type="checkbox" name="atualizacoes" value="sim">/);
  assert.match(html, /data-valor-bump-99="14.90"/);
  assert.match(html, /<input type="checkbox" name="expert99" value="sim">/);
  assert.match(html, /Expert 99 por mais R\$ 14,90/);
  assert.match(html, /<input type="checkbox" name="aceite" value="sim" required>/);
  assert.match(html, /id="modal-raio-x"/);
  assert.ok((html.match(/data-open="modal-raio-x"/g) || []).length >= 3, "CTA que abre o formulário repetido");
  assert.match(html, /src="\/assets\/zatti-hub.js\?v=20261129"/);
  assert.match(html, /src="\/assets\/rastreio.js"/);
});

test("21/12 em diante: todo preço marcado vira R$ 97 e o formulário manda 97 ao Pixel; antes, nada muda (Vinícius, 28/11)", () => {
  const precos = [el(), el()];
  precos.forEach((e) => { e.textContent = "R$ 47"; });
  const attrs = { "data-valor": "47.00", "data-valor-depois": "97.00" };
  const form = { getAttribute: (k) => attrs[k], setAttribute: (k, v) => { attrs[k] = v; } };
  const d = documento();
  const base = d.querySelectorAll;
  d.querySelectorAll = (sel) => (sel === "[data-preco-atual]" ? precos : sel === "form[data-valor-depois]" ? [form] : base(sel));
  O.aplicar(d, FIM - 1000, PRAZO, "R$ 97");
  assert.equal(precos[0].textContent, "R$ 47");
  assert.equal(attrs["data-valor"], "47.00");
  O.aplicar(d, FIM + 60000, PRAZO, "R$ 97");
  precos.forEach((e) => assert.equal(e.textContent, "R$ 97"));
  assert.equal(attrs["data-valor"], "97.00");
});

test("a página marca todo R$ 47 visível para virar sozinho", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "raio-x-delivery", "index.html"), "utf8");
  const corpo = html.replace(/<head>[\s\S]*?<\/head>/, "").replace(/<div class="rx-faixa" data-lancamento hidden>[\s\S]*?<\/div>\s*<\/div>/, "");
  const soltos = corpo.split(/\n/).filter((l) => /R\$(&nbsp;| )47/.test(l) && !/data-preco-atual[^>]*>R\$(&nbsp;| )47/.test(l) && !/data-lancamento/.test(l) && !/data-valor/.test(l));
  assert.deepEqual(soltos, []);
});
