-- Начальная схема тестового стенда.
--
-- Создаёт таблицу внутренних игровых аккаунтов.
-- Это не создаёт способы входа, сессии или тестовых пользователей.
--
-- Файл пока предназначен только для локальной разработки.

CREATE TABLE accounts (
  id uuid PRIMARY KEY,
  display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);