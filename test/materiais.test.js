// Testes das páginas /materiais/ (iscas do Direct). Rodar: node --test test/materiais.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const RAIZ = path.join(__dirname, "..");
const ler = (rel) => fs.readFileSync(path.join(RAIZ, rel), "utf8");
const PALAVRAS = ["mapa", "funil", "taxa"];

test("materiais: noindex, rastreio uma vez no head e fora do sitemap", () => {
  const sitemap = ler("sitemap.xml");
  assert.ok(!sitemap.includes("/materiais"), "nenhum material no sitemap");
  for (const rel of ["materiais/index.html", ...PALAVRAS.map((p) => "materiais/" + p + "/index.html")]) {
    const html = ler(rel);
    const head = html.slice(0, html.indexOf("</head>"));
    assert.match(head, /<meta name="robots" content="noindex">/, rel);
    assert.equal(head.split('src="/assets/rastreio-config.js"').length - 1, 1, rel);
    assert.equal(head.split('src="/assets/rastreio.js"').length - 1, 1, rel);
    assert.match(html, /independente, sem vínculo com o iFood/, rel);
    assert.ok(!html.includes("—"), rel + " sem travessão longo");
  }
});

test("materiais: CTA discreto para o Expert iFood com origem=material-<palavra>", () => {
  for (const p of PALAVRAS) {
    const html = ler("materiais/" + p + "/index.html");
    const ctas = html.match(/href="\/raio-x-delivery\/\?origem=[^"]+"/g) || [];
    assert.deepEqual(ctas, ['href="/raio-x-delivery/?origem=material-' + p + '"'], p);
    assert.ok(ler("materiais/index.html").includes('href="/materiais/' + p + '/"'), "índice lista " + p);
  }
});

test("funil: caso real com 154 revisões, 65 pedidos, 42% contra 67%", () => {
  const html = ler("materiais/funil/index.html");
  for (const n of ["<b>154</b>", "<b>65</b>", "<b>42%</b>", "<b>67%</b>", "setembro de 2026", "hamburgueria"]) assert.ok(html.includes(n), n);
  assert.equal(Math.round((65 / 154) * 100), 42);
});
