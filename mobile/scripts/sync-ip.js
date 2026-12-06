const os = require('os');
const fs = require('fs');
const path = require('path');

function getLocalIp() {
  const nets = os.networkInterfaces();
  const candidates = [];

  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        if (!net.address.startsWith('169.254.')) {
          candidates.push({ name, address: net.address });
        }
      }
    }
  }

  // Priorité au Wi-Fi ou Ethernet actif
  const wifi = candidates.find(c => /wi-?fi/i.test(c.name));
  if (wifi) return wifi.address;

  const eth = candidates.find(c => /ethernet/i.test(c.name) && !/vEthernet/i.test(c.name));
  if (eth) return eth.address;

  return candidates[0]?.address || '127.0.0.1';
}

function syncIp(options = {}) {
  if (process.env.EAS_BUILD || process.env.CI) {
    return { ip: null, url: process.env.EXPO_PUBLIC_API_URL || '' };
  }
  const silent = !!options.silent;
  const detectedIp = getLocalIp();
  const envPath = path.resolve(__dirname, '..', '.env');
  const targetPort = 4000;
  const targetUrl = `http://${detectedIp}:${targetPort}`;

  let content = '';
  if (fs.existsSync(envPath)) {
    content = fs.readFileSync(envPath, 'utf8');
  }

  const regex = /^EXPO_PUBLIC_API_URL=.*$/m;
  let newContent = '';

  if (regex.test(content)) {
    // Si l'URL actuelle pointe déjà vers une URL de prod ou externe sans IP locale, ne pas écraser
    const currentLine = content.match(regex)[0];
    const currentVal = currentLine.replace('EXPO_PUBLIC_API_URL=', '').trim();
    const isLocal =
      !currentVal ||
      currentVal.includes('localhost') ||
      currentVal.includes('127.0.0.1') ||
      /^https?:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(currentVal);

    if (isLocal) {
      newContent = content.replace(regex, `EXPO_PUBLIC_API_URL=${targetUrl}`);
    } else {
      if (!silent) console.log(`[Green Agency] URL distante conservée : ${currentVal}`);
      return { ip: detectedIp, url: currentVal };
    }
  } else {
    newContent = (content ? content.trimEnd() + '\n' : '') +
      `# URL du backend Green Agency auto-synchronisée avec l'IP locale\nEXPO_PUBLIC_API_URL=${targetUrl}\n`;
  }

  if (newContent !== content) {
    fs.writeFileSync(envPath, newContent, 'utf8');
    if (!silent) {
      console.log(`[Green Agency] 📡 IP Wi-Fi locale : ${detectedIp}`);
      console.log(`[Green Agency] 🚀 .env synchronisé → EXPO_PUBLIC_API_URL=${targetUrl}`);
    }
  } else if (!silent) {
    console.log(`[Green Agency] 📡 .env déjà à jour → EXPO_PUBLIC_API_URL=${targetUrl}`);
  }

  // Forcer Expo CLI / Metro à utiliser l'IP Wi-Fi (192.168.1.x) et NON la carte Ethernet 2 secondaire (192.168.0.100)
  process.env.REACT_NATIVE_PACKAGER_HOSTNAME = detectedIp;

  return { ip: detectedIp, url: targetUrl };
}

if (require.main === module) {
  syncIp();
}

module.exports = { syncIp, getLocalIp };
