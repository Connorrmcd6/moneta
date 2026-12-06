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
  makers: [
    {
      name: '@electron-forge/maker-zip',
      platforms: ['darwin', 'linux', 'win32'],
    },
  ],
};
