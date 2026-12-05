import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoomSyncWarning } from '../src/battle/room-sync-warning.mjs';

test('изначально предупреждения нет', () => {
  const warning = createRoomSyncWarning();
  assert.equal(warning.text(), '');
});

test('ошибка подписки не скрывает предыдущую ошибку отправки', () => {
  const warning = createRoomSyncWarning();
  warning.add('send');
  warning.add('receive');

  assert.match(warning.text(), /Не удалось отправить/);
  assert.match(warning.text(), /Не удалось получать/);
  assert.equal(
    warning.text().split('Сохраните важные заметки отдельно').length - 1,
    1
  );
});

test('порядок ошибок не меняет текст, повторы не дублируются', () => {
  const first = createRoomSyncWarning();
  first.add('send');
  first.add('receive');

  const second = createRoomSyncWarning();
  second.add('receive');
  second.add('send');
  second.add('send');

  assert.equal(first.text(), second.text());
});

test('очистка удаляет оба предупреждения', () => {
  const warning = createRoomSyncWarning();
  warning.add('send');
  warning.add('receive');
  warning.clear();
  assert.equal(warning.text(), '');

  warning.add('receive');
  assert.doesNotMatch(warning.text(), /Не удалось отправить/);
  assert.match(warning.text(), /Не удалось получать/);
});

test('неизвестный тип отклоняется без изменения состояния', () => {
  const warning = createRoomSyncWarning();
  warning.add('send');
  const before = warning.text();

  assert.throws(() => warning.add('other'), TypeError);
  assert.equal(warning.text(), before);
});
