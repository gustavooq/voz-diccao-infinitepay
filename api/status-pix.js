const { getEnvConfig, checkPixCharge } = require('./_abacate');

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  try {
    const id = String((req.query && req.query.id) || '').trim();
    const versionHint = String((req.query && req.query.v) || '').trim();

    if (!id) {
      return res.status(400).json({ ok: false, error: 'Parâmetro id é obrigatório.' });
    }

    const cfg = getEnvConfig(req);
    const charge = await checkPixCharge(cfg, id, versionHint);

    const payload = {
      ok: true,
      id: charge.id,
      status: charge.status,
      expiresAt: charge.expiresAt
    };

    // SEGURANÇA: O link do App e o Código de Acesso só saem do servidor quando o PIX consta como PAID!
    if (charge.status === 'PAID') {
      payload.release = {
        appUrl: cfg.appUrl || '../app-diccao/index.html',
        accessCode: cfg.accessCode
      };
    }

    return res.status(200).json(payload);
  } catch (err) {
    const code = err.statusCode || 500;
    return res.status(code).json({
      ok: false,
      error: err.message || 'Erro ao verificar status do pagamento.'
    });
  }
};
