-- Схема облачных ростеров для локальной разработки.
--
-- Этот файл создаёт только таблицу.
-- Игровые правила и серверные операции он не реализует.
--
-- Применять пока только к проверочной базе mt_schema_check.

CREATE TABLE rosters (
  id uuid PRIMARY KEY,

  account_id uuid NOT NULL
    REFERENCES accounts(id),

  -- C используется для чувствительного к регистру сравнения.
  -- Правило удаления пробелов по краям реализуется сервером.
  name text COLLATE "C" NOT NULL,

  -- Полный снимок данных билдера.
  data jsonb NOT NULL,

  -- Версия записи для будущей защиты от конфликтов.
  version bigint NOT NULL DEFAULT 1,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT rosters_name_not_empty
    CHECK (name <> ''),

  CONSTRAINT rosters_data_is_object
    CHECK (jsonb_typeof(data) = 'object'),

  CONSTRAINT rosters_data_name_matches
    CHECK (
      data ? 'name'
      AND jsonb_typeof(data -> 'name') = 'string'
      AND (data ->> 'name') COLLATE "C" = name
    ),

  CONSTRAINT rosters_version_positive
    CHECK (version > 0),

  CONSTRAINT rosters_account_name_unique
    UNIQUE (account_id, name)
);