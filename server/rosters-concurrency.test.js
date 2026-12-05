import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

import {
  createRoster,
  getRoster,
  updateRoster
} from './rosters.js';

const { Client } = pg;

function makeClient() {
  return new Client({
    host: '127.0.0.1',
    port: 15432,
    database: 'mt_schema_check',
    user: 'mt_test',
    password: 'mt_local_test_only',
    connectionTimeoutMillis: 3000
  });
}

test('два одновременных обновления одной версии ростера', async () => {
  const setupClient = makeClient();
  const clientA = makeClient();
  const clientB = makeClient();

  const connected = [];

  const accountId = randomUUID();
  let accountCreated = false;
  let rosterId = null;

  try {
    for (const client of [setupClient, clientA, clientB]) {
      await client.connect();
      connected.push(client);

      const result = await client.query(
        'SELECT current_database() AS name'
      );

      assert.equal(result.rows[0].name, 'mt_schema_check');
    }

    // Данные фиксируются в проверочной базе, чтобы оба
    // независимых подключения могли увидеть одну запись.
    await setupClient.query(
      `
        INSERT INTO accounts (id, display_name)
        VALUES ($1, $2)
      `,
      [accountId, 'Тест конкурентного сохранения']
    );

    accountCreated = true;

    const created = await createRoster(setupClient, accountId, {
      name: 'Тест гонки',
      units: [{ title: 'Исходная модель' }]
    });

    assert.equal(created.status, 'created');
    assert.equal(created.roster.version, '1');

    rosterId = created.roster.id;

    // Оба подключения получают одну и ту же исходную версию.
    const [beforeA, beforeB] = await Promise.all([
      getRoster(clientA, accountId, rosterId),
      getRoster(clientB, accountId, rosterId)
    ]);

    assert.equal(beforeA.version, '1');
    assert.equal(beforeB.version, '1');

    // Запускаем два запроса без ожидания завершения первого.
    const results = await Promise.all([
      updateRoster(clientA, accountId, rosterId, beforeA.version, {
        name: 'Тест гонки',
        units: [{ title: 'Вариант А' }],
        marker: 'A'
      }),

      updateRoster(clientB, accountId, rosterId, beforeB.version, {
        name: 'Тест гонки',
        units: [{ title: 'Вариант Б' }],
        marker: 'B'
      })
    ]);

    const updated = results.filter(
      result => result.status === 'updated'
    );

    const conflicts = results.filter(
      result => result.status === 'conflict_or_missing'
    );

    assert.equal(updated.length, 1);
    assert.equal(conflicts.length, 1);

    assert.equal(updated[0].roster.id, rosterId);
    assert.equal(updated[0].roster.version, '2');

    const finalRoster = await getRoster(
      setupClient,
      accountId,
      rosterId
    );

    assert.equal(finalRoster.id, rosterId);
    assert.equal(finalRoster.version, '2');

    // Итоговые данные должны целиком совпадать с победившим
    // обновлением, а не с исходной или проигравшей версией.
    assert.deepEqual(finalRoster.data, updated[0].roster.data);

    assert.ok(
      finalRoster.data.marker === 'A' ||
      finalRoster.data.marker === 'B'
    );

    const expectedTitle = finalRoster.data.marker === 'A'
      ? 'Вариант А'
      : 'Вариант Б';

    assert.deepEqual(finalRoster.data.units, [
      { title: expectedTitle }
    ]);
  } finally {
    try {
      if (accountCreated) {
        // Удаляем только данные аккаунта, созданного этим тестом.
        // Сначала ростеры из-за внешнего ключа к accounts.
        await setupClient.query(
          'DELETE FROM rosters WHERE account_id = $1',
          [accountId]
        );

        await setupClient.query(
          'DELETE FROM accounts WHERE id = $1',
          [accountId]
        );
      }
    } finally {
      // Закрываем все подключения, которые удалось открыть.
      for (const client of connected.reverse()) {
        await client.end();
      }
    }
  }
});