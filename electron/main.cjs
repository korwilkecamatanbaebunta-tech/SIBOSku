const fs = require('fs');
const net = require('net');
const path = require('path');
const { pathToFileURL } = require('url');
const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  clipboard,
  dialog,
  nativeImage,
  shell,
} = require('electron');

const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const SERVER_ENTRY = path.resolve(__dirname, '..', 'dist-server', 'server.mjs');
const ICON_ICO = path.resolve(__dirname, '..', 'public', 'icon.ico');
const ICON_PNG = path.resolve(__dirname, '..', 'public', 'pwa-512x512.png');

const OPEN_MODE =
  String(process.env.SIAP_BOSKU_OPEN_MODE || 'browser').toLowerCase() === 'window'
    ? 'window'
    : 'browser';
const PREFERRED_PORTS = [3000, 3001, 3002, 3003, 3004, 3005, 3006, 3007, 3008, 3009, 3010];
const BIND_HOST = '127.0.0.1';

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
}

let mainWindow = null;
let tray = null;
let embeddedServer = null;
let resolvedStartUrl = null;
let resolvedDataDir = null;
let serverClosing = false;
let shutdownCompleted = false;

function getAppIconPath() {
  if (process.platform === 'win32' && fs.existsSync(ICON_ICO)) {
    return ICON_ICO;
  }
  if (fs.existsSync(ICON_PNG)) {
    return ICON_PNG;
  }
  if (fs.existsSync(ICON_ICO)) {
    return ICON_ICO;
  }
  return undefined;
}

function getTrayImage() {
  const iconPath = getAppIconPath();
  if (!iconPath) return nativeImage.createEmpty();
  const img = nativeImage.createFromPath(iconPath);
  if (img.isEmpty()) return img;
  if (process.platform === 'win32') {
    return img;
  }
  return img.resize({ width: 18, height: 18 });
}

function isPortAvailable(port, host) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => {
      resolve(false);
    });
    tester.once('listening', () => {
      tester.close(() => resolve(true));
    });
    tester.listen(port, host);
  });
}

async function resolveAvailablePort(host) {
  for (const candidate of PREFERRED_PORTS) {
    // Gunakan port stabil (3000 dulu) agar sesi login, bookmark, & cache browser tetap konsisten
    if (await isPortAvailable(candidate, host)) {
      return candidate;
    }
  }
  return 0; // Fallback ke port bebas otomatis dari OS jika 3000-3010 sedang dipakai
}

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
  resolvedDataDir = dataDir;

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

  let handle = null;
  const preferredPort = await resolveAvailablePort(BIND_HOST);
  try {
    handle = await serverModule.startServer({
      port: preferredPort,
      host: BIND_HOST, // Khusus lokal perangkat (tidak memicu Windows Firewall)
      dataDir,
      distDir: DIST_DIR,
      isProduction: true,
      attachSignalHandlers: false,
    });
  } catch (err) {
    if (err && err.code === 'EADDRINUSE' && preferredPort !== 0) {
      handle = await serverModule.startServer({
        port: 0,
        host: BIND_HOST,
        dataDir,
        distDir: DIST_DIR,
        isProduction: true,
        attachSignalHandlers: false,
      });
    } else {
      throw err;
    }
  }

  embeddedServer = handle;
  return `http://${BIND_HOST}:${handle.port}`;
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

function openInDefaultBrowser(url) {
  if (!url) return;
  shell.openExternal(url).catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    dialog.showErrorBox(
      'Gagal Membuka Browser',
      `Server SIAP-BOSku aktif di ${url}, tetapi browser gagal dibuka otomatis.\n\nSilakan buka alamat tersebut di browser Anda.\n\nDetail: ${message}`
    );
  });
}

function createSystemTray(startUrl) {
  if (tray) return;

  tray = new Tray(getTrayImage());
  tray.setToolTip(`SIAP-BOSku — Server Aktif (${startUrl})`);

  const contextMenu = Menu.buildFromTemplate([
    {
      label: `SIAP-BOSku Aktif (${startUrl})`,
      enabled: false,
    },
    { type: 'separator' },
    {
      label: 'Buka Aplikasi di Browser',
      click: () => {
        openInDefaultBrowser(startUrl);
      },
    },
    {
      label: 'Salin Alamat Aplikasi',
      click: () => {
        clipboard.writeText(startUrl);
      },
    },
    {
      label: 'Buka Folder Data (SQLite)',
      click: () => {
        if (resolvedDataDir) {
          void shell.openPath(resolvedDataDir);
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Keluar & Hentikan Server',
      click: () => {
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);

  const handleActivate = () => {
    openInDefaultBrowser(startUrl);
  };
  tray.on('double-click', handleActivate);
  if (process.platform === 'win32') {
    tray.on('click', handleActivate);
    try {
      tray.displayBalloon({
        iconType: 'info',
        title: 'SIAP-BOSku Berjalan',
        content: `Aplikasi dibuka di browser (${startUrl}). Klik ikon ini di taskbar untuk membuka ulang atau menghentikan server.`,
      });
    } catch {
      // Abaikan jika notifikasi balloon dinonaktifkan di OS
    }
  }
}

function createMainWindow(startUrl) {
  const iconPath = getAppIconPath();
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 840,
    minWidth: 1024,
    minHeight: 680,
    title: 'SIAP-BOSku — Pelaporan Dana BOS & SPJ Otomatis',
    icon: iconPath,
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
  if (OPEN_MODE === 'browser') {
    if (resolvedStartUrl) {
      openInDefaultBrowser(resolvedStartUrl);
    }
    return;
  }
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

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

    if (OPEN_MODE === 'window') {
      createMainWindow(resolvedStartUrl);
    } else {
      createSystemTray(resolvedStartUrl);
      openInDefaultBrowser(resolvedStartUrl);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    dialog.showErrorBox(
      'Gagal Memulai Server Lokal SIAP-BOSku',
      `Aplikasi tidak dapat memulai database SQLite lokal.\n\nDetail: ${message}`
    );
    app.quit();
  }

  app.on('activate', () => {
    if (OPEN_MODE === 'browser') {
      if (resolvedStartUrl) {
        openInDefaultBrowser(resolvedStartUrl);
      }
      return;
    }
    if (BrowserWindow.getAllWindows().length === 0 && resolvedStartUrl) {
      createMainWindow(resolvedStartUrl);
    }
  });
});

app.on('before-quit', (event) => {
  if (tray) {
    tray.destroy();
    tray = null;
  }
  if (embeddedServer && !shutdownCompleted) {
    event.preventDefault();
    void closeEmbeddedSqliteServer().finally(() => {
      shutdownCompleted = true;
      app.quit();
    });
  }
});

app.on('window-all-closed', () => {
  if (OPEN_MODE === 'browser') {
    // Tetap aktif di System Tray selama server lokal SQLite dibutuhkan browser
    return;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
