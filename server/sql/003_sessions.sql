-- Серверные сессии игровых аккаунтов.
--
-- Таблица не создаёт сессии и не выполняет авторизацию.
-- Срок действия задаётся сервером при создании сессии.
--
-- Только для локальной разработки.

CREATE TABLE account_sessions (
  id uuid PRIMARY KEY,

  account_id uuid NOT NULL
    REFERENCES accounts(id)
    ON DELETE CASCADE,

  -- SHA-256 от случайного секрета сессии.
  -- Сам секрет в базе храниться не должен.
  token_hash bytea NOT NULL
    CHECK (octet_length(token_hash) = 32),

  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,

  CHECK (expires_at > created_at),

  UNIQUE (token_hash)
);

-- Для поиска сессий аккаунта, в том числе при будущем
-- выходе на всех устройствах.
CREATE INDEX account_sessions_account_id_idx
  ON account_sessions (account_id);