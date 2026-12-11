(() => {
  const directions = {
    left: { arrow: '←', label: '向左', enabled: true, action: 'back' },
    right: { arrow: '→', label: '向右', enabled: true, action: 'forward' },
    up: { arrow: '↑', label: '向上', enabled: false, action: 'top' },
    down: { arrow: '↓', label: '向下', enabled: false, action: 'bottom' }
  };
  const actions = {
    back: '返回上一頁', forward: '前往下一頁', top: '捲動到頁首', bottom: '捲動到頁尾',
    previousTab: '切換到上一個分頁', nextTab: '切換到下一個分頁',
    reload: '重新整理', newTab: '開啟新分頁'
  };
  const distance = { min: 20, max: 200, default: 60 };

  function siteKey(url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return `site:${parsed.hostname}`;
      }
    } catch { /* No eligible URL, e.g. a new tab. */ }
    return null;
  }

  function defaults(site) {
    const values = { enabled: true, distance: distance.default };
    for (const [id, entry] of Object.entries(directions)) {
      values[`${id}:enabled`] = entry.enabled;
      values[`${id}:action`] = entry.action;
    }
    if (site) values[site] = true;
    return values;
  }

  function directionFor(dx, dy, minimum) {
    const x = Math.abs(dx);
    const y = Math.abs(dy);
    if (Math.max(x, y) < minimum) return null;
    if (x >= y * 1.5) return dx < 0 ? 'left' : 'right';
    if (y >= x * 1.5) return dy < 0 ? 'up' : 'down';
    return null;
  }

  // Subscribe before loading so an open page or popup stays current across changes.
  function observe(site, onValues, onError = console.error) {
    const baseline = defaults(site);
    const changed = {};
    let values;
    let active = true;
    function onChange(changes, area) {
      if (area !== 'local') return;
      let relevant = false;
      for (const [key, entry] of Object.entries(changes)) {
        if (!Object.hasOwn(baseline, key)) continue;
        (values ?? changed)[key] = entry.newValue ?? baseline[key];
        relevant = true;
      }
      if (values && relevant) onValues(values);
    }
    chrome.storage.onChanged.addListener(onChange);
    chrome.storage.local.get(baseline).then((saved) => {
      if (!active) return;
      values = { ...saved, ...changed };
      onValues(values);
    }, (error) => { if (active) onError(error); });
    return () => {
      active = false;
      chrome.storage.onChanged.removeListener(onChange);
    };
  }

  globalThis.MousePaging = { directions, actions, distance, siteKey, directionFor, observe };
})();
