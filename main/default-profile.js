// Startbelegung für neue Nutzer (wird nur ohne gespeichertes Profil benutzt).
const path = require('node:path');
const { app } = require('electron');
const { INSTALLED: GOXLR } = require('./goxlr');

function defaultProfile() {
  const k = (action, title, extra = {}) => ({ action, title, settings: {}, ...extra });
  const hot = (title, keys, icon) => k('hotkey', title, { icon, settings: { keys } });
  const url = (title, u, icon) => k('url', title, { icon, settings: { url: u } });
  const mute = (fader, title) => k('goxlr.mute', title, { settings: { fader } });
  const vol = (channel, delta, title, icon) => k('goxlr.volume', title, { icon, settings: { channel, delta } });

  return {
    version: 2,
    brightness: 70,
    pages: [
      { id: 'start', name: 'Start', keys: {
        0: hot('Screenshot', 'Win+Shift+S', 'fa:camera'), 1: hot('Kopieren', 'Ctrl+C', 'fa:copy'), 2: hot('Einfügen', 'Ctrl+V', 'fa:paste'), 3: hot('Rückgängig', 'Ctrl+Z', 'fa:rotate-left'),
        ...(GOXLR ? { 4: mute('A'), 5: mute('C'), 6: k('goxlr.cough', 'Räuspern'), 15: k('page', 'GoXLR', { icon: 'fa:sliders', settings: { page: 'goxlr' } }) }
          : { 4: hot('Sperren', 'Win+L', 'fa:lock'), 5: hot('Zwischenablage', 'Win+V', 'fa:clipboard'), 6: hot('Einstellungen', 'Win+I', 'fa:gear') }),
        7: k('clock', ''),
        8: k('media', '', { settings: { cmd: 'prev' } }), 9: k('media', '', { settings: { cmd: 'playpause' } }), 10: k('media', '', { settings: { cmd: 'next' } }),
        11: k('media', 'Leiser', { settings: { cmd: 'voldown' } }), 12: k('media', 'Lauter', { settings: { cmd: 'volup' } }), 13: k('media', 'Ton aus', { settings: { cmd: 'mute' } }),
        16: hot('Explorer', 'Win+E', 'fa:folder-open'), 17: hot('Desktop', 'Win+D', 'fa:desktop'), 18: hot('Task-Manager', 'Ctrl+Shift+Esc', 'fa:chart-line'),
        19: url('Suche', 'https://duckduckgo.com', 'fa:magnifying-glass'),
        23: k('page', 'Spotify', { icon: 'fa:brands/spotify', color: '#14532d', settings: { page: 'spotify' } }),
        30: k('brightness', 'Dunkler', { icon: 'fa:circle-half-stroke', settings: { delta: -10 } }), 31: k('brightness', 'Heller', { icon: 'fa:sun', settings: { delta: 10 } }),
      } },
      ...(GOXLR ? [{ id: 'goxlr', name: 'GoXLR', keys: {
        0: k('back', 'Zurück'),
        1: k('goxlr.profile', 'Standard', { settings: { profile: 'Default' } }), 2: k('goxlr.profile', 'Schlafen', { icon: 'fa:moon', settings: { profile: 'Sleep' } }), 3: k('goxlr.fx', 'Effekte'),
        8: vol('Game', -10, 'Spiel −', 'fa:gamepad'), 9: vol('Game', 10, 'Spiel +', 'fa:gamepad'), 10: vol('Chat', -10, 'Chat −', 'fa:comments'), 11: vol('Chat', 10, 'Chat +', 'fa:comments'),
        12: vol('System', -10, 'System −', 'fa:desktop'), 13: vol('System', 10, 'System +', 'fa:desktop'),
        16: mute('A'), 17: mute('B'), 18: mute('C'), 19: mute('D'),
      } }] : []),
      spotifyPage(),
    ],
  };
}

function spotifyPage() {
  const k = (action, title, extra = {}) => ({ action, title, settings: {}, ...extra });
  return { id: 'spotify', name: 'Spotify', keys: {
    0: k('back', 'Zurück'), 1: k('spotify.now', ''),
    2: k('spotify.control', '', { settings: { cmd: 'prev' } }), 3: k('spotify.control', '', { settings: { cmd: 'playpause' } }), 4: k('spotify.control', '', { settings: { cmd: 'next' } }),
    5: k('spotify.like', 'Liken'), 6: k('spotify.shuffle', 'Zufall'), 7: k('spotify.repeat', 'Wiederholen'),
    9: k('spotify.volume', 'Leiser', { icon: 'fa:volume-low', settings: { delta: -10 } }), 10: k('spotify.volume', 'Lauter', { icon: 'fa:volume-high', settings: { delta: 10 } }),
    31: k('url', 'Spotify-App', { icon: 'fa:brands/spotify', settings: { url: 'spotify:' } }),
  } };
}

/** Ältere Profile anheben, ohne eigene Änderungen zu überschreiben */
function migrate(p) {
  if ((p.version || 1) < 2) {
    if (!p.pages.some(x => x.id === 'spotify')) p.pages.splice(Math.min(2, p.pages.length), 0, spotifyPage());
    const start = p.pages.find(x => x.id === 'start'), old = start?.keys?.[26];
    if (old?.action === 'open' && /Spotify\.lnk$/i.test(old.settings?.target || '')) start.keys[26] = { action: 'page', title: 'Spotify', icon: 'fa:brands/spotify', color: '#14532d', settings: { page: 'spotify' } };
    p.version = 2;
  }
  return p;
}

module.exports = { defaultProfile, migrate };
