// tests/terrain-carry-cells.test.mjs
//
// Запуск:
// node --test tests/terrain-carry-cells.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  planTerrainCarryCells
} from '../src/virtual-table/terrain-carry-cells.js';

function move(id, fromX, fromY, toX, toY) {
  return {
    id,
    from: { x: fromX, y: fromY },
    to: { x: toX, y: toY }
  };
}

test('пустой список не меняет клетки', () => {
  assert.deepEqual(planTerrainCarryCells([]), {
    deletes: [],
    creates: [],
    updates: [],
    unchanged: []
  });
});

test('перенос одной модели освобождает и занимает клетки', () => {
  const result = planTerrainCarryCells([
    move('a_0', 1, 1, 5, 5)
  ]);

  assert.deepEqual(result, {
    deletes: [
      { id: '1_1', x: 1, y: 1, unitId: 'a_0' }
    ],
    creates: [
      { id: '5_5', x: 5, y: 5, unitId: 'a_0' }
    ],
    updates: [],
    unchanged: []
  });
});

test('сдвиг на старую клетку другой модели меняет её владельца', () => {
  const result = planTerrainCarryCells([
    move('a_0', 1, 1, 2, 1),
    move('b_0', 2, 1, 3, 1)
  ]);

  assert.deepEqual(result, {
    deletes: [
      { id: '1_1', x: 1, y: 1, unitId: 'a_0' }
    ],
    creates: [
      { id: '3_1', x: 3, y: 1, unitId: 'b_0' }
    ],
    updates: [
      {
        id: '2_1',
        x: 2,
        y: 1,
        beforeUnitId: 'b_0',
        unitId: 'a_0'
      }
    ],
    unchanged: []
  });
});

test('обмен клетками не создаёт и не удаляет клетки', () => {
  const result = planTerrainCarryCells([
    move('a_0', 1, 1, 2, 1),
    move('b_0', 2, 1, 1, 1)
  ]);

  assert.deepEqual(result.deletes, []);
  assert.deepEqual(result.creates, []);

  assert.deepEqual(result.updates, [
    {
      id: '1_1',
      x: 1,
      y: 1,
      beforeUnitId: 'a_0',
      unitId: 'b_0'
    },
    {
      id: '2_1',
      x: 2,
      y: 1,
      beforeUnitId: 'b_0',
      unitId: 'a_0'
    }
  ]);
});

test('модель на прежней клетке не меняет её владельца', () => {
  const result = planTerrainCarryCells([
    move('a_0', 4, 4, 4, 4)
  ]);

  assert.deepEqual(result, {
    deletes: [],
    creates: [],
    updates: [],
    unchanged: [
      { id: '4_4', x: 4, y: 4, unitId: 'a_0' }
    ]
  });
});

test('повтор модели отклоняется', () => {
  assert.throws(
    () => planTerrainCarryCells([
      move('a_0', 1, 1, 2, 1),
      move('a_0', 3, 1, 4, 1)
    ]),
    /Повторяется модель/
  );
});

test('две модели в одной исходной клетке отклоняются', () => {
  assert.throws(
    () => planTerrainCarryCells([
      move('a_0', 1, 1, 2, 1),
      move('b_0', 1, 1, 3, 1)
    ]),
    /исходную клетку/
  );
});

test('две модели в одной целевой клетке отклоняются', () => {
  assert.throws(
    () => planTerrainCarryCells([
      move('a_0', 1, 1, 3, 1),
      move('b_0', 2, 1, 3, 1)
    ]),
    /претендуют на клетку/
  );
});

test('выход за поле отклоняется', () => {
  assert.throws(
    () => planTerrainCarryCells([
      move('a_0', 1, 1, 14, 1)
    ]),
    /Некорректная клетка/
  );
});

test('исходные данные не изменяются', () => {
  const moves = [
    move('a_0', 1, 1, 2, 1),
    move('b_0', 2, 1, 3, 1)
  ];

  const original = structuredClone(moves);

  planTerrainCarryCells(moves);

  assert.deepEqual(moves, original);
});