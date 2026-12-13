// Profil als JSON in %APPDATA%\tastendeck\profile.json (atomar geschrieben, letzte Version als .bak).
const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');
const { defaultProfile, migrate } = require('./default-profile');

const file = () => path.join(app.getPath('userData'), 'profile.json');

function load() {
  try {
    const p = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (!Array.isArray(p.pages) || !p.pages.length) throw new Error('leer');
    const v = p.version; migrate(p); if (p.version !== v) save(p);
    return p;
  } catch (e) {
    if (fs.existsSync(file())) fs.copyFileSync(file(), file() + `.defekt-${Date.now()}`); // nie still überschreiben
    return defaultProfile();
  }
}

function save(profile) {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  if (fs.existsSync(file())) fs.copyFileSync(file(), file() + '.bak');
  const tmp = file() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(profile, null, 2));
  fs.renameSync(tmp, file());
}

module.exports = { load, save, file };
