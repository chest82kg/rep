\set ON_ERROR_STOP on

BEGIN;

DO $$
DECLARE
  account_a uuid := 'a0000000-0000-4000-8000-000000000001';
  account_b uuid := 'a0000000-0000-4000-8000-000000000002';

  roster_a uuid := 'b0000000-0000-4000-8000-000000000001';
  roster_b uuid := 'b0000000-0000-4000-8000-000000000002';

  actual_version bigint;
  actual_name text;
  first_unit text;
BEGIN
  INSERT INTO accounts (id, display_name)
  VALUES
    (account_a, 'Тест ростеров А'),
    (account_b, 'Тест ростеров Б');

  INSERT INTO rosters (id, account_id, name, data)
  VALUES (
    roster_a,
    account_a,
    'Мой ростер',
    '{
      "name": "Мой ростер",
      "units": [{"title": "Первая"}, {"title": "Вторая"}],
      "artifacts": [{"targetIdx": 0}]
    }'::jsonb
  );

  SELECT version, data ->> 'name', data -> 'units' -> 0 ->> 'title'
  INTO actual_version, actual_name, first_unit
  FROM rosters
  WHERE id = roster_a;

  IF actual_version <> 1
     OR actual_name <> 'Мой ростер'
     OR first_unit <> 'Первая' THEN
    RAISE EXCEPTION 'Не сохранились ожидаемые данные ростера';
  END IF;

  -- У другого аккаунта такое же имя допустимо.
  INSERT INTO rosters (id, account_id, name, data)
  VALUES (
    roster_b,
    account_b,
    'Мой ростер',
    '{"name": "Мой ростер"}'::jsonb
  );

  -- Регистр учитывается.
  INSERT INTO rosters (id, account_id, name, data)
  VALUES (
    'b0000000-0000-4000-8000-000000000003',
    account_a,
    'мой ростер',
    '{"name": "мой ростер"}'::jsonb
  );

  -- Точное совпадение имени в одном аккаунте запрещено.
  BEGIN
    INSERT INTO rosters (id, account_id, name, data)
    VALUES (
      'b0000000-0000-4000-8000-000000000004',
      account_a,
      'Мой ростер',
      '{"name": "Мой ростер"}'::jsonb
    );

    RAISE EXCEPTION 'Ошибка теста: одинаковое имя не отклонено';
  EXCEPTION
    WHEN unique_violation THEN NULL;
  END;

  -- Несовпадение имени в колонке и JSON запрещено.
  BEGIN
    INSERT INTO rosters (id, account_id, name, data)
    VALUES (
      'b0000000-0000-4000-8000-000000000005',
      account_a,
      'Одно имя',
      '{"name": "Другое имя"}'::jsonb
    );

    RAISE EXCEPTION 'Ошибка теста: разные имена не отклонены';
  EXCEPTION
    WHEN check_violation THEN NULL;
  END;

  -- JSON без имени запрещён.
  BEGIN
    INSERT INTO rosters (id, account_id, name, data)
    VALUES (
      'b0000000-0000-4000-8000-000000000006',
      account_a,
      'Без имени в JSON',
      '{}'::jsonb
    );

    RAISE EXCEPTION 'Ошибка теста: JSON без имени не отклонён';
  EXCEPTION
    WHEN check_violation THEN NULL;
  END;

  -- Несуществующий владелец запрещён.
  BEGIN
    INSERT INTO rosters (id, account_id, name, data)
    VALUES (
      'b0000000-0000-4000-8000-000000000007',
      'a0000000-0000-4000-8000-000000000099',
      'Нет владельца',
      '{"name": "Нет владельца"}'::jsonb
    );

    RAISE EXCEPTION 'Ошибка теста: несуществующий владелец принят';
  EXCEPTION
    WHEN foreign_key_violation THEN NULL;
  END;

  -- Нулевая версия запрещена.
  BEGIN
    INSERT INTO rosters (id, account_id, name, data, version)
    VALUES (
      'b0000000-0000-4000-8000-000000000008',
      account_a,
      'Нулевая версия',
      '{"name": "Нулевая версия"}'::jsonb,
      0
    );

    RAISE EXCEPTION 'Ошибка теста: нулевая версия принята';
  EXCEPTION
    WHEN check_violation THEN NULL;
  END;

  RAISE NOTICE 'Проверки таблицы rosters прошли';
END
$$;

ROLLBACK;