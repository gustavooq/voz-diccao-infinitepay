/**
 * Utilitário compartilhado para integração com a API da AbacatePay (Vercel Serverless).
 * Suporta automaticamente chaves v2 (/v2/transparents) e chaves v1 (/v1/pixQrCode),
 * além de Modo Sandbox Local (apenas em localhost quando ABACATEPAY_API_KEY não estiver definida)
 * para permitir testar todo o fluxo antes do deploy.
 */

const crypto = require('crypto');

const ABACATE_BASE = 'https://api.abacatepay.com';

// Memória temporária apenas para o Modo Sandbox Local (localhost sem API key)
const localSandboxStore = global.__ABACATE_LOCAL_SANDBOX__ || (global.__ABACATE_LOCAL_SANDBOX__ = new Map());

function getEnvConfig(req) {
  const apiKey = (process.env.ABACATEPAY_API_KEY || '').trim();
  const amountCents = Math.max(100, parseInt(process.env.PIX_AMOUNT_CENTS || '2700', 10) || 2700);
  const expiresIn = Math.max(120, parseInt(process.env.PIX_EXPIRES_IN || '600', 10) || 600);
  const accessCode = (process.env.APP_ACCESS_CODE || 'DICCAO21').trim();

  const host = String((req && req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || '');
  const isLocalhost = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);

  const defaultLocalApp = '/app-diccao/index.html';
  const appUrl = (process.env.APP_URL || (isLocalhost ? defaultLocalApp : '')).trim();

  const proto = String((req && req.headers && req.headers['x-forwarded-proto']) || (isLocalhost ? 'http' : 'https')).split(',')[0].trim();
  const originUrl = host ? `${proto}://${host}` : '';

  const isPlaceholderKey = !apiKey || apiKey.includes('coloque_sua_chave_aqui');
  const isLocalSandbox = isPlaceholderKey && isLocalhost;
  const isDevKey = apiKey.startsWith('abc_dev_');

  return {
    apiKey: isPlaceholderKey ? '' : apiKey,
    amountCents,
    expiresIn,
    accessCode,
    appUrl,
    originUrl,
    isLocalhost,
    isLocalSandbox,
    devMode: isLocalSandbox || isDevKey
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

function formatCPF(cpfInput) {
  const d = onlyDigits(cpfInput).slice(0, 11);
  if (d.length !== 11) return d;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9, 11)}`;
}

function formatPhone(phoneInput) {
  const d = onlyDigits(phoneInput);
  const local = d.length > 11 && d.startsWith('55') ? d.slice(2) : d;
  if (local.length === 11) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7, 11)}`;
  }
  if (local.length === 10) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6, 10)}`;
  }
  return local;
}

/**
 * Gera um SVG Base64 limpo com aparência real de QR Code para o Sandbox Local (localhost sem chave)
 */
function buildSandboxQrBase64(seed) {
  const size = 25;
  const hash = crypto.createHash('sha256').update(seed).digest();
  const isFinder = (r, c) =>
    (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);

  const finderBit = (r, c, top, left) => {
    const lr = r - top;
    const lc = c - left;
    if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true;
    if (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4) return true;
    return false;
  };

  let rects = '';
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      let dark = false;
      if (isFinder(r, c)) {
        const top = r < 7 ? 0 : size - 7;
        const left = c < 7 ? 0 : size - 7;
        dark = finderBit(r, c, top, left);
      } else {
        const idx = (r * size + c) % hash.length;
        dark = ((hash[idx] >> ((r + c) % 8)) & 1) === 1;
      }
      if (dark) {
        rects += `<rect x="${(c + 2) * 8}" y="${(r + 2) * 8}" width="8" height="8" rx="1.2" fill="#020617"/>`;
      }
    }
  }

  const total = (size + 4) * 8;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="280" height="280"><rect width="${total}" height="${total}" fill="#ffffff"/>${rects}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

async function abacateRequest(path, method, apiKey, body) {
  const opts = {
    method,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    }
  };
  if (body !== undefined) {
    opts.body = JSON.stringify(body);
  }
  const resp = await fetch(`${ABACATE_BASE}${path}`, opts);
  const text = await resp.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : {};
  } catch (_) {
    json = { raw: text };
  }
  return { status: resp.status, ok: resp.ok, json };
}

/**
 * Cria cobrança Pix na AbacatePay (tenta v2/transparents e faz fallback automático para v1/pixQrCode se a chave for v1)
 */
async function createPixCharge(cfg, customer, externalId) {
  if (cfg.isLocalSandbox) {
    const id = 'sandbox_pix_' + crypto.randomBytes(6).toString('hex');
    const now = Date.now();
    const expiresAt = new Date(now + cfg.expiresIn * 1000).toISOString();
    const brCode =
      `00020126580014br.gov.bcb.pix0136${crypto.randomUUID()}5204000053039865405` +
      `${(cfg.amountCents / 100).toFixed(2)}5802BR5916VOZ E DICCAO PRO6009SAO PAULO62140510${id.slice(-10)}6304ABCD`;
    const record = {
      id,
      amount: cfg.amountCents,
      status: 'PENDING',
      brCode,
      brCodeBase64: buildSandboxQrBase64(id),
      createdAt: new Date(now).toISOString(),
      expiresAt,
      customer,
      apiVersion: 'sandbox'
    };
    localSandboxStore.set(id, record);
    return record;
  }

  if (!cfg.apiKey) {
    const err = new Error('Chave ABACATEPAY_API_KEY não configurada nas variáveis de ambiente da Vercel.');
    err.statusCode = 500;
    throw err;
  }

  const cleanCustomer = {
    name: customer.name.trim(),
    email: customer.email.trim().toLowerCase(),
    cellphone: formatPhone(customer.cellphone),
    taxId: formatCPF(customer.taxId)
  };

  const forcedVersion = (process.env.ABACATEPAY_API_VERSION || '').trim().toLowerCase();

  // 1) Tenta API v2 (/v2/transparents/create) exceto se v1 for forçada
  if (forcedVersion !== 'v1') {
    const v2Payload = {
      method: 'PIX',
      data: {
        amount: cfg.amountCents,
        description: 'Voz e Diccao Pro - Acesso Vitalicio',
        expiresIn: cfg.expiresIn,
        externalId,
        customer: cleanCustomer
      }
    };
    const v2Res = await abacateRequest('/v2/transparents/create', 'POST', cfg.apiKey, v2Payload);
    if (v2Res.ok && v2Res.json && v2Res.json.data) {
      return normalizeChargeResponse(v2Res.json.data, cfg, 'v2');
    }

    const errMsg = JSON.stringify(v2Res.json || {}).toLowerCase();
    const shouldFallbackV1 =
      forcedVersion !== 'v2' &&
      (v2Res.status === 401 || v2Res.status === 404 || errMsg.includes('version') || errMsg.includes('mismatch'));

    if (!shouldFallbackV1) {
      const apiErr = extractAbacateError(v2Res.json) || `Erro AbacatePay v2 (HTTP ${v2Res.status})`;
      const e = new Error(apiErr);
      e.statusCode = v2Res.status >= 400 && v2Res.status < 500 ? 400 : 502;
      throw e;
    }
  }

  // 2) Fallback automático para API v1 (/v1/pixQrCode/create)
  const v1Payload = {
    amount: cfg.amountCents,
    expiresIn: cfg.expiresIn,
    description: 'Voz e Diccao Pro - Acesso Vitalicio',
    customer: cleanCustomer,
    metadata: {
      externalId
    }
  };
  const v1Res = await abacateRequest('/v1/pixQrCode/create', 'POST', cfg.apiKey, v1Payload);
  if (v1Res.ok && v1Res.json && v1Res.json.data) {
    return normalizeChargeResponse(v1Res.json.data, cfg, 'v1');
  }

  const apiErr = extractAbacateError(v1Res.json) || `Erro AbacatePay (HTTP ${v1Res.status})`;
  const e = new Error(apiErr);
  e.statusCode = v1Res.status >= 400 && v1Res.status < 500 ? 400 : 502;
  throw e;
}

async function checkPixCharge(cfg, id, versionHint) {
  if (String(id).startsWith('sandbox_pix_')) {
    const item = localSandboxStore.get(id);
    if (!item) {
      const e = new Error('Cobrança de teste não encontrada.');
      e.statusCode = 404;
      throw e;
    }
    if (item.status === 'PENDING' && new Date(item.expiresAt).getTime() <= Date.now()) {
      item.status = 'EXPIRED';
    }
    return item;
  }

  if (!cfg.apiKey) {
    const e = new Error('ABACATEPAY_API_KEY não configurada.');
    e.statusCode = 500;
    throw e;
  }

  const encodedId = encodeURIComponent(id);
  const tryOrder = versionHint === 'v1' ? ['v1', 'v2'] : ['v2', 'v1'];

  let lastErr = null;
  for (const ver of tryOrder) {
    const path =
      ver === 'v2'
        ? `/v2/transparents/check?id=${encodedId}`
        : `/v1/pixQrCode/check?id=${encodedId}`;
    const res = await abacateRequest(path, 'GET', cfg.apiKey);
    if (res.ok && res.json && res.json.data) {
      return normalizeChargeResponse(res.json.data, cfg, ver);
    }
    lastErr = res;
  }

  const msg = extractAbacateError(lastErr && lastErr.json) || 'Não foi possível consultar o status do PIX.';
  const e = new Error(msg);
  e.statusCode = 502;
  throw e;
}

async function simulatePixPayment(cfg, id, versionHint) {
  if (!cfg.devMode) {
    const e = new Error('Simulação disponível apenas em Modo Teste (abc_dev_ ou localhost).');
    e.statusCode = 403;
    throw e;
  }

  if (String(id).startsWith('sandbox_pix_')) {
    const item = localSandboxStore.get(id);
    if (!item) {
      const e = new Error('Cobrança de teste não encontrada.');
      e.statusCode = 404;
      throw e;
    }
    item.status = 'PAID';
    return item;
  }

  const encodedId = encodeURIComponent(id);
  const tryOrder = versionHint === 'v1' ? ['v1', 'v2'] : ['v2', 'v1'];

  let lastRes = null;
  for (const ver of tryOrder) {
    const path =
      ver === 'v2'
        ? `/v2/transparents/simulate-payment?id=${encodedId}`
        : `/v1/pixQrCode/simulate-payment?id=${encodedId}`;
    const res = await abacateRequest(path, 'POST', cfg.apiKey, { metadata: {} });
    if (res.ok && res.json && res.json.data) {
      return normalizeChargeResponse(res.json.data, cfg, ver);
    }
    lastRes = res;
  }

  const msg = extractAbacateError(lastRes && lastRes.json) || 'Falha ao simular pagamento na AbacatePay.';
  const e = new Error(msg);
  e.statusCode = 400;
  throw e;
}

/**
 * Resolve ou cria o produto na AbacatePay v2 (/v2/products/list -> /v2/products/create)
 */
async function ensureV2ProductId(cfg) {
  const envProd = (process.env.ABACATEPAY_PRODUCT_ID || '').trim();
  if (envProd) return envProd;

  if (global.__ABACATE_V2_PRODUCT_ID__ && global.__ABACATE_V2_PRODUCT_PRICE__ === cfg.amountCents) {
    return global.__ABACATE_V2_PRODUCT_ID__;
  }

  const listRes = await abacateRequest('/v2/products/list', 'GET', cfg.apiKey);
  if (listRes.ok && listRes.json && Array.isArray(listRes.json.data)) {
    const match = listRes.json.data.find(
      (p) =>
        p.price === cfg.amountCents &&
        (p.externalId === 'voz-diccao-pro' || String(p.name || '').toLowerCase().includes('dic'))
    ) || listRes.json.data.find((p) => p.price === cfg.amountCents);
    if (match && match.id) {
      global.__ABACATE_V2_PRODUCT_ID__ = match.id;
      global.__ABACATE_V2_PRODUCT_PRICE__ = cfg.amountCents;
      return match.id;
    }
  }

  const createRes = await abacateRequest('/v2/products/create', 'POST', cfg.apiKey, {
    externalId: `voz-diccao-pro-${cfg.amountCents}`,
    name: 'Voz & Dicção Pro',
    price: cfg.amountCents,
    currency: 'BRL',
    description: 'Acesso Vitalício ao Aplicativo + 2 Bônus Inclusos'
  });

  if (createRes.ok && createRes.json && createRes.json.data && createRes.json.data.id) {
    global.__ABACATE_V2_PRODUCT_ID__ = createRes.json.data.id;
    global.__ABACATE_V2_PRODUCT_PRICE__ = cfg.amountCents;
    return createRes.json.data.id;
  }

  const msg = extractAbacateError(createRes.json) || 'Não foi possível localizar/criar o produto na AbacatePay v2.';
  const e = new Error(msg);
  e.statusCode = 400;
  throw e;
}

/**
 * Cria cobrança de Cartão de Crédito via Checkout Hospedado da AbacatePay
 * Suporta API v2 (/v2/checkouts/create) e fallback para API v1 (/v1/billing/create)
 */
async function createCardBilling(cfg, customer, externalId, originUrl) {
  const base = (originUrl || cfg.originUrl || '').replace(/\/+$/, '');
  const returnUrl = base ? `${base}/index.html#oferta` : 'https://localhost/index.html#oferta';
  const completionUrl = base
    ? `${base}/acesso.html?metodo=cartao&ext=${encodeURIComponent(externalId)}`
    : `https://localhost/acesso.html?metodo=cartao&ext=${encodeURIComponent(externalId)}`;

  if (cfg.isLocalSandbox) {
    const id = 'sandbox_card_' + crypto.randomBytes(6).toString('hex');
    const record = {
      id,
      externalId,
      amount: cfg.amountCents,
      status: 'PENDING',
      url: `./acesso.html?metodo=cartao&ext=${encodeURIComponent(externalId)}&id=${encodeURIComponent(id)}&sandbox=1`,
      createdAt: new Date().toISOString(),
      customer
    };
    localSandboxStore.set(id, record);
    localSandboxStore.set(externalId, record);
    return record;
  }

  if (!cfg.apiKey) {
    const err = new Error('Chave ABACATEPAY_API_KEY não configurada nas variáveis de ambiente da Vercel.');
    err.statusCode = 500;
    throw err;
  }

  const cleanCustomer = {
    name: customer.name.trim(),
    email: customer.email.trim().toLowerCase(),
    cellphone: formatPhone(customer.cellphone),
    taxId: formatCPF(customer.taxId)
  };

  const forcedVersion = (process.env.ABACATEPAY_API_VERSION || '').trim().toLowerCase();

  // 1) API v2 (/v2/checkouts/create)
  if (forcedVersion !== 'v1') {
    const productId = await ensureV2ProductId(cfg);
    let customerId = undefined;
    try {
      const custRes = await abacateRequest('/v2/customers/create', 'POST', cfg.apiKey, cleanCustomer);
      if (custRes.ok && custRes.json && custRes.json.data && custRes.json.data.id) {
        customerId = custRes.json.data.id;
      }
    } catch (_) {}

    const v2Payload = {
      items: [{ id: productId, quantity: 1 }],
      methods: ['CARD'],
      returnUrl,
      completionUrl,
      externalId,
      metadata: { externalId }
    };
    if (customerId) v2Payload.customerId = customerId;

    const v2Res = await abacateRequest('/v2/checkouts/create', 'POST', cfg.apiKey, v2Payload);
    if (v2Res.ok && v2Res.json && v2Res.json.data && v2Res.json.data.url) {
      const d = v2Res.json.data;
      return {
        id: d.id,
        externalId,
        amount: d.amount || cfg.amountCents,
        status: String(d.status || 'PENDING').toUpperCase(),
        url: d.url,
        apiVersion: 'v2'
      };
    }

    const errMsg = JSON.stringify(v2Res.json || {}).toLowerCase();
    const shouldFallbackV1 =
      forcedVersion !== 'v2' &&
      (v2Res.status === 401 || v2Res.status === 404 || errMsg.includes('version') || errMsg.includes('mismatch'));

    if (!shouldFallbackV1) {
      const apiErr = extractAbacateError(v2Res.json) || `Erro ao criar pagamento no cartão v2 (HTTP ${v2Res.status})`;
      const e = new Error(apiErr);
      e.statusCode = v2Res.status >= 400 && v2Res.status < 500 ? 400 : 502;
      throw e;
    }
  }

  // 2) Fallback para API v1 (/v1/billing/create)
  const payload = {
    frequency: 'ONE_TIME',
    methods: ['CARD'],
    products: [
      {
        externalId: 'voz-diccao-pro',
        name: 'Voz & Dicção Pro',
        description: 'Acesso Vitalício ao Aplicativo + 2 Bônus Inclusos',
        quantity: 1,
        price: cfg.amountCents
      }
    ],
    returnUrl,
    completionUrl,
    customer: cleanCustomer,
    externalId,
    metadata: {
      externalId
    }
  };

  const res = await abacateRequest('/v1/billing/create', 'POST', cfg.apiKey, payload);
  if (res.ok && res.json && res.json.data && res.json.data.url) {
    const d = res.json.data;
    return {
      id: d.id,
      externalId,
      amount: d.amount || cfg.amountCents,
      status: String(d.status || 'PENDING').toUpperCase(),
      url: d.url,
      apiVersion: 'v1'
    };
  }

  const apiErr = extractAbacateError(res.json) || `Erro ao criar pagamento no cartão (HTTP ${res.status})`;
  const e = new Error(apiErr);
  e.statusCode = res.status >= 400 && res.status < 500 ? 400 : 502;
  throw e;
}

/**
 * Verifica status da cobrança de Cartão (v2 /v2/checkouts/list ou v1 /v1/billing/list)
 */
async function checkCardBilling(cfg, billingId, extId, isSandboxApprove) {
  const lookupKey = billingId || extId;
  if (String(lookupKey).startsWith('sandbox_card_') || String(extId).startsWith('card_sandbox_')) {
    const item = localSandboxStore.get(billingId) || localSandboxStore.get(extId);
    if (!item) {
      const e = new Error('Cobrança de teste no cartão não encontrada.');
      e.statusCode = 404;
      throw e;
    }
    if (isSandboxApprove) {
      item.status = 'PAID';
    }
    return item;
  }

  if (!cfg.apiKey) {
    const e = new Error('ABACATEPAY_API_KEY não configurada.');
    e.statusCode = 500;
    throw e;
  }

  const forcedVersion = (process.env.ABACATEPAY_API_VERSION || '').trim().toLowerCase();
  const paths = forcedVersion === 'v1' ? ['/v1/billing/list', '/v2/checkouts/list'] : ['/v2/checkouts/list', '/v1/billing/list'];

  for (const path of paths) {
    const res = await abacateRequest(path, 'GET', cfg.apiKey);
    if (res.ok && res.json && Array.isArray(res.json.data)) {
      const found = res.json.data.find(
        (b) =>
          (billingId && b.id === billingId) ||
          (extId && (b.externalId === extId || (b.metadata && b.metadata.externalId === extId)))
      );
      if (found) {
        const rawStatus = String(found.status || 'PENDING').toUpperCase();
        const isPaid = rawStatus === 'PAID' || rawStatus === 'COMPLETED' || rawStatus === 'APPROVED';
        return {
          id: found.id,
          status: isPaid ? 'PAID' : rawStatus,
          url: found.url || ''
        };
      }
    }
  }

  const e = new Error('Pagamento no cartão ainda não localizado.');
  e.statusCode = 404;
  throw e;
}

function normalizeChargeResponse(data, cfg, apiVersion) {
  const now = Date.now();
  const fallbackExpires = new Date(now + cfg.expiresIn * 1000).toISOString();
  let qrBase64 = data.brCodeBase64 || data.qrCodeBase64 || '';
  if (qrBase64 && !qrBase64.startsWith('data:image')) {
    qrBase64 = `data:image/png;base64,${qrBase64}`;
  }

  const rawStatus = String(data.status || 'PENDING').toUpperCase();
  const isPaid = rawStatus === 'PAID' || rawStatus === 'COMPLETED' || rawStatus === 'APPROVED';

  return {
    id: data.id,
    amount: data.amount || cfg.amountCents,
    status: isPaid ? 'PAID' : rawStatus,
    brCode: data.brCode || data.pixCode || '',
    brCodeBase64: qrBase64,
    expiresAt: data.expiresAt || fallbackExpires,
    apiVersion
  };
}

function extractAbacateError(json) {
  if (!json) return '';
  if (typeof json.error === 'string') return json.error;
  if (json.error && typeof json.error.message === 'string') return json.error.message;
  if (typeof json.message === 'string') return json.message;
  return '';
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

module.exports = {
  getEnvConfig,
  onlyDigits,
  isValidCPF,
  createPixCharge,
  checkPixCharge,
  simulatePixPayment,
  createCardBilling,
  checkCardBilling,
  parseJsonBody
};
