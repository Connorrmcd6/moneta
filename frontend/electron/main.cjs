const { app, BrowserWindow } = require('electron');
const { spawn } = require('node:child_process');
const { existsSync, mkdirSync, watch } = require('node:fs');
const path = require('node:path');

app.setName('Moneta');

let backend;
let shutdownRequested = false;
let mainWindow;
let backendWatcher;
let backendRestartTimer;
let restartingBackend = false;

function backendPaths() {
  if (app.isPackaged) {
    const executable = process.platform === 'win32' ? 'budget-backend.exe' : 'budget-backend';
    return {
      command: path.join(process.resourcesPath, 'budget-backend', executable),
      args: [],
      cwd: process.resourcesPath,
    };
  }
  return {
    command: 'uv',
    args: ['run', 'python', 'backend/main.py'],
    cwd: app.getAppPath(),
  };
}

function databasePaths() {
  const userData = app.getPath('userData');
  mkdirSync(userData, { recursive: true });
  const legacyCandidates = [
    path.join(app.getPath('appData'), 'moneta-budget', 'budget.sqlite3'),
    path.join(app.getAppPath(), 'budget.sqlite3'),
  ];
  return {
    database: path.join(userData, 'budget.sqlite3'),
    legacyDatabase: legacyCandidates.find((candidate) => existsSync(candidate)) ?? '',
  };
}

function startBackend() {
  const location = backendPaths();
  const databases = databasePaths();
  const child = spawn(location.command, location.args, {
    cwd: location.cwd,
    detached: !app.isPackaged && process.platform !== 'win32',
    env: {
      ...process.env,
      BUDGET_DB: databases.database,
      BUDGET_LEGACY_DB: databases.legacyDatabase,
      BUDGET_PORT: '0',
      PYTHONUNBUFFERED: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  backend = child;
  child.stderr.on('data', (chunk) => process.stderr.write(chunk));

  return new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(
      () => reject(new Error('Budget backend did not start in time.')),
      15000,
    );
    child.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once('exit', (code) => {
      clearTimeout(timeout);
      if (!shutdownRequested) reject(new Error(`Budget backend exited (${code}).`));
    });
    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
      const match = output.match(/(?:^|\n)READY (\d+)(?:\n|$)/);
      if (match) {
        clearTimeout(timeout);
        resolve(`http://127.0.0.1:${match[1]}`);
      }
    });
  });
}

function stopBackend(child) {
  if (!child || child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      resolve();
    };
    const timeout = setTimeout(() => {
      try {
        if (process.platform === 'win32') {
          spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true });
        } else if (child.pid) {
          process.kill(-child.pid, 'SIGKILL');
        }
      } catch {
        child.kill('SIGKILL');
      }
      finish();
    }, 5000);
    child.once('exit', finish);
    try {
      if (process.platform === 'win32') {
        spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true });
      } else if (child.pid) {
        process.kill(-child.pid, 'SIGTERM');
      }
    } catch {
      child.kill();
    }
  });
}

function watchBackendSource() {
  if (app.isPackaged) return;
  const backendDirectory = path.join(app.getAppPath(), 'backend');
  backendWatcher = watch(backendDirectory, { persistent: false }, (_event, filename) => {
    if (filename?.toString() !== 'main.py') return;
    clearTimeout(backendRestartTimer);
    backendRestartTimer = setTimeout(() => {
      void restartBackend();
    }, 250);
  });
  backendWatcher.on('error', (error) =>
    console.error('Could not watch backend source files:', error),
  );
}

async function restartBackend() {
  if (app.isPackaged || restartingBackend || shutdownRequested || !mainWindow) return;
  restartingBackend = true;
  try {
    console.log('Backend source changed; restarting the development backend.');
    await stopBackend(backend);
    const backendUrl = await startBackend();
    await mainWindow.loadURL(backendUrl);
  } catch (error) {
    console.error('Could not restart the development backend:', error);
  } finally {
    restartingBackend = false;
  }
}

async function createWindow() {
  const backendUrl = await startBackend();
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 900,
    minHeight: 650,
    backgroundColor: '#101110',
    icon:
      process.platform === 'darwin'
        ? undefined
        : path.join(app.getAppPath(), 'frontend/assets/moneta.png'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, target) => {
    if (target !== backendUrl && !target.startsWith(`${backendUrl}/`)) event.preventDefault();
  });
  await mainWindow.loadURL(backendUrl);
  watchBackendSource();
}

app
  .whenReady()
  .then(createWindow)
  .catch((error) => {
    console.error(error);
    app.quit();
  });

app.on('before-quit', () => {
  shutdownRequested = true;
  clearTimeout(backendRestartTimer);
  backendWatcher?.close();
  if (!backend || backend.killed) return;
  try {
    if (app.isPackaged) {
      backend.kill();
    } else if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(backend.pid), '/t', '/f'], { windowsHide: true });
    } else if (backend.pid) {
      process.kill(-backend.pid, 'SIGTERM');
    }
  } catch (error) {
    console.error('Could not stop the budget backend process tree:', error);
    backend.kill();
  }
});
app.on('window-all-closed', () => app.quit());
