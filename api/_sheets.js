/**
 * Utilitário para enviar leads e atualizações de pagamento para a Planilha Google Sheets
 * (Google Apps Script Web App configurado em GOOGLE_SHEETS_WEBHOOK_URL).
 */

function formatWhatsappRecoveryLink(name, phoneDigits) {
  const cleanPhone = String(phoneDigits || '').replace(/\D+/g, '');
  if (cleanPhone.length < 10) return '';
  const brPhone = cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`;
  const firstName = String(name || '').trim().split(/\s+/)[0] || 'tudo bem';
  const msg =
    `Oi ${firstName}! Vi que você começou sua inscrição no Voz & Dicção Pro mas não finalizou o pagamento. ` +
    `Ficou com alguma dúvida sobre o app ou teve algum problema no PIX/Cartão? Posso te ajudar por aqui! 🎙️`;
  return `https://wa.me/${brPhone}?text=${encodeURIComponent(msg)}`;
}

async function sendToGoogleSheets(payload) {
  const sheetUrl = (process.env.GOOGLE_SHEETS_WEBHOOK_URL || '').trim();
  if (!sheetUrl) {
    return { sent: false, reason: 'GOOGLE_SHEETS_WEBHOOK_URL_NOT_SET' };
  }

  const secret = (process.env.WEBHOOK_SECRET || '').trim();
  const body = {
    secret,
    timestamp: new Date().toISOString(),
    ...payload
  };

  try {
    const resp = await fetch(sheetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'VozDiccaoPro/1.0'
      },
      redirect: 'follow',
      body: JSON.stringify(body)
    });
    return { sent: resp.ok, status: resp.status };
  } catch (err) {
    return { sent: false, error: err.message };
  }
}

module.exports = {
  formatWhatsappRecoveryLink,
  sendToGoogleSheets
};
