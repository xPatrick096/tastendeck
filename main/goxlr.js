// GoXLR über die lokale HTTP-API von GoXLR Utility (http://localhost:14564).
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');

// Ohne installierte GoXLR Utility blendet die App alles GoXLR-Spezifische aus (Startprofil, Aktionsliste, Statusanzeige)
const INSTALLED = fs.existsSync(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'GoXLR Utility'));

const BASE = 'http://localhost:14564/api';

class GoXLR extends EventEmitter {
  constructor() { super(); this.status = null; this.serial = null; this.online = false; }

  start(intervalMs = 1000) {
    const poll = async () => {
      try {
        const r = await fetch(`${BASE}/get-devices`, { signal: AbortSignal.timeout(1500) });
        const d = await r.json();
        this.serial = Object.keys(d.mixers || {})[0] || null;
        const next = { mixer: this.serial ? d.mixers[this.serial] : null, files: d.files };
        const changed = JSON.stringify(slim(next)) !== JSON.stringify(slim(this.status));
        this.status = next;
        if (!this.online || changed) { this.online = true; this.emit('change'); }
      } catch {
        if (this.online) { this.online = false; this.status = null; this.emit('change'); }
      }
    };
    this.poll = poll; poll(); this.timer = setInterval(poll, intervalMs);
  }

  stop() { clearInterval(this.timer); }

  async command(cmd) {
    if (!this.serial) throw new Error('GoXLR nicht verbunden (läuft GoXLR Utility?)');
    const r = await fetch(`${BASE}/command`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Command: [this.serial, cmd] }), signal: AbortSignal.timeout(3000),
    });
    const text = await r.text();
    if (!r.ok || /error/i.test(text)) throw new Error(`GoXLR: ${text.slice(0, 200)}`);
    setTimeout(() => this.poll?.(), 150); // Zustand sofort nachziehen
    return text;
  }

  // --- Zustände für die Tasten ---
  fader(letter) { return this.status?.mixer?.fader_status?.[letter] || null; }
  volume(channel) { return this.status?.mixer?.levels?.volumes?.[channel]; }
  cough() { return this.status?.mixer?.cough_button || null; }
  profile() { return this.status?.mixer?.profile_name || null; }
  route(input, output) { return this.status?.mixer?.router?.[input]?.[output]; }
  effects() { return this.status?.mixer?.effects || null; }
  fxEnabled() { return !!this.status?.mixer?.effects?.is_enabled; }
  profiles() { return this.status?.files?.profiles || []; }
  micProfiles() { return this.status?.files?.mic_profiles || []; }
}

// Pegelmeter etc. ändern sich ständig → nur tastenrelevante Felder vergleichen
function slim(s) {
  const m = s?.mixer;
  return m ? [m.fader_status, m.levels?.volumes, m.cough_button, m.profile_name, m.mic_profile_name, m.effects?.is_enabled, m.effects?.active_preset, m.effects?.preset_names, m.effects?.current, m.router] : null;
}

module.exports = { GoXLR, INSTALLED };
