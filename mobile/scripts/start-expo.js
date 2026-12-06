const { spawn } = require('child_process');
const { syncIp } = require('./sync-ip');

// 1. Synchronise .env avec l'IP Wi-Fi active et récupère cette IP
const { ip } = syncIp();

// 2. Force Expo / Metro à diffuser le QR code sur l'IP Wi-Fi (et non sur Ethernet 2 / 192.168.0.100)
const env = {
  ...process.env,
  REACT_NATIVE_PACKAGER_HOSTNAME: ip || '127.0.0.1',
};

const extraArgs = process.argv.slice(2);
const child = spawn('npx', ['expo', 'start', ...extraArgs], {
  stdio: 'inherit',
  shell: true,
  env,
});

child.on('exit', (code) => {
  process.exit(code || 0);
});
