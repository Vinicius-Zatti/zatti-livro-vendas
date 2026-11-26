# Rastreio de anúncios (Pixel da Meta + UTM)

Arquivos: `assets/rastreio-config.js` (liga e desliga), `assets/rastreio.js` (captura e Pixel),
integração em `assets/zatti-hub.js` (formulários de venda), `scripts/incluir-rastreio.py`
(coloca os dois scripts no `<head>` de todas as páginas) e `test/rastreio.test.js`.

## Como ligar o Pixel

1. Em `assets/rastreio-config.js`, cole o ID do Pixel e troque `ativo` para `true`:
   `window.ZATTI_RASTREIO = { pixelId: "1234567890", ativo: true };`
2. Publique. Com `pixelId` vazio ou `ativo: false` nada é carregado da Meta. A captura de UTM e o
   campo `rastreio` enviado ao Vini funcionam sempre, ligado ou não.
3. Página nova no site: rode `python scripts/incluir-rastreio.py` (idempotente). Para só conferir
   (parser HTML, scripts no `<head>` com `defer`, uma vez cada): `python scripts/incluir-rastreio.py --checar`.

## Verificação de domínio da Meta

No Gerenciador de Negócios (Segurança da marca > Domínios), escolha "Meta-tag", copie o código e
cole em `index.html`, na linha comentada `<meta name="facebook-domain-verification" content="">`,
tirando o comentário. A opção por registro TXT no DNS também serve e dispensa mexer no HTML.

## O que é guardado na chegada

`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `fbclid` e `origem` da URL,
no `localStorage` (chave `zatti_rastreio`) por 30 dias. Campo a campo, o último valor não vazio
vence; visita direta não apaga nada. Com `fbclid`, grava o cookie `_fbc` = `fb.1.<timestamp_ms>.<fbclid>`
(90 dias, domínio `.zatticonsultoria.com.br`). O `_fbp` é criado pelo Pixel e só é lido.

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

O valor do produto vem do atributo `data-valor` do formulário (hoje só no Raio-X: `19.90`). Mudou o
preço na página, mude o atributo. O navegador NÃO envia `Purchase`: a compra vai pelo servidor Vini,
na Conversions API, com `event_id` = `"compra-<payment_id>"`. Para deduplicar Lead e
InitiateCheckout no servidor, use os mesmos `event_id_lead` e `event_id_checkout` recebidos.

## Testes

`node --test test/rastreio.test.js` (sem dependências; DOM mínimo falso).

Pendente: não há banner de cookies. Avaliar antes de escalar anúncios (LGPD).
