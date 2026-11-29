// O produto chama Expert iFood. "Mini Expert" nunca aparece em nada publicado (Vinícius, 29/11/2026).
// Rodar: node --test test/nome-produto.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const RAIZ = path.join(__dirname, "..");
const FORA = new Set([".git", "node_modules", "test", ".github"]);
const EXTENSOES = /\.(html?|js|mjs|css|json|xml|txt|webmanifest|svg|md)$/i;
const PROIBIDO = /mini[\s\-_.]*expert/i;

// Texto de link (wa.me?text=, mailto) chega ao cliente: confere também a versão decodificada.
function decodificar(linha) {
  const semMais = linha.replace(/\+/g, " ");
  try { return decodeURIComponent(semMais); }
  catch { return semMais.replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))); }
}

// Arquivo inteiro sem tags, com entidades decodificadas e quebras juntadas: pega "Mini<br>Expert" e "Mini&nbsp;Expert".
function normalizar(texto) {
  return decodificar(texto
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/&shy;|&#173;|&#xad;/gi, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\s+/g, " "));
}

function arquivosPublicados(dir, lista = []) {
  for (const nome of fs.readdirSync(dir, { withFileTypes: true })) {
    if (FORA.has(nome.name)) continue;
    const caminho = path.join(dir, nome.name);
    if (nome.isDirectory()) arquivosPublicados(caminho, lista);
    else if (EXTENSOES.test(nome.name)) lista.push(caminho);
  }
  return lista;
}

test("nome do produto: nenhum arquivo publicado diz Mini Expert", () => {
  const arquivos = arquivosPublicados(RAIZ);
  assert.ok(arquivos.length > 10, "a varredura achou os arquivos do site");
  const achados = [];
  for (const arq of arquivos) {
    const texto = fs.readFileSync(arq, "utf8");
    if (PROIBIDO.test(normalizar(texto)) && !achados.some((a) => a.startsWith(path.relative(RAIZ, arq) + ":"))) {
      achados.push(path.relative(RAIZ, arq) + " (texto normalizado)");
    }
    texto.split(/\r?\n/).forEach((linha, i) => {
      if (PROIBIDO.test(linha) || PROIBIDO.test(decodificar(linha))) achados.push(path.relative(RAIZ, arq) + ":" + (i + 1));
    });
  }
  assert.deepEqual(achados, [], "Mini Expert apareceu em: " + achados.join(", "));
});

test("nome do produto: a página de vendas e a condição dizem Expert iFood", () => {
  for (const rel of ["raio-x-delivery/index.html", "raio-x-delivery/condicao/index.html"]) {
    const html = fs.readFileSync(path.join(RAIZ, rel), "utf8");
    assert.match(html, /Expert iFood/, rel + " mostra o nome do produto");
    assert.doesNotMatch(html, /Expert iFood\s+(do|no)?\s*iFood/i, rel + " sem iFood repetido");
  }
});

test("nome do produto: o filtro pega as variações", () => {
  for (const t of ["Mini Expert", "mini-expert", "MINI EXPERT", "mini_expert", "MiniExpert"]) {
    assert.ok(PROIBIDO.test(t), t);
  }
  for (const t of ["text=Mini%20Expert%20iFood", "q=mini+expert", "Mini%2DExpert"]) {
    assert.ok(PROIBIDO.test(decodificar(t)), t);
  }
  assert.ok(!PROIBIDO.test("Expert iFood"));
});
