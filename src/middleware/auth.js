const jwt = require('jsonwebtoken');

function getJwtSecret() {
  return process.env.JWT_SECRET || 'dev_secret_papeleria_2026';
}

function createAuthMiddleware(db) {
  return async function authenticateToken(req, res, next) {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    if (!token) {
      return res.status(401).json({
        error: 'No autorizado. Debes iniciar sesión para continuar.',
      });
    }

    try {
      const payload = jwt.verify(token, getJwtSecret());

      if (payload.jti) {
        const { rows } = await db.query(
          'SELECT jti FROM sesiones_revocadas WHERE jti = $1',
          [payload.jti]
        );
        if (rows.length > 0) {
          return res.status(401).json({
            error: 'La sesión fue cerrada. Inicia sesión nuevamente.',
          });
        }
      }

      req.user = payload;
      req.token = token;
      return next();
    } catch (_err) {
      return res.status(401).json({
        error: 'Token inválido o expirado. Inicia sesión nuevamente.',
      });
    }
  };
}

module.exports = { createAuthMiddleware, getJwtSecret };
