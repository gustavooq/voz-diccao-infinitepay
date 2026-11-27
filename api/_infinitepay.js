/**
 * Utilitário compartilhado para integração com o Checkout Integrado da InfinitePay (Vercel Serverless).
 * Endpoints oficiais:
 *  - Criar link:        POST https://api.checkout.infinitepay.io/links
 *  - Verificar status:  POST https://api.checkout.infinitepay.io/payment_check
 */

const crypto = require('crypto');

const INFINITEPAY_API_BASE = 'https://api.checkout.infinitepay.io';
const localSandboxStore = global.__INFINITEPAY_LOCAL_SANDBOX__ || (global.__INFINITEPAY_LOCAL_SANDBOX__ = new Map());

function getEnvConfig(req) {
  const handle = (process.env.INFINITEPAY_HANDLE || 'francisco-gustavo-1z2').trim().replace(/^\$/, '');
  const apiKey = (process.env.INFINITEPAY_API_KEY || '').trim();
  const amountCents = Math.max(
    100,
    parseInt(process.env.PIX_AMOUNT_CENTS || process.env.AMOUNT_CENTS || '2700', 10) || 2700
  );
  const accessCode = (process.env.APP_ACCESS_CODE || 'DICCAO21').trim();
  const webhookSecret = (process.env.WEBHOOK_SECRET || '').trim();

  const host = String((req && req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || '');
  const isLocalhost = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);

  const defaultLocalApp = '/app-diccao/index.html';
  const appUrl = (process.env.APP_URL || (isLocalhost ? defaultLocalApp : 'https://diccao-pro.vercel.app/')).trim();

  const proto = String((req && req.headers && req.headers['x-forwarded-proto']) || (isLocalhost ? 'http' : 'https'))
    .split(',')[0]
    .trim();
  const originUrl = host ? `${proto}://${host}` : '';

  const isLocalSandbox = isLocalhost && !handle && !apiKey;

  return {
    handle,
    apiKey,
    amountCents,
    accessCode,
    appUrl,
    originUrl,
    webhookSecret,
    isLocalhost,
    isLocalSandbox
  };
}

function onlyDigits(val) {
  return String(val || '').replace(/\D+/g, '');
}

function isValidCPF(cpfInput) {
  const cpf = onlyDigits(cpfInput);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) sum += parseInt(cpf.charAt(i), 10) * (10 - i);
  let rev = 11 - (sum % 11);
  if (rev === 10 || rev === 11) rev = 0;
  if (rev !== parseInt(cpf.charAt(9), 10)) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) sum += parseInt(cpf.charAt(i), 10) * (11 - i);
  rev = 11 - (sum % 11);
  if (rev === 10 || rev === 11) rev = 0;
  return rev === parseInt(cpf.charAt(10), 10);
}

function formatPhoneE164(phoneInput) {
  const d = onlyDigits(phoneInput);
  if (!d) return '';
  if (d.startsWith('55') && d.length >= 12) return `+${d}`;
  return `+55${d}`;
}

async function infinitePayRequest(path, method, apiKey, body) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'User-Agent': 'VozDiccaoPro/1.0'
  };
  if (apiKey) {
    headers['X-Api-Key'] = apiKey;
  }

  const opts = { method, headers };
  if (body !== undefined) {
    opts.body = JSON.stringify(body);
  }

  const resp = await fetch(`${INFINITEPAY_API_BASE}${path}`, opts);
  const text = await resp.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : {};
  } catch (_) {
    json = { raw: text };
  }
  return { status: resp.status, ok: resp.ok, json };
}

function extractError(json) {
  if (!json) return '';
  if (typeof json.error === 'string') return json.error;
  if (json.error && typeof json.error.message === 'string') return json.error.message;
  if (typeof json.message === 'string') return json.message;
  if (Array.isArray(json.errors) && json.errors.length) {
    return json.errors.map(e => (typeof e === 'string' ? e : e.message || JSON.stringify(e))).join('; ');
  }
  return '';
}

/**
 * Cria um link de Checkout Integrado na InfinitePay (PIX taxa 0% e/ou Cartão de Crédito).
 */
async function createInfinitePayCheckout(cfg, customer, orderNsu, preferredMethod, originUrl) {
  const base = (originUrl || cfg.originUrl || '').replace(/\/+$/, '');
  const cleanCustomer = {
    name: String(customer.name || '').trim(),
    email: String(customer.email || '').trim().toLowerCase(),
    cellphone: onlyDigits(customer.cellphone)
  };

  const redirectParams = new URLSearchParams({
    metodo: 'infinitepay',
    order_nsu: orderNsu,
    name: cleanCustomer.name,
    email: cleanCustomer.email,
    phone: cleanCustomer.cellphone
  });
  const redirectUrl = base
    ? `${base}/acesso.html?${redirectParams.toString()}`
    : `https://localhost/acesso.html?${redirectParams.toString()}`;

  if (cfg.isLocalSandbox) {
    const record = {
      orderNsu,
      amount: cfg.amountCents,
      status: 'PENDING',
      url: `./acesso.html?${redirectParams.toString()}&sandbox=1`,
      customer: cleanCustomer,
      method: preferredMethod || 'pix'
    };
    localSandboxStore.set(orderNsu, record);
    return record;
  }

  if (!cfg.handle && !cfg.apiKey) {
    const err = new Error('INFINITEPAY_HANDLE ou INFINITEPAY_API_KEY não configurada na Vercel.');
    err.statusCode = 500;
    throw err;
  }

  const payload = {
    handle: cfg.handle,
    order_nsu: orderNsu,
    redirect_url: redirectUrl,
    items: [
      {
        quantity: 1,
        price: cfg.amountCents,
        description: 'Voz & Dicção Pro — Acesso Vitalício'
      }
    ],
    customer: {
      name: cleanCustomer.name,
      email: cleanCustomer.email,
      phone_number: formatPhoneE164(cleanCustomer.cellphone)
    }
  };

  // Envia webhook_url apenas quando há uma origem HTTPS pública (Vercel / domínio próprio)
  if (base && base.startsWith('https://')) {
    const whParams = new URLSearchParams({
      email: cleanCustomer.email,
      name: cleanCustomer.name
    });
    if (cfg.webhookSecret) whParams.set('secret', cfg.webhookSecret);
    payload.webhook_url = `${base}/api/webhook-infinitepay?${whParams.toString()}`;
  }

  // Quando há X-Api-Key, habilitamos opções avançadas (dispensa endereço de entrega para produto digital)
  if (cfg.apiKey) {
    const methodsEnabled =
      preferredMethod === 'card'
        ? ['credit_card']
        : preferredMethod === 'pix'
          ? ['pix']
          : ['pix', 'credit_card'];

    payload.options = {
      require_delivery_address: false,
      single_payment: true,
      payment_methods_enabled: methodsEnabled
    };
  }

  let res = await infinitePayRequest('/links', 'POST', cfg.apiKey, payload);

  // Fallback seguro: se a API rejeitar algum campo de options, reenvia sem options
  if (!res.ok && payload.options) {
    const fallbackPayload = { ...payload };
    delete fallbackPayload.options;
    res = await infinitePayRequest('/links', 'POST', cfg.apiKey, fallbackPayload);
  }

  const checkoutUrl =
    (res.json && (res.json.url || res.json.checkout_url || res.json.link || (res.json.data && res.json.data.url))) || '';

  if (res.ok && checkoutUrl) {
    return {
      orderNsu,
      amount: cfg.amountCents,
      status: 'PENDING',
      url: checkoutUrl,
      method: preferredMethod || 'pix'
    };
  }

  const apiErr = extractError(res.json) || `Erro ao gerar checkout na InfinitePay (HTTP ${res.status}).`;
  const e = new Error(apiErr);
  e.statusCode = res.status >= 400 && res.status < 500 ? 400 : 502;
  throw e;
}

/**
 * Consulta o status real de um pagamento na InfinitePay (/payment_check).
 */
async function checkInfinitePayPayment(cfg, { orderNsu, transactionNsu, slug, isSandboxApprove }) {
  if (isSandboxApprove || (orderNsu && localSandboxStore.has(orderNsu))) {
    const item = localSandboxStore.get(orderNsu);
    if (item && isSandboxApprove) {
      item.status = 'PAID';
    }
    const paid = isSandboxApprove || (item && item.status === 'PAID');
    return {
      paid: Boolean(paid),
      status: paid ? 'PAID' : 'PENDING',
      orderNsu: orderNsu || '',
      amount: (item && item.amount) || cfg.amountCents,
      captureMethod: (item && item.method) || 'pix'
    };
  }

  if (!cfg.handle && !cfg.apiKey) {
    const err = new Error('INFINITEPAY_HANDLE não configurada.');
    err.statusCode = 500;
    throw err;
  }

  const checkPayload = {
    handle: cfg.handle,
    order_nsu: orderNsu || '',
    transaction_nsu: transactionNsu || '',
    slug: slug || ''
  };

  const res = await infinitePayRequest('/payment_check', 'POST', cfg.apiKey, checkPayload);
  if (res.ok && res.json) {
    const d = res.json.data || res.json;
    const isPaid =
      d.paid === true ||
      String(d.status || '').toUpperCase() === 'PAID' ||
      String(d.status || '').toUpperCase() === 'APPROVED';

    return {
      paid: isPaid,
      status: isPaid ? 'PAID' : 'PENDING',
      orderNsu: orderNsu || '',
      amount: Number(d.paid_amount || d.amount || cfg.amountCents),
      captureMethod: String(d.capture_method || '')
    };
  }

  const msg = extractError(res.json) || `Não foi possível validar o pagamento na InfinitePay (HTTP ${res.status}).`;
  const e = new Error(msg);
  e.statusCode = res.status >= 400 && res.status < 500 ? 400 : 502;
  throw e;
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body && typeof req.body === 'object') {
      return resolve(req.body);
    }
    if (typeof req.body === 'string') {
      try {
        return resolve(JSON.parse(req.body || '{}'));
      } catch (e) {
        return reject(new Error('JSON inválido no corpo da requisição.'));
      }
    }
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 50_000) {
        reject(new Error('Payload muito grande.'));
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(new Error('JSON inválido.'));
      }
    });
    req.on('error', reject);
  });
}

function generateOrderNsu() {
  return `diccao_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
}

module.exports = {
  getEnvConfig,
  onlyDigits,
  isValidCPF,
  formatPhoneE164,
  createInfinitePayCheckout,
  checkInfinitePayPayment,
  parseJsonBody,
  generateOrderNsu
};
