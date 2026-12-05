import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

import { createApp } from './app.js';

import {
  createSession,
  revokeSession
} from './sessions.js';

const { Client } = pg;

test('HTTP-проверка гостя и серверной сессии', async () => {
  const client = new Client({
    host: '127.0.0.1',
    port: 15432,
    database: 'mt_schema_check',
    user: 'mt_test',
    password: 'mt_local_test_only',
    connectionTimeoutMillis: 3000
  });

  let connected = false;
  let transactionStarted = false;
  let server = null;

  try {
    await client.connect();
    connected = true;

    const database = await client.query(
      'SELECT current_database() AS name'
    );

    assert.equal(database.rows[0].name, 'mt_schema_check');

    await client.query('BEGIN');
    transactionStarted = true;

    const accountId = randomUUID();

    await client.query(
      `
        INSERT INTO accounts (id, display_name)
        VALUES ($1, $2)
      `,
      [accountId, 'HTTP-тест игрока']
    );

    const created = await createSession(client, accountId);

    server = createApp(client, {
      trustedOrigin: 'http://127.0.0.1:3001',
      cookieMode: 'local'
    });

    server.listen(0, '127.0.0.1');
    await once(server, 'listening');

    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // Без cookie пользователь считается гостем.
    const guestResponse = await fetch(`${baseUrl}/api/session`);

    assert.equal(guestResponse.status, 200);
    assert.equal(
      guestResponse.headers.get('cache-control'),
      'no-store'
    );

    assert.deepEqual(await guestResponse.json(), {
      authenticated: false
    });

    // Действующая сессия возвращает нужный аккаунт.
    const activeResponse = await fetch(`${baseUrl}/api/session`, {
      headers: {
        Cookie: `mt_session=${created.token}`
      }
    });

    assert.equal(activeResponse.status, 200);

    const activeBody = await activeResponse.json();

    assert.equal(activeBody.authenticated, true);
    assert.deepEqual(activeBody.account, {
      id: accountId,
      displayName: 'HTTP-тест игрока'
    });
    assert.equal(
      activeBody.expiresAt,
      created.session.expires_at.toISOString()
    );

    // Неоднозначная cookie не должна давать доступ.
    const duplicateResponse = await fetch(`${baseUrl}/api/session`, {
      headers: {
        Cookie:
          `mt_session=${created.token}; ` +
          `mt_session=${created.token}`
      }
    });

    assert.deepEqual(await duplicateResponse.json(), {
      authenticated: false
    });

    // Создаём отдельную сессию и делаем её истёкшей.
    const expired = await createSession(client, accountId);

    const updateResult = await client.query(
      `
        UPDATE account_sessions
        SET created_at = now() - interval '31 days',
            expires_at = now() - interval '1 day'
        WHERE id = $1
      `,
      [expired.session.id]
    );

    assert.equal(updateResult.rowCount, 1);

    const expiredResponse = await fetch(`${baseUrl}/api/session`, {
      headers: {
        Cookie: `mt_session=${expired.token}`
      }
    });

    assert.equal(expiredResponse.status, 200);
    assert.deepEqual(await expiredResponse.json(), {
      authenticated: false
    });

    // Вторая сессия того же аккаунта имитирует другое устройство.
    const secondDevice = await createSession(client, accountId);

    // После отзыва первая cookie больше не авторизует.
    assert.equal(await revokeSession(client, created.token), true);

    const revokedResponse = await fetch(`${baseUrl}/api/session`, {
      headers: {
        Cookie: `mt_session=${created.token}`
      }
    });

    assert.equal(revokedResponse.status, 200);
    assert.deepEqual(await revokedResponse.json(), {
      authenticated: false
    });

    // Отзыв первой сессии не должен затронуть вторую.
    const secondDeviceResponse = await fetch(
      `${baseUrl}/api/session`,
      {
        headers: {
          Cookie: `mt_session=${secondDevice.token}`
        }
      }
    );

    assert.equal(secondDeviceResponse.status, 200);

    const secondDeviceBody = await secondDeviceResponse.json();

    assert.equal(secondDeviceBody.authenticated, true);
    assert.deepEqual(secondDeviceBody.account, {
      id: accountId,
      displayName: 'HTTP-тест игрока'
    });

    const trustedOrigin = 'http://127.0.0.1:3001';
    const secondCookie = `mt_session=${secondDevice.token}`;

    // Чужой Origin не должен отзывать сессию или удалять cookie.
    const forbiddenLogout = await fetch(
      `${baseUrl}/api/session/logout`,
      {
        method: 'POST',
        headers: {
          Origin: 'http://evil.example',
          Cookie: secondCookie
        }
      }
    );

    assert.equal(forbiddenLogout.status, 403);
    assert.equal(forbiddenLogout.headers.get('set-cookie'), null);

    const stillActive = await fetch(`${baseUrl}/api/session`, {
      headers: {
        Cookie: secondCookie
      }
    });

    assert.equal((await stillActive.json()).authenticated, true);

    // Без Origin выход тоже запрещён.
    const missingOrigin = await fetch(
      `${baseUrl}/api/session/logout`,
      {
        method: 'POST',
        headers: {
          Cookie: secondCookie
        }
      }
    );

    assert.equal(missingOrigin.status, 403);
    assert.equal(missingOrigin.headers.get('set-cookie'), null);

    // С доверенным Origin отзываем вторую сессию.
    const logout = await fetch(`${baseUrl}/api/session/logout`, {
      method: 'POST',
      headers: {
        Origin: trustedOrigin,
        Cookie: secondCookie
      }
    });

    assert.equal(logout.status, 200);
    assert.deepEqual(await logout.json(), {
      success: true
    });

    assert.equal(
      logout.headers.get('set-cookie'),
      'mt_session=; Path=/; HttpOnly; SameSite=Lax; ' +
        'Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT'
    );

    const afterLogout = await fetch(`${baseUrl}/api/session`, {
      headers: {
        Cookie: secondCookie
      }
    });

    assert.deepEqual(await afterLogout.json(), {
      authenticated: false
    });

    // Повторный выход не сообщает, существовала ли сессия.
    const repeatedLogout = await fetch(
      `${baseUrl}/api/session/logout`,
      {
        method: 'POST',
        headers: {
          Origin: trustedOrigin,
          Cookie: secondCookie
        }
      }
    );

    assert.equal(repeatedLogout.status, 200);
    assert.deepEqual(await repeatedLogout.json(), {
      success: true
    });

    // Две активные сессии для проверки HTTP-выхода.
    const deviceA = await createSession(client, accountId);
    const deviceB = await createSession(client, accountId);

    // При двух cookie сервер не должен выбирать,
    // какую именно сессию отзывать.
    const ambiguousLogout = await fetch(
      `${baseUrl}/api/session/logout`,
      {
        method: 'POST',
        headers: {
          Origin: trustedOrigin,
          Cookie:
            `mt_session=${deviceA.token}; ` +
            `mt_session=${deviceB.token}`
        }
      }
    );

    assert.equal(ambiguousLogout.status, 400);
    assert.equal(
      ambiguousLogout.headers.get('set-cookie'),
      null
    );

    assert.deepEqual(await ambiguousLogout.json(), {
      error: 'Неоднозначная cookie сессии'
    });

    // Обе сессии должны оставаться активными.
    for (const device of [deviceA, deviceB]) {
      const check = await fetch(`${baseUrl}/api/session`, {
        headers: {
          Cookie: `mt_session=${device.token}`
        }
      });

      assert.equal(check.status, 200);
      assert.equal((await check.json()).authenticated, true);
    }

    // Обычный HTTP-выход устройства A.
    const logoutA = await fetch(`${baseUrl}/api/session/logout`, {
      method: 'POST',
      headers: {
        Origin: trustedOrigin,
        Cookie: `mt_session=${deviceA.token}`
      }
    });

    assert.equal(logoutA.status, 200);

    const checkA = await fetch(`${baseUrl}/api/session`, {
      headers: {
        Cookie: `mt_session=${deviceA.token}`
      }
    });

    assert.deepEqual(await checkA.json(), {
      authenticated: false
    });

    // Сессия устройства B остаётся активной.
    const checkB = await fetch(`${baseUrl}/api/session`, {
      headers: {
        Cookie: `mt_session=${deviceB.token}`
      }
    });

    assert.equal((await checkB.json()).authenticated, true);

    // Проверочный маршрут использует именно тестовую базу.
    const healthResponse = await fetch(`${baseUrl}/health`);

    assert.deepEqual(await healthResponse.json(), {
      status: 'ok',
      database: 'mt_schema_check'
    });
  } finally {
    try {
      if (server) {
        await new Promise((resolve, reject) => {
          server.close(error => {
            if (error) reject(error);
            else resolve();
          });
        });
      }
    } finally {
      try {
        if (transactionStarted) {
          await client.query('ROLLBACK');
        }
      } finally {
        if (connected) {
          await client.end();
        }
      }
    }
  }
});

test('HTTP-проверка сообщает об ошибке базы', async () => {
  const failingDb = {
    async query() {
      throw new Error('Тестовая недоступность БД');
    }
  };

  const server = createApp(failingDb, {
    trustedOrigin: 'http://127.0.0.1:3001',
    cookieMode: 'local'
  });

  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');

    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // Корректный по формату искусственный токен заставляет
    // обработчик обратиться к имитируемой базе.
    const token = Buffer.alloc(32, 1).toString('base64url');

    const response = await fetch(`${baseUrl}/api/session`, {
      headers: {
        Cookie: `mt_session=${token}`
      }
    });

    assert.equal(response.status, 503);
    assert.equal(
      response.headers.get('cache-control'),
      'no-store'
    );

    assert.deepEqual(await response.json(), {
      status: 'error',
      message: 'Не удалось проверить сессию'
    });

    const logoutResponse = await fetch(
      `${baseUrl}/api/session/logout`,
      {
        method: 'POST',
        headers: {
          Origin: 'http://127.0.0.1:3001',
          Cookie: `mt_session=${token}`
        }
      }
    );

    assert.equal(logoutResponse.status, 503);
    assert.equal(logoutResponse.headers.get('set-cookie'), null);

    assert.deepEqual(await logoutResponse.json(), {
      status: 'error',
      message: 'Не удалось завершить сессию'
    });
  } finally {
    if (server.listening) {
      await new Promise((resolve, reject) => {
        server.close(error => {
          if (error) reject(error);
          else resolve();
        });
      });
    }
  }
});