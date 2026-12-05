// Серверные операции с сессиями.
//
// Этот модуль не проверяет личность пользователя.
// Вызывать createSession можно только после успешной
// проверки личности доверенным механизмом.
//
// HTTP-маршрутов и cookie в этом файле нет.

import {
  createHash,
  randomBytes,
  randomUUID
} from 'node:crypto';

const SESSION_DAYS = 30;

// 32 случайных байта в base64url без завершающих "=".
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function hashToken(token) {
  if (
    typeof token !== 'string' ||
    !TOKEN_PATTERN.test(token)
  ) {
    return null;
  }

  // Проверяем каноническое кодирование, а не только длину.
  const bytes = Buffer.from(token, 'base64url');

  if (
    bytes.length !== 32 ||
    bytes.toString('base64url') !== token
  ) {
    return null;
  }

  return createHash('sha256')
    .update(bytes)
    .digest();
}

/**
 * Создаёт сессию для уже подтверждённого аккаунта.
 *
 * db — подключённый pg Client или Pool.
 * Возвращённый token является секретом: его нельзя записывать
 * в журналы или передавать посторонним.
 */
export async function createSession(db, accountId) {
  const token = randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const sessionId = randomUUID();

  const result = await db.query(
    `
      INSERT INTO account_sessions (
        id,
        account_id,
        token_hash,
        expires_at
      )
      VALUES (
        $1,
        $2,
        $3,
        now() + ($4 * interval '1 day')
      )
      RETURNING id, account_id, created_at, expires_at
    `,
    [sessionId, accountId, tokenHash, SESSION_DAYS]
  );

  return {
    token,
    session: result.rows[0]
  };
}

/**
 * Возвращает действующую сессию либо null.
 *
 * Ошибки базы не превращаются в "сессия отсутствует":
 * вызывающий код должен обработать их отдельно.
 */
export async function findActiveSession(db, token) {
  const tokenHash = hashToken(token);

  if (!tokenHash) {
    return null;
  }

  const result = await db.query(
    `
      SELECT id, account_id, created_at, expires_at
      FROM account_sessions
      WHERE token_hash = $1
        AND revoked_at IS NULL
        AND expires_at > now()
    `,
    [tokenHash]
  );

  return result.rows[0] ?? null;
}

/**
 * Отзывает одну действующую или истёкшую, но ещё не
 * отозванную сессию по её секрету.
 *
 * Возвращает true, если запись была изменена.
 */
export async function revokeSession(db, token) {
  const tokenHash = hashToken(token);

  if (!tokenHash) {
    return false;
  }

  const result = await db.query(
    `
      UPDATE account_sessions
      SET revoked_at = now()
      WHERE token_hash = $1
        AND revoked_at IS NULL
    `,
    [tokenHash]
  );

  return result.rowCount === 1;
}