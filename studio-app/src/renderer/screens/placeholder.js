window.Screens = window.Screens || {};
// Screens not built yet fall back to this (currently: settings).

// Shown for screens that are not built yet.
window.Screens.placeholder = {
  render(root) {
    root.append(ui.el('p', { class: 'empty' }, t('placeholder.text')));
  },
};
