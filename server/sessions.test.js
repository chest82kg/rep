import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';

import {
  createSession,
  findActiveSession,
  revokeSession
} from './sessions.js';

const { Client } = pg;

test('локальные операции с серверными сессиями', async () => {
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

  try {
    await client.connect();
    connected = true;

    // Дополнительная проверка перед изменением данных.
    const databaseResult = await client.query(
      'SELECT current_database() AS name'
    );

    assert.equal(
      databaseResult.rows[0].name,
      'mt_schema_check',
      'Тест подключён не к проверочной базе'
    );

    await client.query('BEGIN');
    transactionStarted = true;

    const accountId = randomUUID();

    await client.query(
      `
        INSERT INTO accounts (id, display_name)
        VALUES ($1, $2)
      `,
      [accountId, 'Тест сессий']
    );

    // Создаём две независимые сессии одного аккаунта.
    const first = await createSession(client, accountId);
    const second = await createSession(client, accountId);

    assert.notEqual(first.token, second.token);
    assert.equal(first.session.account_id, accountId);
    assert.equal(second.session.account_id, accountId);

        // База хранит 32-байтовый хеш, а не исходный секрет.
    const stored = await client.query(
      `
        SELECT token_hash
        FROM account_sessions
        WHERE id = $1
      `,
      [first.session.id]
    );

    assert.equal(stored.rowCount, 1);
    assert.equal(stored.rows[0].token_hash.length, 32);

    const tokenBytes = Buffer.from(first.token, 'base64url');

    assert.equal(
      stored.rows[0].token_hash.equals(tokenBytes),
      false,
      'В базе не должен храниться исходный секрет'
    );

    // Ошибка БД должна оставаться ошибкой, а не превращаться в null.
    const failingDb = {
      async query() {
        throw new Error('Тестовая ошибка БД');
      }
    };

    await assert.rejects(
      findActiveSession(failingDb, first.token),
      /Тестовая ошибка БД/
    );

    // Проверяем срок в 30 суток относительно времени создания.
    const durationMs =
      first.session.expires_at.getTime() -
      first.session.created_at.getTime();

    assert.equal(durationMs, 30 * 24 * 60 * 60 * 1000);

    // Обе новые сессии доступны по своим секретам.
    assert.equal(
      (await findActiveSession(client, first.token))?.id,
      first.session.id
    );

    assert.equal(
      (await findActiveSession(client, second.token))?.id,
      second.session.id
    );

    // Невалидный и неизвестный секреты не дают доступ.
    assert.equal(
      await findActiveSession(client, 'неверный-токен'),
      null
    );

    const unknownToken = randomBytes(32).toString('base64url');

    assert.equal(
      await findActiveSession(client, unknownToken),
      null
    );

    // Отзываем первую сессию; вторая остаётся действующей.
    assert.equal(
      await revokeSession(client, first.token),
      true
    );

    assert.equal(
      await findActiveSession(client, first.token),
      null
    );

    assert.equal(
      (await findActiveSession(client, second.token))?.id,
      second.session.id
    );

    // Повторный отзыв не меняет запись.
    assert.equal(
      await revokeSession(client, first.token),
      false
    );

    // Создаём ещё одну сессию и делаем её истёкшей
    // непосредственно в рамках тестовой транзакции.
    const expired = await createSession(client, accountId);

    await client.query(
      `
        UPDATE account_sessions
        SET created_at = now() - interval '2 days',
            expires_at = now() - interval '1 day'
        WHERE id = $1
      `,
      [expired.session.id]
    );

    assert.equal(
      await findActiveSession(client, expired.token),
      null
    );
  } finally {
    if (transactionStarted) {
      await client.query('ROLLBACK');
    }

    if (connected) {
      await client.end();
    }
  }
});