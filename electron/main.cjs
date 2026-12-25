const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, Menu, dialog, shell } = require('electron');

const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const SERVER_ENTRY = path.resolve(__dirname, '..', 'dist-server', 'server.mjs');
const ICON_FILE = path.resolve(__dirname, '..', 'public', 'pwa-512x512.png');

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
}

let mainWindow = null;
let embeddedServer = null;
let serverClosing = false;
let shutdownCompleted = false;

function migrateLegacyUserData() {
  try {
    const appDataDir = app.getPath('appData');
    const currentUserData = app.getPath('userData');
    const currentHasData =
      fs.existsSync(path.join(currentUserData, 'Local Storage')) ||
      fs.existsSync(path.join(currentUserData, 'IndexedDB')) ||
      fs.existsSync(path.join(currentUserData, 'data', 'siap-bosku.sqlite'));
    if (currentHasData) return;

    const legacyCandidates = ['SI-BOSku', 'si-bosku'].map((dirName) =>
      path.join(appDataDir, dirName)
    );
    const legacyDir = legacyCandidates.find(
      (dir) =>
        dir !== currentUserData &&
        (fs.existsSync(path.join(dir, 'Local Storage')) ||
          fs.existsSync(path.join(dir, 'IndexedDB')) ||
          fs.existsSync(path.join(dir, 'data', 'siap-bosku.sqlite')))
    );
    if (!legacyDir) return;

    fs.mkdirSync(currentUserData, { recursive: true });
    for (const entry of ['Local Storage', 'IndexedDB', 'Session Storage', 'Preferences', 'data']) {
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

async function startEmbeddedSqliteServer() {
  const userDataDir = app.getPath('userData');
  const dataDir = path.join(userDataDir, 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  process.env.SIAP_BOSKU_EMBEDDED = 'true';
  process.env.SIAP_BOSKU_DATA_DIR = dataDir;
  process.env.SIAP_BOSKU_DIST_DIR = DIST_DIR;
  process.env.NODE_ENV = 'production';

  if (!fs.existsSync(SERVER_ENTRY)) {
    throw new Error(
      `Bundle server lokal tidak ditemukan di: ${SERVER_ENTRY}. Jalankan "npm run build:server" terlebih dahulu.`
    );
  }

  const serverModule = await import(pathToFileURL(SERVER_ENTRY).toString());
  if (typeof serverModule.startServer !== 'function') {
    throw new Error('Fungsi startServer tidak ditemukan pada bundle server lokal.');
  }

  const handle = await serverModule.startServer({
    port: 0, // Port bebas otomatis dari OS agar tidak bentrok di laptop mana pun
    host: '127.0.0.1', // Khusus lokal perangkat (tidak memicu Windows Firewall)
    dataDir,
    distDir: DIST_DIR,
    isProduction: true,
    attachSignalHandlers: false,
  });

  embeddedServer = handle;
  return `http://127.0.0.1:${handle.port}`;
}

async function closeEmbeddedSqliteServer() {
  if (!embeddedServer || serverClosing) return;
  serverClosing = true;
  const handle = embeddedServer;
  embeddedServer = null;
  try {
    await handle.close();
  } catch (err) {
    console.error('Gagal menutup server lokal SQLite:', err);
  }
}

function createMainWindow(startUrl) {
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
    if (/^https?:\/\//i.test(url) && !url.startsWith(startUrl)) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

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

let resolvedStartUrl = null;

app.whenReady().then(async () => {
  if (!gotTheLock) return;

  migrateLegacyUserData();
  Menu.setApplicationMenu(null);

  try {
    if (process.env.ELECTRON_START_URL) {
      resolvedStartUrl = process.env.ELECTRON_START_URL;
    } else {
      resolvedStartUrl = await startEmbeddedSqliteServer();
    }
    createMainWindow(resolvedStartUrl);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    dialog.showErrorBox(
      'Gagal Memulai Server Lokal SIAP-BOSku',
      `Aplikasi tidak dapat memulai database SQLite lokal.\n\nDetail: ${message}`
    );
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && resolvedStartUrl) {
      createMainWindow(resolvedStartUrl);
    }
  });
});

app.on('before-quit', (event) => {
  if (embeddedServer && !shutdownCompleted) {
    event.preventDefault();
    void closeEmbeddedSqliteServer().finally(() => {
      shutdownCompleted = true;
      app.quit();
    });
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
