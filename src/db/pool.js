const { Pool } = require('pg');

function createPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('Falta la variable de entorno DATABASE_URL');
  }

  const useSsl =
    process.env.DATABASE_SSL === 'true' ||
    process.env.NODE_ENV === 'production';

  return new Pool({
    connectionString,
    ssl: useSsl ? { rejectUnauthorized: false } : false,
  });
}

module.exports = { createPool };
