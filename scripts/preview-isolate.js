// Runs first in every test version. All versions share one origin with the published game, and so one localStorage:
// here each gets its own part of it. It is added while building, so it also covers branches that know nothing about it.
(() => {
  const path = /^.*\/preview\/[^/]+\//.exec(location.pathname)?.[0];
  if (!path) return;
  // Not separated, so not available: a branch that starts using it has to add it here first.
  Object.defineProperty(window, 'indexedDB', { value: undefined });
  const real = window.localStorage;
  const keys = () => Object.keys(real).filter((key) => key.startsWith(path));
  const own = {
    getItem: (key) => real.getItem(path + key),
    setItem: (key, value) => real.setItem(path + key, value),
    removeItem: (key) => real.removeItem(path + key),
    clear: () => keys().forEach((key) => real.removeItem(key)),
    key: (index) => keys()[index]?.slice(path.length) ?? null,
    get length() {
      return keys().length;
    },
  };
  Object.defineProperty(window, 'localStorage', { value: Object.freeze(own) });
})();
