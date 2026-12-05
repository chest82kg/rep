// server/roster-test-server.js
//
// ОТДЕЛЬНЫЙ ЛОКАЛЬНЫЙ СТЕНД РОСТЕРОВ.
//
// Не использовать на VPS и не открывать в интернет.
// Настоящей проверки личности здесь нет: тестовый вход
// создаёт сессию искусственного аккаунта.
//
// Обычный index.js и база mt_test не используются.

import http from 'node:http';
import pg from 'pg';

import {
  createSession,
  findActiveSession
} from './sessions.js';

import { createSessionCookie } from './session-cookie.js';
import { hasTrustedOrigin } from './request-origin.js';
import { handleRosterRoute } from './roster-routes.js';

const { Pool } = pg;

const HOST = '127.0.0.1';
const PORT = 3002;

const TRUSTED_ORIGIN = 'http://127.0.0.1:5173';

// Отдельное имя: cookie не разделяются по портам.
const TEST_COOKIE_NAME = 'mt_roster_test_session';

// Постоянный ID относится только к искусственному аккаунту
// в тестовой базе. Он не передаётся клиентом.
const TEST_ACCOUNT_ID =
  'f7d54bce-5c0b-4b4f-9f22-5d7d54108001';

const pool = new Pool({
  host: '127.0.0.1',
  port: 15432,
  database: 'mt_schema_check',
  user: 'mt_test',
  password: 'mt_local_test_only',
  connectionTimeoutMillis: 3000
});

function sendJson(response, status, data) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });

  response.end(JSON.stringify(data));
}

function readTestCookie(request) {
  const header = request.headers.cookie;

  if (typeof header !== 'string') {
    return { token: null, ambiguous: false };
  }

  const values = [];

  for (const part of header.split(';')) {
    const separator = part.indexOf('=');

    if (separator === -1) continue;

    const name = part.slice(0, separator).trim();

    if (name === TEST_COOKIE_NAME) {
      values.push(part.slice(separator + 1).trim());
    }
  }

  return {
    token: values.length === 1 ? values[0] : null,
    ambiguous: values.length > 1
  };
}

function makeTestCookie(token, expiresAt) {
  const normalCookie = createSessionCookie({
    token,
    expiresAt,
    mode: 'local'
  });

  const prefix = 'mt_session=';

  if (!normalCookie.startsWith(prefix)) {
    throw new Error('Неожиданный формат cookie сессии');
  }

  return (
    `${TEST_COOKIE_NAME}=` +
    normalCookie.slice(prefix.length)
  );
}

async function resolveTestAccount(request) {
  const { token, ambiguous } = readTestCookie(request);

  if (ambiguous) {
    return { error: 'ambiguous_cookie' };
  }

  if (!token) {
    return { accountId: null };
  }

  const session = await findActiveSession(pool, token);

  // На этом стенде принимаем только сессию
  // заранее заданного искусственного аккаунта.
  if (!session || session.account_id !== TEST_ACCOUNT_ID) {
    return { accountId: null };
  }

  return { accountId: session.account_id };
}

async function handleTestLogin(request, response) {
  if (!hasTrustedOrigin(request, TRUSTED_ORIGIN)) {
    sendJson(response, 403, { code: 'forbidden' });
    return;
  }

  if (readTestCookie(request).ambiguous) {
    sendJson(response, 400, { code: 'invalid_request' });
    return;
  }

  try {
    // Не перезаписываем существующий аккаунт при повторном входе.
    await pool.query(
      `
        INSERT INTO accounts (id, display_name)
        VALUES ($1, $2)
        ON CONFLICT (id) DO NOTHING
      `,
      [TEST_ACCOUNT_ID, 'Локальный тест ростеров']
    );

    const { token, session } = await createSession(
      pool,
      TEST_ACCOUNT_ID
    );

    response.setHeader(
      'Set-Cookie',
      makeTestCookie(token, session.expires_at)
    );

    sendJson(response, 200, {
      authenticated: true,
      displayName: 'Локальный тест ростеров',
      expiresAt: session.expires_at.toISOString()
    });
  } catch (error) {
    // Токен и cookie не записываем в журнал.
    console.error(
      'Ошибка тестового входа:',
      error?.message || 'неизвестная ошибка'
    );

    sendJson(response, 503, { code: 'unavailable' });
  }
}

async function handleTestSession(request, response) {
  try {
    const result = await resolveTestAccount(request);

    if (result.error) {
      sendJson(response, 400, { code: 'invalid_request' });
      return;
    }

    sendJson(response, 200, {
      authenticated: Boolean(result.accountId),
      displayName: result.accountId
        ? 'Локальный тест ростеров'
        : null
    });
  } catch (error) {
    console.error(
      'Ошибка проверки тестовой сессии:',
      error?.message || 'неизвестная ошибка'
    );

    sendJson(response, 503, { code: 'unavailable' });
  }
}

async function handleRequest(request, response) {
  if (
    request.method === 'GET' &&
    request.url === '/health'
  ) {
    try {
      const result = await pool.query(
        'SELECT current_database() AS database'
      );

      sendJson(response, 200, {
        status: 'ok',
        database: result.rows[0].database,
        mode: 'local-roster-test'
      });
    } catch (error) {
      console.error(
        'Ошибка тестовой базы:',
        error?.message || 'неизвестная ошибка'
      );

      sendJson(response, 503, { code: 'unavailable' });
    }

    return;
  }

  if (
    request.method === 'POST' &&
    request.url === '/api/roster-test/login'
  ) {
    await handleTestLogin(request, response);
    return;
  }

  if (
    request.method === 'GET' &&
    request.url === '/api/roster-test/session'
  ) {
    await handleTestSession(request, response);
    return;
  }

  const path = (request.url || '').split('?')[0];

  if (
    path === '/api/rosters' ||
    path.startsWith('/api/rosters/')
  ) {
    let identity;

    try {
      identity = await resolveTestAccount(request);
    } catch (error) {
      console.error(
        'Ошибка проверки сессии ростеров:',
        error?.message || 'неизвестная ошибка'
      );

      sendJson(response, 503, { code: 'unavailable' });
      return;
    }

    if (identity.error) {
      sendJson(response, 400, { code: 'invalid_request' });
      return;
    }

    await handleRosterRoute({
      request,
      response,
      db: pool,
      accountId: identity.accountId,
      trustedOrigin: TRUSTED_ORIGIN
    });

    return;
  }

  sendJson(response, 404, { code: 'not_found' });
}

const server = http.createServer((request, response) => {
  handleRequest(request, response).catch(error => {
    console.error(
      'Необработанная ошибка тестового сервера:',
      error?.message || 'неизвестная ошибка'
    );

    if (!response.headersSent) {
      sendJson(response, 500, { code: 'unavailable' });
    } else {
      response.destroy();
    }
  });
});

server.on('error', error => {
  console.error(
    'Не удалось запустить тестовый сервер:',
    error.message
  );

  process.exitCode = 1;
  pool.end().catch(() => {});
});

server.listen(PORT, HOST, () => {
  console.log(
    `Тестовый сервер ростеров: http://${HOST}:${PORT}`
  );
  console.log('База: mt_schema_check');
  console.log('Режим: только локальный тест');
});