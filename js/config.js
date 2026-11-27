/**
 * ============================================================================
 * CONFIGURAÇÃO RÁPIDA DA PÁGINA DE VENDAS — VOZ & DICÇÃO PRO
 * ============================================================================
 * O checkout agora roda na própria página via AbacatePay PIX (rotas /api/* na Vercel).
 * Os valores reais cobrados no PIX e o link secreto do app ficam protegidos nas
 * variáveis de ambiente da Vercel (veja o arquivo .env.example).
 */

window.VENDAS_CONFIG = {
  // Modo de checkout: "abacatepay" abre o modal próprio na página -> tela de PIX -> acesso ao app.
  // (Se um dia quiser voltar a usar link externo como Kiwify, mude para "external" e preencha checkoutUrl)
  checkoutMode: "abacatepay",
  checkoutUrl: "",

  // 💳 Configuração do Cartão de Crédito:
  //   "off"        -> oculta a opção de Cartão (deixa apenas PIX enquanto aguarda aprovação ou link externo)
  //   "external"   -> exibe Cartão e envia o cliente para o link em cartaoCheckoutUrl (ex.: Mercado Pago, Stripe, Kiwify)
  //   "abacatepay" -> usa a rota direta /api/criar-cartao da AbacatePay (requer Cartão aprovado + chave com permissão Checkout)
  cartaoMode: "abacatepay",
  cartaoCheckoutUrl: "",

  // 💰 Valores exibidos na página e no checkout
  precoOriginal: "R$ 97,00",
  precoPorInteiro: "27",
  precoPorCentavos: ",00",
  precoParcelado: "PIX ou Cartão de Crédito sem taxa • Liberação imediata",
  economiaTexto: "Você economiza R$ 70,00 hoje (72% OFF)",

  // 🛡️ Garantia e Suporte
  diasGarantia: 7,
  emailSuporte: "suporte@seudominio.com.br",
  whatsappSuporte: "", // Ex: "https://wa.me/5511999999999" (deixe vazio para ocultar botão flutuante de WhatsApp)

  // 🎯 Repassar parâmetros UTM automaticamente
  repassarUtms: true
};
