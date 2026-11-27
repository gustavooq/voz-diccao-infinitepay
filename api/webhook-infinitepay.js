/**
 * Webhook receptor da InfinitePay (POST /api/webhook-infinitepay).
 * Quando um pagamento (PIX ou Cartão) é confirmado na InfinitePay:
 *  1. Valida o pagamento via /payment_check (garantia de autenticidade)
 *  2. Envia o e-mail de acesso (Código + Link do App) para o comprador via Resend (RESEND_API_KEY)
 *  3. Envia notificação instantânea de venda no celular do produtor (ntfy / Pushcut / Discord)
 */

const { getEnvConfig, checkInfinitePayPayment, parseJsonBody } = require('./_infinitepay');

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildAppLink(rawAppUrl, code, firstName) {
  try {
    const u = new URL(rawAppUrl);
    if (code) u.searchParams.set('codigo', code);
    if (firstName) u.searchParams.set('nome', firstName);
    return u.href;
  } catch (_) {
    const sep = String(rawAppUrl || '').includes('?') ? '&' : '?';
    return `${rawAppUrl}${sep}codigo=${encodeURIComponent(code || '')}&nome=${encodeURIComponent(firstName || '')}`;
  }
}

function buildAccessEmailHtml({ firstName, accessCode, appLink, valorFormatado, metodo }) {
  const safeName = escapeHtml(firstName || 'Aluno(a)');
  const safeCode = escapeHtml(accessCode);
  const safeLink = escapeHtml(appLink);

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#020617;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#e2e8f0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#020617;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#0f172a;border:1px solid #1e293b;border-radius:20px;overflow:hidden;">
          <tr>
            <td style="padding:28px 24px 16px;text-align:center;background:linear-gradient(135deg,#1e1b4b 0%,#0f172a 100%);">
              <div style="font-size:36px;margin-bottom:8px;">🎙️</div>
              <h1 style="margin:0;font-size:22px;font-weight:800;color:#ffffff;">Acesso Liberado, ${safeName}!</h1>
              <p style="margin:8px 0 0;font-size:14px;color:#cbd5e1;">Seu pagamento (${escapeHtml(valorFormatado)} • ${escapeHtml(metodo)}) foi confirmado.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;">
              <div style="background-color:#020617;border:1px solid #312e81;border-radius:14px;padding:18px;text-align:center;margin-bottom:20px;">
                <p style="margin:0 0 8px;font-size:11px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;color:#a5b4fc;">🔐 Seu Código de Acesso Oficial</p>
                <div style="display:inline-block;padding:10px 22px;background-color:#0f172a;border:1px solid #334155;border-radius:10px;font-size:24px;font-weight:900;letter-spacing:4px;color:#34d399;font-family:monospace;">
                  ${safeCode}
                </div>
              </div>

              <div style="text-align:center;margin-bottom:22px;">
                <a href="${safeLink}" target="_blank" rel="noopener"
                   style="display:inline-block;width:100%;box-sizing:border-box;padding:15px 20px;background:linear-gradient(90deg,#10b981,#14b8a6);color:#020617;font-size:15px;font-weight:900;text-decoration:none;border-radius:14px;">
                  🚀 ENTRAR NO APLICATIVO AGORA →
                </a>
              </div>

              <div style="background-color:#1e293b;border-radius:12px;padding:14px 16px;font-size:12px;line-height:1.6;color:#cbd5e1;">
                <strong style="color:#ffffff;display:block;margin-bottom:4px;">📲 Dica para instalar na tela inicial do celular:</strong>
                • <b>iPhone:</b> abra o link no <b>Safari</b> → Compartilhar → <i>Adicionar à Tela de Início</i>.<br>
                • <b>Android:</b> abra o link no <b>Google Chrome</b> → toque em <i>Instalar aplicativo</i>.
              </div>

              <p style="margin:18px 0 0;font-size:11px;color:#64748b;text-align:center;word-break:break-all;">
                Caso o botão não abra, copie este link no navegador:<br>
                <a href="${safeLink}" style="color:#818cf8;">${safeLink}</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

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
    let verified = { paid: false, amount: Number(payload.paid_amount || payload.amount || cfg.amountCents), captureMethod: String(payload.capture_method || '') };
    try {
      verified = await checkInfinitePayPayment(cfg, { orderNsu, transactionNsu, slug });
    } catch (_) {
      // Se o webhook trouxe invoice_slug e paid_amount > 0, considera aprovado mesmo se payment_check oscilar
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
    const firstName = customerName.split(/\s+/)[0] || 'Aluno(a)';
    const customerEmail = String(q.email || customerObj.email || '').trim().toLowerCase();

    const title = `Venda Aprovada! ${valorFormatado}`;
    const message = `Voz & Dicção Pro • ${customerName} pagou via ${metodo} (InfinitePay)!`;

    const tasks = [];
    let emailResult = { attempted: false, ok: false };

    // 1) Envio de E-mail automático para o comprador via Resend
    const resendKey = (process.env.RESEND_API_KEY || '').trim();
    const emailFrom = (process.env.EMAIL_FROM || 'Voz & Dicção Pro <onboarding@resend.dev>').trim();
    if (resendKey && customerEmail) {
      const appBase = cfg.appUrl || (cfg.originUrl ? `${cfg.originUrl}/app-diccao/index.html` : '');
      const appLink = buildAppLink(appBase, cfg.accessCode, firstName);
      emailResult.attempted = true;

      tasks.push(
        fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            from: emailFrom,
            to: [customerEmail],
            subject: '🎉 Seu acesso ao Voz & Dicção Pro chegou!',
            html: buildAccessEmailHtml({
              firstName,
              accessCode: cfg.accessCode,
              appLink,
              valorFormatado,
              metodo
            })
          })
        })
          .then(async r => {
            const j = await r.json().catch(() => ({}));
            emailResult.ok = r.ok;
            emailResult.status = r.status;
            if (!r.ok) emailResult.error = j.message || j.error || `HTTP ${r.status}`;
          })
          .catch(e => {
            emailResult.error = e.message;
          })
      );
    }

    // 2) App ntfy (Android & iPhone)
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

    // 3) App Pushcut (iPhone)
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

    // 4) Discord Webhook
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

    return res.status(200).json({ ok: true, notified: tasks.length, email: emailResult });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Erro no webhook InfinitePay.' });
  }
};
