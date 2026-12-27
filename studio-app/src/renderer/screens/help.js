window.Screens = window.Screens || {};

// Help: short, plain instructions for the teacher, offline.
// Topics on the side, grouped; one topic at a time on the page, with "next / previous" at the end.
// The text is in help-content.js (both languages, same structure).
window.Screens.help = (() => {
  const { el } = ui;
  const view = { topic: 'start' };

  function onEnter() {
    // Keep the topic she was reading (coming back to Help opens it again).
  }

  const topicsNow = () => helpContent[i18n.lang === 'en' ? 'en' : 'he'];

  function block(b) {
    if (b.p) return el('p', { class: 'help-p' }, b.p);
    if (b.h) return el('h3', { class: 'help-h' }, b.h);
    if (b.note) return el('div', { class: 'help-note' }, b.note);
    if (b.steps) {
      return el('ol', { class: 'help-steps' }, ...b.steps.map((text, i) => el('li', {},
        el('span', { class: 'help-num', 'aria-hidden': 'true' }, String(i + 1)), el('span', {}, text))));
    }
    if (b.list) return el('ul', { class: 'help-list' }, ...b.list.map((text) => el('li', {}, text)));
    if (b.keys) {
      return el('div', { class: 'help-keys' }, ...b.keys.map(([key, text]) => el('div', { class: 'help-key-row' },
        el('span', { class: 'help-key', dir: 'ltr' }, key), el('span', {}, text))));
    }
    return null;
  }

  function render(root, ctx) {
    const topics = topicsNow();
    const i = Math.max(0, topics.findIndex((x) => x.id === view.topic));
    const topic = topics[i];
    const open = (id) => {
      view.topic = id;
      ctx.rerender();
      const scroller = document.getElementById('scroll');
      if (scroller) scroller.scrollTop = 0;
    };

    const index = el('nav', { class: 'help-index', 'aria-label': t('help.topics') },
      ...helpContent.GROUPS.map((g) => el('div', { class: 'help-group' },
        el('div', { class: 'help-group-title' }, t('help.group.' + g)),
        ...topics.filter((x) => x.group === g).map((x) => el('button', {
          class: 'help-topic' + (x.id === topic.id ? ' is-active' : ''), type: 'button',
          'aria-current': x.id === topic.id ? 'true' : null, onclick: () => open(x.id),
        }, x.title)))));

    const prev = topics[i - 1];
    const next = topics[i + 1];
    const article = el('article', { class: 'help-article' },
      el('h2', {}, topic.title),
      topic.intro && el('p', { class: 'help-intro' }, topic.intro),
      ...topic.blocks.map(block),
      el('div', { class: 'help-pager' },
        prev ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => open(prev.id) }, t('help.prev', { title: prev.title })) : el('span'),
        next && el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => open(next.id) }, t('help.next', { title: next.title }))));

    root.append(el('div', { class: 'help' }, index, article));
  }

  return {
    onEnter,
    render,
    // Screenshots: --view=topic:phone
    devView(name, ctx) {
      if (name.startsWith('topic:')) { view.topic = name.slice(6); ctx.rerender(); }
    },
  };
})();
