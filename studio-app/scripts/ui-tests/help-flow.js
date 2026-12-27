// Run inside the app page (dev screenshot mode):
//   npx electron . --shot --screen=help --exec=scripts/ui-tests/help-flow.js
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const results = [];
  const check = (cond, label) => {
    if (!cond) throw new Error('FAILED: ' + label);
    results.push('ok ' + label);
  };
  const topics = helpContent.he;
  check($$('.help-topic').length === topics.length, 'every topic is listed');
  check($('.help-article h2').textContent === topics[0].title, 'opens on the first topic');
  // A topic from the list
  const phone = topics.find((x) => x.id === 'phone');
  $$('.help-topic').find((b) => b.textContent === phone.title).click();
  await wait(50);
  check($('.help-article h2').textContent === phone.title && $('.help-topic.is-active').textContent === phone.title, 'a topic opens and is marked');
  check($$('.help-key-row').length === 10, 'the 10 keys of her menu');
  // Next / previous
  const i = topics.indexOf(phone);
  $$('.help-pager .btn').pop().click();
  await wait(50);
  check($('.help-article h2').textContent === topics[i + 1].title, '"next" opens the next topic');
  $$('.help-pager .btn')[0].click();
  await wait(50);
  check($('.help-article h2').textContent === phone.title, '"previous" goes back');
  return results.join(' | ');
})();
