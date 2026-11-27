const { getEnvConfig, simulatePixPayment, parseJsonBody } = require('./_abacate');

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  try {
    const cfg = getEnvConfig(req);
    if (!cfg.devMode) {
      return res.status(403).json({
        ok: false,
        error: 'Simulação desativada em produção.'
      });
    }

    const body = await parseJsonBody(req);
    const id = String(body.id || (req.query && req.query.id) || '').trim();
    const versionHint = String(body.v || (req.query && req.query.v) || '').trim();

    if (!id) {
      return res.status(400).json({ ok: false, error: 'ID da cobrança não informado.' });
    }

    const updated = await simulatePixPayment(cfg, id, versionHint);

    return res.status(200).json({
      ok: true,
      id: updated.id,
      status: updated.status,
      release:
        updated.status === 'PAID'
          ? {
              appUrl: cfg.appUrl || '../app-diccao/index.html',
              accessCode: cfg.accessCode
            }
          : null
    });
  } catch (err) {
    const code = err.statusCode || 500;
    return res.status(code).json({
      ok: false,
      error: err.message || 'Erro ao simular pagamento.'
    });
  }
};
