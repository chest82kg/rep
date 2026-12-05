// src/builder/local-rosters-api.js
//
// Клиент API ростеров для отдельного локального стенда.
//
// ВАЖНО:
// - этот модуль сам по себе не включает тестовый режим;
// - он не обращается к Firebase или localStorage;
// - владелец определяется серверной сессией, а не клиентом;
// - при ошибке соединения автоматического перехода
//   на локальное сохранение нет.
//
// Маршруты должны быть реализованы на тестовом сервере.
// Этот модуль пока не предназначен для публичного сервера.

const API_ROOT = '/api/rosters';

export class RosterApiError extends Error {
  constructor(message, { status = 0, code = 'request_failed' } = {}) {
    super(message);

    this.name = 'RosterApiError';
    this.status = status;
    this.code = code;
  }
}

function isRecord(value) {
  return Boolean(
    value &&
    typeof value === 'object' &&
    !Array.isArray(value)
  );
}

function requireId(id) {
  if (
    typeof id !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  ) {
    throw new RosterApiError('Некорректный ID ростера.', {
      code: 'invalid_id'
    });
  }

  return id;
}

function requireVersion(version) {
  if (
    typeof version !== 'string' ||
    !/^[1-9][0-9]*$/.test(version) ||
    version.length > 19 ||
    BigInt(version) > 9223372036854775807n
  ) {
    throw new RosterApiError('Некорректная версия ростера.', {
      code: 'invalid_version'
    });
  }

  return version;
}

function requirePayload(payload) {
  if (!isRecord(payload)) {
    throw new RosterApiError('Ростер должен быть объектом.', {
      code: 'invalid_roster'
    });
  }

  if (
    typeof payload.name !== 'string' ||
    !payload.name.trim()
  ) {
    throw new RosterApiError('Укажите название ростера.', {
      code: 'invalid_roster'
    });
  }

  return payload;
}

/**
 * Преобразует серверную запись в плоский формат,
 * который ожидает список и загрузка билдера.
 *
 * Служебные поля намеренно ставятся после data:
 * поля внутри сохранённого снимка не могут подменить
 * серверный ID, имя, версию или дату.
 */
function flattenRoster(record) {
  if (
    !isRecord(record) ||
    !isRecord(record.data) ||
    typeof record.id !== 'string' ||
    typeof record.name !== 'string' ||
    typeof record.version !== 'string' ||
    typeof record.updated_at !== 'string'
  ) {
    throw new RosterApiError(
      'Сервер вернул ростер в неподдерживаемом формате.',
      { code: 'invalid_response' }
    );
  }

  requireId(record.id);
  requireVersion(record.version);

  return {
    ...record.data,
    id: record.id,
    name: record.name,
    version: record.version,
    updatedAt: record.updated_at
  };
}

async function request(path, { method = 'GET', body } = {}) {
  let response;

  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: body === undefined
        ? { Accept: 'application/json' }
        : {
            Accept: 'application/json',
            'Content-Type': 'application/json'
          },
      body: body === undefined
        ? undefined
        : JSON.stringify(body)
    });
  } catch {
    throw new RosterApiError(
      method === 'GET'
        ? 'Нет связи с сервером. После восстановления связи ' +
          'откройте список ростеров заново.'
        : 'Нет связи с сервером. Результат изменения может быть ' +
          'неизвестен; перед повтором проверьте список ростеров.',
      { code: 'network_error' }
    );
  }

  let result;

  try {
    result = await response.json();
  } catch {
    const unavailable = response.status >= 500;

    throw new RosterApiError(
      method === 'GET'
        ? unavailable
          ? 'Сервер или тестовая база временно недоступны. ' +
            'После восстановления связи откройте список заново.'
          : 'Не удалось прочитать ответ сервера. ' +
            'Попробуйте открыть список заново.'
        : unavailable
          ? 'Сервер временно недоступен. Результат изменения ' +
            'может быть неизвестен; перед повтором проверьте список.'
          : 'Не удалось прочитать ответ сервера. Результат изменения ' +
            'может быть неизвестен; перед повтором проверьте список.',
      {
        status: response.status,
        code: unavailable ? 'unavailable' : 'invalid_response'
      }
    );
  }

  if (!response.ok) {
    const code = typeof result?.code === 'string'
      ? result.code
      : 'request_failed';

    const messages = {
      unauthenticated:
        'Тестовая сессия отсутствует или закончилась.',
      name_taken:
        'Ростер с таким именем уже существует.',
      conflict_or_missing:
        'Ростер изменился, удалён или недоступен. ' +
        'Обновите список перед повтором.',
      invalid_request:
        'Сервер отклонил некорректный запрос.',
      too_large:
        'Ростер слишком большой для сохранения.',
      forbidden:
        'Сервер отклонил запрос.',
      unavailable:
        'Сервер или тестовая база временно недоступны.'
    };

    throw new RosterApiError(
      messages[code] ||
        'Не удалось выполнить запрос. ' +
        'Перед повтором изменения проверьте список ростеров.',
      {
        status: response.status,
        code
      }
    );
  }

  if (!isRecord(result)) {
    throw new RosterApiError(
      'Сервер вернул ответ в неподдерживаемом формате.',
      {
        status: response.status,
        code: 'invalid_response'
      }
    );
  }

  return result;
}

/**
 * GET /api/rosters
 * Ответ: { rosters: [серверная запись, ...] }
 */
export async function listLocalApiRosters() {
  const result = await request(API_ROOT);

  if (!Array.isArray(result.rosters)) {
    throw new RosterApiError(
      'Сервер вернул неподдерживаемый список ростеров.',
      { code: 'invalid_response' }
    );
  }

  return result.rosters.map(flattenRoster);
}

/**
 * GET /api/rosters/:id
 * Ответ: { roster: серверная запись }
 */
export async function getLocalApiRoster(id) {
  const result = await request(
    `${API_ROOT}/${encodeURIComponent(requireId(id))}`
  );

  return flattenRoster(result.roster);
}

/**
 * POST /api/rosters
 * Тело: { data: снимок ростера }
 * Ответ: { roster: серверная запись }
 *
 * При занятом имени сервер отвечает ошибкой name_taken.
 */
export async function createLocalApiRoster(payload) {
  const result = await request(API_ROOT, {
    method: 'POST',
    body: {
      data: requirePayload(payload)
    }
  });

  return flattenRoster(result.roster);
}

/**
 * PUT /api/rosters/:id
 * Тело: { version: строка, data: снимок ростера }
 * Ответ: { roster: серверная запись }
 *
 * Вызывать только после явного подтверждения пользователем
 * замены существующей записи. Имя должно совпадать с её именем.
 */
export async function updateLocalApiRoster(id, version, payload) {
  const result = await request(
    `${API_ROOT}/${encodeURIComponent(requireId(id))}`,
    {
      method: 'PUT',
      body: {
        version: requireVersion(version),
        data: requirePayload(payload)
      }
    }
  );

  return flattenRoster(result.roster);
}

/**
 * DELETE /api/rosters/:id
 * Тело: { version: строка }
 * Ответ: { deleted: true }
 */
export async function deleteLocalApiRoster(id, version) {
  const result = await request(
    `${API_ROOT}/${encodeURIComponent(requireId(id))}`,
    {
      method: 'DELETE',
      body: {
        version: requireVersion(version)
      }
    }
  );

  if (result.deleted !== true) {
    throw new RosterApiError(
      'Сервер не подтвердил удаление. Обновите список ростеров.',
      { code: 'invalid_response' }
    );
  }
}