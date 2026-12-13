// Aktionskatalog: Metadaten für den Editor, Ausführung und Live-Ansicht je Taste.
const { shell } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const input = require('./input');
const { GAMES, ENABLED: HOMESERVER } = require('./homeserver');
const { shortTime } = require('./obs');

const FADERS = [['A', 'Fader 1'], ['B', 'Fader 2'], ['C', 'Fader 3'], ['D', 'Fader 4']];
const CHANNELS = ['Mic', 'Music', 'Chat', 'Game', 'System', 'Console', 'LineIn', 'Sample', 'Headphones'];
const MEDIA = [['playpause', 'Play/Pause', 'fa:play'], ['next', 'Nächster Titel', 'fa:forward-step'], ['prev', 'Vorheriger Titel', 'fa:backward-step'],
  ['stop', 'Stopp', 'fa:stop'], ['volup', 'Lauter', 'fa:volume-high'], ['voldown', 'Leiser', 'fa:volume-low'], ['mute', 'Ton aus', 'fa:volume-xmark']];

const FX = { megaphone: { key: 'megaphone', cmd: 'SetMegaphoneEnabled', name: 'Megaphon', icon: 'fa:bullhorn' }, robot: { key: 'robot', cmd: 'SetRobotEnabled', name: 'Roboter', icon: 'fa:robot' },
  hardtune: { key: 'hard_tune', cmd: 'SetHardTuneEnabled', name: 'HardTune', icon: 'fa:music' } };
// shortcut: Pitch/Gender-Grenzen hängen vom Stil ab (eng/weit), hier der enge Bereich; der GoXLR lehnt zu große Werte ab
const FXLEVEL = { reverb: { cmd: 'SetReverbAmount', name: 'Hall', min: 0, max: 100 }, echo: { cmd: 'SetEchoAmount', name: 'Echo', min: 0, max: 100 },
  pitch: { cmd: 'SetPitchAmount', name: 'Tonhöhe', min: -12, max: 12 }, gender: { cmd: 'SetGenderAmount', name: 'Stimmlage', min: -12, max: 12 } };
const ROUTE_IN = [['Microphone', 'Mikrofon'], ['Chat', 'Chat'], ['Music', 'Musik'], ['Game', 'Spiel'], ['Console', 'Konsole'], ['LineIn', 'Line In'], ['System', 'System'], ['Samples', 'Sampler']];
const ROUTE_OUT = [['BroadcastMix', 'Stream'], ['Headphones', 'Kopfhörer'], ['ChatMic', 'Chat-Mikro'], ['Sampler', 'Sampler-Aufnahme'], ['LineOut', 'Line Out'], ['StreamMix2', 'Stream-Mix 2']];
const sel = (key, label, options) => ({ key, label, type: 'select', options: options.map(o => Array.isArray(o) ? { value: o[0], label: o[1] } : { value: o, label: o }) });

const catalog = [
  // --- System ---
  { id: 'hotkey', group: 'System', name: 'Tastenkürzel', icon: 'fa:keyboard', color: '#334155',
    fields: [{ key: 'keys', label: 'Tasten', placeholder: 'Win+Shift+S · Ö · Num5 · F10' }, sel('mode', 'Modus', [['tap', 'Antippen'], ['hold', 'Gedrückt halten (z. B. Hupe)']])],
    run: (k) => (k.settings?.mode === 'hold' ? input.down(need(k.settings.keys, 'Tasten')) : input.hotkey(need(k.settings?.keys, 'Tasten'))),
    release: (k) => { if (k.settings?.mode === 'hold') input.up(k.settings.keys); } },
  { id: 'text', group: 'System', name: 'Text tippen', icon: 'fa:i-cursor', color: '#334155', fields: [{ key: 'text', label: 'Text', type: 'textarea' }],
    run: (k) => input.type(need(k.settings.text, 'Text')) },
  { id: 'media', group: 'System', name: 'Medientaste', icon: 'fa:play', color: '#3b0764', fields: [sel('cmd', 'Funktion', MEDIA.map(m => [m[0], m[1]]))],
    defaults: { settings: { cmd: 'playpause' } },
    run: (k) => input.hotkey(k.settings.cmd || 'playpause'),
    view: (k) => ({ icon: k.icon || MEDIA.find(m => m[0] === k.settings.cmd)?.[2] }) },
  { id: 'open', group: 'System', name: 'Programm / Datei', icon: 'fa:rocket', color: '#0c4a6e', fields: [{ key: 'target', label: 'Pfad', type: 'file' }, { key: 'args', label: 'Argumente' }],
    run: (k) => openTarget(need(k.settings.target, 'Pfad'), k.settings.args) },
  { id: 'url', group: 'System', name: 'Webseite', icon: 'fa:globe', color: '#0c4a6e', fields: [{ key: 'url', label: 'Adresse', placeholder: 'https://…' }],
    run: (k) => { const u = need(k.settings.url, 'Adresse'); if (!/^https?:\/\//i.test(u)) throw new Error('Nur http(s)-Adressen'); return shell.openExternal(u); } },
  { id: 'shell', group: 'System', name: 'Befehl', icon: 'fa:terminal', color: '#334155', fields: [{ key: 'command', label: 'Befehl (cmd)', type: 'textarea' }],
    // verbatim: der Befehl geht 1:1 an cmd, sonst zerlegt Node die Anführungszeichen
    run: (k) => detached('cmd.exe', [`/d /s /c "${need(k.settings.command, 'Befehl')}"`], true) },

  // --- Deck ---
  { id: 'page', group: 'Deck', name: 'Ordner öffnen', icon: 'fa:folder', color: '#1e3a8a', fields: [{ key: 'page', label: 'Ziel', type: 'page' }],
    run: (k, c) => c.deck.openPage(need(k.settings.page, 'Ziel')) },
  { id: 'page.next', group: 'Deck', name: 'Nächste Seite', icon: 'fa:chevron-right', color: '#1e293b', run: (k, c) => c.deck.flip(1) },
  { id: 'page.prev', group: 'Deck', name: 'Vorherige Seite', icon: 'fa:chevron-left', color: '#1e293b', run: (k, c) => c.deck.flip(-1) },
  { id: 'page.indicator', group: 'Deck', name: 'Seitenanzeige', icon: 'fa:file-lines', color: '#1e293b', run: (k, c) => c.deck.flip(1),
    view: (k, c) => { const { n, total } = c.deck.flipPos(); return { icon: '', title: n ? `${n} / ${total}` : 'Ordner' }; } },
  { id: 'back', group: 'Deck', name: 'Zurück', icon: 'fa:arrow-left', color: '#1e293b', run: (k, c) => c.deck.back() },
  { id: 'brightness', group: 'Deck', name: 'Helligkeit', icon: 'fa:sun', color: '#1e293b', fields: [{ key: 'delta', label: 'Schritt (±%)', type: 'number' }],
    defaults: { settings: { delta: 10 } }, run: (k, c) => c.deck.brightness(Number(k.settings.delta) || 10),
    view: (k, c) => ({ badge: `${c.deck.getBrightness()}%` }) },

  // --- GoXLR ---
  { id: 'goxlr.mute', group: 'GoXLR', name: 'Fader stumm', icon: 'fa:sliders', color: '#14532d', fields: [sel('fader', 'Fader', FADERS)],
    defaults: { settings: { fader: 'A' } },
    run: async (k, c) => {
      const f = c.goxlr.fader(k.settings.fader); if (!f) throw new Error('GoXLR nicht verbunden');
      const target = f.mute_state === 'Unmuted' ? muteTarget(f.mute_type) : 'Unmuted';
      await c.goxlr.command({ SetFaderMuteState: [k.settings.fader, target] });
    },
    view: (k, c) => {
      const f = c.goxlr.fader(k.settings.fader);
      if (!f) return { badge: 'offline', badgeColor: '#64748b' };
      const muted = f.mute_state !== 'Unmuted';
      return { active: muted, title: k.title || f.scribble?.bottom_text || f.channel, icon: k.icon || (muted ? (f.channel === 'Mic' ? 'fa:microphone-slash' : 'fa:volume-xmark') : channelIcon(f.channel)),
        value: muted ? undefined : (c.goxlr.volume(f.channel) ?? 0) / 255 };
    } },
  { id: 'goxlr.cough', group: 'GoXLR', name: 'Räuspertaste', icon: 'fa:head-side-cough', color: '#14532d',
    // Steht die Taste am GoXLR auf „Halten“, lässt die API kein Umschalten zu → Mic-Fader stumm, solange die Deck-Taste gedrückt ist
    run: async (k, c) => {
      const s = c.goxlr.cough(); if (!s) throw new Error('GoXLR nicht verbunden');
      if (s.is_toggle) return c.goxlr.command({ SetCoughMuteState: s.state === 'Unmuted' ? muteTarget(s.mute_type) : 'Unmuted' });
      const f = micFader(c); if (!f) throw new Error('Kein Fader mit Kanal „Mic“');
      held.set(k, f.state.mute_state);
      if (f.state.mute_state === 'Unmuted') await c.goxlr.command({ SetFaderMuteState: [f.letter, muteTarget(s.mute_type)] });
    },
    release: async (k, c) => {
      if (!held.has(k)) return;
      const prev = held.get(k); held.delete(k);
      const f = micFader(c); if (f && prev === 'Unmuted') await c.goxlr.command({ SetFaderMuteState: [f.letter, 'Unmuted'] });
    },
    view: (k, c) => { const s = c.goxlr.cough(); if (!s) return { badge: 'offline', badgeColor: '#64748b' };
      return s.is_toggle ? { active: s.state !== 'Unmuted' } : { active: held.has(k), badge: 'halten', badgeColor: '#94a3b8' }; } },
  { id: 'goxlr.fx', group: 'GoXLR', name: 'Effekte an/aus', icon: 'fa:wand-magic-sparkles', color: '#14532d',
    run: (k, c) => c.goxlr.command({ SetFXEnabled: !c.goxlr.fxEnabled() }),
    view: (k, c) => ({ active: c.goxlr.fxEnabled(), activeColor: '#a855f7' }) },
  { id: 'goxlr.preset', group: 'GoXLR', name: 'Effekt-Preset', icon: 'fa:masks-theater', color: '#4c1d95', fields: [sel('preset', 'Preset', [1, 2, 3, 4, 5, 6].map(i => [`Preset${i}`, `Bank ${i}`]))],
    run: async (k, c) => { await c.goxlr.command({ SetActiveEffectPreset: need(k.settings.preset, 'Preset') }); if (!c.goxlr.fxEnabled()) await c.goxlr.command({ SetFXEnabled: true }); },
    view: (k, c) => { const e = c.goxlr.effects(); if (!e) return { badge: 'offline', badgeColor: '#64748b' };
      return { title: k.title || e.preset_names?.[k.settings.preset] || k.settings.preset, active: e.is_enabled && e.active_preset === k.settings.preset, activeColor: '#7c3aed' }; } },
  // Megaphon/Roboter/HardTune: umschalten oder nur solange gedrückt (dann auch FX kurz an)
  { id: 'goxlr.effect', group: 'GoXLR', name: 'Effekt an/aus', icon: 'fa:robot', color: '#4c1d95',
    fields: [sel('effect', 'Effekt', Object.entries(FX).map(([v, f]) => [v, f.name])), sel('mode', 'Modus', [['toggle', 'Umschalten'], ['hold', 'Nur solange gedrückt']])],
    defaults: { settings: { effect: 'robot', mode: 'toggle' } },
    run: async (k, c) => {
      const f = FX[need(k.settings.effect, 'Effekt')], e = c.goxlr.effects(); if (!e) throw new Error('GoXLR nicht verbunden');
      const on = !!e.current?.[f.key]?.is_enabled;
      if (k.settings.mode !== 'hold') { await c.goxlr.command({ [f.cmd]: !on }); if (!on && !e.is_enabled) await c.goxlr.command({ SetFXEnabled: true }); return; }
      held.set(k, { on, fx: e.is_enabled });
      if (!on) await c.goxlr.command({ [f.cmd]: true }); if (!e.is_enabled) await c.goxlr.command({ SetFXEnabled: true });
    },
    release: async (k, c) => {
      if (!held.has(k)) return; const prev = held.get(k); held.delete(k); const f = FX[k.settings.effect];
      if (!prev.on) await c.goxlr.command({ [f.cmd]: false }); if (!prev.fx) await c.goxlr.command({ SetFXEnabled: false });
    },
    view: (k, c) => { const f = FX[k.settings.effect], e = c.goxlr.effects(); if (!f || !e) return { badge: 'offline', badgeColor: '#64748b' };
      return { icon: k.icon || f.icon, title: k.title || f.name, active: !!e.current?.[f.key]?.is_enabled && e.is_enabled, activeColor: '#7c3aed',
        badge: k.settings.mode === 'hold' ? 'halten' : undefined, badgeColor: '#c4b5fd' }; } },
  { id: 'goxlr.fxlevel', group: 'GoXLR', name: 'Effekt-Regler ±', icon: 'fa:sliders', color: '#4c1d95',
    fields: [sel('param', 'Regler', Object.entries(FXLEVEL).map(([v, p]) => [v, p.name])), { key: 'delta', label: 'Schritt', type: 'number' }],
    defaults: { settings: { param: 'reverb', delta: 10 } },
    run: async (k, c) => { const p = FXLEVEL[need(k.settings.param, 'Regler')], e = c.goxlr.effects(); if (!e) throw new Error('GoXLR nicht verbunden');
      const v = Math.min(p.max, Math.max(p.min, (e.current?.[k.settings.param]?.amount ?? 0) + (Number(k.settings.delta) || 0)));
      await c.goxlr.command({ [p.cmd]: v }); },
    view: (k, c) => { const p = FXLEVEL[k.settings.param], v = c.goxlr.effects()?.current?.[k.settings.param]?.amount; if (!p || v == null) return {};
      return { value: (v - p.min) / (p.max - p.min), badge: `${v}` }; } },
  { id: 'goxlr.route', group: 'GoXLR', name: 'Routing an/aus', icon: 'fa:route', color: '#14532d',
    fields: [sel('input', 'Quelle', ROUTE_IN), sel('output', 'Ziel', ROUTE_OUT)], defaults: { settings: { input: 'Music', output: 'BroadcastMix' } },
    run: (k, c) => { const on = c.goxlr.route(need(k.settings.input, 'Quelle'), need(k.settings.output, 'Ziel')); if (on == null) throw new Error('GoXLR nicht verbunden');
      return c.goxlr.command({ SetRouter: [k.settings.input, k.settings.output, !on] }); },
    view: (k, c) => { const on = c.goxlr.route(k.settings.input, k.settings.output); if (on == null) return { badge: 'offline', badgeColor: '#64748b' };
      return on ? { badge: 'an', badgeColor: '#4ade80' } : { color: '#7f1d1d', badge: 'aus', badgeColor: '#f87171' }; } },
  { id: 'goxlr.volume', group: 'GoXLR', name: 'Lautstärke ±', icon: 'fa:volume-high', color: '#14532d', fields: [sel('channel', 'Kanal', CHANNELS), { key: 'delta', label: 'Schritt (±%)', type: 'number' }],
    defaults: { settings: { channel: 'Music', delta: 10 } },
    run: async (k, c) => { const v = c.goxlr.volume(k.settings.channel); if (v == null) throw new Error('GoXLR nicht verbunden');
      const next = Math.max(0, Math.min(255, Math.round(v + 2.55 * (Number(k.settings.delta) || 10))));
      await c.goxlr.command({ SetVolume: [k.settings.channel, next] }); },
    view: (k, c) => { const v = c.goxlr.volume(k.settings.channel); return v == null ? {} : { value: v / 255, badge: `${Math.round(v / 2.55)}%` }; } },
  { id: 'goxlr.profile', group: 'GoXLR', name: 'Profil laden', icon: 'fa:sliders', color: '#14532d', fields: [{ key: 'profile', label: 'Profil', type: 'goxlrProfile' }],
    run: (k, c) => c.goxlr.command({ LoadProfile: [need(k.settings.profile, 'Profil'), true] }),
    view: (k, c) => ({ active: c.goxlr.profile() === k.settings.profile, activeColor: '#0ea5e9' }) },

  // --- Spotify ---
  { id: 'spotify.now', group: 'Spotify', name: 'Läuft gerade', icon: 'fa:music', color: '#14532d',
    run: (k, c) => c.spotify.loggedIn ? c.spotify.playPause() : input.hotkey('playpause'),
    view: (k, c) => { const n = c.spotify.nowPlaying();
      if (!n) return { title: k.title || 'Spotify', badge: 'aus', badgeColor: '#64748b' };
      return { cover: n.cover, icon: n.cover ? undefined : 'fa:music', title: [n.title, n.artist].filter(Boolean).join('\n'),
        badge: n.playing ? '▶' : '❚❚', badgeColor: n.playing ? '#1ed760' : '#94a3b8' }; } },
  { id: 'spotify.control', group: 'Spotify', name: 'Wiedergabe', icon: 'fa:play', color: '#14532d', fields: [sel('cmd', 'Funktion', [['playpause', 'Play/Pause'], ['next', 'Nächster Titel'], ['prev', 'Vorheriger Titel']])],
    defaults: { settings: { cmd: 'playpause' } },
    run: (k, c) => { const cmd = k.settings.cmd || 'playpause';
      if (!c.spotify.loggedIn) return input.hotkey(cmd);
      return cmd === 'next' ? c.spotify.next() : cmd === 'prev' ? c.spotify.prev() : c.spotify.playPause(); },
    view: (k, c) => { const cmd = k.settings.cmd || 'playpause'; const n = c.spotify.nowPlaying();
      return { icon: k.icon || { playpause: n?.playing ? 'fa:pause' : 'fa:play', next: 'fa:forward-step', prev: 'fa:backward-step' }[cmd] }; } },
  { id: 'spotify.like', group: 'Spotify', name: 'Titel liken', icon: 'fa:regular/heart', color: '#14532d',
    run: (k, c) => c.spotify.like(),
    view: (k, c) => (c.spotify.liked ? { icon: 'fa:heart', active: true, activeColor: '#15803d' } : { icon: 'fa:regular/heart' }) },
  { id: 'spotify.shuffle', group: 'Spotify', name: 'Zufallswiedergabe', icon: 'fa:shuffle', color: '#14532d',
    run: (k, c) => c.spotify.shuffle(),
    view: (k, c) => ({ active: !!c.spotify.player?.shuffle_state, activeColor: '#15803d' }) },
  { id: 'spotify.repeat', group: 'Spotify', name: 'Wiederholen', icon: 'fa:repeat', color: '#14532d',
    run: (k, c) => c.spotify.repeat(),
    view: (k, c) => { const r = c.spotify.player?.repeat_state || 'off';
      return { active: r !== 'off', activeColor: '#15803d', icon: r === 'track' ? 'fa:repeat' : 'fa:repeat', badge: { off: 'aus', context: 'alle', track: '1' }[r] }; } },
  { id: 'spotify.volume', group: 'Spotify', name: 'Spotify-Lautstärke ±', icon: 'fa:volume-high', color: '#14532d', fields: [{ key: 'delta', label: 'Schritt (±%)', type: 'number' }],
    defaults: { settings: { delta: 10 } },
    run: (k, c) => c.spotify.volume(Number(k.settings.delta) || 10),
    view: (k, c) => { const v = c.spotify.player?.device?.volume_percent; return v == null ? {} : { value: v / 100, badge: `${v}%` }; } },
  { id: 'spotify.playlist', group: 'Spotify', name: 'Playlist abspielen', icon: 'fa:list', color: '#14532d', fields: [{ key: 'uri', label: 'Playlist', type: 'spotifyPlaylist' }],
    run: (k, c) => c.spotify.playContext(need(k.settings.uri, 'Playlist')),
    view: (k, c) => ({ active: !!k.settings.uri && c.spotify.player?.context?.uri === k.settings.uri, activeColor: '#15803d' }) },
  { id: 'spotify.device', group: 'Spotify', name: 'Auf Gerät abspielen', icon: 'fa:mobile-screen-button', color: '#14532d', fields: [{ key: 'device', label: 'Gerät', type: 'spotifyDevice' }],
    run: (k, c) => c.spotify.transfer(need(k.settings.device, 'Gerät')),
    view: (k, c) => ({ active: !!k.settings.device && c.spotify.player?.device?.id === k.settings.device, activeColor: '#15803d' }) },

  // --- OBS ---
  { id: 'obs.scene', group: 'OBS', name: 'Szene wechseln', icon: 'fa:clapperboard', color: '#312e81', fields: [{ key: 'scene', label: 'Szene', type: 'obsScene' }],
    run: (k, c) => c.obs.request('SetCurrentProgramScene', { sceneName: need(k.settings.scene, 'Szene') }),
    view: (k, c) => (!c.obs.online ? { badge: 'offline', badgeColor: '#64748b', title: k.title || k.settings.scene }
      : { active: c.obs.scene === k.settings.scene, activeColor: '#16a34a', title: k.title || k.settings.scene, badge: c.obs.scene === k.settings.scene ? 'live' : undefined, badgeColor: '#bbf7d0' }) },
  { id: 'obs.stream', group: 'OBS', name: 'Stream an/aus', icon: 'fa:tower-broadcast', color: '#312e81', defaults: { confirm: true },
    run: (k, c) => c.obs.request('ToggleStream'),
    view: (k, c) => (!c.obs.online ? { badge: 'offline', badgeColor: '#64748b' }
      : c.obs.stream.active ? { active: true, activeColor: '#dc2626', badge: 'LIVE', badgeColor: '#fecaca', title: k.title ? `${k.title}\n${shortTime(c.obs.stream.timecode)}` : shortTime(c.obs.stream.timecode) } : {}) },
  { id: 'obs.record', group: 'OBS', name: 'Aufnahme an/aus', icon: 'fa:circle-dot', color: '#312e81', defaults: { confirm: true },
    run: (k, c) => c.obs.request('ToggleRecord'),
    view: (k, c) => (!c.obs.online ? { badge: 'offline', badgeColor: '#64748b' }
      : c.obs.record.active ? { active: true, activeColor: c.obs.record.paused ? '#b45309' : '#dc2626', badge: c.obs.record.paused ? 'Pause' : 'REC', badgeColor: '#fecaca',
        title: k.title ? `${k.title}\n${shortTime(c.obs.record.timecode)}` : shortTime(c.obs.record.timecode) } : {}) },
  { id: 'obs.pause', group: 'OBS', name: 'Aufnahme pausieren', icon: 'fa:pause', color: '#312e81',
    run: (k, c) => c.obs.request('ToggleRecordPause'),
    view: (k, c) => ({ active: c.obs.record.paused, activeColor: '#b45309' }) },
  { id: 'obs.mute', group: 'OBS', name: 'Quelle stumm', icon: 'fa:microphone', color: '#312e81', fields: [{ key: 'input', label: 'Audioquelle', type: 'obsInput' }],
    run: (k, c) => c.obs.request('ToggleInputMute', { inputName: need(k.settings.input, 'Audioquelle') }),
    view: (k, c) => { const m = c.obs.muted[k.settings.input];
      return m === undefined ? { badge: c.obs.online ? '?' : 'offline', badgeColor: '#64748b', title: k.title || k.settings.input }
        : { active: m, icon: k.icon || (m ? 'fa:microphone-slash' : 'fa:microphone'), title: k.title || k.settings.input }; } },
  { id: 'obs.virtualcam', group: 'OBS', name: 'Virtuelle Kamera', icon: 'fa:video', color: '#312e81',
    run: (k, c) => c.obs.request('ToggleVirtualCam'),
    view: (k, c) => ({ active: c.obs.virtualcam, activeColor: '#16a34a' }) },

  // --- Homeserver ---
  { id: 'hs.status', group: 'Homeserver', name: 'Server-Ampel', icon: 'fa:heart-pulse', color: '#1e293b',
    run: (k, c) => { c.homeserver.need(); return c.homeserver.poll(); },
    view: (k, c) => { const s = c.homeserver.summary();
      if (s.offline) return { color: '#7f1d1d', badge: 'offline', badgeColor: '#f87171', icon: k.icon || 'fa:plug' };
      return s.ok ? { color: '#166534', badge: `${s.total}`, badgeColor: '#4ade80' } : { color: '#9a3412', badge: `${s.down.length} aus`, badgeColor: '#fb923c', title: k.title || s.down[0] }; } },
  { id: 'hs.game', group: 'Homeserver', name: 'Gameserver an/aus', icon: 'fa:gamepad', color: '#1e293b', fields: [sel('game', 'Server', Object.entries(GAMES).map(([id, g]) => [id, g.name]))],
    defaults: { settings: { game: 'minecraft' }, confirm: true },
    run: (k, c) => c.homeserver.gameToggle(k.settings.game),
    view: (k, c) => { const g = GAMES[k.settings.game]; const on = g && c.homeserver.running(g.uuid);
      return { active: on, activeColor: '#16a34a', title: k.title || g?.name, badge: on ? 'an' : 'aus', badgeColor: on ? '#4ade80' : '#64748b' }; } },
  { id: 'hs.restart', group: 'Homeserver', name: 'Container neu starten', icon: 'fa:rotate', color: '#1e293b', fields: [{ key: 'container', label: 'Container', type: 'container' }],
    defaults: { confirm: true },
    run: (k, c) => c.homeserver.restart(need(k.settings.container, 'Container')),
    view: (k, c) => (c.homeserver.states ? { badge: c.homeserver.running(k.settings.container) ? 'läuft' : 'aus',
      badgeColor: c.homeserver.running(k.settings.container) ? '#4ade80' : '#f87171' } : {}) },

  // --- Info ---
  { id: 'clock', group: 'Info', name: 'Uhr', icon: '', color: '#0f172a', live: 1000,
    run: () => {},
    view: () => { const d = new Date();
      return { icon: d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }), title: d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }) }; } },
];

const held = new Map(); // Räuspertaste im Halten-Modus: Taste → Mute-Zustand vor dem Drücken
const muteTarget = type => (type === 'ToX' ? 'MutedToX' : 'MutedToAll');
function micFader(c) { for (const l of ['A', 'B', 'C', 'D']) { const st = c.goxlr.fader(l); if (st?.channel === 'Mic') return { letter: l, state: st }; } return null; }
function channelIcon(ch) { return { Mic: 'fa:microphone', Music: 'fa:music', Chat: 'fa:comments', Game: 'fa:gamepad', System: 'fa:desktop', Sample: 'fa:bell' }[ch] || 'fa:sliders'; }
function need(v, label) { if (v === undefined || v === null || String(v).trim() === '') throw new Error(`${label} fehlt`); return v; }

function detached(cmd, args, verbatim = false) {
  const p = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: verbatim });
  p.on('error', () => {}); p.unref();
}

async function openTarget(target, args) {
  if (args) return detached('cmd.exe', ['/d', '/s', '/c', `start "" "${target}" ${args}`]);
  const err = await shell.openPath(target);
  if (err) throw new Error(err);
}

const byId = Object.fromEntries(catalog.map(a => [a.id, a]));

/** Metadaten ohne Funktionen für den Editor */
function describe(hide = []) { return catalog.filter(a => (HOMESERVER || a.group !== 'Homeserver') && !hide.includes(a.group)).map(({ run, view, release, ...meta }) => meta); }

module.exports = { catalog, byId, describe };
