// Временный локальный стенд.
// Эти настройки и тестовый пароль нельзя использовать на VPS.

import pg from 'pg';

import { createApp } from './app.js';

const { Pool } = pg;

const HOST = '127.0.0.1';
const PORT = 3001;

const pool = new Pool({
  host: '127.0.0.1',
  port: 15432,
  database: 'mt_test',
  user: 'mt_test',
  password: 'mt_local_test_only',
  connectionTimeoutMillis: 3000
});

const server = createApp(pool, {
  trustedOrigin: 'http://127.0.0.1:3001',
  cookieMode: 'local'
});

server.on('error', error => {
  console.error('Не удалось запустить сервер:', error.message);
  process.exitCode = 1;
});

server.listen(PORT, HOST, () => {
  console.log(`Локальный сервер: http://${HOST}:${PORT}`);
});