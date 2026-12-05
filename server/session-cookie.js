// Формирование cookie серверной сессии.
//
// Этот модуль не создаёт сессии и не проверяет личность.
// Его результат содержит секретный токен:
// не записывайте заголовки Set-Cookie в журналы.
//
// Режим 'local' предназначен только для локального HTTP-стенда.
// Для публичного сайта используйте 'https' и реальный HTTPS.

const COOKIE_NAME = 'mt_session';
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function validateMode(mode) {
  if (mode !== 'local' && mode !== 'https') {
    throw new Error('Нужно явно указать режим cookie: local или https');
  }
}

function validateToken(token) {
  if (
    typeof token !== 'string' ||
    !TOKEN_PATTERN.test(token)
  ) {
    throw new Error('Некорректный токен сессии');
  }

  const bytes = Buffer.from(token, 'base64url');

  if (
    bytes.length !== 32 ||
    bytes.toString('base64url') !== token
  ) {
    throw new Error('Некорректный токен сессии');
  }
}

function attributesForMode(mode) {
  validateMode(mode);

  const attributes = [
    'Path=/',
    'HttpOnly',
    'SameSite=Lax'
  ];

  if (mode === 'https') {
    attributes.push('Secure');
  }

  return attributes;
}

/**
 * Формирует значение заголовка Set-Cookie.
 *
 * expiresAt — срок сессии из базы, объект Date.
 * now — текущее время; можно передать фиксированное значение в тесте.
 *
 * Если срок сессии уже истёк или до истечения осталось меньше
 * секунды, выпуск cookie отклоняется.
 */
export function createSessionCookie({
  token,
  expiresAt,
  mode,
  now = new Date()
}) {
  validateToken(token);

  const attributes = attributesForMode(mode);

  if (
    !(expiresAt instanceof Date) ||
    Number.isNaN(expiresAt.getTime())
  ) {
    throw new Error('Некорректный срок сессии');
  }

  if (
    !(now instanceof Date) ||
    Number.isNaN(now.getTime())
  ) {
    throw new Error('Некорректное текущее время');
  }

  const maxAge = Math.floor(
    (expiresAt.getTime() - now.getTime()) / 1000
  );

  if (maxAge < 1) {
    throw new Error('Срок сессии истёк или слишком мал');
  }

  return [
    `${COOKIE_NAME}=${token}`,
    ...attributes,
    `Max-Age=${maxAge}`
  ].join('; ');
}

/**
 * Формирует Set-Cookie для удаления cookie в браузере.
 *
 * Это не отзывает сессию в базе: отзыв должен выполняться
 * отдельно серверным кодом.
 */
export function clearSessionCookie({ mode }) {
  return [
    `${COOKIE_NAME}=`,
    ...attributesForMode(mode),
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT'
  ].join('; ');
}