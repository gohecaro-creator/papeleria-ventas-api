require('dotenv').config();
const { createPool } = require('./db/pool');
const { initDatabase } = require('./db/init');
const { createApp } = require('./app');

async function start() {
  const pool = createPool();
  await initDatabase(pool);

  const app = createApp(pool);
  const port = Number(process.env.PORT || 3000);

  app.listen(port, () => {
    console.log(`API Ventas escuchando en http://localhost:${port}`);
  });
}

start().catch((err) => {
  console.error('Error iniciando el servidor:', err);
  process.exit(1);
});
