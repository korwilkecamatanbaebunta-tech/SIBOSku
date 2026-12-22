const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, Menu, net, protocol, shell } = require('electron');

const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const INDEX_FILE = path.join(DIST_DIR, 'index.html');
const ICON_FILE = path.resolve(__dirname, '..', 'public', 'pwa-512x512.png');

// Daftarkan skema app:// sebagai secure context agar Web Crypto API (kunci lisensi offline NPSN),
// localStorage, dan IndexedDB bekerja penuh & konsisten antar sesi.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
}

let mainWindow = null;

function migrateLegacyUserData() {
  try {
    const appDataDir = app.getPath('appData');
    const currentUserData = app.getPath('userData');
    const currentHasData =
      fs.existsSync(path.join(currentUserData, 'Local Storage')) ||
      fs.existsSync(path.join(currentUserData, 'IndexedDB'));
    if (currentHasData) return;

    const legacyCandidates = ['SI-BOSku', 'si-bosku'].map((dirName) =>
      path.join(appDataDir, dirName)
    );
    const legacyDir = legacyCandidates.find(
      (dir) =>
        dir !== currentUserData &&
        (fs.existsSync(path.join(dir, 'Local Storage')) ||
          fs.existsSync(path.join(dir, 'IndexedDB')))
    );
    if (!legacyDir) return;

    fs.mkdirSync(currentUserData, { recursive: true });
    for (const entry of ['Local Storage', 'IndexedDB', 'Session Storage', 'Preferences']) {
      const src = path.join(legacyDir, entry);
      const dest = path.join(currentUserData, entry);
      if (fs.existsSync(src) && !fs.existsSync(dest)) {
        fs.cpSync(src, dest, { recursive: true, force: false, errorOnExist: false });
      }
    }
  } catch {
    // Abaikan jika tidak ada data lama atau akses folder ditolak
  }
}

function registerAppProtocol() {
  protocol.handle('app', async (request) => {
    try {
      const reqUrl = new URL(request.url);
      const rawPath = decodeURIComponent(reqUrl.pathname || '/');

      // Mode desktop offline: endpoint /api/* diarahkan ke fallback lokal (localBosStore & IndexedDB)
      if (rawPath.startsWith('/api/')) {
        return new Response(
          JSON.stringify({ error: 'Offline desktop mode' }),
          {
            status: 404,
            headers: { 'content-type': 'application/json; charset=utf-8' },
          }
        );
      }

      const relPath = rawPath === '/' ? 'index.html' : rawPath.replace(/^\/+/, '');
      const resolvedPath = path.resolve(DIST_DIR, relPath);

      const isInsideDist =
        resolvedPath === DIST_DIR ||
        resolvedPath.startsWith(DIST_DIR + path.sep);

      let targetFile = isInsideDist ? resolvedPath : INDEX_FILE;

      let existsAsFile = false;
      try {
        existsAsFile = fs.statSync(targetFile).isFile();
      } catch {
        existsAsFile = false;
      }

      if (!existsAsFile) {
        if (!path.extname(relPath)) {
          targetFile = INDEX_FILE;
        } else {
          return new Response('File tidak ditemukan', { status: 404 });
        }
      }

      return net.fetch(pathToFileURL(targetFile).toString());
    } catch {
      return net.fetch(pathToFileURL(INDEX_FILE).toString());
    }
  });
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 840,
    minWidth: 1024,
    minHeight: 680,
    title: 'SIAP-BOSku — Pelaporan Dana BOS & SPJ Otomatis',
    icon: fs.existsSync(ICON_FILE) ? ICON_FILE : undefined,
    backgroundColor: '#f8fafc',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  const startUrl = process.env.ELECTRON_START_URL || 'app://sibosku/index.html';
  void mainWindow.loadURL(startUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  migrateLegacyUserData();
  Menu.setApplicationMenu(null);
  registerAppProtocol();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
