// Optionaler Homeserver (Docker + Pterodactyl) über den Helfer extras/homeserver/deck.sh (ssh <host> deck …).
// Aktiv nur mit %APPDATA%\tastendeck\homeserver.json, siehe extras/homeserver/homeserver.example.json
const { EventEmitter } = require('node:events');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

function loadConfig() {
  try { return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'homeserver.json'), 'utf8')); } catch { return null; }
}
const config = loadConfig();
const GAMES = config?.games || {};
// Bewusst gestoppte Container (und die Gameserver) zählen nicht als Störung
const IGNORE = new Set([...(config?.ignore || []), ...Object.values(GAMES).map(g => g.uuid)]);

function ssh(args, timeout = 20000) {
  return new Promise((resolve, reject) => execFile('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', config.host, 'deck', ...args],
    { timeout, windowsHide: true }, (err, out, errOut) => err ? reject(new Error((errOut || err.message).trim())) : resolve(out)));
}

class Homeserver extends EventEmitter {
  constructor() { super(); this.enabled = !!config?.host; this.states = null; this.error = null; }

  start(intervalMs = 15000) {
    if (!this.enabled) return;
    this.poll = async () => {
      try {
        const out = await ssh(['states']);
        this.states = Object.fromEntries(out.trim().split('\n').map(l => l.trim().split(/\s+/)));
        this.error = null;
      } catch (e) { this.states = null; this.error = e.message; }
      this.emit('change');
    };
    this.poll(); this.timer = setInterval(this.poll, intervalMs);
  }
  stop() { clearInterval(this.timer); }
  need() { if (!this.enabled) throw new Error('Homeserver nicht eingerichtet (homeserver.json)'); }

  summary() {
    if (!this.states) return { ok: false, offline: true, down: [] };
    const down = Object.entries(this.states).filter(([n, s]) => s !== 'running' && !IGNORE.has(n)).map(([n]) => n);
    return { ok: down.length === 0, offline: false, down, total: Object.keys(this.states).length };
  }
  running(name) { return this.states?.[name] === 'running'; }
  containers() { return Object.keys(this.states || {}).filter(n => !/^[0-9a-f]{8}-/.test(n)).sort(); }

  async gameToggle(game) {
    this.need(); const g = GAMES[game]; if (!g) throw new Error(`Unbekannter Gameserver: ${game}`);
    await ssh(['ptero', String(g.id), 'toggle', g.uuid]);
    setTimeout(() => this.poll(), 4000);
  }
  async restart(container) {
    this.need(); if (!/^[\w.-]+$/.test(container)) throw new Error('Ungültiger Containername');
    await ssh(['restart', container], 60000);
    setTimeout(() => this.poll(), 1500);
  }
}

module.exports = { Homeserver, GAMES, ENABLED: !!config?.host };
