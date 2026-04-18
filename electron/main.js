'use strict';

// PC_Login_Control_System - Electron Main Process

const {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  powerMonitor,
  net,
} = require('electron');
const path         = require('path');
const fs           = require('fs');
const { execSync } = require('child_process');
const { autoUpdater } = require('electron-updater');

// GAS Deploy URL
const GAS_URL = 'https://script.google.com/macros/s/YOUR_GAS_DEPLOY_URL/exec';

// Session file: stores logged-in user info (cleared after logout is sent)
function getSessionFilePath() {
  return path.join(app.getPath('userData'), 'session.json');
}

// =====================================================
// State
// =====================================================
let mainWindow  = null;
let isLoggedIn  = false;
let currentUser = null;
let isQuitting  = false;

// =====================================================
// Auto updater (GitHub Releases)
// =====================================================
function setupAutoUpdater() {
  if (!app.isPackaged) {
    console.log('[Updater] Dev mode, skipping');
    return;
  }

  autoUpdater.autoDownload         = true;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.logger               = require('electron-log');
  autoUpdater.logger.transports.file.level = 'info';

  autoUpdater.on('checking-for-update',  () => console.log('[Updater] Checking for updates...'));
  autoUpdater.on('update-available',   (i) => console.log('[Updater] New version found:', i.version));
  autoUpdater.on('update-not-available', () => console.log('[Updater] Already up to date'));
  autoUpdater.on('download-progress',  (p) => console.log(`[Updater] Downloading: ${Math.round(p.percent)}%`));
  autoUpdater.on('error',              (e) => console.error('[Updater] Error:', e.message));

  autoUpdater.on('update-downloaded', (info) => {
    console.log('[Updater] Download complete:', info.version);
    autoUpdater.autoInstallOnAppQuit = false;
    global.updateReady = true;
  });

  autoUpdater.checkForUpdates().catch((e) => console.error('[Updater]', e.message));
  setInterval(() => {
    autoUpdater.checkForUpdates().catch((e) => console.error('[Updater]', e.message));
  }, 60 * 60 * 1000);
}

// =====================================================
// Windows startup registration (Task Scheduler)
// =====================================================
function registerStartup() {
  if (process.platform !== 'win32') return;
  const exePath = process.execPath.replace(/'/g, "''");
  try {
    execSync(
      `schtasks /create /tn "PC_Login_Control" /tr "'${exePath}'" /sc onlogon /rl highest /f`,
      { stdio: 'ignore' }
    );
  } catch (e) {
    console.error('[Startup] Failed to register task scheduler:', e.message);
  }
}

// =====================================================
// Task Manager control
// =====================================================
function disableTaskManager() {
  if (process.platform !== 'win32') return;
  try {
    execSync(
      'reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System" ' +
      '/v "DisableTaskMgr" /t REG_DWORD /d 1 /f',
      { stdio: 'ignore' }
    );
  } catch (e) {
    console.error('[TaskMgr] Failed to disable:', e.message);
  }
}

function enableTaskManager() {
  if (process.platform !== 'win32') return;
  try {
    execSync(
      'reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System" ' +
      '/v "DisableTaskMgr" /t REG_DWORD /d 0 /f',
      { stdio: 'ignore' }
    );
  } catch (e) {}
}

// =====================================================
// Create window
// =====================================================
function createWindow() {
  mainWindow = new BrowserWindow({
    fullscreen:  true,
    kiosk:       true,
    frame:       false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable:   false,
    movable:     false,
    minimizable: false,
    maximizable: false,
    closable:    false,
    webPreferences: {
      preload:          path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration:  false,
      devTools:         false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (isLoggedIn) return;
    const blocked = [
      input.alt && input.key === 'F4',
      input.alt && input.key === 'Tab',
      input.control && input.key === 'Escape',
      input.control && input.key === 'F4',
      input.meta,
    ];
    if (blocked.some(Boolean)) event.preventDefault();
  });

  mainWindow.on('blur', () => {
    if (!isLoggedIn && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.focus();
      mainWindow.setAlwaysOnTop(true, 'screen-saver');
    }
  });

  setInterval(() => {
    if (!isLoggedIn && mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFocused()) {
      mainWindow.focus();
    }
  }, 500);
}

// =====================================================
// Block global shortcuts
// =====================================================
function registerBlockedShortcuts() {
  const blockedKeys = [
    'Super', 'Super+D', 'Super+E', 'Super+R', 'Super+L', 'Super+Tab',
    'Alt+F4', 'Alt+Tab', 'Ctrl+Escape', 'Ctrl+Alt+Delete', 'Ctrl+Shift+Escape',
  ];
  blockedKeys.forEach(key => {
    try {
      globalShortcut.register(key, () => {
        if (isLoggedIn) globalShortcut.unregister(key);
      });
    } catch (e) {}
  });
}

// =====================================================
// HTTPS request to GAS
// =====================================================
function postToGAS(payload) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const req  = net.request({ method: 'POST', url: GAS_URL, redirect: 'follow' });
    req.setHeader('Content-Type', 'application/json');
    let data = '';
    req.on('response', res => {
      res.on('data', chunk => (data += chunk));
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch { reject(new Error('Parse error: ' + data)); }
      });
    });
    req.on('redirect', () => req.followRedirect());
    req.on('error', reject);
    setTimeout(() => reject(new Error('Timeout')), 15000);
    req.write(body);
    req.end();
  });
}

// =====================================================
// Session file management
// =====================================================
function saveSession(user) {
  // Save logged-in user to file so we can match with Event Log on next startup
  try {
    fs.writeFileSync(getSessionFilePath(), JSON.stringify({
      userId:   user.userId,
      userName: user.userName,
      loginAt:  new Date().toISOString(),
    }), 'utf8');
    console.log('[Session] Saved session for:', user.userId);
  } catch (e) {
    console.error('[Session] Failed to save session:', e.message);
  }
}

function clearSession() {
  try {
    if (fs.existsSync(getSessionFilePath())) {
      fs.unlinkSync(getSessionFilePath());
    }
  } catch (e) {}
}

// =====================================================
// Get last shutdown time from Windows Event Log
// Event ID 1074: shutdown initiated by process
// Event ID 6006: Event Log service stopped (= shutdown complete)
// =====================================================
function getLastShutdownTime() {
  try {
    // Try ID 1074 first (most reliable for user-initiated shutdown)
    const result = execSync(
      `powershell -NonInteractive -WindowStyle Hidden -Command ` +
      `"$e = Get-WinEvent -FilterHashtable @{LogName='System'; Id=1074,6006} ` +
      `-MaxEvents 1 -ErrorAction SilentlyContinue; ` +
      `if ($e) { $e.TimeCreated.ToUniversalTime().ToString('o') }"`,
      { timeout: 10000, encoding: 'utf8', stdio: 'pipe' }
    ).trim();

    if (result) {
      console.log('[Logout] Shutdown time from EventLog:', result);
      return result;
    }
  } catch (e) {
    console.error('[Logout] Failed to get shutdown time:', e.message);
  }
  return new Date().toISOString();
}

// =====================================================
// Send logout log on next startup using Event Log time
// =====================================================
async function sendPendingLogout() {
  const sessionPath = getSessionFilePath();
  if (!fs.existsSync(sessionPath)) return;

  try {
    const session = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
    console.log('[Logout] Sending pending logout for:', session.userId);

    // Get actual shutdown time from Windows Event Log
    const shutdownTime = getLastShutdownTime();

    await postToGAS({
      action:    'logout',
      userId:    session.userId,
      userName:  session.userName,
      timestamp: shutdownTime,
    });

    clearSession();
    console.log('[Logout] Sent successfully, time:', shutdownTime);
  } catch (e) {
    console.error('[Logout] Failed to send:', e.message);
  }
}

// =====================================================
// Post-login processing
// =====================================================
function onLoginSuccess(user) {
  isLoggedIn  = true;
  currentUser = user;

  enableTaskManager();
  globalShortcut.unregisterAll();

  // Save session so next startup can send logout log
  saveSession(user);

  if (mainWindow) {
    mainWindow.setKiosk(false);
    mainWindow.setAlwaysOnTop(false);
    mainWindow.setSkipTaskbar(true);
    mainWindow.minimize();
    mainWindow.hide();
  }

  // Install update 3s after login if ready
  if (global.updateReady) {
    console.log('[Updater] Installing update after login');
    setTimeout(() => autoUpdater.quitAndInstall(true, true), 3000);
  }
}

// =====================================================
// IPC handlers
// =====================================================
ipcMain.handle('login-success', (_event, user) => {
  onLoginSuccess(user);
});

// =====================================================
// App startup
// =====================================================
app.whenReady().then(async () => {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) { app.quit(); return; }

  createWindow();
  registerStartup();
  disableTaskManager();
  registerBlockedShortcuts();
  setupAutoUpdater();

  // Send logout log from previous session using Event Log shutdown time
  await sendPendingLogout();
});

// Second instance
app.on('second-instance', () => {
  if (mainWindow) {
    if (!isLoggedIn) mainWindow.show();
    mainWindow.focus();
  }
});

// Before quit
app.on('before-quit', () => {
  if (isQuitting) return;
  isQuitting = true;
  enableTaskManager();
  globalShortcut.unregisterAll();
  // Session file is already saved at login, no action needed here
});

// Background mode
app.on('window-all-closed', () => {
  if (!isQuitting) return;
  app.quit();
});
