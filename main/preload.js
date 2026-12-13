const { contextBridge, ipcRenderer } = require('electron');

const on = channel => cb => { const h = (_e, d) => cb(d); ipcRenderer.on(channel, h); return () => ipcRenderer.off(channel, h); };

contextBridge.exposeInMainWorld('deck', {
  getState: () => ipcRenderer.invoke('state:get'),
  showPage: id => ipcRenderer.invoke('page:show', id),
  press: i => ipcRenderer.invoke('key:press', i),
  saveProfile: p => ipcRenderer.invoke('profile:save', p),
  pickFile: kind => ipcRenderer.invoke('dialog:file', kind),
  setAutostart: on => ipcRenderer.invoke('autostart:set', on),
  spotifySetClientId: id => ipcRenderer.invoke('spotify:setClientId', id),
  spotifyLogin: () => ipcRenderer.invoke('spotify:login'),
  spotifyLogout: () => ipcRenderer.invoke('spotify:logout'),
  spotifyOptions: kind => ipcRenderer.invoke('spotify:options', kind),
  onPreviews: on('previews'), onPage: on('page'), onDevice: on('device'), onToast: on('toast'), onIntegrations: on('integrations'),
});
