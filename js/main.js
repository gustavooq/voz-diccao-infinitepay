(function () {
  'use strict';

  const cfg = window.VENDAS_CONFIG || {};
  const LEAD_STORAGE_KEY = 'diccao_lead_v1';
  const PAID_STORAGE_KEY = 'diccao_paid_access_v1';
  const PENDING_CHECKOUT_KEY = 'diccao_pending_infinitepay_v1';

  // Utilitários de máscara e validação de CPF/Telefone
  function onlyDigits(v) {
    return String(v || '').replace(/\D+/g, '');
  }

  function maskPhone(value) {
    const d = onlyDigits(value).slice(0, 11);
    if (d.length <= 2) return d.length ? '(' + d : '';
    if (d.length <= 6) return '(' + d.slice(0, 2) + ') ' + d.slice(2);
    if (d.length <= 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6);
    return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7);
  }

  function maskCPF(value) {
    const d = onlyDigits(value).slice(0, 11);
    if (d.length <= 3) return d;
    if (d.length <= 6) return d.slice(0, 3) + '.' + d.slice(3);
    if (d.length <= 9) return d.slice(0, 3) + '.' + d.slice(3, 6) + '.' + d.slice(6);
    return d.slice(0, 3) + '.' + d.slice(3, 6) + '.' + d.slice(6, 9) + '-' + d.slice(9);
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

  // 1. Injeta preços, garantia e comportamento do botão de compra
  function applyConfig() {
    document.querySelectorAll('[data-cfg="precoOriginal"]').forEach(el => {
      if (cfg.precoOriginal) el.textContent = cfg.precoOriginal;
    });
    document.querySelectorAll('[data-cfg="precoPorInteiro"]').forEach(el => {
      if (cfg.precoPorInteiro) el.textContent = cfg.precoPorInteiro;
    });
    document.querySelectorAll('[data-cfg="precoPorCentavos"]').forEach(el => {
      if (cfg.precoPorCentavos) el.textContent = cfg.precoPorCentavos;
    });
    document.querySelectorAll('[data-cfg="precoParcelado"]').forEach(el => {
      if (cfg.precoParcelado) el.textContent = cfg.precoParcelado;
    });
    document.querySelectorAll('[data-cfg="economiaTexto"]').forEach(el => {
      if (cfg.economiaTexto) el.textContent = cfg.economiaTexto;
    });
    document.querySelectorAll('[data-cfg="diasGarantia"]').forEach(el => {
      if (cfg.diasGarantia) el.textContent = cfg.diasGarantia;
    });
    document.querySelectorAll('[data-cfg="emailSuporte"]').forEach(el => {
      if (cfg.emailSuporte) {
        el.textContent = cfg.emailSuporte;
        if (el.tagName === 'A') el.href = 'mailto:' + cfg.emailSuporte;
      }
    });

    const useInfinitePayModal = (cfg.checkoutMode || 'infinitepay') === 'infinitepay';

    document.querySelectorAll('[data-checkout-btn]').forEach(btn => {
      if (useInfinitePayModal) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          openLeadModal();
        });
      } else {
        const rawUrl = (cfg.checkoutUrl || '').trim();
        const isPlaceholder = !rawUrl || rawUrl.includes('SEU-LINK-AQUI') || rawUrl === '#';
        let finalCheckoutUrl = rawUrl;
        if (!isPlaceholder && cfg.repassarUtms && window.location.search) {
          const separator = rawUrl.includes('?') ? '&' : '?';
          finalCheckoutUrl = rawUrl + separator + window.location.search.slice(1);
        }
        if (!isPlaceholder) {
          if (btn.tagName === 'A') {
            btn.setAttribute('href', finalCheckoutUrl);
          } else {
            btn.addEventListener('click', () => {
              window.location.href = finalCheckoutUrl;
            });
          }
        } else {
          btn.addEventListener('click', function (e) {
            e.preventDefault();
            showDemoToast();
          });
        }
      }
    });

    // Botão opcional de WhatsApp se configurado
    const wppBtn = document.getElementById('whatsapp-float');
    if (wppBtn && cfg.whatsappSuporte && cfg.whatsappSuporte.startsWith('http')) {
      wppBtn.href = cfg.whatsappSuporte;
      wppBtn.classList.remove('hidden');
    }
  }

  // Banner rápido caso o aluno já tenha pago anteriormente neste aparelho
  function checkAlreadyPaidBanner() {
    try {
      const paid = JSON.parse(localStorage.getItem(PAID_STORAGE_KEY) || 'null');
      if (paid && paid.accessCode) {
        const banner = document.getElementById('already-paid-banner');
        if (banner) banner.classList.remove('hidden');
      }
    } catch (_) {}
  }

  // Modal Flutuante de captura de informações básicas -> redireciona para checkout-pix.html
  function setupLeadModal() {
    const modal = document.getElementById('pix-lead-modal');
    const backdrop = document.getElementById('pix-lead-backdrop');
    const closeBtn = document.getElementById('pix-modal-close');
    const form = document.getElementById('pix-lead-form');
    const step2Box = document.getElementById('checkout-step-2');
    const stepBadge = document.getElementById('modal-step-badge');
    const modalTitle = document.getElementById('pix-modal-title');
    const stepPill1 = document.getElementById('step-pill-1');
    const stepPill2 = document.getElementById('step-pill-2');
    const step2LeadName = document.getElementById('step2-lead-name');
    const backStep1Btn = document.getElementById('btn-back-step1');
    const nameInput = document.getElementById('lead-name');
    const emailInput = document.getElementById('lead-email');
    const phoneInput = document.getElementById('lead-phone');
    const cpfInput = document.getElementById('lead-cpf');
    const errBox = document.getElementById('lead-error');
    const step2ErrBox = document.getElementById('step2-error');
    const payPixBtn = document.getElementById('pay-method-pix');
    const payCardBtn = document.getElementById('pay-method-card');
    const submitBtn = document.getElementById('lead-submit-btn');
    const submitLabel = document.getElementById('lead-submit-label');

    if (!modal || !form) return;

    const cartaoMode = (cfg.cartaoMode || 'infinitepay').toLowerCase();
    const cardUrl = (cfg.cartaoCheckoutUrl || '').trim();
    const hasCardOption =
      cartaoMode === 'infinitepay' ||
      (cartaoMode === 'external' && cardUrl.startsWith('http'));

    if (payCardBtn) {
      payCardBtn.classList.toggle('hidden', !hasCardOption);
    }

    let selectedPayMethod = 'pix';
    let currentLeadData = null;

    function setModalStep(step) {
      const isStep2 = step === 2;
      form.classList.toggle('hidden', isStep2);
      if (step2Box) step2Box.classList.toggle('hidden', !isStep2);

      if (stepBadge) {
        stepBadge.textContent = isStep2
          ? '💳 Passo 2 de 3 • Forma de Pagamento'
          : '🔒 Passo 1 de 3 • Informações Básicas';
      }
      if (modalTitle) {
        modalTitle.textContent = isStep2
          ? 'Como você prefere pagar?'
          : 'Para quem vamos liberar o acesso?';
      }
      const activePill = 'py-1 px-2 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
      const donePill = 'py-1 px-2 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/25';
      const idlePill = 'py-1 px-2 rounded-lg bg-slate-800/80 text-slate-400 border border-slate-700/60';
      if (stepPill1) stepPill1.className = isStep2 ? donePill : activePill;
      if (stepPill2) stepPill2.className = isStep2 ? activePill : idlePill;

      if (step2ErrBox) {
        step2ErrBox.textContent = '';
        step2ErrBox.classList.add('hidden');
      }
    }

    function setPayMethod(method) {
      selectedPayMethod = hasCardOption && method === 'card' ? 'card' : 'pix';
      const activeCls =
        'w-full p-3.5 rounded-2xl border-2 border-emerald-500 bg-emerald-500/15 text-left transition cursor-pointer';
      const idleCls =
        'w-full p-3.5 rounded-2xl border-2 border-slate-700/90 bg-slate-950/80 hover:border-slate-600 text-left transition cursor-pointer';

      if (payPixBtn) payPixBtn.className = selectedPayMethod === 'pix' ? activeCls : idleCls;
      if (payCardBtn) payCardBtn.className = selectedPayMethod === 'card' ? activeCls : idleCls;
      if (submitLabel) {
        submitLabel.textContent =
          selectedPayMethod === 'card' ? 'Ir para Pagamento (Cartão)' : 'Ir para Pagamento (PIX)';
      }
    }

    payPixBtn?.addEventListener('click', () => setPayMethod('pix'));
    payCardBtn?.addEventListener('click', () => setPayMethod('card'));
    backStep1Btn?.addEventListener('click', () => setModalStep(1));
    setPayMethod('pix');

    // Pré-preenche se o usuário já digitou antes
    try {
      const saved = JSON.parse(localStorage.getItem(LEAD_STORAGE_KEY) || 'null');
      if (saved) {
        if (saved.name) nameInput.value = saved.name;
        if (saved.email) emailInput.value = saved.email;
        if (saved.cellphone) phoneInput.value = maskPhone(saved.cellphone);
        if (saved.taxId) cpfInput.value = maskCPF(saved.taxId);
      }
    } catch (_) {}

    phoneInput.addEventListener('input', () => {
      phoneInput.value = maskPhone(phoneInput.value);
    });

    cpfInput.addEventListener('input', () => {
      cpfInput.value = maskCPF(cpfInput.value);
    });

    function showError(msg) {
      errBox.textContent = msg;
      errBox.classList.remove('hidden');
    }

    function clearError() {
      errBox.textContent = '';
      errBox.classList.add('hidden');
    }

    window.openLeadModal = function () {
      clearError();
      setModalStep(1);
      modal.classList.remove('hidden');
      document.body.classList.add('overflow-hidden');
      if (window.MetaPixel) window.MetaPixel.trackInitiateCheckout();
      setTimeout(() => {
        if (!nameInput.value) nameInput.focus();
      }, 80);
    };

    window.closeLeadModal = function () {
      modal.classList.add('hidden');
      document.body.classList.remove('overflow-hidden');
    };

    closeBtn.addEventListener('click', window.closeLeadModal);
    backdrop.addEventListener('click', window.closeLeadModal);
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
        window.closeLeadModal();
      }
    });

    form.addEventListener('submit', e => {
      e.preventDefault();
      clearError();

      const name = nameInput.value.trim().replace(/\s+/g, ' ');
      const email = emailInput.value.trim().toLowerCase();
      const phoneDigits = onlyDigits(phoneInput.value);
      const cpfDigits = onlyDigits(cpfInput.value);

      if (name.length < 3 || !name.includes(' ')) {
        showError('Por favor, digite seu nome e sobrenome.');
        nameInput.focus();
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        showError('Digite um endereço de e-mail válido.');
        emailInput.focus();
        return;
      }
      if (phoneDigits.length < 10 || phoneDigits.length > 11) {
        showError('Digite seu WhatsApp completo com DDD.');
        phoneInput.focus();
        return;
      }
      if (!isValidCPF(cpfDigits)) {
        showError('CPF inválido. Confira os números digitados.');
        cpfInput.focus();
        return;
      }

      // Salva dados do lead para pré-preencher o checkout
      const leadData = {
        name,
        email,
        cellphone: phoneDigits,
        taxId: cpfDigits,
        utms: window.location.search || '',
        savedAt: Date.now()
      };

      localStorage.setItem(LEAD_STORAGE_KEY, JSON.stringify(leadData));
      currentLeadData = leadData;
      if (window.MetaPixel) window.MetaPixel.trackLead();

      // Salva o lead em segundo plano na Planilha Google Sheets para recuperação de carrinho
      try {
        fetch('./api/registrar-lead', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({
            name: leadData.name,
            email: leadData.email,
            cellphone: leadData.cellphone,
            utms: leadData.utms
          })
        }).catch(() => {});
      } catch (_) {}

      if (step2LeadName) {
        step2LeadName.textContent = name.split(' ')[0];
      }
      setModalStep(2);
    });

    // Passo 2 -> Passo 3 (abre o Checkout Integrado da InfinitePay para PIX ou Cartão)
    submitBtn?.addEventListener('click', () => {
      if (!currentLeadData) {
        setModalStep(1);
        return;
      }

      if (step2ErrBox) {
        step2ErrBox.textContent = '';
        step2ErrBox.classList.add('hidden');
      }

      // Cartão via link externo (opcional)
      if (selectedPayMethod === 'card' && cartaoMode === 'external' && cardUrl.startsWith('http')) {
        let finalUrl = cardUrl;
        if (cfg.repassarUtms && window.location.search) {
          const sep = cardUrl.includes('?') ? '&' : '?';
          finalUrl = cardUrl + sep + window.location.search.slice(1);
        }
        window.location.href = finalUrl;
        return;
      }

      const defaultBtnText =
        selectedPayMethod === 'card' ? 'Ir para Pagamento (Cartão)' : 'Ir para Pagamento (PIX)';

      if (submitBtn) submitBtn.disabled = true;
      if (submitLabel) submitLabel.textContent = 'Abrindo checkout seguro...';
      if (window.MetaPixel) window.MetaPixel.trackAddPaymentInfo(selectedPayMethod);

      fetch('./api/criar-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: currentLeadData.name,
          email: currentLeadData.email,
          cellphone: currentLeadData.cellphone,
          taxId: currentLeadData.taxId,
          method: selectedPayMethod,
          utms: currentLeadData.utms || ''
        })
      })
        .then(async resp => {
          const data = await resp.json();
          if (!resp.ok || !data.ok || !data.checkout || !data.checkout.url) {
            throw new Error((data && data.error) || 'Não foi possível abrir o checkout da InfinitePay.');
          }
          localStorage.setItem(
            PENDING_CHECKOUT_KEY,
            JSON.stringify({
              orderNsu: data.checkout.orderNsu,
              method: selectedPayMethod,
              customer: {
                name: currentLeadData.name,
                email: currentLeadData.email,
                cellphone: currentLeadData.cellphone
              }
            })
          );
          window.location.href = data.checkout.url;
        })
        .catch(err => {
          if (step2ErrBox) {
            step2ErrBox.textContent =
              err.message || 'Erro ao iniciar pagamento. Verifique seus dados e tente novamente.';
            step2ErrBox.classList.remove('hidden');
          }
          if (submitBtn) submitBtn.disabled = false;
          if (submitLabel) submitLabel.textContent = defaultBtnText;
        });
    });

    // Se veio de checkout-pix.html clicando em "Alterar dados" (?editarDados=1), abre o modal automaticamente
    const params = new URLSearchParams(window.location.search);
    if (params.get('editarDados') === '1') {
      window.openLeadModal();
    }
  }

  function showDemoToast() {
    const toast = document.getElementById('demo-checkout-toast');
    if (!toast) return;
    toast.classList.remove('opacity-0', 'translate-y-4', 'pointer-events-none');
    clearTimeout(window.__demoToastTimer);
    window.__demoToastTimer = setTimeout(() => {
      toast.classList.add('opacity-0', 'translate-y-4', 'pointer-events-none');
    }, 4500);
  }

  // 2. Mockup Interativo do Aplicativo no Hero
  window.switchMockupTab = function (tabName) {
    const tabs = ['desafio', 'travalinguas', 'kids'];
    tabs.forEach(t => {
      const panel = document.getElementById('mock-panel-' + t);
      const btn = document.getElementById('mock-btn-' + t);
      if (!panel || !btn) return;

      if (t === tabName) {
        panel.classList.remove('hidden');
        btn.classList.add('text-indigo-400', 'font-extrabold');
        btn.classList.remove('text-slate-400', 'font-semibold');
      } else {
        panel.classList.add('hidden');
        btn.classList.remove('text-indigo-400', 'font-extrabold');
        btn.classList.add('text-slate-400', 'font-semibold');
      }
    });
  };

  // Simulador visual das ondas de áudio Antes x Depois no Mockup
  let waveTimeout = null;
  window.simulateAudioWave = function (which) {
    const beforeBox = document.getElementById('wave-dia1');
    const afterBox = document.getElementById('wave-dia21');
    const statusLabel = document.getElementById('mock-audio-status');
    if (!beforeBox || !afterBox || !statusLabel) return;

    beforeBox.classList.remove('wave-active', 'border-indigo-500/70');
    afterBox.classList.remove('wave-active', 'border-emerald-400/80');
    clearTimeout(waveTimeout);

    if (which === 'dia1') {
      beforeBox.classList.add('wave-active', 'border-indigo-500/70');
      statusLabel.textContent = '▶ Ouvindo gravação salva no Dia 1 (voz presa)...';
      statusLabel.className = 'text-[11px] text-indigo-300 font-semibold mt-2 text-center transition';
    } else {
      afterBox.classList.add('wave-active', 'border-emerald-400/80');
      statusLabel.textContent = '▶ Ouvindo gravação do Dia 21 (dicção limpa e firme!)';
      statusLabel.className = 'text-[11px] text-emerald-300 font-semibold mt-2 text-center transition';
    }

    waveTimeout = setTimeout(() => {
      beforeBox.classList.remove('wave-active', 'border-indigo-500/70');
      afterBox.classList.remove('wave-active', 'border-emerald-400/80');
      statusLabel.textContent = 'Toque em Dia 1 ou Dia 21 acima para ver como funciona no app';
      statusLabel.className = 'text-[11px] text-slate-400 mt-2 text-center transition';
    }, 3200);
  };

  // 3. Mini-Desafio Interativo de Trava-Língua na página
  let tlRunning = false;
  let tlStart = 0;
  let tlInterval = null;

  window.toggleQuickChallenge = function () {
    const timerEl = document.getElementById('quick-tl-timer');
    const btnEl = document.getElementById('quick-tl-btn');
    const feedbackEl = document.getElementById('quick-tl-feedback');
    if (!timerEl || !btnEl || !feedbackEl) return;

    if (!tlRunning) {
      tlRunning = true;
      tlStart = performance.now();
      btnEl.textContent = '⏹️ Terminei as 3x! Parar cronômetro';
      btnEl.className = 'w-full sm:w-auto px-6 py-3 rounded-xl font-black text-sm bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/30 transition active:scale-95';
      feedbackEl.textContent = 'Falando em voz alta 3x sem errar... valendo!';
      feedbackEl.className = 'text-xs text-amber-300 font-semibold mt-3';

      tlInterval = setInterval(() => {
        const elapsed = (performance.now() - tlStart) / 1000;
        timerEl.textContent = elapsed.toFixed(1) + 's';
      }, 80);
    } else {
      tlRunning = false;
      clearInterval(tlInterval);
      const finalSec = (performance.now() - tlStart) / 1000;
      timerEl.textContent = finalSec.toFixed(1) + 's';
      btnEl.textContent = '🔄 Tentar novamente';
      btnEl.className = 'w-full sm:w-auto px-6 py-3 rounded-xl font-black text-sm bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 transition active:scale-95';

      if (finalSec < 4.5) {
        feedbackEl.textContent = '⚡ Rápido! Mas será que saiu cada sílaba limpa? No app você grava e ouve na hora!';
        feedbackEl.className = 'text-xs text-emerald-300 font-bold mt-3';
      } else if (finalSec <= 12) {
        feedbackEl.textContent = '👏 Mandou bem (' + finalSec.toFixed(1) + 's)! Com os 21 dias de treino você vai destravar ainda mais sua velocidade e nitidez.';
        feedbackEl.className = 'text-xs text-emerald-300 font-bold mt-3';
      } else {
        feedbackEl.textContent = '😅 Embolou no meio? Normal! É exatamente isso que o Desafio de 21 Dias resolve em 5 min por dia.';
        feedbackEl.className = 'text-xs text-amber-300 font-bold mt-3';
      }
    }
  };

  // 4. Acordeão do FAQ
  window.toggleFaq = function (button) {
    const item = button.closest('.faq-item');
    if (!item) return;
    const isOpen = item.classList.contains('open');

    document.querySelectorAll('.faq-item.open').forEach(other => {
      if (other !== item) {
        other.classList.remove('open');
        const btn = other.querySelector('button[aria-expanded]');
        if (btn) btn.setAttribute('aria-expanded', 'false');
      }
    });

    item.classList.toggle('open', !isOpen);
    button.setAttribute('aria-expanded', String(!isOpen));
  };

  // 5. Barra CTA Fixa no Mobile ao rolar a página
  function setupStickyMobileBar() {
    const stickyBar = document.getElementById('sticky-mobile-cta');
    const offerSection = document.getElementById('oferta');
    if (!stickyBar || !offerSection) return;

    function checkScroll() {
      const scrollY = window.scrollY || window.pageYOffset;
      const offerRect = offerSection.getBoundingClientRect();
      const offerVisible = offerRect.top < window.innerHeight * 0.85 && offerRect.bottom > 120;

      if (scrollY > 520 && !offerVisible) {
        stickyBar.classList.remove('translate-y-full', 'opacity-0', 'pointer-events-none');
      } else {
        stickyBar.classList.add('translate-y-full', 'opacity-0', 'pointer-events-none');
      }
    }

    window.addEventListener('scroll', checkScroll, { passive: true });
    checkScroll();
  }

  document.addEventListener('DOMContentLoaded', function () {
    applyConfig();
    setupLeadModal();
    checkAlreadyPaidBanner();
    setupStickyMobileBar();
    if (window.MetaPixel) window.MetaPixel.trackViewContent();
  });
})();
