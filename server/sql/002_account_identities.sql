-- Внешние способы входа, привязанные к игровому аккаунту.
--
-- Пока это только структура данных:
-- проверка VK/MAX и управление привязками не реализованы.

CREATE TABLE account_identities (
  id uuid PRIMARY KEY,

  account_id uuid NOT NULL
    REFERENCES accounts(id)
    ON DELETE CASCADE,

  provider text NOT NULL
    CHECK (provider IN ('vk', 'max')),

  provider_user_id text NOT NULL
    CHECK (length(provider_user_id) > 0),

  created_at timestamptz NOT NULL DEFAULT now(),

  -- Один идентификатор платформы принадлежит
  -- только одному игровому аккаунту.
  UNIQUE (provider, provider_user_id),

  -- Пока допускаем не более одной привязки
  -- каждого провайдера к игровому аккаунту.
  UNIQUE (account_id, provider)
);