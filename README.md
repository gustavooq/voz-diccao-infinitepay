# Voz & Dicção Pro — Página de Vendas (InfinitePay Checkout Integrado)

Página de vendas oficial do aplicativo **Voz & Dicção Pro** integrada ao **Checkout Integrado da InfinitePay** (PIX com taxa 0% + Cartão de Crédito), com liberação automática na tela (`acesso.html`) e envio automático de e-mail de acesso via **Resend**.

## Fluxo de Compra
1. O visitante clica em **Liberar Meu Acesso** e preenche Nome, E-mail, WhatsApp e CPF no modal (Passo 1).
2. Escolhe **PIX (Taxa 0% / na hora)** ou **Cartão de Crédito** (Passo 2).
3. A rota serverless `POST /api/criar-checkout` gera o link seguro no Checkout Integrado da InfinitePay (`https://api.checkout.infinitepay.io/links`) já com os dados do comprador preenchidos e sem exigir endereço de entrega.
4. Após o pagamento, a InfinitePay redireciona para `/acesso.html?metodo=infinitepay&order_nsu=...`, que confirma o pagamento via `GET /api/status-checkout` (`POST https://api.checkout.infinitepay.io/payment_check`) e libera o link oficial do app + código `DICCAO21`.
5. Em paralelo, o webhook `POST /api/webhook-infinitepay` valida a compra e envia automaticamente o e-mail de acesso pelo **Resend**.

## Variáveis de Ambiente na Vercel
Configure em **Settings → Environment Variables**:

| Variável | Descrição |
| --- | --- |
| `INFINITEPAY_HANDLE` | Sua InfiniteTag sem `$` (ex.: `francisco-gustavo-1z2`) |
| `INFINITEPAY_API_KEY` | Chave do Checkout Integrado (`inchk_...`) |
| `PIX_AMOUNT_CENTS` | Valor em centavos (`2700` = R$ 27,00) |
| `APP_URL` | URL oficial do PWA (ex.: `https://diccao-pro.vercel.app/`) |
| `APP_ACCESS_CODE` | Código de acesso do app (`DICCAO21`) |
| `RESEND_API_KEY` | Chave da API do Resend (`re_...`) |
| `EMAIL_FROM` | Remetente (ex.: `Voz & Dicção Pro <onboarding@resend.dev>`) |
| `WEBHOOK_SECRET` | Segredo enviado automaticamente na URL do webhook |

## Teste Local
```powershell
python dev-server.py
```
Acesse `http://localhost:3081`.
