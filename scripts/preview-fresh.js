// GitHub Pages lets the phone keep a page for ten minutes. The published game has a service worker that asks for the
// current page anyway; a test version has none, so it checks here and loads itself again when it is out of date.
(async () => {
  const entry = /assets\/index-[\w-]+\.js/;
  try {
    const current = (await (await fetch(location.href, { cache: 'no-cache' })).text()).match(entry)?.[0];
    const running = document.querySelector('script[type="module"][src]')?.getAttribute('src').match(entry)?.[0];
    const key = `${location.pathname}reloaded-for`;
    if (!running || !current || current === running || sessionStorage.getItem(key) === current) return;
    sessionStorage.setItem(key, current);
    location.reload();
  } catch {
    // Offline or private browsing: play what is here.
  }
})();
