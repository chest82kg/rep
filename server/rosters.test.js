import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

import {
  createRoster,
  listRosters,
  getRoster,
  updateRoster,
  deleteRoster
} from './rosters.js';

const { Client } = pg;

test('операции с ростерами и проверка версий', async () => {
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

    const database = await client.query(
      'SELECT current_database() AS name'
    );

    assert.equal(database.rows[0].name, 'mt_schema_check');

    await client.query('BEGIN');
    transactionStarted = true;

    const accountA = randomUUID();
    const accountB = randomUUID();

    await client.query(
      `
        INSERT INTO accounts (id, display_name)
        VALUES ($1, $2), ($3, $4)
      `,
      [
        accountA,
        'Тест ростеров А',
        accountB,
        'Тест ростеров Б'
      ]
    );

    const input = {
      name: '  Мой ростер  ',
      clan: 'Тестовый клан',
      units: [
        { title: 'Первая модель' },
        { title: 'Вторая модель' }
      ],
      artifacts: [
        { id: 'test-artifact', targetIdx: 0 }
      ]
    };

    const created = await createRoster(client, accountA, input);

    assert.equal(created.status, 'created');
    assert.equal(created.roster.name, 'Мой ростер');
    assert.equal(created.roster.data.name, 'Мой ростер');
    assert.equal(created.roster.version, '1');

    // Входной объект не изменяется.
    assert.equal(input.name, '  Мой ростер  ');

    assert.deepEqual(created.roster.data.units, [
      { title: 'Первая модель' },
      { title: 'Вторая модель' }
    ]);

    assert.deepEqual(created.roster.data.artifacts, [
      { id: 'test-artifact', targetIdx: 0 }
    ]);

    const rosterId = created.roster.id;

    const ownRoster = await getRoster(
      client,
      accountA,
      rosterId
    );

    assert.equal(ownRoster.id, rosterId);
    assert.equal(ownRoster.data.name, 'Мой ростер');

    // Чужой аккаунт не может прочитать запись по ID.
    assert.equal(
      await getRoster(client, accountB, rosterId),
      null
    );

    assert.equal((await listRosters(client, accountA)).length, 1);
    assert.equal((await listRosters(client, accountB)).length, 0);

    // Одинаковое имя у другого владельца разрешено.
    const otherOwner = await createRoster(client, accountB, {
      name: 'Мой ростер',
      units: []
    });

    assert.equal(otherOwner.status, 'created');

    // Регистр учитывается.
    const differentCase = await createRoster(client, accountA, {
      name: 'мой ростер',
      units: []
    });

    assert.equal(differentCase.status, 'created');

    // Совпадение после trim() не меняет исходный состав.
    const duplicate = await createRoster(client, accountA, {
      name: ' Мой ростер ',
      units: [
        { title: 'Не должна заменить исходный состав' }
      ]
    });

    assert.deepEqual(duplicate, {
      status: 'name_taken'
    });

    const unchanged = await getRoster(client, accountA, rosterId);

    assert.equal(unchanged.version, '1');
    assert.deepEqual(unchanged.data.units, input.units);

    // После совпадения имени транзакция продолжает работать.
    const afterConflict = await createRoster(client, accountA, {
      name: 'Ещё один ростер',
      units: []
    });

    assert.equal(afterConflict.status, 'created');
    assert.equal(afterConflict.roster.name, 'Ещё один ростер');

    assert.equal((await listRosters(client, accountA)).length, 3);
    assert.equal((await listRosters(client, accountB)).length, 1);

    // Успешное обновление сохраняет ID и увеличивает версию.
    const updateInput = {
      name: ' Мой ростер ',
      clan: 'Тестовый клан',
      units: [
        { title: 'Обновлённая модель' }
      ],
      artifacts: []
    };

    const updated = await updateRoster(
      client,
      accountA,
      rosterId,
      '1',
      updateInput
    );

    assert.equal(updated.status, 'updated');
    assert.equal(updated.roster.id, rosterId);
    assert.equal(updated.roster.name, 'Мой ростер');
    assert.equal(updated.roster.data.name, 'Мой ростер');
    assert.equal(updated.roster.version, '2');

    assert.deepEqual(updated.roster.data.units, [
      { title: 'Обновлённая модель' }
    ]);

    assert.equal(updateInput.name, ' Мой ростер ');

    // Старая версия больше не может перезаписать состав.
    const staleUpdate = await updateRoster(
      client,
      accountA,
      rosterId,
      '1',
      {
        name: 'Мой ростер',
        units: [{ title: 'Устаревшая версия' }]
      }
    );

    assert.deepEqual(staleUpdate, {
      status: 'conflict_or_missing'
    });

    const afterStaleUpdate = await getRoster(
      client,
      accountA,
      rosterId
    );

    assert.equal(afterStaleUpdate.version, '2');
    assert.deepEqual(afterStaleUpdate.data.units, [
      { title: 'Обновлённая модель' }
    ]);

    // Другой аккаунт не может обновить запись.
    const foreignUpdate = await updateRoster(
      client,
      accountB,
      rosterId,
      '2',
      {
        name: 'Мой ростер',
        units: []
      }
    );

    assert.deepEqual(foreignUpdate, {
      status: 'conflict_or_missing'
    });

    // Через update нельзя переименовать исходную запись.
    const renameAttempt = await updateRoster(
      client,
      accountA,
      rosterId,
      '2',
      {
        name: 'Новое имя',
        units: []
      }
    );

    assert.deepEqual(renameAttempt, {
      status: 'conflict_or_missing'
    });

    // Сохранение под свободным именем создаёт отдельную запись.
    const copy = await createRoster(client, accountA, {
      name: 'Новое имя',
      units: [{ title: 'Отдельный состав' }]
    });

    assert.equal(copy.status, 'created');
    assert.notEqual(copy.roster.id, rosterId);

    const original = await getRoster(client, accountA, rosterId);

    assert.equal(original.name, 'Мой ростер');
    assert.equal(original.version, '2');

    // Устаревшая версия не может удалить обновлённый ростер.
    const staleDelete = await deleteRoster(
      client,
      accountA,
      rosterId,
      '1'
    );

    assert.deepEqual(staleDelete, {
      status: 'conflict_or_missing'
    });

    assert.notEqual(
      await getRoster(client, accountA, rosterId),
      null
    );

    // Другой аккаунт не может удалить запись.
    const foreignDelete = await deleteRoster(
      client,
      accountB,
      rosterId,
      '2'
    );

    assert.deepEqual(foreignDelete, {
      status: 'conflict_or_missing'
    });

    // Владелец удаляет запись с актуальной версией.
    const deleted = await deleteRoster(
      client,
      accountA,
      rosterId,
      '2'
    );

    assert.deepEqual(deleted, {
      status: 'deleted'
    });

    assert.equal(
      await getRoster(client, accountA, rosterId),
      null
    );

    // Повторное удаление не сообщает, что было с записью.
    const repeatedDelete = await deleteRoster(
      client,
      accountA,
      rosterId,
      '2'
    );

    assert.deepEqual(repeatedDelete, {
      status: 'conflict_or_missing'
    });

    // Отдельная копия не была удалена вместе с исходной.
    assert.notEqual(
      await getRoster(client, accountA, copy.roster.id),
      null
    );

    // Неподходящие данные отклоняются до записи.
    await assert.rejects(
      () => createRoster(client, accountA, { name: '   ' }),
      /Имя ростера не должно быть пустым/
    );

    await assert.rejects(
      () => createRoster(client, accountA, { name: 123 }),
      /Имя ростера должно быть строкой/
    );

    await assert.rejects(
      () => createRoster(client, accountA, []),
      /Ростер должен быть объектом/
    );

    for (const version of [
      undefined,
      1,
      '',
      '0',
      '-1',
      '01',
      ' 1',
      '9223372036854775808'
    ]) {
      await assert.rejects(
        () => deleteRoster(
          client,
          accountA,
          copy.roster.id,
          version
        ),
        /Некорректная версия ростера/
      );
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
});