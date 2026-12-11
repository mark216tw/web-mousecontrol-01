(() => {
  const { directions, actions, distance, observe } = MousePaging;
  let overlay;

  function element(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    node.append(...children);
    return node;
  }

  function toggle(label, id) {
    const input = element('input', { type: 'checkbox', 'aria-label': label, disabled: '' });
    if (id) input.id = id;
    return [element('label', { class: 'toggle' }, input, element('span', { 'aria-hidden': 'true' })), input];
  }

  function buildSettings(site, onClose) {
    const [masterToggle, masterSwitch] = toggle('啟用滑動翻頁', 'enabled');
    const [siteToggle, siteSwitch] = toggle('在此網站啟用', 'site-enabled');
    siteSwitch.setAttribute('aria-describedby', 'site-name');
    const slider = element('input', { id: 'distance', type: 'range', step: '1', disabled: '' });
    slider.min = distance.min;
    slider.max = distance.max;
    slider.value = distance.default;
    const distanceValue = element('output', { id: 'distance-value', for: slider.id });
    const status = element('div', { id: 'status', role: 'status' });
    const controls = new Map([['enabled', masterSwitch], ['distance', slider]]);
    if (site) controls.set(site, siteSwitch);

    const bindings = element('div', { id: 'bindings' });
    for (const [id, direction] of Object.entries(directions)) {
      const select = element('select', { id: `${id}-action`, disabled: '' });
      for (const [action, label] of Object.entries(actions)) select.add(new Option(label, action));
      select.value = direction.action;
      const [bindingToggle, checkbox] = toggle(`啟用${direction.label}手勢`);
      checkbox.checked = direction.enabled;
      const name = element('label', { class: 'direction', for: select.id },
        element('span', { class: 'arrow', 'aria-hidden': 'true' }, direction.arrow), direction.label);
      bindings.append(element('div', { class: 'binding' }, name, select, bindingToggle));
      controls.set(`${id}:action`, select);
      controls.set(`${id}:enabled`, checkbox);
    }

    const headerActions = element('div', { class: 'header-actions' }, masterToggle);
    if (onClose) {
      const close = element('button', { type: 'button', class: 'close', 'aria-label': '關閉設定', autofocus: '' }, '×');
      close.addEventListener('click', onClose);
      headerActions.append(close);
    }

    const panel = element('div', { class: 'settings' },
      element('header', {}, element('div', {}, element('h1', { id: 'settings-title' }, '滑動翻頁'),
        element('p', {}, '按住右鍵拖曳，放開後執行。')), headerActions),
      element('main', {},
        element('section', { class: 'card site', 'aria-labelledby': 'site-title' },
          element('div', {}, element('h2', { id: 'site-title' }, '在此網站啟用'),
            element('p', { id: 'site-name' }, site ? site.slice('site:'.length) : '目前頁面不支援網站手勢')), siteToggle),
        element('section', { class: 'card bindings', 'aria-labelledby': 'bindings-title' },
          element('h2', { id: 'bindings-title' }, '方向與功能'), bindings),
        element('section', { class: 'card sensitivity', 'aria-label': '手勢距離設定' },
          element('div', { class: 'range-heading' },
            element('label', { for: slider.id }, '最低拖曳距離'), distanceValue), slider)),
      element('footer', {}, '輕按右鍵開啟選單・拖曳中按 ', element('kbd', {}, 'Esc'), ' 取消', status));

    const updateDistance = () => { distanceValue.textContent = `${slider.value} px`; };
    slider.addEventListener('input', updateDistance);
    updateDistance();
    let saved;
    function display(values) {
      for (const [key, control] of controls) {
        if (control.type === 'checkbox') control.checked = values[key] === true;
        else if (String(values[key]) !== control.value) control.value = values[key];
        control.disabled = false;
      }
      updateDistance();
    }

    const unsubscribe = observe(site, (values) => {
      saved = values;
      display(values);
    }, () => { status.textContent = '無法讀取設定，請重新開啟設定面板。'; });

    for (const [key, control] of controls) {
      control.addEventListener('change', async (event) => {
        if (!event.isTrusted) return;
        const value = control.type === 'checkbox' ? control.checked
          : control.type === 'range' ? control.valueAsNumber : control.value;
        status.textContent = '';
        try {
          await chrome.storage.local.set({ [key]: value });
        } catch {
          if (saved) display(saved);
          status.textContent = '無法儲存設定，請再試一次。';
        }
      });
    }
    return { panel, unsubscribe };
  }

  MousePaging.settingsOpen = () => overlay?.dialog.open === true;
  MousePaging.toggleSettings = (site, css) => {
    if (overlay) {
      overlay.close();
      return true;
    }
    if (!document.documentElement) return false;

    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    const host = element('div', { 'data-mouse-paging-settings': '', lang: 'zh-Hant' });
    host.style.cssText = 'all:initial!important;display:block!important;color-scheme:light dark!important';
    const shadow = host.attachShadow({ mode: 'closed' });
    shadow.adoptedStyleSheets = [sheet];
    const dialog = element('dialog', { 'aria-labelledby': 'settings-title' });
    function close() {
      if (overlay?.dialog !== dialog) return;
      overlay = null;
      dialog.close();
      host.remove();
      unsubscribe();
    }
    const { panel, unsubscribe } = buildSettings(site, close);
    dialog.append(panel);
    dialog.addEventListener('close', close);
    dialog.addEventListener('click', (event) => { if (event.target === dialog) close(); });
    shadow.append(dialog);
    document.documentElement.append(host);
    overlay = { dialog, close };
    try {
      dialog.showModal();
      return true;
    } catch {
      close();
      return false;
    }
  };

  if (location.protocol === 'chrome-extension:') {
    const host = new URLSearchParams(location.search).get('host');
    const { panel } = buildSettings(host ? `site:${host}` : null);
    document.body.append(panel);
  }
})();
