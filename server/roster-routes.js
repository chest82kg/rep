// server/roster-routes.js
//
// HTTP-маршруты ростеров для локального стенда.
//
// Модуль сам не запускает сервер и не создаёт сессии.
// Его вызывающий код обязан передать проверенный accountId.
//
// Это не готовый публичный API: до публикации необходимы
// дополнительные проверки, ограничения и испытания.

import {
  createRoster,
  listRosters,
  getRoster,
  updateRoster,
  deleteRoster
} from './rosters.js';

import { hasTrustedOrigin } from './request-origin.js';

const MAX_BODY_BYTES = 2 * 1024 * 1024;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAX_BIGINT = 9223372036854775807n;

function sendJson(response, status, data) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });

  response.end(JSON.stringify(data));
}

function validVersion(value) {
  return (
    typeof value === 'string' &&
    /^[1-9][0-9]*$/.test(value) &&
    value.length <= 19 &&
    BigInt(value) <= MAX_BIGINT
  );
}

function validData(value) {
  return Boolean(
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof value.name === 'string' &&
    value.name.trim()
  );
}

class RequestError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

/**
 * Читает ограниченное тело JSON.
 *
 * При превышении ограничения остаток запроса не сохраняется
 * в памяти. Ответ об ошибке отправляется вызывающим кодом.
 */
async function readJsonBody(request) {
  const contentType = request.headers['content-type'] || '';

  if (
    typeof contentType !== 'string' ||
    !/^application\/json(?:\s*;|$)/i.test(contentType)
  ) {
    request.resume();
    throw new RequestError(415, 'invalid_request');
  }

  const declaredLength = request.headers['content-length'];

  if (
    declaredLength !== undefined &&
    (
      !/^\d+$/.test(declaredLength) ||
      Number(declaredLength) > MAX_BODY_BYTES
    )
  ) {
    request.resume();

    throw new RequestError(
      413,
      'too_large'
    );
  }

  const chunks = [];
  let size = 0;
  let tooLarge = false;

  for await (const chunk of request) {
    size += chunk.length;

    if (size > MAX_BODY_BYTES) {
      tooLarge = true;

      // Продолжаем читать поток, но не сохраняем его в памяти.
      // Для публичного сервера дополнительно нужны тайм-ауты
      // и ограничения на уровне сервера/прокси.
      continue;
    }

    chunks.push(chunk);
  }

  if (tooLarge) {
    throw new RequestError(413, 'too_large');
  }

  let parsed;

  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError(400, 'invalid_request');
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed)
  ) {
    throw new RequestError(400, 'invalid_request');
  }

  return parsed;
}

/**
 * Обрабатывает маршруты /api/rosters.
 *
 * Возвращает:
 * - true, если маршрут относится к ростерам и обработан;
 * - false, если вызывающему приложению следует искать другой маршрут.
 *
 * accountId должен быть получен ТОЛЬКО после серверной
 * проверки сессии. Брать его из тела или URL запроса нельзя.
 *
 * При ошибке проверки сессии вызывающий код должен вернуть 503
 * и вообще не вызывать эту функцию с ошибочно выбранным аккаунтом.
 */
export async function handleRosterRoute({
  request,
  response,
  db,
  accountId,
  trustedOrigin
}) {
  const rawUrl = request.url || '';

  // Не принимаем query-параметры для этих маршрутов:
  // они не предусмотрены контрактом.
  const path = rawUrl.split('?')[0];

  const isCollection = path === '/api/rosters';

  const itemMatch = path.match(
    /^\/api\/rosters\/([0-9a-f-]+)$/i
  );

  const isRosterPath =
    isCollection ||
    path.startsWith('/api/rosters/');

  if (!isRosterPath) {
    return false;
  }

  if (rawUrl.includes('?')) {
    sendJson(response, 400, {
      code: 'invalid_request'
    });

    return true;
  }

  if (!accountId) {
    sendJson(response, 401, {
      code: 'unauthenticated'
    });

    return true;
  }

  const isChanging = ['POST', 'PUT', 'DELETE'].includes(
    request.method
  );

  if (
    isChanging &&
    !hasTrustedOrigin(request, trustedOrigin)
  ) {
    sendJson(response, 403, {
      code: 'forbidden'
    });

    return true;
  }

  const id = itemMatch?.[1] ?? null;

  if (!isCollection && (!id || !UUID_PATTERN.test(id))) {
    sendJson(response, 400, {
      code: 'invalid_request'
    });

    return true;
  }

  try {
    if (isCollection && request.method === 'GET') {
      const rosters = await listRosters(db, accountId);

      sendJson(response, 200, { rosters });
      return true;
    }

    if (!isCollection && request.method === 'GET') {
      const roster = await getRoster(db, accountId, id);

      if (!roster) {
        sendJson(response, 404, {
          code: 'conflict_or_missing'
        });

        return true;
      }

      sendJson(response, 200, { roster });
      return true;
    }

    if (isCollection && request.method === 'POST') {
      const body = await readJsonBody(request);

      if (!validData(body.data)) {
        throw new RequestError(400, 'invalid_request');
      }

      const result = await createRoster(
        db,
        accountId,
        body.data
      );

      if (result.status === 'name_taken') {
        sendJson(response, 409, {
          code: 'name_taken'
        });

        return true;
      }

      sendJson(response, 201, {
        roster: result.roster
      });

      return true;
    }

    if (!isCollection && request.method === 'PUT') {
      const body = await readJsonBody(request);

      if (
        !validVersion(body.version) ||
        !validData(body.data)
      ) {
        throw new RequestError(400, 'invalid_request');
      }

      const result = await updateRoster(
        db,
        accountId,
        id,
        body.version,
        body.data
      );

      if (result.status === 'conflict_or_missing') {
        sendJson(response, 409, {
          code: 'conflict_or_missing'
        });

        return true;
      }

      sendJson(response, 200, {
        roster: result.roster
      });

      return true;
    }

    if (!isCollection && request.method === 'DELETE') {
      const body = await readJsonBody(request);

      if (!validVersion(body.version)) {
        throw new RequestError(400, 'invalid_request');
      }

      const result = await deleteRoster(
        db,
        accountId,
        id,
        body.version
      );

      if (result.status === 'conflict_or_missing') {
        sendJson(response, 409, {
          code: 'conflict_or_missing'
        });

        return true;
      }

      sendJson(response, 200, {
        deleted: true
      });

      return true;
    }

    sendJson(response, 405, {
      code: 'invalid_request'
    });

    return true;
  } catch (error) {
    if (error instanceof RequestError) {
      sendJson(response, error.status, {
        code: error.code
      });

      return true;
    }

    // Не выводим тело ростера, cookie или токены.
    console.error(
      'Ошибка маршрута ростеров:',
      error?.message || 'неизвестная ошибка'
    );

    sendJson(response, 503, {
      code: 'unavailable'
    });

    return true;
  }
}