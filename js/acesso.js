(function () {
  'use strict';

  const PAID_STORAGE_KEY = 'diccao_paid_access_v1';
  const PENDING_CHECKOUT_KEY = 'diccao_pending_infinitepay_v1';
  const LEAD_STORAGE_KEY = 'diccao_lead_v1';

  function onlyDigits(v) {
    return String(v || '').replace(/\D+/g, '');
  }

  function detectEnvironment() {
    const ua = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isInApp = /(Instagram|FBAN|FBAV|TikTok|BytedanceWebview|Line\/|LinkedInApp)/i.test(ua);
    return { isIOS, isAndroid, isInApp };
  }

  function buildFinalAppUrl(rawAppUrl, code, firstName) {
    try {
      const resolved = new URL(rawAppUrl, window.location.href);
      if (code) resolved.searchParams.set('codigo', code);
      if (firstName) resolved.searchParams.set('nome', firstName);
      return resolved.href;
    } catch (_) {
      return rawAppUrl;
    }
  }

  function copyText(text, btn, copiedLabel, originalLabel) {
    const done = () => {
      if (!btn) return;
      btn.textContent = copiedLabel;
      setTimeout(() => {
        btn.textContent = originalLabel;
      }, 2800);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => {
        fallbackCopy(text);
        done();
      });
    } else {
      fallbackCopy(text);
      done();
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  }

  async function verifyCheckoutReturn() {
    const params = new URLSearchParams(window.location.search);
    const metodo = (params.get('metodo') || '').toLowerCase();
    const urlOrderNsu = params.get('order_nsu') || '';
    const urlTransactionNsu = params.get('transaction_nsu') || '';
    const urlSlug = params.get('slug') || params.get('invoice_slug') || '';
    const sandbox = params.get('sandbox') || '';

    const isInfinitePayReturn =
      metodo === 'infinitepay' || Boolean(urlOrderNsu) || Boolean(urlTransactionNsu) || Boolean(urlSlug);

    if (!isInfinitePayReturn) return true;

    let pending = null;
    try {
      pending = JSON.parse(localStorage.getItem(PENDING_CHECKOUT_KEY) || 'null');
    } catch (_) {}

    const orderNsu = urlOrderNsu || (pending && pending.orderNsu) || '';
    if (!orderNsu && !urlSlug && !urlTransactionNsu) return true;

    const verifyBox = document.getElementById('card-verifying-box');
    const mainEl = document.getElementById('access-main-content');
    const headerTxt = document.getElementById('access-header-text');
    if (verifyBox && mainEl) {
      mainEl.classList.add('hidden');
      verifyBox.classList.remove('hidden');
    }
    if (headerTxt) headerTxt.textContent = 'Validando seu pagamento na InfinitePay...';

    const qs = new URLSearchParams({
      order_nsu: orderNsu,
      transaction_nsu: urlTransactionNsu,
      slug: urlSlug,
      sandbox
    });
    const query = `./api/status-checkout?${qs.toString()}`;

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const resp = await fetch(query, { cache: 'no-store' });
        const data = await resp.json();
        if (resp.ok && data.ok && data.status === 'PAID' && data.release) {
          let lead = null;
          try {
            lead = JSON.parse(localStorage.getItem(LEAD_STORAGE_KEY) || 'null');
          } catch (_) {}

          const urlCustomerName = (params.get('name') || '').trim();
          const urlCustomerEmail = (params.get('email') || '').trim();
          const urlCustomerPhone = (params.get('phone') || '').trim();

          const customer =
            (urlCustomerName
              ? { name: urlCustomerName, email: urlCustomerEmail, cellphone: urlCustomerPhone }
              : null) ||
            (pending && pending.customer) ||
            (lead && { name: lead.name, email: lead.email, cellphone: lead.cellphone }) ||
            { name: 'Aluno(a)', email: '', cellphone: '' };

          const paidReceipt = {
            paidAt: new Date().toISOString(),
            chargeId: orderNsu || urlSlug || urlTransactionNsu,
            paymentMethod: String(data.captureMethod || (pending && pending.method) || 'INFINITEPAY').toUpperCase(),
            appUrl: data.release.appUrl,
            accessCode: data.release.accessCode,
            customer
          };
          localStorage.setItem(PAID_STORAGE_KEY, JSON.stringify(paidReceipt));
          localStorage.removeItem(PENDING_CHECKOUT_KEY);

          if (verifyBox && mainEl) {
            verifyBox.classList.add('hidden');
            mainEl.classList.remove('hidden');
          }
          if (headerTxt) headerTxt.textContent = 'Pagamento Confirmado • Seu Acesso Vitalício Está Liberado!';
          return true;
        }
      } catch (_) {}
      if (attempt < 4) await new Promise(r => setTimeout(r, 1500));
    }

    const spinner = document.getElementById('card-verify-spinner');
    const title = document.getElementById('card-verify-title');
    const desc = document.getElementById('card-verify-desc');
    const actions = document.getElementById('card-verify-actions');
    if (spinner) spinner.classList.add('hidden');
    if (title) title.textContent = 'Aguardando confirmação do pagamento';
    if (desc) desc.textContent = 'O pagamento ainda consta como pendente na InfinitePay. Se você acabou de concluir o PIX ou Cartão, aguarde alguns segundos e clique em verificar novamente.';
    if (actions) actions.classList.remove('hidden');
    document.getElementById('btn-retry-card-check')?.addEventListener('click', () => window.location.reload());
    return false;
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const ok = await verifyCheckoutReturn();
    if (!ok) return;

    let receipt = null;
    try {
      receipt = JSON.parse(localStorage.getItem(PAID_STORAGE_KEY) || 'null');
    } catch (_) {
      receipt = null;
    }

    // Bloqueia acesso direto à página sem compra aprovada
    if (!receipt || !receipt.accessCode || !receipt.appUrl) {
      window.location.replace('./index.html#oferta');
      return;
    }

    // Dispara evento Purchase no Meta Pixel uma única vez por pedido
    if (window.MetaPixel) {
      window.MetaPixel.trackPurchaseOnce(receipt.chargeId || receipt.paidAt);
    }

    const fullName = (receipt.customer && receipt.customer.name) || 'Aluno(a)';
    const firstName = fullName.trim().split(/\s+/)[0] || 'Aluno(a)';
    const code = receipt.accessCode;
    const finalAppUrl = buildFinalAppUrl(receipt.appUrl, code, firstName);

    const nameEl = document.getElementById('student-first-name');
    const codeEl = document.getElementById('access-code-display');
    const goAppBtn = document.getElementById('btn-go-app');
    const copyCodeBtn = document.getElementById('btn-copy-code');
    const copyLinkBtn = document.getElementById('btn-copy-app-link');
    const wppBtn = document.getElementById('btn-save-whatsapp');
    const downloadBtn = document.getElementById('btn-download-txt');

    if (nameEl) nameEl.textContent = firstName;
    if (codeEl) codeEl.textContent = code;
    if (goAppBtn) goAppBtn.href = finalAppUrl;

    copyCodeBtn?.addEventListener('click', () => {
      copyText(code, copyCodeBtn, '✓ Código Copiado!', '📋 Copiar Código');
    });

    copyLinkBtn?.addEventListener('click', () => {
      copyText(
        finalAppUrl,
        copyLinkBtn,
        '✓ Link Copiado! Agora cole no Safari ou Chrome',
        '🔗 Copiar Link do App (para colar no Safari ou Chrome)'
      );
    });

    // Destaca automaticamente o card do sistema atual do aluno (iPhone vs Android) e alerta navegador interno
    const env = detectEnvironment();
    if (env.isInApp) {
      document.getElementById('inapp-browser-alert')?.classList.remove('hidden');
    }
    if (env.isIOS) {
      const card = document.getElementById('guide-card-ios');
      card?.classList.remove('border-slate-800');
      card?.classList.add('border-emerald-500/60', 'ring-2', 'ring-emerald-500/20');
      document.getElementById('badge-ios')?.classList.remove('hidden');
    } else if (env.isAndroid) {
      const card = document.getElementById('guide-card-android');
      card?.classList.remove('border-slate-800');
      card?.classList.add('border-emerald-500/60', 'ring-2', 'ring-emerald-500/20');
      document.getElementById('badge-android')?.classList.remove('hidden');
    }

    // Link rápido para salvar acesso no próprio WhatsApp do comprador
    if (wppBtn) {
      const phoneDigits = onlyDigits(receipt.customer && receipt.customer.cellphone);
      const targetPhone = phoneDigits.length >= 10
        ? (phoneDigits.startsWith('55') ? phoneDigits : '55' + phoneDigits)
        : '';
      const msg =
        `🎙️ *Meu Acesso Vitalício — Voz & Dicção Pro*\n\n` +
        `🔐 *Código de Acesso:* ${code}\n` +
        `📲 *Link Oficial do App:* ${finalAppUrl}\n\n` +
        `_(Abra no Safari se usar iPhone, ou no Chrome se usar Android)_`;

      wppBtn.href = targetPhone
        ? `https://wa.me/${targetPhone}?text=${encodeURIComponent(msg)}`
        : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    }

    // Download de cartão .txt com dados de acesso
    downloadBtn?.addEventListener('click', () => {
      const content = [
        '====================================================',
        '   VOZ & DICÇÃO PRO — SEU CARTÃO DE ACESSO OFICIAL  ',
        '====================================================',
        '',
        `Aluno(a): ${fullName}`,
        `Código de Acesso: ${code}`,
        `Link Oficial do App: ${finalAppUrl}`,
        '',
        'QUAL NAVEGADOR USAR PARA INSTALAR NO CELULAR:',
        '- No iPhone/iPad: Abra no SAFARI -> Compartilhar -> Adicionar à Tela de Início.',
        '- No Android: Abra no GOOGLE CHROME -> Instalar aplicativo.',
        '',
        `Pedido ID: ${receipt.chargeId || 'Aprovado via PIX'}`,
        '===================================================='
      ].join('\r\n');

      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'meu-acesso-voz-e-diccao-pro.txt';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    });
  });
})();
