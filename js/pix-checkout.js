(function () {
  'use strict';

  const cfg = window.VENDAS_CONFIG || {};
  const LEAD_STORAGE_KEY = 'diccao_lead_v1';
  const ACTIVE_PIX_KEY = 'diccao_active_pix_v1';
  const PAID_STORAGE_KEY = 'diccao_paid_access_v1';

  let lead = null;
  let activeCharge = null;
  let countdownTimer = null;
  let pollTimer = null;
  let totalDurationMs = 600 * 1000;
  let isCheckingStatus = false;

  function applyPriceConfig() {
    document.querySelectorAll('[data-cfg="precoOriginal"]').forEach(el => {
      if (cfg.precoOriginal) el.textContent = cfg.precoOriginal;
    });
    document.querySelectorAll('[data-cfg="precoPorInteiro"]').forEach(el => {
      if (cfg.precoPorInteiro) el.textContent = cfg.precoPorInteiro;
    });
    document.querySelectorAll('[data-cfg="precoPorCentavos"]').forEach(el => {
      if (cfg.precoPorCentavos) el.textContent = cfg.precoPorCentavos;
    });
    document.querySelectorAll('[data-cfg="diasGarantia"]').forEach(el => {
      if (cfg.diasGarantia) el.textContent = cfg.diasGarantia;
    });
  }

  function showStep(stepId) {
    ['step-generate', 'step-loading', 'step-active-pix', 'step-expired'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.classList.toggle('hidden', id !== stepId);
    });
  }

  function showError(msg) {
    const box = document.getElementById('pix-error-box');
    if (!box) return;
    if (!msg) {
      box.textContent = '';
      box.classList.add('hidden');
      return;
    }
    box.textContent = msg;
    box.classList.remove('hidden');
  }

  function formatMMSS(msRemaining) {
    const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return String(min).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
  }

  function stopTimers() {
    if (countdownTimer) clearInterval(countdownTimer);
    if (pollTimer) clearInterval(pollTimer);
    countdownTimer = null;
    pollTimer = null;
  }

  async function generatePix() {
    if (!lead) return;
    showError('');
    stopTimers();
    showStep('step-loading');

    try {
      const resp = await fetch('./api/criar-pix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: lead.name,
          email: lead.email,
          cellphone: lead.cellphone,
          taxId: lead.taxId
        })
      });

      const data = await resp.json();
      if (!resp.ok || !data.ok || !data.charge) {
        throw new Error((data && data.error) || 'Não foi possível gerar o PIX no momento. Tente novamente.');
      }

      const expiresAtMs = new Date(data.charge.expiresAt).getTime();
      const durationSec = data.charge.expiresInSeconds || 600;

      activeCharge = {
        id: data.charge.id,
        amount: data.charge.amount,
        status: data.charge.status,
        brCode: data.charge.brCode,
        brCodeBase64: data.charge.brCodeBase64,
        expiresAt: data.charge.expiresAt,
        createdAtMs: Date.now(),
        durationMs: Math.max(60_000, expiresAtMs - Date.now(), durationSec * 1000),
        apiVersion: data.charge.apiVersion || '',
        devMode: Boolean(data.devMode),
        isLocalSandbox: Boolean(data.isLocalSandbox),
        leadEmail: lead.email,
        leadCpf: lead.taxId
      };

      localStorage.setItem(ACTIVE_PIX_KEY, JSON.stringify(activeCharge));
      renderActivePix(activeCharge);
    } catch (err) {
      showStep('step-generate');
      showError(err.message || 'Falha de conexão ao gerar seu PIX. Verifique sua internet e tente novamente.');
    }
  }

  function renderActivePix(charge) {
    stopTimers();
    showError('');

    const codeInput = document.getElementById('pix-brcode-input');
    const qrImg = document.getElementById('pix-qrcode-img');
    const devBox = document.getElementById('dev-sandbox-box');
    const devBadge = document.getElementById('dev-sandbox-badge');

    if (codeInput) codeInput.value = charge.brCode || '';
    if (qrImg && charge.brCodeBase64) qrImg.src = charge.brCodeBase64;

    if (devBox) {
      if (charge.devMode) {
        devBox.classList.remove('hidden');
        if (devBadge) {
          devBadge.textContent = charge.isLocalSandbox
            ? '🧪 Modo Sandbox Local (Sem Chave Configurada)'
            : '🧪 Modo Teste AbacatePay (abc_dev_)';
        }
      } else {
        devBox.classList.add('hidden');
      }
    }

    totalDurationMs = charge.durationMs || 600 * 1000;
    showStep('step-active-pix');

    updateCountdownUI();
    countdownTimer = setInterval(updateCountdownUI, 1000);

    // Verifica o pagamento automaticamente a cada 3 segundos
    pollTimer = setInterval(() => checkPaymentStatus(false), 3000);
  }

  function updateCountdownUI() {
    if (!activeCharge) return;
    const expiresMs = new Date(activeCharge.expiresAt).getTime();
    const remaining = expiresMs - Date.now();

    const clockEl = document.getElementById('pix-countdown');
    const barEl = document.getElementById('pix-timer-bar');

    if (remaining <= 0) {
      stopTimers();
      localStorage.removeItem(ACTIVE_PIX_KEY);
      showStep('step-expired');
      return;
    }

    if (clockEl) {
      clockEl.textContent = formatMMSS(remaining);
      if (remaining <= 120_000) {
        clockEl.className =
          'font-black text-sm tabular-nums text-amber-300 bg-amber-500/15 border border-amber-500/40 px-2.5 py-0.5 rounded-lg';
      } else {
        clockEl.className =
          'font-black text-sm tabular-nums text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 rounded-lg';
      }
    }

    if (barEl) {
      const pct = Math.max(2, Math.min(100, (remaining / totalDurationMs) * 100));
      barEl.style.width = pct.toFixed(1) + '%';
    }
  }

  async function checkPaymentStatus(manualClick) {
    if (!activeCharge || isCheckingStatus) return;
    isCheckingStatus = true;

    const statusTxt = document.getElementById('live-status-text');
    if (manualClick && statusTxt) {
      statusTxt.textContent = 'Consultando confirmação no banco...';
    }

    try {
      const url = `./api/status-pix?id=${encodeURIComponent(activeCharge.id)}&v=${encodeURIComponent(activeCharge.apiVersion || '')}`;
      const resp = await fetch(url, { cache: 'no-store' });
      const data = await resp.json();

      if (resp.ok && data.ok) {
        if (data.status === 'PAID' && data.release) {
          handleApprovedPayment(data.release);
          return;
        }
        if (data.status === 'EXPIRED' || data.status === 'CANCELLED') {
          stopTimers();
          localStorage.removeItem(ACTIVE_PIX_KEY);
          showStep('step-expired');
          return;
        }
      }

      if (manualClick && statusTxt) {
        statusTxt.textContent = 'Ainda aguardando compensação... Assim que aprovar, abrirá sozinho!';
      }
    } catch (_) {
      if (manualClick && statusTxt) {
        statusTxt.textContent = 'Aguardando confirmação do pagamento...';
      }
    } finally {
      isCheckingStatus = false;
    }
  }

  function handleApprovedPayment(release) {
    stopTimers();
    localStorage.removeItem(ACTIVE_PIX_KEY);

    const paidReceipt = {
      paidAt: new Date().toISOString(),
      chargeId: activeCharge ? activeCharge.id : '',
      appUrl: release.appUrl,
      accessCode: release.accessCode,
      customer: {
        name: lead ? lead.name : '',
        email: lead ? lead.email : '',
        cellphone: lead ? lead.cellphone : ''
      }
    };

    localStorage.setItem(PAID_STORAGE_KEY, JSON.stringify(paidReceipt));

    const statusTxt = document.getElementById('live-status-text');
    if (statusTxt) {
      statusTxt.textContent = '✅ Pagamento confirmado! Liberando seu aplicativo...';
    }

    window.location.href = './acesso.html';
  }

  async function simulatePayment() {
    if (!activeCharge) return;
    const btn = document.getElementById('btn-simulate-paid');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Confirmando pagamento de teste...';
    }

    try {
      const resp = await fetch('./api/simular-pix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activeCharge.id,
          v: activeCharge.apiVersion || ''
        })
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error((data && data.error) || 'Não foi possível simular o pagamento.');
      }
      if (data.status === 'PAID' && data.release) {
        handleApprovedPayment(data.release);
      } else {
        await checkPaymentStatus(true);
      }
    } catch (err) {
      showError(err.message);
      if (btn) {
        btn.disabled = false;
        btn.textContent = '⚡ Simular Pagamento PIX Aprovado';
      }
    }
  }

  function copyPixCode() {
    const input = document.getElementById('pix-brcode-input');
    const label = document.getElementById('copy-pix-label');
    const icon = document.getElementById('copy-pix-icon');
    const feedback = document.getElementById('copy-feedback');
    if (!input || !input.value) return;

    const text = input.value;
    const onCopied = () => {
      if (icon) icon.textContent = '✓';
      if (label) label.textContent = 'CÓDIGO PIX COPIADO!';
      if (feedback) feedback.classList.remove('hidden');
      setTimeout(() => {
        if (icon) icon.textContent = '📋';
        if (label) label.textContent = 'COPIAR CÓDIGO PIX NOVAMENTE';
      }, 3500);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(onCopied).catch(() => {
        input.select();
        document.execCommand('copy');
        onCopied();
      });
    } else {
      input.select();
      document.execCommand('copy');
      onCopied();
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    applyPriceConfig();

    // Carrega dados básicos preenchidos na modal da página de vendas
    try {
      lead = JSON.parse(localStorage.getItem(LEAD_STORAGE_KEY) || 'null');
    } catch (_) {
      lead = null;
    }

    if (!lead || !lead.name || !lead.email || !lead.taxId) {
      window.location.replace('./index.html?editarDados=1');
      return;
    }

    const summaryName = document.getElementById('summary-name');
    const summaryEmail = document.getElementById('summary-email');
    if (summaryName) summaryName.textContent = lead.name;
    if (summaryEmail) summaryEmail.textContent = lead.email;

    document.getElementById('btn-gerar-pix')?.addEventListener('click', generatePix);
    document.getElementById('btn-regenerar-pix')?.addEventListener('click', generatePix);
    document.getElementById('btn-copy-pix')?.addEventListener('click', copyPixCode);
    document.getElementById('btn-check-manual')?.addEventListener('click', () => checkPaymentStatus(true));
    document.getElementById('btn-simulate-paid')?.addEventListener('click', simulatePayment);

    // Se o usuário já havia gerado um PIX válido nos últimos minutos (ex: alternou pro app do banco e voltou), restaura!
    try {
      const savedCharge = JSON.parse(localStorage.getItem(ACTIVE_PIX_KEY) || 'null');
      if (
        savedCharge &&
        savedCharge.id &&
        savedCharge.leadCpf === lead.taxId &&
        new Date(savedCharge.expiresAt).getTime() > Date.now() + 5000
      ) {
        activeCharge = savedCharge;
        renderActivePix(activeCharge);
        checkPaymentStatus(false);
      }
    } catch (_) {}

    // Quando o comprador volta do app do banco para o navegador, verifica na mesma hora!
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && activeCharge) {
        checkPaymentStatus(false);
      }
    });
  });
})();
