const { getEnvConfig, checkCardBilling } = require('./_abacate');

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  try {
    const id = String((req.query && req.query.id) || '').trim();
    const ext = String((req.query && req.query.ext) || '').trim();
    const sandboxApprove = String((req.query && req.query.sandbox) || '') === '1';

    if (!id && !ext) {
      return res.status(400).json({ ok: false, error: 'Parâmetro id ou ext é obrigatório.' });
    }

    const cfg = getEnvConfig(req);
    const billing = await checkCardBilling(cfg, id, ext, sandboxApprove && cfg.isLocalSandbox);

    const payload = {
      ok: true,
      id: billing.id,
      status: billing.status
    };

    if (billing.status === 'PAID') {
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
      error: err.message || 'Erro ao verificar pagamento no cartão.'
    });
  }
};
