// TastenDeck – Hauptprozess: Gerät, Aktionen, Zustände, Editor-Fenster, Tray.
const { app, BrowserWindow, Tray, Menu, ipcMain, dialog, nativeImage } = require('electron');
const path = require('node:path');
const crypto = require('node:crypto');
const { Worker } = require('node:worker_threads');
const store = require('./store');
const { drawKey } = require('./render');
const actions = require('./actions');
const { GoXLR, INSTALLED: GOXLR_INSTALLED } = require('./goxlr');
const { Homeserver } = require('./homeserver');
const { Spotify } = require('./spotify');
const { OBS } = require('./obs');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }

// Log nach %APPDATA%\tastendeck\deck.log (App läuft meist ohne Konsole)
{
  const fs = require('node:fs');
  const logFile = path.join(app.getPath('userData'), 'deck.log');
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  if (fs.existsSync(logFile) && fs.statSync(logFile).size > 2e6) fs.renameSync(logFile, logFile + '.1');
  for (const level of ['log', 'warn', 'error']) {
    const orig = console[level].bind(console);
    console[level] = (...a) => { orig(...a); fs.appendFileSync(logFile, `${new Date().toISOString()} ${level.toUpperCase()} ${a.map(x => x instanceof Error ? x.stack : typeof x === 'string' ? x : JSON.stringify(x)).join(' ')}\n`); };
  }
  process.on('uncaughtException', e => console.error('uncaught', e));
  process.on('unhandledRejection', e => console.error('unhandled', e));
}

const KEYS = 32;
let profile, win, tray, worker;
let page = 'start';
const pageStack = [];
const flash = new Map();   // key → { kind: 'ok'|'err'|'confirm', until, msg }
const sentHash = new Map(); // key → Hash des zuletzt ans Gerät gesendeten Bilds
let previews = new Array(KEYS).fill(null);
let device = { connected: false };
let quitting = false;

const goxlr = new GoXLR();
const homeserver = new Homeserver();
const obs = new OBS();

const isFlip = p => (p.kind || (p.id === 'start' ? 'page' : 'folder')) === 'page';
const flipPages = () => profile.pages.filter(isFlip);
const deckApi = {
  flip(step) { const l = flipPages(), i = Math.max(0, l.findIndex(p => p.id === page)); pageStack.length = 0; showPage(l[(i + step + l.length) % l.length].id); },
  flipPos() { const l = flipPages(), i = l.findIndex(p => p.id === page); return { n: i + 1, total: l.length }; },
  openPage(id) { if (!profile.pages.some(p => p.id === id)) throw new Error('Seite gibt es nicht'); pageStack.push(page); showPage(id); },
  back() { showPage(pageStack.pop() || 'start'); },
  brightness(delta) { setBrightness(profile.brightness + delta); },
  getBrightness: () => profile.brightness,
};
const ctx = { goxlr, homeserver, obs, deck: deckApi, spotify: null }; // spotify erst nach app.ready (safeStorage)

// ---------- Rendering ----------
const currentPage = () => profile.pages.find(p => p.id === page) || profile.pages[0];

async function viewFor(index) {
  const key = currentPage().keys[index];
  if (!key) return { empty: true };
  const meta = actions.byId[key.action];
  let view = { title: key.title, icon: key.icon ?? meta?.icon, image: key.image, color: key.color || meta?.color };
  if (!meta) return { ...view, icon: '❓', badge: 'unbekannt', badgeColor: '#f87171' };
  try { if (meta.view) Object.assign(view, stripUndefined(meta.view({ ...key, settings: key.settings || {} }, ctx))); }
  catch (e) { view.badge = '!'; view.badgeColor = '#f87171'; }
  const f = flash.get(index);
  if (f && f.until > Date.now()) {
    if (f.kind === 'ok') Object.assign(view, { badge: '✓', badgeColor: '#4ade80' });
    if (f.kind === 'err') Object.assign(view, { active: true, activeColor: '#b91c1c', badge: '!', badgeColor: '#fecaca' });
    if (f.kind === 'confirm') Object.assign(view, { active: true, activeColor: '#b45309', badge: 'sicher?', badgeColor: '#fde68a' });
  } else if (f) flash.delete(index);
  return view;
}

let rendering = null, renderAgain = false;
async function renderAll() {
  if (rendering) { renderAgain = true; return rendering; }
  rendering = (async () => {
    do {
      renderAgain = false;
      const out = await Promise.all(Array.from({ length: KEYS }, async (_, i) => drawKey(await viewFor(i))));
      out.forEach(({ png, buf }, i) => {
        previews[i] = png;
        const h = crypto.createHash('sha1').update(buf).digest('hex');
        if (sentHash.get(i) !== h) { sentHash.set(i, h); worker?.postMessage({ type: 'image', key: i, png: buf }); }
      });
      win?.webContents.send('previews', { page, images: previews });
    } while (renderAgain);
    rendering = null;
  })();
  return rendering;
}

function showPage(id) { page = id; flash.clear(); renderAll(); win?.webContents.send('page', page); }

function setBrightness(v) {
  profile.brightness = Math.max(5, Math.min(100, Math.round(v)));
  worker?.postMessage({ type: 'brightness', value: profile.brightness });
  store.save(profile); renderAll();
}

function setFlash(index, kind, ms, msg) {
  flash.set(index, { kind, until: Date.now() + ms, msg });
  renderAll(); setTimeout(renderAll, ms + 20);
}

// ---------- Tastendruck ----------
async function press(index) {
  const key = currentPage().keys[index];
  if (!key) return;
  const meta = actions.byId[key.action];
  if (!meta) return setFlash(index, 'err', 1500);
  if (key.confirm && flash.get(index)?.kind !== 'confirm') return setFlash(index, 'confirm', 3000);
  flash.delete(index);
  try {
    await meta.run(meta.release ? key : { ...key, settings: key.settings || {} }, ctx);
    if (!meta.view && !['page', 'back'].includes(meta.id)) setFlash(index, 'ok', 700); else renderAll();
  } catch (e) {
    console.error(`[Taste ${index}] ${meta.name}:`, e.message);
    win?.webContents.send('toast', { kind: 'error', text: `${key.title || meta.name}: ${e.message}` });
    setFlash(index, 'err', 2000);
  }
}

async function release(index) {
  const key = currentPage().keys[index];
  const meta = key && actions.byId[key.action];
  if (!meta?.release) return;
  try { await meta.release(key, ctx); } catch (e) { console.error(`[Taste ${index}] loslassen:`, e.message); }
  renderAll();
}

// ---------- Gerät ----------
function startDevice() {
  worker = new Worker(path.join(__dirname, 'deck-worker.js'));
  worker.postMessage({ type: 'brightness', value: profile.brightness });
  worker.on('message', m => {
    if (m.type === 'down') press(m.key);
    else if (m.type === 'up') release(m.key);
    else if (m.type === 'connected') { device = { connected: true, ...m }; sentHash.clear(); renderAll(); win?.webContents.send('device', device); }
    else if (m.type === 'disconnected') { device = { connected: false }; win?.webContents.send('device', device); }
  });
  worker.on('error', e => console.error('Deck-Worker:', e));
  worker.on('exit', code => { if (!quitting) { console.error('Deck-Worker beendet', code, '→ Neustart'); sentHash.clear(); setTimeout(startDevice, 2000); } });
}

// Live-Tasten (Uhr) einmal pro Sekunde
setInterval(() => {
  if (!profile) return;
  const live = Object.values(currentPage().keys).some(k => actions.byId[k.action]?.live);
  if (live) renderAll();
}, 1000);

// ---------- Fenster & Tray ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 1080, minHeight: 700, show: false, backgroundColor: '#070b14',
    title: 'TastenDeck', icon: trayIcon(64),
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#070b14', symbolColor: '#cbd5e1', height: 44 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  win.loadFile(path.join(__dirname, '..', 'dist', 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) win.show(); });
  // Entwicklung: --snapshot=<pfad.png> speichert nach 4 s ein Fensterbild (Selbstprüfung)
  const snap = process.argv.find(a => a.startsWith('--snapshot='));
  const startPage = process.argv.find(a => a.startsWith('--page='));
  if (startPage) win.webContents.once('did-finish-load', () => showPage(startPage.slice(7)));
  const click = process.argv.find(a => a.startsWith('--click='));
  if (click) setTimeout(() => win.webContents.executeJavaScript(`document.querySelector(${JSON.stringify(click.slice(8))})?.click()`), 2500);
  if (snap) setTimeout(async () => { require('node:fs').writeFileSync(snap.slice(11), (await win.webContents.capturePage()).toPNG()); }, 4000);
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
}

function trayIcon(size = 32) {
  const { createCanvas } = require('@napi-rs/canvas');
  const c = createCanvas(size, size), g = c.getContext('2d'), cell = size / 4;
  g.fillStyle = '#38bdf8';
  for (let y = 0; y < 3; y++) for (let x = 0; x < 4; x++) { if ((x + y) % 3 === 0) g.globalAlpha = 1; else g.globalAlpha = 0.55; g.fillRect(x * cell + 1, y * cell + cell / 2 + 1, cell - 2, cell - 2); }
  return nativeImage.createFromDataURL(c.toDataURL('image/png'));
}

function createTray() {
  tray = new Tray(trayIcon(32));
  tray.setToolTip('TastenDeck');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Editor öffnen', click: () => { win.show(); win.focus(); } },
    { type: 'separator' },
    { label: 'Beenden', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', () => { win.show(); win.focus(); });
}

// ---------- IPC (Editor) ----------
function snapshot() {
  return {
    profile, page, device, previews, catalog: actions.describe(GOXLR_INSTALLED || goxlr.online ? [] : ['GoXLR']),
    goxlr: { enabled: GOXLR_INSTALLED || goxlr.online, online: goxlr.online, profiles: goxlr.profiles() },
    homeserver: { enabled: homeserver.enabled, online: !!homeserver.states, containers: homeserver.containers() },
    spotify: ctx.spotify?.status() || {},
    obs: obs.status(),
    autostart: autostart(),
  };
}

ipcMain.handle('state:get', () => snapshot());
ipcMain.handle('page:show', (_e, id) => { pageStack.length = 0; showPage(id); return snapshot(); });
ipcMain.handle('key:press', (_e, i) => press(Number(i)));
ipcMain.handle('profile:save', (_e, next) => {
  if (!next || !Array.isArray(next.pages) || !next.pages.length) throw new Error('Ungültiges Profil');
  profile = next;
  if (!profile.pages.some(p => p.id === page)) page = profile.pages[0].id;
  store.save(profile);
  worker?.postMessage({ type: 'brightness', value: profile.brightness });
  renderAll();
  return snapshot();
});
ipcMain.handle('dialog:file', async (_e, kind) => {
  const filters = kind === 'image' ? [{ name: 'Bilder', extensions: ['png', 'jpg', 'jpeg', 'svg', 'webp', 'ico'] }] : [{ name: 'Alle', extensions: ['*'] }];
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('spotify:setClientId', (_e, id) => { ctx.spotify.setClientId(String(id).trim()); return snapshot(); });
ipcMain.handle('spotify:login', async () => { await ctx.spotify.login(); return snapshot(); });
ipcMain.handle('spotify:logout', () => { ctx.spotify.logout(); return snapshot(); });
ipcMain.handle('spotify:options', (_e, kind) => (kind === 'devices' ? ctx.spotify.devices() : ctx.spotify.playlists()));

// Autostart: unverpackte App → electron.exe mit App-Ordner als Argument, startet versteckt im Tray
const loginArgs = [app.getAppPath(), '--hidden'];
const autostart = () => app.getLoginItemSettings({ path: process.execPath, args: loginArgs }).openAtLogin;
function setAutostart(on) { app.setLoginItemSettings({ openAtLogin: on, path: process.execPath, args: loginArgs, name: 'TastenDeck' }); }
ipcMain.handle('autostart:set', (_e, on) => { setAutostart(!!on); profile.autostart = !!on; store.save(profile); return snapshot(); });

// ---------- Start ----------
app.whenReady().then(() => {
  app.setAppUserModelId('io.github.xpatrick096.tastendeck');
  profile = store.load();
  if (profile.autostart !== false && !autostart()) setAutostart(true); // Standard: an
  createWindow(); createTray(); startDevice();
  goxlr.on('change', () => { renderAll(); win?.webContents.send('integrations', snapshot()); }); goxlr.start(1000);
  homeserver.on('change', () => { renderAll(); win?.webContents.send('integrations', snapshot()); }); homeserver.start(15000);
  ctx.spotify = new Spotify();
  ctx.spotify.on('change', () => { renderAll(); win?.webContents.send('integrations', snapshot()); });
  ctx.spotify.startLocal(); ctx.spotify.startApi(2500);
  obs.on('change', () => { renderAll(); win?.webContents.send('integrations', snapshot()); }); obs.start();
  renderAll();
});
app.on('second-instance', () => { win?.show(); win?.focus(); });
app.on('before-quit', () => { quitting = true; worker?.postMessage({ type: 'stop' }); goxlr.stop(); homeserver.stop(); ctx.spotify?.stop(); obs.stop(); });
app.on('window-all-closed', e => e.preventDefault?.());

function stripUndefined(o) { return Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== undefined)); }
