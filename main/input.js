// Tastatur-Eingaben über Win32 SendInput (koffi-FFI, keine nativen Builds nötig).
const koffi = require('koffi');

const user32 = koffi.load('user32.dll');
const KEYBDINPUT = koffi.struct('KEYBDINPUT', { wVk: 'uint16', wScan: 'uint16', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr' });
const MOUSEINPUT = koffi.struct('MOUSEINPUT', { dx: 'int32', dy: 'int32', mouseData: 'uint32', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr' });
const INPUT = koffi.struct('INPUT', { type: 'uint32', u: koffi.union('INPUT_U', { mi: MOUSEINPUT, ki: KEYBDINPUT }) });
const SendInput = user32.func('uint32 __stdcall SendInput(uint32 cInputs, INPUT *pInputs, int cbSize)');
const MapVirtualKeyW = user32.func('uint32 __stdcall MapVirtualKeyW(uint32 uCode, uint32 uMapType)');
const VkKeyScanW = user32.func('int16 __stdcall VkKeyScanW(uint16 ch)');

const KEYUP = 0x2, UNICODE = 0x4, EXTENDED = 0x1, SCANCODE = 0x8;
const VK = {
  ctrl: 0x11, strg: 0x11, shift: 0x10, alt: 0x12, win: 0x5b, enter: 0x0d, esc: 0x1b, tab: 0x09, space: 0x20,
  backspace: 0x08, del: 0x2e, entf: 0x2e, ins: 0x2d, home: 0x24, end: 0x23, pgup: 0x21, pgdn: 0x22,
  left: 0x25, up: 0x26, right: 0x27, down: 0x28, print: 0x2c, druck: 0x2c, pause: 0x13,
  playpause: 0xb3, next: 0xb0, prev: 0xb1, stop: 0xb2, mute: 0xad, voldown: 0xae, volup: 0xaf,
  'num*': 0x6a, 'num+': 0x6b, 'num-': 0x6d, 'num,': 0x6e, 'num/': 0x6f, numlock: 0x90, scrolllock: 0x91, rollen: 0x91, capslock: 0x14,
  plus: 0xbb, minus: 0xbd,
};
const MEDIA = new Set([0xb3, 0xb0, 0xb1, 0xb2, 0xad, 0xae, 0xaf]);
const EXT = new Set([0x2e, 0x2d, 0x24, 0x23, 0x21, 0x22, 0x25, 0x26, 0x27, 0x28, 0x5b, 0x6f, 0xb3, 0xb0, 0xb1, 0xb2, 0xad, 0xae, 0xaf]);

function vkOf(name) {
  const n = name.trim().toLowerCase();
  if (VK[n]) return VK[n];
  if (/^f([1-9]|1\d|2[0-4])$/.test(n)) return 0x6f + Number(n.slice(1));
  if (/^num[0-9]$/.test(n)) return 0x60 + Number(n.slice(3));
  if (/^[a-z0-9]$/.test(n)) return n.toUpperCase().charCodeAt(0);
  if ([...n].length === 1) { const r = VkKeyScanW(n.codePointAt(0)); if (r !== -1) return r & 0xff; } // ö, ä, ü, #, ., ; … nach aktuellem Layout
  throw new Error(`Unbekannte Taste: ${name}`);
}

// Mit Hardware-Scancode senden, sonst sehen Spiele (DirectInput/Raw Input, z. B. ETS2) die Taste nicht.
// Medientasten haben keinen Scancode → dort weiter per virtuellem Tastencode.
function key(vk, up) {
  const sc = MapVirtualKeyW(vk, 4) & 0xffff; // MAPVK_VK_TO_VSC_EX: 0xE0xx = erweiterte Taste
  const ext = EXT.has(vk) || (sc >> 8) === 0xe0;
  const ki = sc && !MEDIA.has(vk)
    ? { wVk: 0, wScan: sc & 0xff, dwFlags: SCANCODE | (up ? KEYUP : 0) | (ext ? EXTENDED : 0) }
    : { wVk: vk, wScan: 0, dwFlags: (up ? KEYUP : 0) | (ext ? EXTENDED : 0) };
  return { type: 1, u: { ki: { ...ki, time: 0, dwExtraInfo: 0 } } };
}

function send(inputs) {
  const sent = SendInput(inputs.length, inputs, koffi.sizeof(INPUT));
  if (sent !== inputs.length) throw new Error('SendInput wurde blockiert (z. B. durch ein Admin-Fenster im Vordergrund)');
}

const parse = combo => combo.split(/\+(?!$)/).map(vkOf); // „Ctrl++“ = Strg und Plus
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** "Win+Shift+S" → alle drücken, kurz halten (Spiele fragen die Tastatur nur alle paar ms ab), rückwärts loslassen */
async function hotkey(combo, holdMs = 50) {
  const vks = parse(combo);
  send(vks.map(v => key(v, false)));
  await sleep(holdMs);
  send([...vks].reverse().map(v => key(v, true)));
}
/** Für „solange gedrückt halten“ (z. B. Hupe) */
function down(combo) { send(parse(combo).map(v => key(v, false))); }
function up(combo) { send(parse(combo).reverse().map(v => key(v, true))); }

/** Beliebigen Text (auch Umlaute/Emoji) tippen */
function type(text) {
  const inputs = [];
  for (const ch of text) for (const unit of ch.split('')) {
    const c = unit.charCodeAt(0);
    for (const up of [false, true]) inputs.push({ type: 1, u: { ki: { wVk: 0, wScan: c, dwFlags: UNICODE | (up ? KEYUP : 0), time: 0, dwExtraInfo: 0 } } });
  }
  send(inputs);
}

module.exports = { hotkey, down, up, type, vkOf };
