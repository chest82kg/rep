import test from 'node:test';
import assert from 'node:assert/strict';

import { logEntryFromServer } from '../src/battle/battle-log-format.mjs';

function validData() {
  return {
    authorId: 'user-1',
    author: 'Игрок',
    round: 2,
    unitTitle: 'Модель',
    text: 'Получила урон',
    createdAt: {
      toDate: () => new Date('2026-01-02T03:04:05.000Z')
    }
  };
}

test('серверная запись преобразуется в формат интерфейса', () => {
  const data = validData();

  assert.deepEqual(logEntryFromServer('entry-1', data), {
    id: 'entry-1',
    authorId: 'user-1',
    author: 'Игрок',
    round: 2,
    unitTitle: 'Модель',
    text: 'Получила урон',
    timestamp: '2026-01-02T03:04:05.000Z'
  });

  assert.equal(data.createdAt.toDate().toISOString(), '2026-01-02T03:04:05.000Z');
  assert.equal('timestamp' in data, false);
});

test('пустое название модели допускается', () => {
  const data = validData();
  data.unitTitle = '';
  assert.equal(logEntryFromServer('entry-1', data).unitTitle, '');
});

test('отсутствующее или некорректное серверное время отклоняется', () => {
  for (const createdAt of [
    null,
    undefined,
    {},
    { toDate: () => new Date('invalid') },
    { toDate: () => 'не дата' }
  ]) {
    assert.throws(
      () => logEntryFromServer('entry-1', { ...validData(), createdAt }),
      TypeError
    );
  }
});

test('некорректные ID и обязательные поля отклоняются', () => {
  assert.throws(() => logEntryFromServer('', validData()), TypeError);
  assert.throws(() => logEntryFromServer('id', null), TypeError);

  for (const changes of [
    { authorId: '' },
    { author: '' },
    { round: 0 },
    { round: 1.5 },
    { unitTitle: null },
    { text: '' }
  ]) {
    assert.throws(
      () => logEntryFromServer('id', { ...validData(), ...changes }),
      TypeError
    );
  }
});
