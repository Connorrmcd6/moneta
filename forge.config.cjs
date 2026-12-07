const { execFileSync } = require('node:child_process');
const path = require('node:path');

module.exports = {
  packagerConfig: {
    asar: true,
    appBundleId: 'com.moneta.budget',
    icon:
      process.platform === 'darwin'
        ? 'frontend/assets/moneta.icns'
        : process.platform === 'win32'
          ? 'frontend/assets/moneta.ico'
          : 'frontend/assets/moneta.png',
    extraResource: ['dist/sidecar/budget-backend'],
    ignore: [/^\/\.venv/, /^\/source/, /^\/budget\.sqlite3$/],
  },
  hooks: {
    // Packaging breaks Electron's signature, and macOS reports a quarantined app with a broken signature as damaged.
    postPackage: async (_forgeConfig, { platform, outputPaths }) => {
      if (platform !== 'darwin') return;
      for (const outputPath of outputPaths) {
        const appPath = path.join(outputPath, 'Moneta.app');
        execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], {
          stdio: 'inherit',
        });
        execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], {
          stdio: 'inherit',
        });
      }
    },
  },
  makers: [
    {
      name: '@electron-forge/maker-zip',
      platforms: ['darwin', 'linux', 'win32'],
    },
  ],
};
