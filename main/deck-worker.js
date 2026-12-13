// Gerätetreiber für alle Stream-Deck-Modelle über @elgato-stream-deck/node (nutzt node-hid HIDAsync), läuft als Worker-Thread.
// Das Profil hat ein festes 8×4-Raster (Taste = Zeile·8 + Spalte); kleinere Geräte zeigen den Ausschnitt oben links.
const { parentPort } = require('node:worker_threads');
const { listStreamDecks, openStreamDeck } = require('@elgato-stream-deck/node');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const COLS = 8, ROWS = 4;
let deck = null, opening = false, brightness = 70;
let buttons = new Map(); // Profil-Taste → Button-Control des Geräts
const images = new Map(); // Profil-Taste → PNG, wird nach Reconnect erneut gesendet

const profileKey = c => c.row * COLS + c.column;

async function sendImage(key) {
  const c = buttons.get(key), png = images.get(key);
  if (!deck || !c || !png || c.feedbackType !== 'lcd') return;
  const { width, height } = c.pixelSize, cv = createCanvas(width, height), ctx = cv.getContext('2d');
  ctx.drawImage(await loadImage(png), 0, 0, width, height);
  await deck.fillKeyBuffer(c.index, ctx.getImageData(0, 0, width, height).data, { format: 'rgba' });
}

function lost(e) {
  if (!deck) return;
  const d = deck; deck = null; buttons = new Map();
  d.close().catch(() => {});
  parentPort.postMessage({ type: 'disconnected', error: String(e?.message || e) });
}

async function open() {
  if (deck || opening) return;
  opening = true;
  try {
    const [info] = await listStreamDecks();
    if (!info) return;
    const d = await openStreamDeck(info.path);
    const own = d.CONTROLS.filter(c => c.type === 'button' && c.row < ROWS && c.column < COLS);
    buttons = new Map(own.map(c => [profileKey(c), c]));
    d.on('down', c => { if (c.type === 'button') parentPort.postMessage({ type: 'down', key: profileKey(c) }); });
    d.on('up', c => { if (c.type === 'button') parentPort.postMessage({ type: 'up', key: profileKey(c) }); });
    d.on('error', lost);
    deck = d;
    await d.clearPanel().catch(() => {});
    await d.setBrightness(brightness).catch(() => {});
    for (const k of images.keys()) await sendImage(k);
    const [firmware, serial] = await Promise.all([d.getFirmwareVersion().catch(() => '?'), d.getSerialNumber().catch(() => '')]);
    parentPort.postMessage({ type: 'connected', model: d.PRODUCT_NAME, firmware, serial,
      cols: Math.max(1, ...own.map(c => c.column + 1)), rows: Math.max(1, ...own.map(c => c.row + 1)) });
  } catch (e) { lost(e); } finally { opening = false; }
}

parentPort.on('message', async msg => {
  try {
    if (msg.type === 'image') { images.set(msg.key, Buffer.from(msg.png)); await sendImage(msg.key); }
    else if (msg.type === 'brightness') { brightness = msg.value; await deck?.setBrightness(brightness); }
    else if (msg.type === 'stop') { await deck?.close().catch(() => {}); process.exit(0); }
  } catch (e) { lost(e); }
});

open(); setInterval(open, 1500); // auch Hotplug: solange kein Gerät offen ist, wird gesucht
