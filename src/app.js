const express = require('express');
const cors = require('cors');
const { createAuthMiddleware } = require('./middleware/auth');
const { createAuthRouter } = require('./routes/auth.routes');
const { createCatalogosRouter } = require('./routes/catalogos.routes');
const { createVentasRouter } = require('./routes/ventas.routes');

function createApp(db) {
  const app = express();

  const corsOrigin = process.env.CORS_ORIGIN || '*';
  app.use(cors({ origin: corsOrigin === '*' ? true : corsOrigin }));
  app.use(express.json());

  const authenticateToken = createAuthMiddleware(db);

  app.get('/api/health', async (_req, res) => {
    try {
      await db.query('SELECT 1');
      return res.json({ status: 'ok', service: 'ventas-api', db: 'connected' });
    } catch (err) {
      return res.status(500).json({ status: 'error', error: err.message });
    }
  });

  app.use('/api/auth', createAuthRouter(db, authenticateToken));
  app.use('/api/catalogos', authenticateToken, createCatalogosRouter(db));
  app.use('/api/ventas', authenticateToken, createVentasRouter(db));

  app.use((req, res) => {
    res.status(404).json({ error: `Ruta no encontrada: ${req.method} ${req.path}` });
  });

  app.use((err, _req, res, _next) => {
    console.error('Error interno en API:', err);
    res.status(500).json({
      error: 'Error interno del servidor',
      detalle: process.env.NODE_ENV === 'production' ? undefined : err.message,
    });
  });

  return app;
}

module.exports = { createApp };
