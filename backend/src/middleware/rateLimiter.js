/**
 * Middleware Rate Limiter pour la protection de l'authentification (Anti Brute-Force & Credential Stuffing)
 * Maintient une fenêtre glissante en mémoire pour limiter les tentatives de connexion par IP et compte.
 */

class LoginRateLimiter {
  constructor(options = {}) {
    this.maxAttempts = options.maxAttempts || 5;       // Max 5 tentatives infructueuses
    this.windowMs = options.windowMs || 15 * 60 * 1000; // Fenêtre de 15 minutes
    this.attempts = new Map(); // key -> { count, firstAttempt, lockedUntil }

    // Nettoyage régulier des entrées expirées toutes les 10 minutes
    setInterval(() => this._cleanup(), 10 * 60 * 1000).unref();
  }

  _getKey(req) {
    const ip = req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return `${ip}:${email}`;
  }

  _cleanup() {
    const now = Date.now();
    for (const [key, data] of this.attempts.entries()) {
      if (now - data.firstAttempt > this.windowMs && (!data.lockedUntil || now > data.lockedUntil)) {
        this.attempts.delete(key);
      }
    }
  }

  middleware() {
    return (req, res, next) => {
      const key = this._getKey(req);
      const now = Date.now();
      const record = this.attempts.get(key);

      if (record && record.lockedUntil && now < record.lockedUntil) {
        const remainingSeconds = Math.ceil((record.lockedUntil - now) / 1000);
        const remainingMinutes = Math.ceil(remainingSeconds / 60);
        res.setHeader('Retry-After', remainingSeconds);
        return res.status(429).json({
          error: `Trop de tentatives de connexion infructueuses. Votre accès est temporairement bloqué pendant ${remainingMinutes} minute(s).`
        });
      }

      // Attacher des helpers à req pour enregistrer l'échec ou le succès
      req.recordLoginFailure = () => {
        const rec = this.attempts.get(key) || { count: 0, firstAttempt: now, lockedUntil: null };
        rec.count += 1;

        if (now - rec.firstAttempt > this.windowMs) {
          rec.count = 1;
          rec.firstAttempt = now;
        }

        if (rec.count >= this.maxAttempts) {
          rec.lockedUntil = now + this.windowMs;
          console.warn(`[SECURITY] Blocage temporaire anti-brute-force activé pour ${key} (${this.maxAttempts} échecs)`);
        }

        this.attempts.set(key, rec);
      };

      req.recordLoginSuccess = () => {
        this.attempts.delete(key);
      };

      next();
    };
  }
}

const loginLimiter = new LoginRateLimiter({
  maxAttempts: 50,
  windowMs: 5 * 60 * 1000 // 5 minutes
});

module.exports = { loginLimiter };
