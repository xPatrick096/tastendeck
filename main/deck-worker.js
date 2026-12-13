// Gerätetreiber Stream Deck XL v1 (VID 0x0FD9, PID 0x006C), läuft als Worker-Thread.
// Blockierendes readTimeout(), weil node-hid unter Windows keine 'data'-Events liefert (am Gerät geprüft).
const { parentPort, receiveMessageOnPort } = require('node:worker_threads');
const HID = require('node-hid');

const VID = 0x0fd9, PID = 0x006c, KEYS = 32, REPORT = 1024, HEADER = 8;
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

let dev = null;
let brightness = 70;
const images = new Map(); // zuletzt gewünschtes Bild je Taste, wird nach Reconnect erneut gesendet

function writeImage(key, jpg) {
  let page = 0, off = 0;
  while (off < jpg.length) {
    const chunk = jpg.subarray(off, off + REPORT - HEADER);
    off += chunk.length;
    const pkt = Buffer.alloc(REPORT);
    pkt[0] = 0x02; pkt[1] = 0x07; pkt[2] = key; pkt[3] = off >= jpg.length ? 1 : 0;
    pkt.writeUInt16LE(chunk.length, 4); pkt.writeUInt16LE(page++, 6);
    chunk.copy(pkt, HEADER);
    dev.write([...pkt]);
  }
}

function writeBrightness(p) {
  const b = Buffer.alloc(32); b[0] = 0x03; b[1] = 0x08; b[2] = Math.max(0, Math.min(100, p));
  dev.sendFeatureReport([...b]);
}

function handle(msg) {
  if (msg.type === 'image') { images.set(msg.key, Buffer.from(msg.jpg)); if (dev) writeImage(msg.key, images.get(msg.key)); }
  else if (msg.type === 'brightness') { brightness = msg.value; if (dev) writeBrightness(brightness); }
  else if (msg.type === 'stop') { try { dev?.close(); } catch {} process.exit(0); }
}

function open() {
  const info = HID.devices().find(d => d.vendorId === VID && d.productId === PID);
  if (!info) return false;
  dev = new HID.HID(info.path);
  const fw = Buffer.from(dev.getFeatureReport(0x05, 32)).subarray(6).toString('ascii').replace(/\0.*$/s, '');
  const serial = Buffer.from(dev.getFeatureReport(0x06, 32)).subarray(2).toString('ascii').replace(/\0.*$/s, '');
  writeBrightness(brightness);
  for (const [k, jpg] of images) writeImage(k, jpg);
  parentPort.postMessage({ type: 'connected', firmware: fw, serial, model: 'Stream Deck XL' });
  return true;
}

let last = new Array(KEYS).fill(0);
for (;;) {
  let m;
  while ((m = receiveMessageOnPort(parentPort))) handle(m.message);
  try {
    if (!dev && !open()) { sleep(1500); continue; }
    const d = dev.readTimeout(15);
    if (d && d.length >= 4 + KEYS && d[0] === 0x01) {
      const s = d.slice(4, 4 + KEYS);
      for (let i = 0; i < KEYS; i++) if (s[i] !== last[i]) parentPort.postMessage({ type: s[i] ? 'down' : 'up', key: i });
      last = s;
    }
  } catch (e) {
    try { dev?.close(); } catch {}
    if (dev) parentPort.postMessage({ type: 'disconnected', error: e.message });
    dev = null; last = new Array(KEYS).fill(0);
    sleep(1500);
  }
}
