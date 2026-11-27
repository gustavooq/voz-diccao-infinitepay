# 🎯 Página de Vendas — Voz & Dicção Pro (Checkout PIX AbacatePay + Vercel)

Página de vendas de alta conversão integrada com **Checkout Transparente PIX da AbacatePay** para deploy gratuito na **Vercel**.

## 🔄 Fluxo Completo do Comprador

1. **Página de Vendas (`index.html`):** O visitante clica em *Liberar Meu Acesso Imediato* e abre o **Modal Flutuante** preenchendo Nome, E-mail, WhatsApp e CPF + botão **Continuar**.
2. **Tela Rápida de PIX (`checkout-pix.html`):** Tela limpa e responsiva com o botão **Gerar PIX Agora**, cronômetro regressivo de validade (`10:00`), **Código PIX Copia e Cola** com cópia em 1 toque, QR Code e verificação automática em tempo real.
3. **Tela Pós-Compra & Guia de Acesso (`acesso.html`):** Assim que o PIX consta como `PAID`, abre automaticamente com o **Código de Acesso**, botão direto para abrir o **Voz & Dicção Pro** (já pré-preenchendo o código e o nome!), instruções claras de qual navegador usar (**Safari** no iPhone / **Chrome** no Android + alerta contra navegador interno do Instagram/TikTok) e botão para salvar no próprio WhatsApp.

---

## 🚀 Como subir na Vercel e ativar sua AbacatePay

1. Suba esta pasta `pagina-vendas-diccao` em um projeto na **Vercel** ( e suba `app-diccao` em outro projeto na Vercel, ex.: `https://voz-diccao-app.vercel.app` ).
2. No painel do projeto da página de vendas na Vercel, vá em **Settings → Environment Variables** e adicione:
   - `ABACATEPAY_API_KEY` = sua chave `abc_dev_...` (teste) ou `abc_prod_...` (produção)
   - `PIX_AMOUNT_CENTS` = `2700` *(valor em centavos: 2700 = R$ 27,00)*
   - `PIX_EXPIRES_IN` = `600` *(validade em segundos: 600 = 10 minutos)*
   - `APP_URL` = link onde você hospedou o `app-diccao` *(ex.: `https://voz-diccao-app.vercel.app`)*
   - `APP_ACCESS_CODE` = `DICCAO21` *(código configurado em `app-diccao/js/conteudo.js`)*
3. Faça **Redeploy** na Vercel e pronto! Sua chave da AbacatePay e o link do app nunca ficam expostos no navegador antes do pagamento.

---

## 🧪 Como testar localmente no seu computador

Basta dar dois cliques em `testar-local.bat` ou rodar no terminal:

```powershell
python .\dev-server.py
```

Abra `http://localhost:3080`:
- Se você criar um arquivo `.env` (baseado no `.env.example`) com uma chave `abc_dev_...` da AbacatePay, ele gera o PIX real de teste na AbacatePay e habilita o botão **Simular Pagamento PIX Aprovado**.
- Se ainda não tiver colocado chave nenhuma no `.env`, em `localhost` ele ativa automaticamente o **Modo Sandbox Local** para você testar todo o fluxo visual na hora!

## 🎨 Como recompilar o CSS (se adicionar novas classes Tailwind)

```powershell
.\build-css.ps1
```
