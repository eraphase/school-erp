const { contextBridge, ipcRenderer } = require('electron');

if (location.protocol === 'file:' && location.pathname.endsWith('/setup.html')) {
  contextBridge.exposeInMainWorld('eraDesktopSetup', {
    configureDatabase: (connectionString) =>
      ipcRenderer.invoke('desktop:configure-database', connectionString),
    getDatabaseStatus: () => ipcRenderer.invoke('desktop:database-status'),
    createDatabase: (options) => ipcRenderer.invoke('desktop:create-database', options),
    onDatabaseProgress: (callback) => {
      const listener = (_event, progress) => callback(progress);
      ipcRenderer.on('desktop:database-progress', listener);
      return () => ipcRenderer.removeListener('desktop:database-progress', listener);
    },
  });
}
