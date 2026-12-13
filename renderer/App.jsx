import { useEffect, useMemo, useRef, useState } from 'react';

// Profil-Raster ist immer 8×4 (Taste = Zeile·8 + Spalte); angezeigt wird der Ausschnitt des angeschlossenen Modells
const COLS = 8, ROWS = 4;
const dims = d => (d?.connected && d.cols ? { cols: Math.min(COLS, d.cols), rows: Math.min(ROWS, d.rows) } : { cols: COLS, rows: ROWS });
const visibleKeys = d => { const { cols, rows } = dims(d); return Array.from({ length: rows * cols }, (_, j) => Math.floor(j / cols) * COLS + j % cols); };
const SWATCHES = ['#1e293b', '#334155', '#0c4a6e', '#1e3a8a', '#3b0764', '#701a75', '#7f1d1d', '#7c2d12', '#713f12', '#14532d', '#134e4a', '#0f172a'];
const EMOJIS = ['fa:camera', 'fa:copy', 'fa:paste', 'fa:rotate-left', 'fa:microphone', 'fa:volume-xmark', 'fa:music', 'fa:gamepad', 'fa:comments', 'fa:desktop', 'fa:globe', 'fa:folder', 'fa:rocket', 'fa:terminal', 'fa:sun', 'fa:circle-half-stroke', 'fa:compact-disc', 'fa:print', 'fa:brands/spotify', 'fa:folder-open', 'fa:code-branch', 'fa:server', 'fa:rotate', 'fa:cat', 'fa:vault', 'fa:gauge-high', 'fa:images', 'fa:file-lines', 'fa:moon', 'fa:wand-magic-sparkles', 'fa:play', 'fa:forward-step', 'fa:backward-step', 'fa:volume-high', 'fa:volume-low', 'fa:star', 'fa:heart', 'fa:check', 'fa:bolt', 'fa:fire'];
// „fa:name“ / „fa:brands/name“ als Font-Awesome-Glyphe, alles andere (Emoji, Text) unverändert
function Icon({ icon }) {
  if (typeof icon !== 'string' || !icon.startsWith('fa:')) return icon;
  const [set, n] = icon.includes('/') ? icon.slice(3).split('/') : ['solid', icon.slice(3)];
  return <i className={`fa-${set} fa-${n}`} />;
}
const newKey = a => ({ action: a.id, title: a.name, settings: { ...(a.defaults?.settings || {}) }, ...(a.defaults?.confirm ? { confirm: true } : {}) });
const uid = () => Math.random().toString(36).slice(2, 8);
const isFlip = p => (p.kind || (p.id === 'start' ? 'page' : 'folder')) === 'page';
// Blätter-Tasten in der untersten Reihe des Geräts (XL: 24 / 28 / 31)
const nav = d => { const { cols, rows } = dims(d), b = (rows - 1) * COLS;
  return { [b]: { action: 'page.prev', title: '', settings: {} }, [b + Math.floor(cols / 2)]: { action: 'page.indicator', title: '', settings: {} }, [b + cols - 1]: { action: 'page.next', title: '', settings: {} } }; };

export default function App() {
  const [s, setS] = useState(null);
  const [sel, setSel] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [settings, setSettings] = useState(false);
  const saveTimer = useRef();

  useEffect(() => {
    window.deck.getState().then(setS);
    const offs = [
      window.deck.onPreviews(({ page, images }) => setS(p => p && { ...p, previews: images, page })),
      window.deck.onPage(page => { setS(p => p && { ...p, page }); setSel(null); }),
      window.deck.onDevice(device => setS(p => p && { ...p, device })),
      window.deck.onIntegrations(n => setS(p => p && { ...p, goxlr: n.goxlr, homeserver: n.homeserver, spotify: n.spotify, obs: n.obs })),
      window.deck.onToast(t => toast(t.text, t.kind)),
    ];
    return () => offs.forEach(f => f());
  }, []);

  const toast = (text, kind = 'info') => {
    const id = uid(); setToasts(t => [...t, { id, text, kind }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4500);
  };

  const catalog = s?.catalog || [];
  const byId = useMemo(() => Object.fromEntries(catalog.map(a => [a.id, a])), [catalog]);
  if (!s) return <div className="loading">Lade …</div>;

  const page = s.profile.pages.find(p => p.id === s.page) || s.profile.pages[0];

  // Profil ändern → sofort lokal, gebündelt speichern (Main rendert neu)
  const update = mutate => setS(prev => {
    const profile = structuredClone(prev.profile);
    mutate(profile, profile.pages.find(p => p.id === prev.page));
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => window.deck.saveProfile(profile).catch(e => toast(e.message, 'error')), 150);
    return { ...prev, profile };
  });

  const placeAction = (index, actionId) => {
    const a = byId[actionId];
    update((_p, pg) => { pg.keys[index] = newKey(a); });
    setSel(index);
  };
  // Taste auf andere Seite verschieben: erster freier Platz (Taste 0 bleibt für „Zurück“ frei)
  const moveToPage = (from, targetId) => {
    const target = s.profile.pages.find(p => p.id === targetId);
    const free = visibleKeys(s.device).find(i => i > 0 && !target.keys[i]);
    if (free === undefined) return toast(`Seite „${target.name}“ ist voll`, 'error');
    update(p => { const src = p.pages.find(x => x.id === s.page), dst = p.pages.find(x => x.id === targetId); dst.keys[free] = src.keys[from]; delete src.keys[from]; });
    setSel(null); toast(`Nach „${target.name}“ verschoben (Taste ${free + 1})`);
  };
  const moveKey = (from, to) => update((_p, pg) => { const a = pg.keys[from], b = pg.keys[to]; delete pg.keys[from]; delete pg.keys[to]; if (a) pg.keys[to] = a; if (b) pg.keys[from] = b; });

  return (
    <div className="app">
      <TopBar s={s} onSettings={() => setSettings(true)} />
      {settings && <Settings s={s} setS={setS} toast={toast} onClose={() => setSettings(false)} />}
      <aside className="side">
        <Pages s={s} update={update} onShow={id => window.deck.showPage(id).then(setS)} onDropKey={moveToPage} />
        <Palette catalog={catalog} />
      </aside>
      <main className="stage">
        <div className="stage-head">
          <div>
            <h1>{page.name}</h1>
            <p>Aktion aus der Liste auf eine Taste ziehen · Tasten per Drag &amp; Drop tauschen · Klick zum Bearbeiten</p>
          </div>
          <label className="bright">🔆
            <input type="range" min="5" max="100" value={s.profile.brightness} onChange={e => update(p => { p.brightness = Number(e.target.value); })} />
            <span>{s.profile.brightness}%</span>
          </label>
        </div>
        <Deck s={s} page={page} sel={sel} setSel={setSel} placeAction={placeAction} moveKey={moveKey} />
      </main>
      <Inspector key={`${s.page}-${sel}`} s={s} page={page} index={sel} byId={byId} catalog={catalog} update={update} toast={toast} moveToPage={moveToPage} />
      <div className="toasts">{toasts.map(t => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}</div>
    </div>
  );
}

function TopBar({ s, onSettings }) {
  const d = s.device;
  return (
    <header className="top">
      <div className="brand"><span className="logo">▦</span> Tasten<b>Deck</b></div>
      <div className="pills">
        <Pill ok={d.connected} label={d.connected ? `${d.model} · FW ${d.firmware}` : 'Stream Deck nicht verbunden'} />
        {s.goxlr.enabled && <Pill ok={s.goxlr.online} label={s.goxlr.online ? 'GoXLR verbunden' : 'GoXLR offline'} />}
        {s.homeserver.enabled && <Pill ok={s.homeserver.online} label={s.homeserver.online ? 'Homeserver' : 'Homeserver offline'} />}
        <Pill ok={s.obs.online} label={s.obs.online ? 'OBS verbunden' : 'OBS aus'} />
        <button className={`pill click ${s.spotify.loggedIn ? 'ok' : s.spotify.local ? 'warn' : 'bad'}`} onClick={onSettings} title="Spotify-Einstellungen"><i />{s.spotify.loggedIn ? `Spotify · ${s.spotify.user}` : 'Spotify anmelden …'}</button>
        <button className="gear" title="Einstellungen" onClick={onSettings}>⚙ Einstellungen</button>
      </div>
    </header>
  );
}
const Pill = ({ ok, label }) => <span className={`pill ${ok ? 'ok' : 'bad'}`}><i />{label}</span>;

function Pages({ s, update, onShow, onDropKey }) {
  const [edit, setEdit] = useState(null), [over, setOver] = useState(null);
  const add = kind => update(p => {
    const keys = kind === 'page' ? nav(s.device) : { 0: { action: 'back', title: 'Zurück', settings: {} } };
    p.pages.push({ id: uid(), kind, name: kind === 'page' ? `Seite ${p.pages.filter(isFlip).length + 1}` : 'Neuer Ordner', keys });
  });
  const item = (pg, label) => (
    <li key={pg.id} className={`${pg.id === s.page ? 'on' : ''} ${over === pg.id ? 'drop' : ''}`} onClick={() => onShow(pg.id)}
      onDragOver={e => { if (pg.id !== s.page && e.dataTransfer.types.includes('key')) { e.preventDefault(); setOver(pg.id); } }}
      onDragLeave={() => setOver(null)}
      onDrop={e => { e.preventDefault(); setOver(null); const k = e.dataTransfer.getData('key'); if (k !== '') onDropKey(Number(k), pg.id); }}>
      <b className="nr"><Icon icon={label} /></b>
      {edit === pg.id
        ? <input autoFocus defaultValue={pg.name} onClick={e => e.stopPropagation()} onBlur={e => { const v = e.target.value.trim() || pg.name; update(p => { p.pages.find(x => x.id === pg.id).name = v; }); setEdit(null); }} onKeyDown={e => e.key === 'Enter' && e.target.blur()} />
        : <span onDoubleClick={e => { e.stopPropagation(); setEdit(pg.id); }}>{pg.name}</span>}
      <em>{Object.keys(pg.keys).length}</em>
      {pg.id !== 'start' && <button className="x" title="Löschen" onClick={e => { e.stopPropagation(); if (confirm(`„${pg.name}“ löschen?`)) update(p => { p.pages = p.pages.filter(x => x.id !== pg.id); }); }}>×</button>}
    </li>
  );
  const pages = s.profile.pages.filter(isFlip), folders = s.profile.pages.filter(p => !isFlip(p));
  return (
    <section className="panel">
      <div className="panel-head"><h2>Seiten</h2><button className="icon-btn" title="Neue Seite zum Blättern (leer, mit ◀ ▶)" onClick={() => add('page')}>＋</button></div>
      <ul className="pages">{pages.map((pg, i) => item(pg, i + 1))}</ul>
      <div className="panel-head sub"><h2>Ordner</h2><button className="icon-btn" title="Neuer Ordner (mit Zurück-Taste)" onClick={() => add('folder')}>＋</button></div>
      <ul className="pages">{folders.map(pg => item(pg, 'fa:folder'))}</ul>
    </section>
  );
}

function Palette({ catalog }) {
  const [q, setQ] = useState('');
  const groups = {};
  for (const a of catalog) if (!q || a.name.toLowerCase().includes(q.toLowerCase())) (groups[a.group] ||= []).push(a);
  return (
    <section className="panel grow">
      <div className="panel-head"><h2>Aktionen</h2></div>
      <input className="search" placeholder="Suchen …" value={q} onChange={e => setQ(e.target.value)} />
      <div className="palette">
        {Object.entries(groups).map(([g, list]) => (
          <div key={g}>
            <h3>{g}</h3>
            {list.map(a => (
              <div key={a.id} className="action" draggable onDragStart={e => { e.dataTransfer.setData('action', a.id); e.dataTransfer.effectAllowed = 'copy'; }}>
                <span className="a-icon" style={{ background: a.color }}><Icon icon={a.icon || 'fa:clock'} /></span>{a.name}
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

function Deck({ s, page, sel, setSel, placeAction, moveKey }) {
  const [over, setOver] = useState(null);
  return (
    <div className="device">
      <div className="grid" style={{ gridTemplateColumns: `repeat(${dims(s.device).cols}, 1fr)` }}>
        {visibleKeys(s.device).map(i => {
          const has = !!page.keys[i];
          return (
            <button key={i} className={`key ${sel === i ? 'sel' : ''} ${over === i ? 'over' : ''} ${has ? '' : 'empty'}`}
              draggable={has}
              onClick={() => setSel(i)}
              onDragStart={e => { e.dataTransfer.setData('key', String(i)); e.dataTransfer.effectAllowed = 'move'; }}
              onDragOver={e => { e.preventDefault(); setOver(i); }}
              onDragLeave={() => setOver(null)}
              onDrop={e => { e.preventDefault(); setOver(null); const a = e.dataTransfer.getData('action'), k = e.dataTransfer.getData('key');
                if (a) placeAction(i, a); else if (k !== '' && Number(k) !== i) { moveKey(Number(k), i); setSel(i); } }}>
              {s.previews[i] && <img src={s.previews[i]} alt="" draggable={false} />}
              {!has && <span className="plus">＋</span>}
            </button>
          );
        })}
      </div>
      <div className="device-label">{(s.device.connected ? s.device.model : 'Stream Deck').toUpperCase()}</div>
    </div>
  );
}

function Inspector({ s, page, index, byId, catalog, update, toast, moveToPage }) {
  if (index == null) return <aside className="inspector empty-insp"><div><div className="big">⌨️</div><p>Wähle eine Taste aus,<br />um sie zu bearbeiten.</p></div></aside>;
  const key = page.keys[index];
  const set = patch => update((_p, pg) => { pg.keys[index] = { ...pg.keys[index], ...patch }; });
  const setSetting = (k, v) => update((_p, pg) => { pg.keys[index] = { ...pg.keys[index], settings: { ...(pg.keys[index].settings || {}), [k]: v } }; });

  if (!key) return (
    <aside className="inspector">
      <h2>Taste {index + 1}</h2>
      <p className="muted">Leer. Wähle eine Aktion:</p>
      <select className="full" value="" onChange={e => { const a = byId[e.target.value]; update((_p, pg) => { pg.keys[index] = newKey(a); }); }}>
        <option value="" disabled>Aktion wählen …</option>
        {groupOptions(catalog)}
      </select>
    </aside>
  );

  const meta = byId[key.action];
  return (
    <aside className="inspector">
      <div className="insp-head">
        <img src={s.previews[index]} alt="" />
        <div><h2>{key.title?.replace('\n', ' ') || meta?.name || 'Taste'}</h2><span className="muted">Taste {index + 1} · {meta?.group}</span></div>
      </div>

      <Field label="Aktion">
        <select value={key.action} onChange={e => { const a = byId[e.target.value]; set({ action: a.id, settings: { ...(a.defaults?.settings || {}) } }); }}>{groupOptions(catalog)}</select>
      </Field>

      {(meta?.fields || []).map(f => (
        <Field key={f.key} label={f.label}>
          <SettingInput f={f} value={key.settings?.[f.key] ?? ''} onChange={v => setSetting(f.key, v)} s={s} />
        </Field>
      ))}

      <Field label="Titel (Enter = 2. Zeile)">
        <textarea rows={2} value={key.title || ''} onChange={e => set({ title: e.target.value.split('\n').slice(0, 2).join('\n') })} />
      </Field>

      <Field label="Symbol">
        <div className="row">
          <input className="emoji-in" value={key.icon ?? ''} placeholder={meta?.icon} onChange={e => set({ icon: e.target.value })} />
          <button onClick={async () => { const p = await window.deck.pickFile('image'); if (p) set({ image: p }); }}>Bild …</button>
          {key.image && <button onClick={() => set({ image: undefined })}>Bild entfernen</button>}
        </div>
        <div className="emojis">{EMOJIS.map(em => <button key={em} title={em} onClick={() => set({ icon: em, image: undefined })}><Icon icon={em} /></button>)}</div>
      </Field>

      <Field label="Farbe">
        <div className="swatches">
          {SWATCHES.map(c => <button key={c} className={(key.color || meta?.color) === c ? 'on' : ''} style={{ background: c }} onClick={() => set({ color: c })} />)}
          <input type="color" value={key.color || meta?.color || '#1e293b'} onChange={e => set({ color: e.target.value })} />
        </div>
      </Field>

      <Field label="Auf andere Seite verschieben">
        <select value="" onChange={e => moveToPage(index, e.target.value)}>
          <option value="" disabled>Seite wählen …</option>
          {s.profile.pages.filter(p => p.id !== s.page).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>

      <label className="check"><input type="checkbox" checked={!!key.confirm} onChange={e => set({ confirm: e.target.checked })} /> Doppeldruck zur Bestätigung</label>

      <div className="insp-actions">
        <button className="primary" onClick={() => window.deck.press(index).catch(e => toast(e.message, 'error'))}>▶ Testen</button>
        <button className="danger" onClick={() => update((_p, pg) => { delete pg.keys[index]; })}>Löschen</button>
      </div>
    </aside>
  );
}

function SettingInput({ f, value, onChange, s }) {
  if (f.type === 'select') return <select value={value} onChange={e => onChange(e.target.value)}><option value="" disabled>wählen …</option>{f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
  if (f.type === 'page') return <select value={value} onChange={e => onChange(e.target.value)}><option value="" disabled>Seite wählen …</option>{s.profile.pages.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>;
  if (f.type === 'goxlrProfile') return <select value={value} onChange={e => onChange(e.target.value)}><option value="" disabled>{s.goxlr.online ? 'Profil wählen …' : 'GoXLR offline'}</option>{s.goxlr.profiles.map(p => <option key={p}>{p}</option>)}</select>;
  if (f.type === 'container') return <select value={value} onChange={e => onChange(e.target.value)}><option value="" disabled>{s.homeserver.online ? 'Container wählen …' : 'Homeserver offline'}</option>{[...new Set([value, ...s.homeserver.containers].filter(Boolean))].map(c => <option key={c}>{c}</option>)}</select>;
  if (f.type === 'spotifyPlaylist' || f.type === 'spotifyDevice') return <SpotifySelect kind={f.type === 'spotifyDevice' ? 'devices' : 'playlists'} value={value} onChange={onChange} s={s} />;
  if (f.type === 'obsScene' || f.type === 'obsInput') { const list = f.type === 'obsScene' ? s.obs.scenes : s.obs.inputs;
    return <select value={value} onChange={e => onChange(e.target.value)}><option value="" disabled>{s.obs.online ? 'wählen …' : 'OBS starten …'}</option>{[...new Set([value, ...list].filter(Boolean))].map(n => <option key={n}>{n}</option>)}</select>; }
  if (f.type === 'number') return <input type="number" value={value} onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))} />;
  if (f.type === 'textarea') return <textarea rows={3} value={value} onChange={e => onChange(e.target.value)} />;
  if (f.type === 'file') return <div className="row"><input value={value} placeholder="C:\…" onChange={e => onChange(e.target.value)} /><button onClick={async () => { const p = await window.deck.pickFile('file'); if (p) onChange(p); }}>…</button></div>;
  return <input value={value} placeholder={f.placeholder} onChange={e => onChange(e.target.value)} />;
}

const Field = ({ label, children }) => <div className="field"><label>{label}</label>{children}</div>;

function groupOptions(catalog) {
  const groups = {};
  for (const a of catalog) (groups[a.group] ||= []).push(a);
  return Object.entries(groups).map(([g, list]) => <optgroup key={g} label={g}>{list.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</optgroup>);
}

function SpotifySelect({ kind, value, onChange, s }) {
  const [opts, setOpts] = useState(null), [err, setErr] = useState(null);
  const load = () => { setErr(null); window.deck.spotifyOptions(kind).then(setOpts).catch(e => setErr(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))); };
  useEffect(() => { if (s.spotify.loggedIn) load(); }, [kind, s.spotify.loggedIn]);
  if (!s.spotify.loggedIn) return <p className="muted">Erst Spotify anmelden (⚙ oben rechts).</p>;
  const list = opts || [];
  return (
    <>
      <div className="row">
        <select value={value} onChange={e => onChange(e.target.value)}>
          <option value="" disabled>{opts ? 'wählen …' : 'lade …'}</option>
          {value && !list.some(o => o.value === value) && <option value={value}>{value}</option>}
          {list.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <button title="Neu laden" onClick={load}>↻</button>
      </div>
      {kind === 'playlists' && <input placeholder="… oder Spotify-Link einfügen" onChange={e => e.target.value && onChange(e.target.value.trim())} />}
      {err && <p className="muted err">{err}</p>}
    </>
  );
}

function Settings({ s, setS, toast, onClose }) {
  const sp = s.spotify;
  const [cid, setCid] = useState(sp.clientId || '');
  const [busy, setBusy] = useState(false);
  const run = async (fn, okMsg) => { setBusy(true); try { setS(await fn()); if (okMsg) toast(okMsg); } catch (e) { toast(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'error'); } setBusy(false); };
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-head"><h2>Einstellungen</h2><button className="x" onClick={onClose}>×</button></div>
        <section>
          <h3 className="gen">Allgemein</h3>
          <label className="check"><input type="checkbox" checked={!!s.autostart} onChange={e => run(() => window.deck.setAutostart(e.target.checked), e.target.checked ? 'Startet ab jetzt mit Windows' : 'Autostart aus')} /> Mit Windows starten (unsichtbar im Tray)</label>
        </section>
        <section>
          <h3>Spotify</h3>
          {sp.loggedIn ? (
            <div className="row center"><span>✅ Angemeldet als <b>{sp.user}</b></span><button onClick={() => run(window.deck.spotifyLogout, 'Spotify abgemeldet')}>Abmelden</button></div>
          ) : (
            <>
              <ol className="steps">
                <li>Auf <b>developer.spotify.com/dashboard</b> → <i>Create app</i> (Name z. B. „TastenDeck“).</li>
                <li>Redirect URI genau so eintragen: <code>{sp.redirect}</code></li>
                <li>Bei „APIs used“ <b>Web API</b> anhaken, speichern, dann die <b>Client ID</b> kopieren.</li>
              </ol>
              <div className="field"><label>Client ID</label>
                <div className="row"><input value={cid} placeholder="32 Zeichen" onChange={e => setCid(e.target.value)} />
                  <button disabled={busy} onClick={() => run(() => window.deck.spotifySetClientId(cid), 'Client ID gespeichert')}>Speichern</button></div>
              </div>
              <button className="primary wide" disabled={busy || !sp.clientId} onClick={() => run(window.deck.spotifyLogin, 'Spotify verbunden')}>{busy ? 'Warte auf Browser …' : 'Mit Spotify anmelden'}</button>
              <p className="muted">Ohne Anmeldung zeigt „Läuft gerade“ trotzdem Titel und Status (über Windows), nur ohne Cover, Liken, Playlists.</p>
            </>
          )}
        </section>
        <section>
          <h3 className="obs">OBS Studio</h3>
          {s.obs.online ? <p>✅ Verbunden (Port {s.obs.port}) · {s.obs.scenes.length} Szenen, {s.obs.inputs.length} Quellen</p>
            : s.obs.enabled ? <p className="muted">Schnittstelle ist an, OBS läuft aber nicht. OBS starten – die App verbindet sich von selbst.</p>
            : <p className="muted">In OBS: <b>Werkzeuge → WebSocket-Servereinstellungen → „WebSocket-Server aktivieren“</b>. Passwort liest die App selbst aus.</p>}
        </section>
      </div>
    </div>
  );
}
