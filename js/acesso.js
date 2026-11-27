(function () {
  'use strict';

  const PAID_STORAGE_KEY = 'diccao_paid_access_v1';
  const PENDING_CARD_KEY = 'diccao_pending_card_v1';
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

  async function verifyCardReturn() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('metodo') !== 'cartao') return true;

    const ext = params.get('ext') || '';
    const urlId = params.get('id') || '';
    const sandbox = params.get('sandbox') || '';

    let pending = null;
    try {
      pending = JSON.parse(localStorage.getItem(PENDING_CARD_KEY) || 'null');
    } catch (_) {}

    const id = urlId || (pending && pending.id) || '';
    const extId = ext || (pending && pending.externalId) || '';
    if (!id && !extId) return true;

    const verifyBox = document.getElementById('card-verifying-box');
    const mainEl = document.getElementById('access-main-content');
    const headerTxt = document.getElementById('access-header-text');
    if (verifyBox && mainEl) {
      mainEl.classList.add('hidden');
      verifyBox.classList.remove('hidden');
    }
    if (headerTxt) headerTxt.textContent = 'Validando seu pagamento no Cartão de Crédito...';

    const query = `./api/status-cartao?id=${encodeURIComponent(id)}&ext=${encodeURIComponent(extId)}&sandbox=${encodeURIComponent(sandbox)}`;

    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const resp = await fetch(query, { cache: 'no-store' });
        const data = await resp.json();
        if (resp.ok && data.ok && data.status === 'PAID' && data.release) {
          let lead = null;
          try {
            lead = JSON.parse(localStorage.getItem(LEAD_STORAGE_KEY) || 'null');
          } catch (_) {}

          const customer = (pending && pending.customer) ||
            (lead && { name: lead.name, email: lead.email, cellphone: lead.cellphone }) ||
            { name: 'Aluno(a)', email: '', cellphone: '' };

          const paidReceipt = {
            paidAt: new Date().toISOString(),
            chargeId: data.id || id || extId,
            paymentMethod: 'CARD',
            appUrl: data.release.appUrl,
            accessCode: data.release.accessCode,
            customer
          };
          localStorage.setItem(PAID_STORAGE_KEY, JSON.stringify(paidReceipt));
          localStorage.removeItem(PENDING_CARD_KEY);

          if (verifyBox && mainEl) {
            verifyBox.classList.add('hidden');
            mainEl.classList.remove('hidden');
          }
          if (headerTxt) headerTxt.textContent = 'Pagamento Confirmado • Seu Acesso Vitalício Está Liberado!';
          return true;
        }
      } catch (_) {}
      if (attempt < 3) await new Promise(r => setTimeout(r, 1500));
    }

    const spinner = document.getElementById('card-verify-spinner');
    const title = document.getElementById('card-verify-title');
    const desc = document.getElementById('card-verify-desc');
    const actions = document.getElementById('card-verify-actions');
    if (spinner) spinner.classList.add('hidden');
    if (title) title.textContent = 'Aguardando confirmação do cartão';
    if (desc) desc.textContent = 'O pagamento ainda consta como pendente na AbacatePay. Se você acabou de pagar, aguarde alguns segundos e clique em verificar novamente.';
    if (actions) actions.classList.remove('hidden');
    document.getElementById('btn-retry-card-check')?.addEventListener('click', () => window.location.reload());
    return false;
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const ok = await verifyCardReturn();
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
