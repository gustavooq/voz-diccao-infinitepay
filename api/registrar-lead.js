/**
 * Rota Serverless: POST /api/registrar-lead
 * Captura os dados preenchidos no Passo 1 (Nome, E-mail, WhatsApp) e registra
 * em tempo real na Planilha Google Sheets para recuperação de carrinhos abandonados.
 */

const { onlyDigits, parseJsonBody } = require('./_infinitepay');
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
    const utms = String(body.utms || '').trim();

    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || cellphone.length < 10) {
      return res.status(400).json({ ok: false, error: 'Dados do lead incompletos.' });
    }

    const result = await sendToGoogleSheets({
      action: 'upsert_lead',
      name,
      email,
      cellphone,
      status: 'PENDENTE (Preencheu Dados)',
      method: '',
      orderNsu: '',
      whatsappLink: formatWhatsappRecoveryLink(name, cellphone),
      utms
    });

    return res.status(200).json({ ok: true, sheets: result });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Erro ao registrar lead.' });
  }
};
