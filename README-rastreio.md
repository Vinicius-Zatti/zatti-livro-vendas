# Rastreio de anúncios (Pixel da Meta + UTM)

Arquivos: `assets/rastreio-config.js` (liga e desliga), `assets/rastreio.js` (captura e Pixel),
integração em `assets/zatti-hub.js` (formulários de venda), `scripts/incluir-rastreio.py`
(coloca os dois scripts no `<head>` de todas as páginas), `test/rastreio.test.js` e
`test/consentimento.test.js`.

## Como ligar o Pixel

1. Em `assets/rastreio-config.js`, cole o ID do Pixel e troque `ativo` para `true`:
   `window.ZATTI_RASTREIO = { pixelId: "1234567890", ativo: true };`
2. Publique. Com `pixelId` vazio ou `ativo: false` nada é carregado da Meta e o aviso de cookies
   não aparece. A captura de UTM e o campo `rastreio` enviado ao Vini funcionam sempre.
3. Página nova no site: rode `python scripts/incluir-rastreio.py` (idempotente). Para só conferir
   (parser HTML, scripts no `<head>` com `defer`, uma vez cada): `python scripts/incluir-rastreio.py --checar`.

## Aviso de cookies (LGPD)

Com o Pixel ligado, `rastreio.js` mostra um aviso pequeno no canto de baixo (azul, botões
"Recusar" e "Aceitar", link para `/privacidade/`). Não bloqueia a página: enquanto aberto, o
`body` ganha espaço no fim (`html.zac-aberto`) para nada ficar escondido atrás dele, e some
enquanto um campo de formulário está em foco (teclado do celular). Recusou: o Pixel não carrega
e nenhum evento sai do navegador. Aceitou: carrega na hora. A escolha fica no `localStorage`
(`zatti_consentimento`) por 180 dias; depois pergunta de novo. O aviso entra pelo próprio
`rastreio.js`, então toda página que já tem o script tem o aviso.

## Verificação de domínio da Meta

No Gerenciador de Negócios (Segurança da marca > Domínios), escolha "Meta-tag", copie o código e
cole em `index.html`, na linha comentada `<meta name="facebook-domain-verification" content="">`,
tirando o comentário. A opção por registro TXT no DNS também serve e dispensa mexer no HTML.

## O que é guardado na chegada

`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `fbclid` e `origem` da URL,
no `localStorage` (chave `zatti_rastreio`) por 30 dias. Campo a campo, o último valor não vazio
vence; visita direta não apaga nada. Com `fbclid`, guarda junto o `fbc` montado
(`fb.1.<timestamp_ms da chegada>.<fbclid>`); a mesma `fbclid` de novo mantém o timestamp.

O cookie `_fbc` (90 dias, domínio `.zatticonsultoria.com.br`) só é gravado depois do "Aceitar" do
aviso de cookies, a partir do `fbc` guardado (timestamp da chegada, não do clique). Antes da
escolha, ou com recusa, nenhum cookie é gravado: o `fbclid` fica só no `localStorage` do site, como
as UTMs. Com o Pixel desligado na config (`ativo: false` ou `pixelId` vazio), o `_fbc` nunca é
gravado. O `_fbp` é criado pelo Pixel e só é lido.

## Contrato do campo `rastreio` (para o Vini)

Vai no corpo JSON de `POST /site/lead` e de `POST /site/checkout`, ao lado dos campos de sempre.
Campo ausente quando `rastreio.js` não carregou. Valor sem dado vem `null`.

| Campo | Exemplo |
|---|---|
| `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term` | `"facebook"` |
| `fbclid` | `"IwAR0..."` |
| `origem` | `"reels"` (o mesmo `?origem=` de antes, guardado) |
| `fbc` | `"fb.1.1700000000123.IwAR0..."` |
| `fbp` | `"fb.1.1690000000000.987654"` |
| `pagina_url` | URL completa da página do envio |
| `consentimento` | `"aceitou"`, `"recusou"` ou `"pendente"` (escolha do aviso de cookies; `"pendente"` também com o Pixel desligado) |

Quem recusou vai com `fbc` e `fbp` em `null`; UTMs, `fbclid` e `origem` continuam, porque são do
próprio site.
| `event_id_lead` | `"lead-<id>"` |
| `event_id_checkout` | `"ic-<id>"` (mesmo `<id>` do lead) |

Ignorar o campo não quebra nada.

## Eventos do navegador

| Evento | Quando | eventID |
|---|---|---|
| `PageView` | toda página, com o Pixel ligado | sem |
| `ViewContent` | `/raio-x-delivery/` (Mini Expert iFood), `/zatti-hub/`, `/livro/` | `vc-<uuid>` |
| `Lead` | envio de qualquer `.checkout-form` | `lead-<id>` |
| `InitiateCheckout` | antes de ir ao pagamento; `value` e `currency: "BRL"` só se o form tiver `data-valor` | `ic-<id>` |
| `Purchase` | página de obrigado com `status=approved` (ou `collection_status`) e `payment_id` (ou `collection_id`) | `compra-<payment_id>` |

Todos só com o Pixel ligado e aceito no aviso.

O valor do InitiateCheckout vem do atributo `data-valor` do formulário (hoje no Mini Expert:
`47.00`). Mudou o preço na página, mude o atributo.

`Purchase`: o checkout do Vini (`src/zatti/checkout-site.js`) usa `back_urls.success` e `pending` =
página de obrigado do produto e `auto_return: 'approved'`; o Mercado Pago volta com `payment_id`,
`status`, `collection_id`, `collection_status`, `external_reference` e outros. Páginas e preços de
tabela em `COMPRAS` do `rastreio.js`: `/raio-x-delivery/obrigado/` 47.00, `/zatti-hub/obrigado/` e
`/zatti-hub/renovar/obrigado/` 718.80, `/livro/obrigado/` 37.00. Mudou o preço no Vini, mude aqui.
Sai uma vez por `payment_id` neste navegador (`localStorage` `zatti_compras`). O servidor manda o
mesmo `event_id` pela Conversions API (com o valor pago de fato) e a Meta deduplica. Consultoria
não tem checkout no Vini, então `/consultoria/obrigado/` não envia Purchase. Para deduplicar Lead e
InitiateCheckout no servidor, use os mesmos `event_id_lead` e `event_id_checkout` recebidos.

## Testes

`node --test test/rastreio.test.js test/consentimento.test.js test/materiais.test.js` (sem
dependências; DOM mínimo falso). Depois de criar página: `python scripts/incluir-rastreio.py` e
`python scripts/incluir-rastreio.py --checar`.

## Materiais das iscas do Direct

`/materiais/` (índice) e `/materiais/<palavra>/index.html`, com `assets/materiais.css`. Todos com
`noindex`, fora do `sitemap.xml`, rastreio no head e CTA para `/raio-x-delivery/?origem=material-<palavra>`
(a `origem` fica guardada e vai no campo `rastreio`). Página nova: copie `/materiais/mapa/`,
inclua no índice e rode o script do rastreio.
