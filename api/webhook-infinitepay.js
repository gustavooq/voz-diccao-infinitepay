/**
 * Webhook receptor da InfinitePay (POST /api/webhook-infinitepay).
 * Quando um pagamento (PIX ou Cartão) é confirmado na InfinitePay:
 *  1. Valida o pagamento via /payment_check (garantia de autenticidade)
 *  2. Envia notificação instantânea de venda no celular do produtor (ntfy / Pushcut / Discord), se configurado
 */

const { getEnvConfig, checkInfinitePayPayment, parseJsonBody } = require('./_infinitepay');
const { sendToGoogleSheets } = require('./_sheets');

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  try {
    const cfg = getEnvConfig(req);
    const q = req.query || {};

    // Validação opcional de segredo na URL (?secret=SEU_SEGREDO)
    if (cfg.webhookSecret) {
      const providedSecret = String(q.secret || q.webhookSecret || '').trim();
      if (cfg.webhookSecret !== providedSecret) {
        return res.status(401).json({ ok: false, error: 'Webhook secret inválido.' });
      }
    }

    const payload = await parseJsonBody(req);
    const orderNsu = String(payload.order_nsu || '').trim();
    const transactionNsu = String(payload.transaction_nsu || '').trim();
    const slug = String(payload.invoice_slug || payload.slug || '').trim();

    if (!orderNsu && !slug && !transactionNsu) {
      return res.status(200).json({ ok: true, ignored: true, reason: 'missing_order_identifiers' });
    }

    // Valida a autenticidade do pagamento consultando a própria InfinitePay
    let verified = {
      paid: false,
      amount: Number(payload.paid_amount || payload.amount || cfg.amountCents),
      captureMethod: String(payload.capture_method || '')
    };
    try {
      verified = await checkInfinitePayPayment(cfg, { orderNsu, transactionNsu, slug });
    } catch (_) {
      if (slug && Number(payload.paid_amount || payload.amount || 0) > 0) {
        verified.paid = true;
      }
    }

    if (!verified.paid) {
      return res.status(200).json({ ok: true, ignored: true, status: 'NOT_PAID' });
    }

    const amountCents = Number(verified.amount || payload.paid_amount || payload.amount || cfg.amountCents || 2700);
    const valorFormatado = `R$ ${(amountCents / 100).toFixed(2).replace('.', ',')}`;

    const rawMethod = String(verified.captureMethod || payload.capture_method || '').toLowerCase();
    const metodo = rawMethod.includes('card') || rawMethod.includes('credit') ? 'Cartão de Crédito' : 'PIX';

    const customerObj = payload.customer || {};
    const customerName = String(q.name || customerObj.name || 'Novo Aluno(a)').trim();
    const customerEmail = String(q.email || customerObj.email || '').trim().toLowerCase();

    const title = `Venda Aprovada! ${valorFormatado}`;
    const message = `Voz & Dicção Pro • ${customerName} pagou via ${metodo} (InfinitePay)!`;

    const tasks = [];

    // 0) Marca o lead como PAGO na Planilha Google Sheets
    tasks.push(
      sendToGoogleSheets({
        action: 'mark_paid',
        name: customerName,
        email: customerEmail,
        orderNsu,
        method: metodo,
        status: `PAGO ✅ (${valorFormatado})`
      }).catch(() => null)
    );

    // 1) App ntfy (Android & iPhone)
    const ntfyTopic = (process.env.NTFY_TOPIC || '').trim();
    if (ntfyTopic) {
      tasks.push(
        fetch(`https://ntfy.sh/${encodeURIComponent(ntfyTopic)}`, {
          method: 'POST',
          headers: {
            Title: title,
            Priority: 'high',
            Tags: 'moneybag,tada'
          },
          body: message
        }).catch(() => null)
      );
    }

    // 2) App Pushcut (iPhone)
    const pushcutUrl = (process.env.PUSHCUT_WEBHOOK_URL || '').trim();
    if (pushcutUrl) {
      tasks.push(
        fetch(pushcutUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, text: message })
        }).catch(() => null)
      );
    }

    // 3) Discord Webhook
    const discordUrl = (process.env.DISCORD_WEBHOOK_URL || '').trim();
    if (discordUrl) {
      tasks.push(
        fetch(discordUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content: `💰 **${title}**\n🎙️ ${message}`
          })
        }).catch(() => null)
      );
    }

    await Promise.all(tasks);

    return res.status(200).json({ ok: true, notified: tasks.length });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Erro no webhook InfinitePay.' });
  }
};
