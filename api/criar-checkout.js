/**
 * Rota Serverless: POST /api/criar-checkout
 * Valida os dados do comprador e gera o link oficial do Checkout Integrado da InfinitePay
 * (PIX taxa 0% ou Cartão de Crédito).
 */

const {
  getEnvConfig,
  onlyDigits,
  isValidCPF,
  createInfinitePayCheckout,
  parseJsonBody,
  generateOrderNsu
} = require('./_infinitepay');
const { formatWhatsappRecoveryLink, sendToGoogleSheets } = require('./_sheets');

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  try {
    const body = await parseJsonBody(req);
    const name = String(body.name || '').trim().replace(/\s+/g, ' ');
    const email = String(body.email || '').trim().toLowerCase();
    const cellphone = onlyDigits(body.cellphone);
    const taxId = onlyDigits(body.taxId);
    const method = String(body.method || 'pix').trim().toLowerCase();

    if (name.length < 3 || !name.includes(' ')) {
      return res.status(400).json({ ok: false, error: 'Informe seu nome e sobrenome.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return res.status(400).json({ ok: false, error: 'Informe um endereço de e-mail válido.' });
    }
    if (cellphone.length < 10 || cellphone.length > 13) {
      return res.status(400).json({ ok: false, error: 'Informe um WhatsApp válido com DDD.' });
    }
    if (taxId && !isValidCPF(taxId)) {
      return res.status(400).json({ ok: false, error: 'CPF inválido. Confira os 11 dígitos.' });
    }

    const cfg = getEnvConfig(req);
    const orderNsu = generateOrderNsu();

    const checkout = await createInfinitePayCheckout(
      cfg,
      { name, email, cellphone, taxId },
      orderNsu,
      method,
      cfg.originUrl
    );

    // Atualiza o lead na planilha com o pedido gerado (sem bloquear o redirecionamento se falhar)
    await sendToGoogleSheets({
      action: 'upsert_lead',
      name,
      email,
      cellphone,
      status: 'AGUARDANDO PAGAMENTO',
      method: method === 'card' ? 'Cartão' : 'PIX',
      orderNsu,
      whatsappLink: formatWhatsappRecoveryLink(name, cellphone),
      utms: String(body.utms || '').trim()
    }).catch(() => null);

    return res.status(200).json({
      ok: true,
      isLocalSandbox: cfg.isLocalSandbox,
      checkout
    });
  } catch (err) {
    const code = err.statusCode || 500;
    return res.status(code).json({
      ok: false,
      error: err.message || 'Erro interno ao gerar o pagamento na InfinitePay.'
    });
  }
};
