// HTTP-приложение локального тестового стенда.
// Само по себе этот файл не запускает сервер.

import http from 'node:http';

import {
  findActiveSession,
  revokeSession
} from './sessions.js';

import { clearSessionCookie } from './session-cookie.js';
import { hasTrustedOrigin } from './request-origin.js';

const SESSION_COOKIE = 'mt_session';

function sendJson(response, statusCode, data) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });

  response.end(JSON.stringify(data));
}

/**
 * Проверяет допустимость сочетания origin и режима cookie.
 *
 * До вызова этой функции trustedOrigin уже проверен модулем
 * request-origin.js, а cookieMode — модулем session-cookie.js.
 */
function validateOriginAndCookieMode(trustedOrigin, cookieMode) {
  const origin = new URL(trustedOrigin);

  if (cookieMode === 'local') {
    const isLocalHost =
      origin.hostname === '127.0.0.1' ||
      origin.hostname === 'localhost';

    if (origin.protocol !== 'http:' || !isLocalHost) {
      throw new Error(
        'Режим local разрешён только для HTTP на 127.0.0.1 или localhost'
      );
    }

    return;
  }

  if (cookieMode === 'https' && origin.protocol !== 'https:') {
    throw new Error(
      'Режим https требует доверенный origin с HTTPS'
    );
  }
}

/**
 * Возвращает количество cookie с именем сессии.
 */
function countSessionCookies(request) {
  const header = request.headers.cookie;

  if (typeof header !== 'string') {
    return 0;
  }

  let count = 0;

  for (const part of header.split(';')) {
    const separator = part.indexOf('=');

    if (separator === -1) continue;

    const name = part.slice(0, separator).trim();

    if (name === SESSION_COOKIE) {
      count += 1;
    }
  }

  return count;
}

/**
 * Возвращает значение cookie сессии только тогда,
 * когда такая cookie присутствует ровно один раз.
 */
function readSessionCookie(request) {
  const header = request.headers.cookie;

  if (typeof header !== 'string') {
    return null;
  }

  const values = [];

  for (const part of header.split(';')) {
    const separator = part.indexOf('=');

    if (separator === -1) continue;

    const name = part.slice(0, separator).trim();

    if (name !== SESSION_COOKIE) continue;

    values.push(part.slice(separator + 1).trim());
  }

  return values.length === 1 ? values[0] : null;
}

export function createApp(db, options) {
  if (!options || typeof options !== 'object') {
    throw new Error('Не заданы настройки приложения');
  }

  const { trustedOrigin, cookieMode } = options;

  // Проверка допустимости и канонического вида origin.
  // Отсутствие Origin в этом объекте намеренное:
  // результат false не используется, важна проверка настройки.
  hasTrustedOrigin({ rawHeaders: [] }, trustedOrigin);

  // Проверка режима и подготовка заголовка удаления cookie.
  const clearCookieHeader = clearSessionCookie({
    mode: cookieMode
  });

  // Проверяем совместимость двух настроек до создания сервера.
  validateOriginAndCookieMode(trustedOrigin, cookieMode);

  async function handleHealth(response) {
    try {
      const result = await db.query(
        'SELECT current_database() AS database'
      );

      sendJson(response, 200, {
        status: 'ok',
        database: result.rows[0].database
      });
    } catch (error) {
      console.error(
        'Ошибка подключения к тестовой БД:',
        error.message
      );

      sendJson(response, 503, {
        status: 'error',
        message: 'Тестовая база недоступна'
      });
    }
  }

  async function handleSession(request, response) {
    const token = readSessionCookie(request);

    if (!token) {
      sendJson(response, 200, {
        authenticated: false
      });

      return;
    }

    try {
      const session = await findActiveSession(db, token);

      if (!session) {
        sendJson(response, 200, {
          authenticated: false
        });

        return;
      }

      const result = await db.query(
        `
          SELECT id, display_name
          FROM accounts
          WHERE id = $1
        `,
        [session.account_id]
      );

      const account = result.rows[0];

      if (!account) {
        sendJson(response, 200, {
          authenticated: false
        });

        return;
      }

      sendJson(response, 200, {
        authenticated: true,
        account: {
          id: account.id,
          displayName: account.display_name
        },
        expiresAt: session.expires_at.toISOString()
      });
    } catch (error) {
      // Токен и cookie в журнал не выводим.
      console.error(
        'Ошибка проверки сессии:',
        error.message
      );

      sendJson(response, 503, {
        status: 'error',
        message: 'Не удалось проверить сессию'
      });
    }
  }

  async function handleLogout(request, response) {
    if (!hasTrustedOrigin(request, trustedOrigin)) {
      sendJson(response, 403, {
        error: 'Запрос отклонён'
      });

      return;
    }

    if (countSessionCookies(request) > 1) {
      sendJson(response, 400, {
        error: 'Неоднозначная cookie сессии'
      });

      return;
    }

    const token = readSessionCookie(request);

    try {
      // При отсутствии cookie отзывать нечего.
      // Некорректный токен отклоняется без запроса к БД.
      if (token) {
        await revokeSession(db, token);
      }

      response.setHeader('Set-Cookie', clearCookieHeader);

      sendJson(response, 200, {
        success: true
      });
    } catch (error) {
      // Токен и cookie в журнал не выводим.
      console.error('Ошибка выхода:', error.message);

      // При ошибке отзыва cookie не удаляем.
      sendJson(response, 503, {
        status: 'error',
        message: 'Не удалось завершить сессию'
      });
    }
  }

  return http.createServer(async (request, response) => {
    if (request.method === 'GET' && request.url === '/health') {
      await handleHealth(response);
      return;
    }

    if (request.method === 'GET' && request.url === '/api/session') {
      await handleSession(request, response);
      return;
    }

    if (
      request.method === 'POST' &&
      request.url === '/api/session/logout'
    ) {
      await handleLogout(request, response);
      return;
    }

    sendJson(response, 404, {
      error: 'Маршрут не найден'
    });
  });
}