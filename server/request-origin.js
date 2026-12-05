// Проверка Origin для изменяющих браузерных запросов.
//
// Сам по себе этот модуль не подключён к маршрутам.
// Доверенный origin задаётся сервером, а не берётся из запроса.

function validateTrustedOrigin(trustedOrigin) {
  if (typeof trustedOrigin !== 'string') {
    throw new Error('Доверенный origin должен быть строкой');
  }

  let parsed;

  try {
    parsed = new URL(trustedOrigin);
  } catch {
    throw new Error('Некорректный доверенный origin');
  }

  // Принимаем только точное представление origin:
  // без пути, завершающего /, query, fragment и данных пользователя.
  // URL.origin также приводит адрес к канонической форме.
  if (
    !['http:', 'https:'].includes(parsed.protocol) ||
    parsed.origin !== trustedOrigin
  ) {
    throw new Error('Некорректный доверенный origin');
  }
}

/**
 * Проверяет Origin браузерного запроса.
 *
 * При отсутствии, повторении или несовпадении Origin возвращает false.
 * Некорректная серверная настройка вызывает ошибку.
 *
 * request — объект IncomingMessage сервера Node.js.
 * trustedOrigin — заранее настроенный точный origin сайта.
 */
export function hasTrustedOrigin(request, trustedOrigin) {
  validateTrustedOrigin(trustedOrigin);

  // Используем rawHeaders, чтобы не полагаться на объединение
  // или отбрасывание повторных заголовков в Node.js.
  if (!Array.isArray(request.rawHeaders)) {
    return false;
  }

  const origins = [];

  for (let i = 0; i + 1 < request.rawHeaders.length; i += 2) {
    const name = request.rawHeaders[i];
    const value = request.rawHeaders[i + 1];

    if (typeof name === 'string' && name.toLowerCase() === 'origin') {
      origins.push(value);
    }
  }

  return (
    origins.length === 1 &&
    typeof origins[0] === 'string' &&
    origins[0] === trustedOrigin
  );
}