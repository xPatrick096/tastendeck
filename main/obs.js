// OBS Studio über obs-websocket v5 (in OBS ab 28 eingebaut). Port/Passwort werden aus der OBS-Konfiguration gelesen.
const { EventEmitter } = require('node:events');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const CONFIG = path.join(process.env.APPDATA || '', 'obs-studio', 'plugin_config', 'obs-websocket', 'config.json');
const sha = s => crypto.createHash('sha256').update(s).digest('base64');

class OBS extends EventEmitter {
  constructor() {
    super();
    this.online = false; this.scene = null; this.scenes = []; this.inputs = [];
    this.stream = { active: false, timecode: null }; this.record = { active: false, paused: false, timecode: null };
    this.muted = {}; this.virtualcam = false; this.pending = new Map(); this.nextId = 1;
  }

  config() {
    try { const c = JSON.parse(fs.readFileSync(CONFIG, 'utf8')); return { enabled: !!c.server_enabled, port: c.server_port || 4455, password: c.auth_required ? c.server_password : '' }; }
    catch { return { enabled: false, port: 4455, password: '' }; }
  }

  start() { this.connect(); this.ticker = setInterval(() => this.tick(), 1000); }
  stop() { this.stopped = true; clearInterval(this.ticker); clearTimeout(this.retry); try { this.ws?.close(); } catch {} }

  connect() {
    if (this.stopped) return;
    const { port, password } = this.config();
    const ws = new WebSocket(`ws://127.0.0.1:${port}`, 'obswebsocket.json');
    this.ws = ws;
    ws.onmessage = ev => this.onMessage(JSON.parse(ev.data), password);
    ws.onerror = () => {};
    ws.onclose = () => {
      const was = this.online; this.online = false;
      for (const p of this.pending.values()) p.reject(new Error('OBS-Verbindung getrennt'));
      this.pending.clear();
      if (was) this.emit('change');
      this.retry = setTimeout(() => this.connect(), 4000);
    };
  }

  onMessage(m, password) {
    if (m.op === 0) { // Hello
      const d = { rpcVersion: 1, eventSubscriptions: 0x7ff };
      if (m.d.authentication) d.authentication = sha(sha(password + m.d.authentication.salt) + m.d.authentication.challenge);
      this.ws.send(JSON.stringify({ op: 1, d }));
    } else if (m.op === 2) { this.online = true; this.refresh(); } // Identified
    else if (m.op === 7) { // RequestResponse
      const p = this.pending.get(m.d.requestId); if (!p) return;
      this.pending.delete(m.d.requestId);
      m.d.requestStatus.result ? p.resolve(m.d.responseData || {}) : p.reject(new Error(`OBS: ${m.d.requestStatus.comment || m.d.requestStatus.code}`));
    } else if (m.op === 5) this.onEvent(m.d.eventType, m.d.eventData || {});
  }

  onEvent(type, d) {
    if (type === 'CurrentProgramSceneChanged') this.scene = d.sceneName;
    else if (type === 'SceneListChanged' || /^Input(Created|Removed|NameChanged)$/.test(type) || type === 'SceneNameChanged') return void this.refresh();
    else if (type === 'StreamStateChanged') { this.stream.active = d.outputActive; if (!d.outputActive) this.stream.timecode = null; }
    else if (type === 'RecordStateChanged') { this.record.active = d.outputActive; this.record.paused = d.outputState === 'OBS_WEBSOCKET_OUTPUT_PAUSED'; if (!d.outputActive) this.record.timecode = null; }
    else if (type === 'InputMuteStateChanged') this.muted[d.inputName] = d.inputMuted;
    else if (type === 'VirtualcamStateChanged') this.virtualcam = d.outputActive;
    else if (type === 'ExitStarted') { this.online = false; }
    else return;
    this.emit('change');
  }

  request(requestType, requestData) {
    if (!this.online) return Promise.reject(new Error('OBS nicht verbunden (OBS starten, WebSocket-Server an)'));
    const requestId = String(this.nextId++);
    return new Promise((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject });
      this.ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
      setTimeout(() => { if (this.pending.delete(requestId)) reject(new Error('OBS antwortet nicht')); }, 5000);
    });
  }

  async refresh() {
    try {
      const [sl, il, st, rec, vc] = await Promise.all([this.request('GetSceneList'), this.request('GetInputList'), this.request('GetStreamStatus'), this.request('GetRecordStatus'), this.request('GetVirtualCamStatus').catch(() => ({}))]);
      this.scene = sl.currentProgramSceneName;
      this.scenes = (sl.scenes || []).sort((a, b) => b.sceneIndex - a.sceneIndex).map(s => s.sceneName);
      this.inputs = (il.inputs || []).map(i => i.inputName);
      const mutes = await Promise.all(this.inputs.map(n => this.request('GetInputMute', { inputName: n }).then(r => [n, r.inputMuted]).catch(() => null)));
      this.muted = Object.fromEntries(mutes.filter(Boolean));
      this.stream = { active: st.outputActive, timecode: st.outputActive ? st.outputTimecode : null };
      this.record = { active: rec.outputActive, paused: !!rec.outputPaused, timecode: rec.outputActive ? rec.outputTimecode : null };
      this.virtualcam = !!vc.outputActive;
      this.emit('change');
    } catch (e) { console.warn('OBS refresh:', e.message); }
  }

  // Laufzeit für Stream/Aufnahme jede Sekunde nachziehen
  async tick() {
    if (!this.online || !(this.stream.active || this.record.active)) return;
    try {
      if (this.stream.active) this.stream.timecode = (await this.request('GetStreamStatus')).outputTimecode;
      if (this.record.active) this.record.timecode = (await this.request('GetRecordStatus')).outputTimecode;
      this.emit('change');
    } catch {}
  }

  status() { const c = this.config(); return { online: this.online, enabled: c.enabled, port: c.port, scenes: this.scenes, inputs: this.inputs }; }
}

const shortTime = tc => (tc ? tc.replace(/\.\d+$/, '').replace(/^00:/, '') : '');

module.exports = { OBS, shortTime };
