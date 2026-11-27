/**
 * Rota Serverless: GET /api/status-checkout
 * Valida na InfinitePay (/payment_check) se o pedido foi pago e, quando confirmado,
 * libera o link oficial do aplicativo + Código de Acesso.
 */

const { getEnvConfig, checkInfinitePayPayment } = require('./_infinitepay');

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  try {
    const q = req.query || {};
    const orderNsu = String(q.order_nsu || '').trim();
    const transactionNsu = String(q.transaction_nsu || '').trim();
    const slug = String(q.slug || q.invoice_slug || '').trim();
    const isSandboxApprove = String(q.sandbox || '') === '1';

    if (!orderNsu && !slug && !transactionNsu) {
      return res.status(400).json({ ok: false, error: 'Parâmetros do pedido ausentes.' });
    }

    const cfg = getEnvConfig(req);
    const result = await checkInfinitePayPayment(cfg, {
      orderNsu,
      transactionNsu,
      slug,
      isSandboxApprove
    });

    const out = {
      ok: true,
      paid: result.paid,
      status: result.status,
      orderNsu: result.orderNsu,
      captureMethod: result.captureMethod
    };

    if (result.paid) {
      out.release = {
        appUrl: cfg.appUrl,
        accessCode: cfg.accessCode
      };
    }

    return res.status(200).json(out);
  } catch (err) {
    const code = err.statusCode || 500;
    return res.status(code).json({
      ok: false,
      error: err.message || 'Não foi possível verificar o status do pagamento.'
    });
  }
};
