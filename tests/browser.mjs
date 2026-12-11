import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const extension = fileURLToPath(new URL('../extension', import.meta.url));
const binary = process.env.BROWSER_PATH ||
  join(process.env['ProgramFiles(x86)'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe');
const profile = await mkdtemp(join(process.env.TEST_TEMP || tmpdir(), 'mouse-paging-'));
const server = createServer((_, response) => {
  response.writeHead(200, { 'Content-Type': 'text/html' });
  response.end('<!doctype html><style>body{height:2500px}</style><p>Mouse gesture test</p>');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = spawn(binary, [
  '--headless', '--no-first-run', '--disable-background-networking', '--remote-debugging-port=0',
  `--user-data-dir=${profile}`, `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
  `${origin}/first`
], { stdio: ['ignore', 'ignore', 'pipe'] });
let port;
let launchError;
browser.on('error', (error) => { launchError = error; });
browser.stderr.setEncoding('utf8').on('data', (line) => {
  port ??= line.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1];
});

async function until(check, label) {
  for (let i = 0; i < 100; i++) {
    if (launchError) throw launchError;
    const result = await check();
    if (result) return result;
    await sleep(50);
  }
  throw new Error(`Timed out: ${label}`);
}

const sockets = [];
async function connect(url) {
  const socket = new WebSocket(url);
  sockets.push(socket);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let sequence = 0;
  return (method, params) => new Promise((resolve, reject) => {
    const id = ++sequence;
    function receive(event) {
      const { id: reply, result, error } = JSON.parse(event.data);
      if (reply !== id) return;
      socket.removeEventListener('message', receive);
      if (error) reject(new Error(error.message));
      else resolve(result);
    }
    socket.addEventListener('message', receive);
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(send, expression) {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
  return result.value;
}

try {
  await until(() => port, 'browser startup');
  const list = async () => (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const checkedWorkers = new Set();
  const worker = await until(async () => {
    for (const target of await list()) {
      if (target.type !== 'service_worker' || !target.url.startsWith('chrome-extension:') ||
          !target.url.endsWith('/background.js') || checkedWorkers.has(target.id)) continue;
      checkedWorkers.add(target.id);
      const send = await connect(target.webSocketDebuggerUrl);
      if (await evaluate(send, 'globalThis.chrome?.runtime?.getManifest?.().name') === '滑動翻頁') return target;
    }
  }, 'extension load');
  const target = await until(async () => (await list()).find(({ url }) => url === `${origin}/first`), 'first page');
  const page = await connect(target.webSocketDebuggerUrl);
  const workerSend = await connect(worker.webSocketDebuggerUrl);
  await page('Page.bringToFront');
  const here = (...args) => evaluate(page, ...args);
  const configure = (data) => evaluate(workerSend, `chrome.storage.local.set(${JSON.stringify(data)})`);
  const pathIs = (path) => until(() => here(`location.pathname === '${path}' && document.readyState === 'complete'`), path);
  const tabId = await evaluate(workerSend, 'chrome.tabs.query({active: true, currentWindow: true}).then(([tab]) => tab.id)');
  const openPanel = (path) => evaluate(workerSend, `openSettings({id: ${tabId}, url: ${JSON.stringify(origin + path)}})`);
  const panelVisible = () => here("Boolean(document.querySelector('[data-mouse-paging-settings]'))");
  const inShadow = async (host, expression) => {
    const { root } = await page('DOM.getDocument');
    const { nodeId } = await page('DOM.querySelector', { nodeId: root.nodeId, selector: `[data-mouse-paging-${host}]` });
    if (!nodeId) return;
    const { node } = await page('DOM.describeNode', { nodeId, pierce: true });
    const { object } = await page('DOM.resolveNode', { backendNodeId: node.shadowRoots[0].backendNodeId });
    try {
      const { result, exceptionDetails } = await page('Runtime.callFunctionOn', {
        objectId: object.objectId, functionDeclaration: `function () { return (${expression}); }`, returnByValue: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    } finally {
      await page('Runtime.releaseObject', { objectId: object.objectId });
    }
  };
  const panel = (expression) => inShadow('settings', expression);
  const click = async (x, y) => {
    await page('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
    await page('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  };
  const clickControl = async (selector) => {
    const [x, y] = await panel(`(() => {
      const r = this.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    })()`);
    await click(x, y);
  };
  const escape = async () => {
    await page('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await page('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  };
  const press = () => page('Input.dispatchMouseEvent', { type: 'mousePressed', x: 260, y: 160, button: 'right', buttons: 2, clickCount: 1 });
  const move = (x, y) => page('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons: 2 });
  const release = (x, y) => page('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'right', buttons: 0, clickCount: 1 });
  const drag = async (x, y) => { await press(); await move(x, y); await release(x, y); };
  const trailVisible = () => here("Boolean(document.querySelector('[data-mouse-paging-trail]'))");
  const logMenu = () => here(`
    if (!window.menuEvents) window.addEventListener('contextmenu', e => window.menuEvents.push(e.defaultPrevented));
    window.menuEvents = [];
  `);

  await pathIs('/first');
  assert.equal(await openPanel('/first'), undefined);
  await until(() => panel("this.querySelector('#enabled')?.disabled === false"), 'floating settings panel');
  assert.equal(await panel("this.querySelector('dialog').matches(':modal')"), true);
  assert.equal(await panel("this.activeElement?.getAttribute('aria-label')"), '關閉設定');
  const offset = await panel(`(() => {
    const r = this.querySelector('dialog').getBoundingClientRect();
    return { x: r.x + r.width / 2 - document.documentElement.clientWidth / 2,
      y: r.y + r.height / 2 - document.documentElement.clientHeight / 2 };
  })()`);
  assert.ok(Math.abs(offset.x) <= 1 && Math.abs(offset.y) <= 1,
    `floating settings should be centered; offset: ${JSON.stringify(offset)}`);
  assert.equal(await panel("this.querySelector('#site-name').textContent"), '127.0.0.1');
  assert.equal(await panel("this.querySelector('#site-enabled').disabled"), false);
  await press();
  await move(150, 160);
  assert.equal(await trailVisible(), false);
  await release(150, 160);
  await escape();
  await until(async () => !(await panelVisible()), 'Escape closes settings');
  await openPanel('/first');
  await click(2, 2);
  assert.equal(await panelVisible(), false);
  await openPanel('/first');
  await openPanel('/first');
  assert.equal(await panelVisible(), false);

  await page('Page.navigate', { url: `${origin}/second` });
  await pathIs('/second');
  await logMenu();
  await press();
  assert.equal(await trailVisible(), false);
  await release(260, 160);
  await press();
  await move(256, 157); // Show the trail even before the gesture distance is reached.
  assert.equal(await trailVisible(), true);
  await release(256, 157);
  assert.equal(await trailVisible(), false);
  await drag(165, 65); // Diagonal: no binding.
  await drag(260, 70); // Up is disabled by default.
  assert.deepEqual(await here('window.menuEvents'), [false, false, false, false]);
  assert.equal(await here('location.pathname'), '/second');

  const arrowPaintedAt = (x, y) => inShadow('trail', `(() => {
    const canvas = this.querySelector('canvas');
    return canvas.getContext('2d').getImageData(${x} * devicePixelRatio, ${y} * devicePixelRatio, 1, 1).data[3] > 100;
  })()`);
  await press();
  await move(335, 160);
  await move(334, 163); // Last sample points backward/down, but the arrow should still point right.
  await until(() => arrowPaintedAt(336, 163), 'stable arrow during jitter');
  await move(334, 115);
  await until(() => arrowPaintedAt(334, 112), 'arrow follows a real turn');
  await escape();
  await release(334, 115);
  await logMenu();

  await press();
  await move(150, 160);
  assert.equal(await trailVisible(), true);
  assert.equal(await here('location.pathname'), '/second'); // Nothing is executed before release.
  await escape();
  assert.equal(await trailVisible(), false);
  await move(145, 160);
  assert.equal(await trailVisible(), false);
  await release(150, 160);
  assert.deepEqual(await here('window.menuEvents'), [true]);
  assert.equal(await here('location.pathname'), '/second');

  await drag(150, 160);
  await pathIs('/first');
  await drag(370, 160);
  await pathIs('/second');

  await configure({ distance: 120, 'left:action': 'bottom' });
  await sleep(100);
  await drag(150, 160);
  assert.equal(await here('window.scrollY'), 0);
  await logMenu();
  await drag(115, 160);
  await until(() => here('window.scrollY > 0'), 'remapped scroll action');
  assert.deepEqual(await here('window.menuEvents'), [true]);

  for (const key of ['site:127.0.0.1', 'enabled', 'left:enabled']) {
    await configure({ [key]: false });
    await sleep(100);
    await here('window.scrollTo(0, 0); window.menuEvents = [];');
    await drag(115, 160);
    assert.equal(await here('window.scrollY'), 0);
    assert.deepEqual(await here('window.menuEvents'), [false]);
    await configure({ [key]: true });
  }

  await openPanel('/second');
  await until(() => panel("this.querySelector('#enabled')?.disabled === false"), 'settings reopened');
  assert.equal(await panel("this.querySelectorAll('.binding').length"), 4);
  assert.equal(await panel("this.querySelector('#distance').value"), '120');
  await clickControl('#enabled');
  await until(() => evaluate(workerSend, 'chrome.storage.local.get("enabled").then(result => result.enabled === false)'), 'settings save');
  await clickControl('.close');
  assert.equal(await panelVisible(), false);

  const fallback = await evaluate(workerSend, `openSettings({id: ${tabId}, url: 'about:blank'})`);
  assert.equal(fallback.type, 'popup');
  const popupUrl = worker.url.replace(/background\.js$/, 'popup.html');
  const popup = await until(async () => (await list()).find(({ url }) => url === popupUrl), 'fallback settings window');
  const fallbackPage = await connect(popup.webSocketDebuggerUrl);
  await until(() => evaluate(fallbackPage, "document.querySelector('#enabled')?.disabled === false"), 'fallback controls');
  assert.equal(await evaluate(fallbackPage, "document.querySelector('#site-enabled').disabled"), true);
  console.log('Passed: stable trail arrow, floating settings, restricted-page fallback, history, context menu, Escape, direction, remapping and saved settings.');
} finally {
  for (const socket of sockets) socket.close();
  server.close();
  if (browser.pid && browser.exitCode == null) {
    browser.kill();
    await new Promise((resolve) => browser.once('exit', resolve));
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
