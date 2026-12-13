// Tastatur-Eingaben über Win32 SendInput (koffi-FFI, keine nativen Builds nötig).
const koffi = require('koffi');

const user32 = koffi.load('user32.dll');
const KEYBDINPUT = koffi.struct('KEYBDINPUT', { wVk: 'uint16', wScan: 'uint16', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr' });
const MOUSEINPUT = koffi.struct('MOUSEINPUT', { dx: 'int32', dy: 'int32', mouseData: 'uint32', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr' });
const INPUT = koffi.struct('INPUT', { type: 'uint32', u: koffi.union('INPUT_U', { mi: MOUSEINPUT, ki: KEYBDINPUT }) });
const SendInput = user32.func('uint32 __stdcall SendInput(uint32 cInputs, INPUT *pInputs, int cbSize)');

const KEYUP = 0x2, UNICODE = 0x4, EXTENDED = 0x1;
const VK = {
  ctrl: 0x11, strg: 0x11, shift: 0x10, alt: 0x12, win: 0x5b, enter: 0x0d, esc: 0x1b, tab: 0x09, space: 0x20,
  backspace: 0x08, del: 0x2e, entf: 0x2e, ins: 0x2d, home: 0x24, end: 0x23, pgup: 0x21, pgdn: 0x22,
  left: 0x25, up: 0x26, right: 0x27, down: 0x28, print: 0x2c, druck: 0x2c, pause: 0x13,
  playpause: 0xb3, next: 0xb0, prev: 0xb1, stop: 0xb2, mute: 0xad, voldown: 0xae, volup: 0xaf,
};
const EXT = new Set([0x2e, 0x2d, 0x24, 0x23, 0x21, 0x22, 0x25, 0x26, 0x27, 0x28, 0x5b, 0xb3, 0xb0, 0xb1, 0xb2, 0xad, 0xae, 0xaf]);

function vkOf(name) {
  const n = name.trim().toLowerCase();
  if (VK[n]) return VK[n];
  if (/^f([1-9]|1\d|2[0-4])$/.test(n)) return 0x6f + Number(n.slice(1));
  if (/^[a-z0-9]$/.test(n)) return n.toUpperCase().charCodeAt(0);
  throw new Error(`Unbekannte Taste: ${name}`);
}

const key = (vk, up) => ({ type: 1, u: { ki: { wVk: vk, wScan: 0, dwFlags: (up ? KEYUP : 0) | (EXT.has(vk) ? EXTENDED : 0), time: 0, dwExtraInfo: 0 } } });

function send(inputs) {
  const sent = SendInput(inputs.length, inputs, koffi.sizeof(INPUT));
  if (sent !== inputs.length) throw new Error('SendInput wurde blockiert (z. B. durch ein Admin-Fenster im Vordergrund)');
}

/** "Win+Shift+S" → alle drücken, rückwärts loslassen */
function hotkey(combo) {
  const vks = combo.split('+').map(vkOf);
  send([...vks.map(v => key(v, false)), ...vks.reverse().map(v => key(v, true))]);
}

/** Beliebigen Text (auch Umlaute/Emoji) tippen */
function type(text) {
  const inputs = [];
  for (const ch of text) for (const unit of ch.split('')) {
    const c = unit.charCodeAt(0);
    for (const up of [false, true]) inputs.push({ type: 1, u: { ki: { wVk: 0, wScan: c, dwFlags: UNICODE | (up ? KEYUP : 0), time: 0, dwExtraInfo: 0 } } });
  }
  send(inputs);
}

module.exports = { hotkey, type, vkOf };
