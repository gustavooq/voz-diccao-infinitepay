/**
 * ============================================================================
 * META PIXEL (FACEBOOK & INSTAGRAM) — VOZ & DICÇÃO PRO
 * ============================================================================
 * Carrega o Meta Pixel configurado em window.VENDAS_CONFIG.metaPixelId e
 * expõe helpers seguros para rastrear o funil completo:
 *   - PageView (automático ao carregar a página)
 *   - ViewContent (página de vendas)
 *   - InitiateCheckout (abertura do modal de checkout)
 *   - Lead (preenchimento dos dados no Passo 1)
 *   - AddPaymentInfo (escolha PIX/Cartão e ida para InfinitePay)
 *   - Purchase (confirmação de pagamento na acesso.html, com trava anti-duplicação)
 */
(function (window, document) {
  'use strict';

  const cfg = window.VENDAS_CONFIG || {};
  const pixelId = String(cfg.metaPixelId || '').replace(/\D+/g, '');
  const productValue = Number(cfg.precoValorNumerico || 27.0);
  const PURCHASED_STORE_KEY = 'diccao_meta_purchased_ids_v1';

  if (pixelId && !window.fbq) {
    /* eslint-disable */
    !(function (f, b, e, v, n, t, s) {
      if (f.fbq) return;
      n = f.fbq = function () {
        n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
      };
      if (!f._fbq) f._fbq = n;
      n.push = n;
      n.loaded = !0;
      n.version = '2.0';
      n.queue = [];
      t = b.createElement(e);
      t.async = !0;
      t.src = v;
      s = b.getElementsByTagName(e)[0];
      s.parentNode.insertBefore(t, s);
    })(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
    /* eslint-enable */

    window.fbq('init', pixelId);
    window.fbq('track', 'PageView');
  }

  function safeTrack(eventName, params, options) {
    if (!pixelId || typeof window.fbq !== 'function') return;
    try {
      if (options && options.eventID) {
        window.fbq('track', eventName, params || {}, { eventID: options.eventID });
      } else {
        window.fbq('track', eventName, params || {});
      }
    } catch (_) {}
  }

  let initiatedThisSession = false;

  window.MetaPixel = {
    pixelId,

    trackViewContent: function () {
      safeTrack('ViewContent', {
        content_name: 'Voz & Dicção Pro',
        content_category: 'Aplicativo Digital',
        content_ids: ['voz-diccao-pro'],
        content_type: 'product',
        value: productValue,
        currency: 'BRL'
      });
    },

    trackInitiateCheckout: function () {
      if (initiatedThisSession) return;
      initiatedThisSession = true;
      safeTrack('InitiateCheckout', {
        content_name: 'Voz & Dicção Pro',
        content_ids: ['voz-diccao-pro'],
        content_type: 'product',
        num_items: 1,
        value: productValue,
        currency: 'BRL'
      });
    },

    trackLead: function () {
      safeTrack('Lead', {
        content_name: 'Voz & Dicção Pro',
        value: productValue,
        currency: 'BRL'
      });
    },

    trackAddPaymentInfo: function (method) {
      safeTrack('AddPaymentInfo', {
        content_name: 'Voz & Dicção Pro',
        content_ids: ['voz-diccao-pro'],
        content_type: 'product',
        payment_method: method || 'pix',
        value: productValue,
        currency: 'BRL'
      });
    },

    trackPurchaseOnce: function (orderId, valueOverride) {
      const key = String(orderId || 'default_order').trim();
      let sentIds = [];
      try {
        sentIds = JSON.parse(localStorage.getItem(PURCHASED_STORE_KEY) || '[]');
        if (!Array.isArray(sentIds)) sentIds = [];
      } catch (_) {
        sentIds = [];
      }

      if (sentIds.includes(key)) {
        return false;
      }

      const finalVal = Number(valueOverride || productValue);
      safeTrack(
        'Purchase',
        {
          content_name: 'Voz & Dicção Pro',
          content_ids: ['voz-diccao-pro'],
          content_type: 'product',
          num_items: 1,
          value: finalVal,
          currency: 'BRL'
        },
        { eventID: 'purchase_' + key }
      );

      sentIds.push(key);
      try {
        localStorage.setItem(PURCHASED_STORE_KEY, JSON.stringify(sentIds.slice(-20)));
      } catch (_) {}
      return true;
    }
  };
})(window, document);
