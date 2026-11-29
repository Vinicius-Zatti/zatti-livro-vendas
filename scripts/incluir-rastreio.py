"""Inclui o rastreio (assets/rastreio-config.js + assets/rastreio.js) no <head> de todas as páginas.

Uso, na raiz do site:
  python scripts/incluir-rastreio.py           inclui onde falta (idempotente)
  python scripts/incluir-rastreio.py --checar  só confere: parser HTML, scripts no head, uma vez cada

Páginas novas: rode de novo depois de criar o HTML. Arquivos sem <head> (ex.: verificação do
Google) ficam de fora. Mantém a quebra de linha original de cada arquivo.
"""
import sys
from html.parser import HTMLParser
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
SCRIPTS = [
    '<script defer src="/assets/rastreio-config.js"></script>',
    '<script defer src="/assets/rastreio.js"></script>',
]
SEM_FECHAMENTO = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta",
                  "source", "track", "wbr", "param"}


def paginas():
    for p in sorted(RAIZ.rglob("*.html")):
        partes = p.relative_to(RAIZ).parts
        if partes[0].startswith(".") or "node_modules" in partes or partes[0] == "conectar":  # code do login na URL: sem Pixel (29/11)
            continue
        yield p


def incluir(texto):
    if "/assets/rastreio.js" in texto:
        return texto, False
    nl = "\r\n" if "\r\n" in texto else "\n"
    i = texto.lower().find("</head>")
    if i < 0:
        return texto, False
    bloco = nl.join(SCRIPTS) + nl
    return texto[:i] + bloco + texto[i:], True


class Conferente(HTMLParser):
    """Confere tags abertas e fechadas e onde os scripts do rastreio estão."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.pilha, self.erros, self.no_head, self.achados = [], [], False, []

    def handle_starttag(self, tag, attrs):
        if tag == "head":
            self.no_head = True
        if tag == "script":
            src = dict(attrs).get("src") or ""
            if "/assets/rastreio" in src:
                self.achados.append((src, self.no_head, "defer" in dict(attrs)))
        if tag not in SEM_FECHAMENTO:
            self.pilha.append(tag)

    def handle_startendtag(self, tag, attrs):
        pass

    def handle_endtag(self, tag):
        if tag == "head":
            self.no_head = False
        if tag in SEM_FECHAMENTO:
            return
        if tag in self.pilha:
            while self.pilha and self.pilha[-1] != tag:
                aberta = self.pilha.pop()
                if aberta not in ("p", "li", "option", "td", "tr", "th", "dt", "dd"):
                    self.erros.append("<%s> sem fechamento antes de </%s>" % (aberta, tag))
            self.pilha.pop()
        else:
            self.erros.append("</%s> sem abertura" % tag)


def checar(caminho):
    texto = caminho.read_text(encoding="utf-8")
    if "<head" not in texto.lower():
        return []
    c = Conferente()
    c.feed(texto)
    c.close()
    erros = list(c.erros)
    sobra = [t for t in c.pilha if t not in ("p", "li", "option")]
    if sobra:
        erros.append("tags sem fechamento: %s" % ", ".join(sobra))
    srcs = [a[0] for a in c.achados]
    for esperado in ("/assets/rastreio-config.js", "/assets/rastreio.js"):
        if srcs.count(esperado) != 1:
            erros.append("%s aparece %d vezes" % (esperado, srcs.count(esperado)))
    if srcs and srcs != ["/assets/rastreio-config.js", "/assets/rastreio.js"]:
        erros.append("ordem dos scripts do rastreio errada")
    if any(not no_head or not defer for _, no_head, defer in c.achados):
        erros.append("script do rastreio fora do <head> ou sem defer")
    return erros


def main():
    so_checar = "--checar" in sys.argv
    alteradas = 0
    if not so_checar:
        for p in paginas():
            bruto = p.read_bytes().decode("utf-8")
            novo, mudou = incluir(bruto)
            if mudou:
                p.write_bytes(novo.encode("utf-8"))
                alteradas += 1
        print("paginas alteradas: %d" % alteradas)
    total, falhas = 0, 0
    for p in paginas():
        erros = checar(p)
        if "<head" not in p.read_text(encoding="utf-8").lower():
            continue
        total += 1
        for e in erros:
            falhas += 1
            print("ERRO %s: %s" % (p.relative_to(RAIZ).as_posix(), e))
    print("paginas conferidas: %d, erros: %d" % (total, falhas))
    return 1 if falhas else 0


if __name__ == "__main__":
    sys.exit(main())
