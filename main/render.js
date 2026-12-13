// Zeichnet Tastenbilder (96×96). Liefert PNG für die Vorschau und gedrehtes JPEG fürs Gerät.
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const fs = require('node:fs');
const path = require('node:path');
const FA_DIR = path.join(path.dirname(require.resolve('@fortawesome/fontawesome-free/package.json')), 'svgs');

const SIZE = 96;
const imageCache = new Map();
const coverCache = new WeakMap(); // Buffer → dekodiertes Bild

async function image(path) {
  if (!imageCache.has(path)) imageCache.set(path, loadImage(path).catch(() => null));
  return imageCache.get(path);
}

// Font-Awesome-Symbol (wie StreamAwesome): „fa:server“, „fa:brands/spotify“, „fa:regular/heart“
function faIcon(icon) {
  if (!imageCache.has(icon)) {
    const name = icon.slice(3), [set, n] = name.includes('/') ? name.split('/') : ['solid', name];
    imageCache.set(icon, fs.promises.readFile(path.join(FA_DIR, set, `${n}.svg`), 'utf8')
      .then(svg => loadImage(Buffer.from(svg.replaceAll('currentColor', '#f8fafc')))).catch(() => null));
  }
  return imageCache.get(icon);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function fitText(ctx, text, maxW, size, weight = 600) {
  for (let s = size; s >= 9; s--) { ctx.font = `${weight} ${s}px "Segoe UI Variable", "Segoe UI"`; if (ctx.measureText(text).width <= maxW) return s; }
  return 9;
}

/**
 * view: { title, icon, image, color, active, activeColor, badge, value (0..1), subtitle, empty }
 */
async function drawKey(view) {
  const c = createCanvas(SIZE, SIZE), ctx = c.getContext('2d');
  ctx.fillStyle = '#05070b'; ctx.fillRect(0, 0, SIZE, SIZE);
  if (view.empty) return finish(c);

  const base = view.active ? (view.activeColor || '#ef4444') : (view.color || '#1e293b');
  const g = ctx.createLinearGradient(0, 0, 0, SIZE);
  g.addColorStop(0, shade(base, 0.18)); g.addColorStop(1, shade(base, -0.35));
  roundRect(ctx, 2, 2, SIZE - 4, SIZE - 4, 14); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = 1.5; ctx.stroke();

  const hasTitle = !!view.title;
  const iconY = hasTitle ? 40 : 48;
  if (view.cover) {
    // Album-Cover randlos, unten abgedunkelt für den Text
    if (!coverCache.has(view.cover)) coverCache.set(view.cover, loadImage(view.cover).catch(() => null));
    const img = await coverCache.get(view.cover);
    if (img) {
      ctx.save(); roundRect(ctx, 2, 2, SIZE - 4, SIZE - 4, 14); ctx.clip(); ctx.drawImage(img, 2, 2, SIZE - 4, SIZE - 4);
      const sh = ctx.createLinearGradient(0, 40, 0, SIZE); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.85)');
      ctx.fillStyle = sh; ctx.fillRect(0, 0, SIZE, SIZE); ctx.restore();
    }
  } else if (view.image) {
    const img = await image(view.image);
    if (img) { const s = hasTitle ? 50 : 64; ctx.drawImage(img, (SIZE - s) / 2, iconY - s / 2, s, s); }
  } else if (typeof view.icon === 'string' && view.icon.startsWith('fa:')) {
    const img = await faIcon(view.icon);
    if (img) {
      const box = hasTitle ? 38 : 48, f = box / Math.max(img.width, img.height), w = img.width * f, h = img.height * f;
      ctx.drawImage(img, (SIZE - w) / 2, iconY - h / 2, w, h);
    }
  } else if (view.icon) {
    const isGlyph = /^[-]$/.test(view.icon);
    const size = view.icon.length > 3 && !isGlyph ? fitText(ctx, view.icon, 80, 30, 700) : (hasTitle ? 38 : 46);
    ctx.font = isGlyph ? `${size}px "Segoe Fluent Icons"` : `700 ${size}px "Segoe UI Emoji", "Segoe UI Variable"`;
    ctx.fillStyle = '#f8fafc'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(view.icon, SIZE / 2, iconY);
  }

  if (typeof view.value === 'number') {
    const w = SIZE - 24, v = Math.max(0, Math.min(1, view.value));
    roundRect(ctx, 12, 64, w, 5, 2.5); ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fill();
    roundRect(ctx, 12, 64, Math.max(5, w * v), 5, 2.5); ctx.fillStyle = '#38bdf8'; ctx.fill();
  }

  if (hasTitle) {
    const lines = String(view.title).split('\n').slice(0, 2);
    ctx.fillStyle = '#f1f5f9'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    lines.forEach((line, i) => {
      fitText(ctx, line, SIZE - 12, 15);
      ctx.fillText(line, SIZE / 2, (lines.length === 2 ? 74 : 84) + i * 14);
    });
  }

  if (view.badge) {
    ctx.font = '700 11px "Segoe UI Variable", "Segoe UI"';
    const w = ctx.measureText(view.badge).width + 10;
    roundRect(ctx, SIZE - w - 6, 6, w, 16, 8); ctx.fillStyle = view.badgeColor || '#38bdf8'; ctx.fill();
    ctx.fillStyle = '#04111d'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(view.badge, SIZE - w / 2 - 6, 14.5);
  }
  return finish(c);
}

function finish(c) {
  const png = c.toDataURL('image/png');
  // XL v1 erwartet das Bild um 180° gedreht
  const r = createCanvas(SIZE, SIZE), rc = r.getContext('2d');
  rc.translate(SIZE, SIZE); rc.rotate(Math.PI); rc.drawImage(c, 0, 0);
  return { png, jpg: r.encodeSync('jpeg', 92) };
}

function shade(hex, amt) {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  const ch = s => Math.round(Math.max(0, Math.min(255, ((n >> s) & 255) + 255 * amt)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

module.exports = { drawKey, SIZE };
