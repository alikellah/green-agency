const dgram = require('dgram');
const os = require('os');

const DISCOVERY_PORT = 41234;
const MAGIC_QUERY = 'GREEN_AGENCY_DISCOVER';

function getLocalIp() {
  const nets = os.networkInterfaces();
  const candidates = [];

  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')) {
        candidates.push({ name, address: net.address });
      }
    }
  }

  const wifi = candidates.find((c) => /wi-?fi|wlan/i.test(c.name));
  if (wifi) return wifi.address;

  const eth = candidates.find((c) => /ethernet/i.test(c.name) && !/vEthernet|WSL|Hyper-V/i.test(c.name));
  if (eth) return eth.address;

  return candidates[0]?.address || '127.0.0.1';
}

function getAllLocalIps() {
  const nets = os.networkInterfaces();
  const list = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')) {
        list.push(net.address);
      }
    }
  }
  return list;
}

/**
 * Démarre un répondeur UDP sur le réseau local pour permettre aux téléphones
 * de trouver automatiquement l'IP du serveur sans aucune configuration manuelle.
 */
function startDiscovery(httpPort = 4000) {
  try {
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });

    sock.on('message', (msg, rinfo) => {
      const text = msg.toString().trim();
      if (text === MAGIC_QUERY) {
        const ip = getLocalIp();
        const payload = JSON.stringify({
          service: 'green-agency-backend',
          version: '2.0.0',
          ip,
          ips: getAllLocalIps(),
          port: httpPort,
          url: `http://${ip}:${httpPort}`,
        });
        sock.send(Buffer.from(payload), rinfo.port, rinfo.address, () => {});
      }
    });

    sock.on('error', (err) => {
      console.warn('[Discovery UDP] Avertissement :', err.message);
    });

    sock.bind(DISCOVERY_PORT, '0.0.0.0', () => {
      try {
        sock.setBroadcast(true);
      } catch {}
    });

    return sock;
  } catch (err) {
    console.warn('[Discovery UDP] Non disponible :', err.message);
    return null;
  }
}

module.exports = { startDiscovery, getLocalIp, getAllLocalIps };
