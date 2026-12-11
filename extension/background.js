importScripts('settings.js');

async function openSettings(tab) {
  const site = MousePaging.siteKey(tab.url);
  if (tab.id != null && site) {
    try {
      const css = await (await fetch(chrome.runtime.getURL('popup.css'))).text();
      const handled = await chrome.tabs.sendMessage(tab.id, { type: 'mouse-paging:settings', css }, { frameId: 0 });
      if (handled) return;
    } catch { /* Restricted pages or tabs that have not been refreshed yet. */ }
  }
  const url = new URL(chrome.runtime.getURL('popup.html'));
  if (site) url.searchParams.set('host', site.slice('site:'.length));
  return chrome.windows.create({ url: url.href, type: 'popup', width: 400, height: 540 });
}

chrome.action.onClicked.addListener((tab) => { openSettings(tab).catch(console.error); });

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== 'mouse-paging:action' || sender.tab?.id == null) return;
  runAction(message.action, sender.tab).then(respond, () => respond('執行失敗'));
  return true;
});

async function runAction(action, tab) {
  switch (action) {
    case 'back':
    case 'forward':
      try {
        if (action === 'back') await chrome.tabs.goBack(tab.id);
        else await chrome.tabs.goForward(tab.id);
      } catch (error) {
        if (/history/i.test(error.message)) return action === 'back' ? '無上一頁' : '無下一頁';
        throw error;
      }
      break;
    case 'reload':
      await chrome.tabs.reload(tab.id);
      break;
    case 'newTab':
      await chrome.tabs.create({ windowId: tab.windowId, index: tab.index + 1, openerTabId: tab.id });
      break;
    case 'previousTab':
    case 'nextTab': {
      const tabs = await chrome.tabs.query({ windowId: tab.windowId });
      tabs.sort((a, b) => a.index - b.index);
      const index = tabs.findIndex((entry) => entry.id === tab.id);
      if (index < 0 || tabs.length < 2) return '沒有其他分頁';
      const step = action === 'previousTab' ? -1 : 1;
      await chrome.tabs.update(tabs[(index + step + tabs.length) % tabs.length].id, { active: true });
      break;
    }
    default:
      return '無法辨識此功能';
  }
  return null;
}
