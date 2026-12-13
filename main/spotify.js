// Spotify: Stufe 1 = Windows-Medieninfo (ohne Konto), Stufe 2 = Web-API (PKCE-Login, Premium für Steuerung).
const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { app, shell, safeStorage } = require('electron');

const PORT = 8971;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing user-library-read user-library-modify playlist-read-private playlist-read-collaborative';
const API = 'https://api.spotify.com/v1';

class Spotify extends EventEmitter {
  constructor() {
    super();
    this.local = null;      // Windows-Medieninfo
    this.player = null;     // Web-API /me/player
    this.liked = null;
    this.cover = null;      // { url, buf }
    this.auth = this.loadAuth();
  }

  // ---------- Stufe 1: Windows-Mediensteuerung ----------
  startLocal() {
    const ps = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'nowplaying.ps1').replace('app.asar', 'app.asar.unpacked'), '-ParentPid', String(process.pid)], { windowsHide: true });
    this.localProc = ps;
    let buf = '';
    ps.stdout.on('data', d => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        try { const m = JSON.parse(line); if (m.error) console.warn('Medieninfo:', m.error); else { this.local = m; this.emit('change'); } } catch {}
      }
    });
    ps.on('exit', code => { if (!this.stopped) { console.warn('Medieninfo-Helfer beendet', code); setTimeout(() => this.startLocal(), 5000); } });
  }

  // ---------- Stufe 2: Web-API ----------
  authFile() { return path.join(app.getPath('userData'), 'spotify.json'); }
  loadAuth() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.authFile(), 'utf8'));
      if (raw.refresh) raw.refresh = safeStorage.decryptString(Buffer.from(raw.refresh, 'base64'));
      return raw;
    } catch { return {}; }
  }
  saveAuth() {
    const out = { ...this.auth, access: undefined, expires: undefined };
    if (out.refresh) out.refresh = safeStorage.encryptString(out.refresh).toString('base64');
    fs.writeFileSync(this.authFile(), JSON.stringify(out, null, 2));
  }
  get loggedIn() { return !!this.auth.refresh; }
  status() {
    return { clientId: this.auth.clientId || '', loggedIn: this.loggedIn, user: this.auth.user || null, redirect: REDIRECT, local: !!this.local?.app };
  }
  setClientId(id) {
    if (!/^[0-9a-f]{32}$/i.test(id || '')) throw new Error('Client-ID muss 32 Hex-Zeichen haben');
    this.auth = { clientId: id }; this.saveAuth(); this.emit('change');
  }
  logout() { this.auth = { clientId: this.auth.clientId }; this.player = null; this.saveAuth(); this.emit('change'); }

  login() {
    if (!this.auth.clientId) throw new Error('Erst Client-ID eintragen');
    const verifier = crypto.randomBytes(48).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const state = crypto.randomBytes(12).toString('hex');
    return new Promise((resolve, reject) => {
      const srv = http.createServer(async (req, res) => {
        const u = new URL(req.url, REDIRECT);
        if (u.pathname !== '/callback') { res.writeHead(404).end(); return; }
        const done = (ok, msg) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<body style="font-family:Segoe UI;background:#070b14;color:#e2e8f0;display:grid;place-items:center;height:100vh"><h2>${ok ? '✅' : '❌'} ${msg}</h2></body>`); srv.close(); };
        if (u.searchParams.get('state') !== state) { done(false, 'Ungültige Anfrage'); return reject(new Error('State stimmt nicht')); }
        if (u.searchParams.get('error')) { done(false, `Abgebrochen: ${u.searchParams.get('error')}`); return reject(new Error(u.searchParams.get('error'))); }
        try {
          await this.token({ grant_type: 'authorization_code', code: u.searchParams.get('code'), redirect_uri: REDIRECT, code_verifier: verifier });
          const me = await this.api('GET', '/me');
          this.auth.user = me.display_name || me.id; this.auth.product = me.product; this.saveAuth();
          done(true, 'Spotify verbunden – du kannst dieses Fenster schließen.');
          this.emit('change'); resolve(this.status());
        } catch (e) { done(false, e.message); reject(e); }
      });
      srv.on('error', reject);
      srv.listen(PORT, '127.0.0.1', () => {
        const q = new URLSearchParams({ client_id: this.auth.clientId, response_type: 'code', redirect_uri: REDIRECT, code_challenge_method: 'S256', code_challenge: challenge, scope: SCOPES, state });
        shell.openExternal(`https://accounts.spotify.com/authorize?${q}`);
      });
      setTimeout(() => { srv.close(); reject(new Error('Login-Zeit abgelaufen')); }, 5 * 60 * 1000).unref();
    });
  }

  async token(params) {
    const r = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: this.auth.clientId, ...params }), signal: AbortSignal.timeout(8000),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(`Spotify-Login: ${j.error_description || j.error}`);
    this.auth.access = j.access_token; this.auth.expires = Date.now() + (j.expires_in - 60) * 1000;
    if (j.refresh_token) { this.auth.refresh = j.refresh_token; this.saveAuth(); }
  }

  async api(method, url, body) {
    if (!this.loggedIn) throw new Error('Spotify nicht angemeldet (Einstellungen → Spotify)');
    if (!this.auth.access || Date.now() > this.auth.expires) await this.token({ grant_type: 'refresh_token', refresh_token: this.auth.refresh });
    const r = await fetch(API + url, {
      method, headers: { Authorization: `Bearer ${this.auth.access}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000),
    });
    if (r.status === 204 || r.status === 202) return null;
    const text = await r.text();
    // Manche Endpunkte (z. B. /me/player/next) antworten mit 200 und einer Klartext-ID statt JSON
    let j = null; try { j = text ? JSON.parse(text) : null; } catch { j = r.ok ? text : null; }
    if (!r.ok) {
      const reason = j?.error?.reason === 'PREMIUM_REQUIRED' ? 'Spotify Premium nötig' : j?.error?.reason === 'NO_ACTIVE_DEVICE' ? 'Kein aktives Spotify-Gerät – Spotify einmal abspielen' : j?.error?.message || r.status;
      throw new Error(`Spotify: ${reason}`);
    }
    return j;
  }

  startApi(intervalMs = 2500) {
    this.pollApi = async () => {
      if (!this.loggedIn) return;
      try {
        const p = await this.api('GET', '/me/player?additional_types=episode');
        const prevId = this.player?.item?.id;
        this.player = p;
        const id = p?.item?.id;
        if (id && id !== prevId) {
          this.liked = await this.isSaved(p.item.uri).catch(() => null);
          const img = (p.item.album?.images || p.item.images || [])[1] || (p.item.album?.images || [])[0];
          if (img && img.url !== this.cover?.url) {
            const buf = Buffer.from(await (await fetch(img.url, { signal: AbortSignal.timeout(8000) })).arrayBuffer());
            this.cover = { url: img.url, buf };
          }
        }
        this.emit('change');
      } catch (e) { console.warn(e.message); }
    };
    this.pollApi(); this.timer = setInterval(this.pollApi, intervalMs);
  }
  refreshSoon() { setTimeout(() => this.pollApi?.(), 300); }

  stop() { this.stopped = true; clearInterval(this.timer); this.localProc?.kill(); }

  // ---------- Zustand für Tasten ----------
  nowPlaying() {
    const it = this.player?.item;
    if (it) return { title: it.name, artist: (it.artists || []).map(a => a.name).join(', ') || it.show?.name, playing: !!this.player.is_playing, cover: this.cover?.buf, source: 'api' };
    if (this.local?.app) return { title: this.local.title, artist: this.local.artist, playing: this.local.status === 'Playing', source: 'local' };
    return null;
  }

  // ---------- Befehle ----------
  async playPause() { const playing = this.nowPlaying()?.playing; await this.api('PUT', `/me/player/${playing ? 'pause' : 'play'}`); this.refreshSoon(); }
  async next() { await this.api('POST', '/me/player/next'); this.refreshSoon(); }
  async prev() { await this.api('POST', '/me/player/previous'); this.refreshSoon(); }
  async shuffle() { await this.api('PUT', `/me/player/shuffle?state=${!this.player?.shuffle_state}`); this.refreshSoon(); }
  async repeat() { const order = ['off', 'context', 'track']; const next = order[(order.indexOf(this.player?.repeat_state || 'off') + 1) % 3]; await this.api('PUT', `/me/player/repeat?state=${next}`); this.refreshSoon(); }
  async like() {
    if (!this.loggedIn) throw new Error('Spotify nicht angemeldet (Einstellungen → Spotify)');
    const id = this.player?.item?.id; if (!id) throw new Error('Kein Titel aktiv');
    const uri = this.player.item.uri;
    // Seit Feb. 2026 im Dev-Modus nur noch /me/library (URIs); /me/tracks gibt 403
    try { await this.api(this.liked ? 'DELETE' : 'PUT', `/me/library?uris=${encodeURIComponent(uri)}`); }
    catch (e) { if (!/404|Not Found/i.test(e.message)) throw e; await this.api(this.liked ? 'DELETE' : 'PUT', `/me/tracks?ids=${id}`); }
    this.liked = !this.liked; this.emit('change');
  }
  async isSaved(uri) {
    try { return !!(await this.api('GET', `/me/library/contains?uris=${encodeURIComponent(uri)}`))?.[0]; }
    catch { return !!(await this.api('GET', `/me/tracks/contains?ids=${uri.split(':').pop()}`))?.[0]; }
  }
  async volume(delta) {
    const v = this.player?.device?.volume_percent; if (v == null) throw new Error('Gerät ohne Lautstärkeregelung');
    await this.api('PUT', `/me/player/volume?volume_percent=${Math.max(0, Math.min(100, v + delta))}`); this.refreshSoon();
  }
  async playContext(uri) {
    const m = String(uri).match(/(playlist|album|artist|show)[/:]([A-Za-z0-9]{22})/);
    if (!m) throw new Error('Playlist-Link oder URI erwartet');
    await this.api('PUT', '/me/player/play', { context_uri: `spotify:${m[1]}:${m[2]}` }); this.refreshSoon();
  }
  async playlists() { const j = await this.api('GET', '/me/playlists?limit=50'); return (j?.items || []).filter(Boolean).map(p => ({ value: p.uri, label: p.name })); }
  async devices() { const j = await this.api('GET', '/me/player/devices'); return (j?.devices || []).map(d => ({ value: d.id, label: `${d.name} (${d.type})` })); }
  async transfer(id) { await this.api('PUT', '/me/player', { device_ids: [id], play: true }); this.refreshSoon(); }
}

module.exports = { Spotify, REDIRECT };
