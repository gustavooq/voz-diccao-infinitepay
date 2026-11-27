const {
  getEnvConfig,
  onlyDigits,
  isValidCPF,
  createPixCharge,
  parseJsonBody
} = require('./_abacate');

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  try {
    const body = await parseJsonBody(req);
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const cellphoneDigits = onlyDigits(body.cellphone);
    const cpfDigits = onlyDigits(body.taxId);

    if (name.length < 3 || !name.includes(' ')) {
      return res.status(400).json({ ok: false, error: 'Informe seu nome e sobrenome.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return res.status(400).json({ ok: false, error: 'Informe um e-mail válido.' });
    }
    if (cellphoneDigits.length < 10 || cellphoneDigits.length > 13) {
      return res.status(400).json({ ok: false, error: 'Informe um WhatsApp/celular válido com DDD.' });
    }
    if (!isValidCPF(cpfDigits)) {
      return res.status(400).json({ ok: false, error: 'CPF inválido. Confira os 11 dígitos informados.' });
    }

    const cfg = getEnvConfig(req);
    const externalId = `diccao_${Date.now()}`;

    const charge = await createPixCharge(
      cfg,
      {
        name,
        email,
        cellphone: cellphoneDigits,
        taxId: cpfDigits
      },
      externalId
    );

    return res.status(200).json({
      ok: true,
      devMode: cfg.devMode,
      isLocalSandbox: cfg.isLocalSandbox,
      charge: {
        id: charge.id,
        amount: charge.amount,
        status: charge.status,
        brCode: charge.brCode,
        brCodeBase64: charge.brCodeBase64,
        expiresAt: charge.expiresAt,
        expiresInSeconds: cfg.expiresIn,
        apiVersion: charge.apiVersion
      }
    });
  } catch (err) {
    const code = err.statusCode || 500;
    return res.status(code).json({
      ok: false,
      error: err.message || 'Erro interno ao gerar cobrança PIX.'
    });
  }
};
