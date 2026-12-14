/**
 * ============================================================================
 * CONFIGURAÇÃO RÁPIDA DA PÁGINA DE VENDAS — VOZ & DICÇÃO PRO (INFINITEPAY)
 * ============================================================================
 * O checkout usa o Checkout Integrado da InfinitePay (PIX com taxa 0% e Cartão de Crédito)
 * através das rotas Serverless /api/* na Vercel.
 * A InfiniteTag, API Key e link secreto do app ficam protegidos nas variáveis de
 * ambiente da Vercel (veja o arquivo .env.example).
 */

window.VENDAS_CONFIG = {
  // Modo de checkout: "infinitepay" abre o modal na página -> escolha PIX ou Cartão -> Checkout InfinitePay -> acesso.html
  checkoutMode: "infinitepay",
  checkoutUrl: "",

  // 💳 Configuração do Cartão de Crédito:
  //   "infinitepay" -> usa o Checkout Integrado da InfinitePay (/api/criar-checkout)
  //   "external"    -> redireciona para cartaoCheckoutUrl
  //   "off"         -> oculta opção de cartão
  cartaoMode: "infinitepay",
  cartaoCheckoutUrl: "",

  // 💰 Valores exibidos na página e no checkout
  precoOriginal: "R$ 97,00",
  precoPorInteiro: "27",
  precoPorCentavos: ",00",
  precoValorNumerico: 27.0,
  precoParcelado: "PIX (na hora) ou Cartão de Crédito • Liberação imediata",
  economiaTexto: "Você economiza R$ 70,00 hoje (72% OFF)",

  // 📊 Meta Pixel (Facebook & Instagram)
  metaPixelId: "3356520384546134",

  // 🛡️ Garantia e Suporte
  diasGarantia: 7,
  emailSuporte: "vozediccaopro@gmail.com",
  whatsappSuporte: "", // Ex: "https://wa.me/5511999999999" (deixe vazio para ocultar botão flutuante de WhatsApp)

  // 🎯 Repassar parâmetros UTM automaticamente
  repassarUtms: true
};
