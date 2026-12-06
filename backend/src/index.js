require('dotenv').config();
const express   = require('express');
const cors      = require('cors');
const http      = require('http');
const { Server } = require('socket.io');

// ── Routes ────────────────────────────────────────────────
const authRoutes      = require('./routes/auth');
const deviceRoutes    = require('./routes/devices');
const lockRoutes      = require('./routes/locks');
const scenarioRoutes  = require('./routes/scenarios');
const energyRoutes    = require('./routes/energy');
const dashboardRoutes = require('./routes/dashboard');
const webhookRoutes   = require('./routes/webhooks');
const iloqRoutes      = require('./routes/iloq');    // ← iLOQ REST API v2

// Admin routes (AZURE_ADMIN only)
const adminTenantRoutes = require('./routes/admin/tenants');
const adminUserRoutes   = require('./routes/admin/users');

// Middlewares de sécurité et sanitarisation
const { securityHeaders, requestSanitizer } = require('./middleware/sanitize');

// ── Services ──────────────────────────────────────────────
const ruleEngine = require('./services/ruleEngine');
const iloqSync = require('./services/iloqSync');           // connexion automatique iLOQ
const energyRecorder = require('./services/energyRecorder'); // collecte kWh / W des Shelly
const shellyMqttService = require('./services/shellyMqttService'); // communication MQTT temps réel
const shellyArchive = require('./services/shellyArchiveService');  // archivage 31 col. + anti-saturation
const prisma = require('./lib/prisma');
// NOTE: iloqPoller.js SUPPRIMÉ — remplacé par le récepteur Webhook /api/webhooks/iloq/:token

const app    = express();
const server = http.createServer(app);

const corsOptions = {
  origin: (origin, callback) => {
    // Autorise toutes les connexions depuis l'app mobile (Expo Go, tunnel, LAN, Web)
    return callback(null, true);
  },
  credentials: true,
};

const io     = new Server(server, {
  cors: corsOptions,
});

// ── Middlewares de Sécurité et Sanitarisation ───────────
app.use(securityHeaders);
app.use(cors(corsOptions));
app.use(express.json({ limit: '100kb' })); // Protection anti-DoS : limite la taille du payload à 100kb
app.use(requestSanitizer);                 // Assainissement des null bytes, prototype pollution, etc.

// Tolérance aux doubles préfixes /api/api si l'URL configurée dans le client se termine par /api
app.use((req, res, next) => {
  if (req.url.startsWith('/api/api/')) {
    req.url = req.url.replace('/api/api/', '/api/');
  }
  next();
});

// Partager io et ruleEngine avec les routes via app.locals
app.set('io', io);
app.set('ruleEngine', ruleEngine);
ruleEngine.setIo(io);

// Injecter io et ruleEngine dans le routeur webhooks
webhookRoutes._io         = io;
webhookRoutes._ruleEngine = ruleEngine;

// ── Routes publiques ──────────────────────────────────────
app.use('/api/auth',      authRoutes);
app.use('/api/webhooks',  webhookRoutes); // Pas d'auth — token dans l'URL

// ── Routes client (authentifiées + tenant-scoped) ─────────
app.use('/api/devices',   deviceRoutes);
app.use('/api/locks',     lockRoutes);
app.use('/api/scenarios', scenarioRoutes);
app.use('/api/energy',    energyRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/iloq',      iloqRoutes);      // ← iLOQ REST API v2

// ── Routes Admin (AZURE_ADMIN uniquement) ─────────────────
app.use('/api/admin/tenants', adminTenantRoutes);
app.use('/api/admin/users',   adminUserRoutes);

// ── Health Check & Auto-Discovery ─────────────────────────
const networkDiscovery = require('./services/networkDiscovery');

app.get('/api/health', (req, res) => {
  const ip = networkDiscovery.getLocalIp();
  const port = process.env.PORT || 4000;
  res.json({
    status: 'ok',
    service: 'green-agency-backend',
    version: '2.0.0',
    ip,
    ips: networkDiscovery.getAllLocalIps(),
    url: `http://${ip}:${port}`,
    mqtt: shellyMqttService.getMqttStatus(),
    time: new Date().toISOString()
  });
});

// ── Gestionnaire d'erreurs global sécurisé ─────────────────
// Empêche la fuite de détails internes (stacktraces, erreurs SQL Prisma) aux attaquants
app.use((err, req, res, next) => {
  console.error('[GLOBAL ERROR HANDLER]', err.message);
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Corps de la requête trop volumineux (maximum 100 Ko)' });
  }
  res.status(err.status || 500).json({
    error: process.env.NODE_ENV === 'production'
      ? 'Une erreur interne est survenue'
      : err.message || 'Erreur serveur'
  });
});

// ── WebSocket ─────────────────────────────────────────────
io.on('connection', (socket) => {
  console.log(`[WS] Client connecté: ${socket.id}`);

  socket.on('join:agency', (agencyId) => {
    if (agencyId) {
      socket.join(`agency:${agencyId}`);
      console.log(`[WS] Socket ${socket.id} → room agency:${agencyId}`);
    }
  });

  socket.on('join:user', (userId) => {
    if (userId) {
      socket.join(`user:${userId}`);
      console.log(`[WS] Socket ${socket.id} → room personnelle user:${userId}`);
    }
  });

  socket.on('disconnect', () => {
    console.log(`[WS] Client déconnecté: ${socket.id}`);
  });
});

// ── Démarrage ─────────────────────────────────────────────
const PORT = process.env.PORT || 4000;
server.listen(PORT, '0.0.0.0', () => {
  const localIp = networkDiscovery.getLocalIp();
  console.log(`\n🟢 Green Agency Backend v2.0 → http://${localIp}:${PORT} (LAN & localhost)`);
  console.log(`📡 WebSocket & Auto-Discovery actifs`);
  console.log(`🔗 iLOQ Webhook → POST /api/webhooks/iloq/<token>`);
  console.log(`🔐 Admin API    → /api/admin/tenants | /api/admin/users`);
  console.log(`⚡ Rule Engine  → Actif (EventEmitter)\n`);

  // Deux profils seulement : l'ancien rôle OPERATOR devient un utilisateur client (MANAGER)
  prisma.user.updateMany({ where: { role: 'OPERATOR' }, data: { role: 'MANAGER' } }).catch(() => {});

  // Découverte réseau automatique + MQTT + archivage actif + iLOQ + collecte d'énergie
  networkDiscovery.startDiscovery(PORT);
  shellyMqttService.start({ io, prisma, ruleEngine }).catch((err) => {
    console.warn('[MQTT] Démarrage différé :', err.message);
  });
  shellyArchive.startRetentionScheduler();
  iloqSync.start(io);
  energyRecorder.start(io);
});
