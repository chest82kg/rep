// Операции с облачными ростерами.
//
// Модуль не проверяет личность пользователя.
// accountId должен предоставляться доверенным серверным кодом
// после проверки сессии.
//
// Модуль не проверяет игровые правила и не пересчитывает состав.

import { randomUUID } from 'node:crypto';

const MAX_BIGINT = 9223372036854775807n;

/**
 * Подготавливает независимый JSON-снимок ростера.
 *
 * Имя очищается через JavaScript trim(). Остальные данные
 * не пересчитываются и не нормализуются по игровым правилам.
 */
function prepareRosterData(input) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input)
  ) {
    throw new Error('Ростер должен быть объектом');
  }

  let data;

  try {
    data = JSON.parse(JSON.stringify(input));
  } catch {
    throw new Error('Ростер должен содержать корректные JSON-данные');
  }

  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data)
  ) {
    throw new Error('Ростер должен быть JSON-объектом');
  }

  if (typeof data.name !== 'string') {
    throw new Error('Имя ростера должно быть строкой');
  }

  const name = data.name.trim();

  if (!name) {
    throw new Error('Имя ростера не должно быть пустым');
  }

  data.name = name;

  return { name, data };
}

/**
 * Версия принимается строкой, как bigint возвращает pg.
 * Ноль, знаки, пробелы и ведущие нули не допускаются.
 */
function validateVersion(version) {
  if (
    typeof version !== 'string' ||
    !/^[1-9][0-9]*$/.test(version) ||
    version.length > 19
  ) {
    throw new Error('Некорректная версия ростера');
  }

  if (BigInt(version) > MAX_BIGINT) {
    throw new Error('Некорректная версия ростера');
  }
}

/**
 * Создаёт новый ростер.
 *
 * При занятом имени возвращает { status: 'name_taken' }.
 * Существующая запись не изменяется.
 */
export async function createRoster(db, accountId, input) {
  const { name, data } = prepareRosterData(input);
  const id = randomUUID();

  const result = await db.query(
    `
      INSERT INTO rosters (id, account_id, name, data)
      VALUES ($1, $2, $3, $4::jsonb)
      ON CONFLICT ON CONSTRAINT rosters_account_name_unique
      DO NOTHING
      RETURNING
        id,
        name,
        data,
        version,
        created_at,
        updated_at
    `,
    [id, accountId, name, JSON.stringify(data)]
  );

  if (result.rowCount === 0) {
    return { status: 'name_taken' };
  }

  return {
    status: 'created',
    roster: result.rows[0]
  };
}

/**
 * Возвращает список ростеров указанного аккаунта.
 */
export async function listRosters(db, accountId) {
  const result = await db.query(
    `
      SELECT
        id,
        name,
        data,
        version,
        created_at,
        updated_at
      FROM rosters
      WHERE account_id = $1
      ORDER BY created_at, id
    `,
    [accountId]
  );

  return result.rows;
}

/**
 * Возвращает один ростер владельца или null.
 * Чужой и отсутствующий ID не различаются.
 */
export async function getRoster(db, accountId, rosterId) {
  const result = await db.query(
    `
      SELECT
        id,
        name,
        data,
        version,
        created_at,
        updated_at
      FROM rosters
      WHERE account_id = $1
        AND id = $2
    `,
    [accountId, rosterId]
  );

  return result.rows[0] ?? null;
}

/**
 * Обновляет содержимое существующего ростера.
 *
 * Имя должно совпадать с текущим именем записи после trim():
 * сохранение под другим именем выполняется через createRoster().
 *
 * Возможные результаты:
 * - updated — запись обновлена;
 * - conflict_or_missing — версия устарела, имя изменилось,
 *   запись удалена или недоступна этому аккаунту.
 *
 * Причины намеренно не различаются этим модулем.
 */
export async function updateRoster(
  db,
  accountId,
  rosterId,
  expectedVersion,
  input
) {
  validateVersion(expectedVersion);

  const { name, data } = prepareRosterData(input);

  const result = await db.query(
    `
      UPDATE rosters
      SET
        data = $4::jsonb,
        version = version + 1,
        updated_at = now()
      WHERE account_id = $1
        AND id = $2
        AND version = $3::bigint
        AND name = $5 COLLATE "C"
        AND version < $6::bigint
      RETURNING
        id,
        name,
        data,
        version,
        created_at,
        updated_at
    `,
    [
      accountId,
      rosterId,
      expectedVersion,
      JSON.stringify(data),
      name,
      MAX_BIGINT.toString()
    ]
  );

  if (result.rowCount === 0) {
    return { status: 'conflict_or_missing' };
  }

  return {
    status: 'updated',
    roster: result.rows[0]
  };
}

/**
 * Удаляет ростер только при совпадении владельца, ID и версии.
 *
 * Возможные результаты:
 * - deleted — запись удалена;
 * - conflict_or_missing — версия устарела, запись удалена
 *   ранее или недоступна этому аккаунту.
 */
export async function deleteRoster(
  db,
  accountId,
  rosterId,
  expectedVersion
) {
  validateVersion(expectedVersion);

  const result = await db.query(
    `
      DELETE FROM rosters
      WHERE account_id = $1
        AND id = $2
        AND version = $3::bigint
      RETURNING id
    `,
    [accountId, rosterId, expectedVersion]
  );

  if (result.rowCount === 0) {
    return { status: 'conflict_or_missing' };
  }

  return { status: 'deleted' };
}