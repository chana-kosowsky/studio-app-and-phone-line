// Small UI helpers shared by all screens.
window.ui = (() => {
  // el('button', { class: 'btn', onclick: fn }, 'text', childEl, ...)
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    // A date field accepts a 5- or 6-digit year unless it has bounds; keep every date to 4 digits.
    if (tag === 'input' && attrs && attrs.type === 'date') attrs = { ...attrs, min: attrs.min || '2000-01-01', max: attrs.max || '2099-12-31' };
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else if (k === 'class') node.className = v;
      // via CSSOM: the page's security policy blocks inline style attributes
      else if (k === 'style') node.style.cssText = v;
      else node.setAttribute(k, v === true ? '' : v);
    }
    // A date typed that is not a real date (00/00/0000) leaves the field showing it while its value
    // is empty, and no 'input' event says so: the form would keep the date it had before. On
    // leaving the field, clear it and tell the form, so saving says the date is missing.
    if (tag === 'input' && attrs && attrs.type === 'date') {
      node.addEventListener('blur', () => {
        if (!node.validity.badInput) return;
        node.value = '';
        node.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  // Numbers, phones, dates and amounts must not flip inside RTL text.
  function bdi(text) {
    return el('bdi', { dir: 'ltr' }, text);
  }

  let toastTimer;
  function toast(message) {
    const box = document.getElementById('toast');
    box.textContent = message;
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (box.hidden = true), 4000);
  }

  // confirm({ message, confirmLabel, danger }) -> Promise<boolean>
  function confirm({ message, confirmLabel, danger = false }) {
    return new Promise((resolve) => {
      const root = document.getElementById('modal-root');
      const close = (result) => {
        document.removeEventListener('keydown', onKey);
        root.replaceChildren();
        resolve(result);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') close(false);
      };
      const okBtn = el('button', { class: danger ? 'btn btn-danger' : 'btn btn-primary', type: 'button', onclick: () => close(true) }, confirmLabel);
      const dialog = el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
        el('p', { class: 'modal-message' }, message),
        el('div', { class: 'modal-actions' },
          okBtn,
          el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => close(false) }, t('common.cancel')),
        ),
      );
      root.replaceChildren(el('div', { class: 'modal-backdrop' }, dialog));
      document.addEventListener('keydown', onKey);
      okBtn.focus();
    });
  }

  // choose({ message, options: [{ value, label, kind: 'primary' | 'secondary' | 'danger' }] })
  // -> Promise<value>. Escape resolves to null. Like confirm, for more than two answers.
  function choose({ message, options }) {
    return new Promise((resolve) => {
      const root = document.getElementById('modal-root');
      const close = (result) => {
        document.removeEventListener('keydown', onKey);
        root.replaceChildren();
        resolve(result);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') close(null);
      };
      const buttons = options.map((o) => el('button', {
        class: o.kind === 'danger' ? 'btn btn-danger-outline btn-secondary' : o.kind === 'primary' ? 'btn btn-primary' : 'btn btn-secondary',
        type: 'button', onclick: () => close(o.value),
      }, o.label));
      root.replaceChildren(el('div', { class: 'modal-backdrop' },
        el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
          el('p', { class: 'modal-message' }, message),
          el('div', { class: 'modal-actions modal-actions-wrap' }, ...buttons))));
      document.addEventListener('keydown', onKey);
      buttons[0].focus();
    });
  }

  // Persistent message at the top of the screen. kind: 'warning' | 'danger' | 'info'
  function banner({ message, kind = 'warning', actionLabel, onAction, dismissLabel, onDismiss }) {
    const node = el('div', { class: `banner banner-${kind}`, role: kind === 'danger' ? 'alert' : 'status' },
      el('span', { class: 'banner-text' }, message),
    );
    const actions = el('div', { class: 'banner-actions' });
    if (actionLabel) actions.append(el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: onAction }, actionLabel));
    if (dismissLabel) actions.append(el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { if (onDismiss) onDismiss(); node.remove(); } }, dismissLabel));
    if (actions.childNodes.length) node.append(actions);
    return node;
  }

  return { el, bdi, toast, confirm, choose, banner };
})();
