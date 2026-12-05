// tests/online-terrain-carry-plan.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  prepareOnlineTerrainCarry
} from '../src/virtual-table/online-terrain-carry-plan.js';

const timestamp = {
  toMillis() {
    return 1;
  }
};

function tile(id, overrides = {}) {
  return {
    id,
    data: {
      type: 'meadow',
      shape: 'rectangle',
      width: 2,
      depth: 1,
      rotation: 0,
      x: 1,
      y: 1,
      height: 1,
      schemaVersion: 2,
      layer: 0,
      updatedAt: timestamp,
      ...overrides
    }
  };
}

function unit(side, index, position, extra = {}) {
  return {
    id: `${side}_${index}`,
    data: {
      side,
      unitIndex: index,
      position,
      updatedAt: timestamp,
      ...extra
    }
  };
}

function facing(side, index, direction) {
  return {
    side,
    unitIndex: index,
    facing: direction,
    updatedAt: timestamp
  };
}

function prepare(overrides = {}) {
  return prepareOnlineTerrainCarry({
    rawTiles: [tile('t1')],
    rawUnits: [],
    facingRecords: new Map(),
    tileId: 't1',
    destination: { x: 4, y: 4 },
    turns: 0,
    ...overrides
  });
}

test('переносит тайл и модели обеих сторон без поворота', () => {
  const result = prepare({
    rawUnits: [
      unit('a', 0, { x: 1, y: 1 }),
      unit('b', 0, { x: 2, y: 1 })
    ],

    facingRecords: new Map([
      ['a_0', facing('a', 0, 'n')]
    ])
  });

  assert.equal(result.changed, true);
  assert.equal(result.tile.after.x, 4);
  assert.equal(result.tile.after.y, 4);
  assert.equal(result.tile.after.rotation, 0);
  assert.equal(result.tile.after.layer, 1);

  assert.deepEqual(result.carriedIds, ['a_0', 'b_0']);

  assert.deepEqual(
    result.units.map(item => [item.id, item.position]),
    [
      ['a_0', { x: 4, y: 4 }],
      ['b_0', { x: 5, y: 4 }]
    ]
  );

  // Поворота фронта нет — запись фронта не требуется.
  assert.deepEqual(result.facings, []);

  assert.equal(result.cells.deletes.length, 2);
  assert.equal(result.cells.creates.length, 2);
});

test('поворачивает позиции и заданный фронт', () => {
  const result = prepare({
    rawUnits: [
      unit('a', 0, { x: 1, y: 1 }),
      unit('b', 0, { x: 2, y: 1 })
    ],

    facingRecords: new Map([
      ['a_0', facing('a', 0, 'n')]
    ]),

    turns: 1
  });

  assert.equal(result.tile.after.rotation, 1);

  assert.deepEqual(
    result.units.map(item => [
      item.id,
      item.position,
      item.facing
    ]),
    [
      ['a_0', { x: 4, y: 4 }, 'e'],
      ['b_0', { x: 4, y: 5 }, null]
    ]
  );

  assert.deepEqual(result.facings, [
    {
      id: 'a_0',
      beforeFacing: 'n',
      facing: 'e'
    }
  ]);
});

test('возврат без перемещения и поворота не создаёт изменений', () => {
  const result = prepare({
    rawUnits: [
      unit('a', 0, { x: 1, y: 1 })
    ],

    destination: { x: 1, y: 1 }
  });

  assert.equal(result.changed, false);
  assert.deepEqual(result.units, []);
  assert.deepEqual(result.carriedIds, []);
  assert.deepEqual(result.cells, {
    deletes: [],
    creates: [],
    updates: [],
    unchanged: []
  });
});

test('поворот на исходном месте считается изменением', () => {
  const result = prepare({
    rawUnits: [
      unit('a', 0, { x: 1, y: 1 })
    ],

    destination: { x: 1, y: 1 },
    turns: 1
  });

  assert.equal(result.changed, true);
  assert.equal(result.tile.after.rotation, 1);
});

test('не накрывает постороннюю модель', () => {
  assert.throws(
    () => prepare({
      rawUnits: [
        unit('b', 0, { x: 4, y: 4 })
      ]
    }),
    /накрывает постороннюю модель/
  );
});

test('не переносит тайл, перекрытый сверху', () => {
  assert.throws(
    () => prepare({
      rawTiles: [
        tile('t1'),

        tile('t2', {
          width: 1,
          x: 2,
          y: 1,
          layer: 1
        })
      ]
    }),
    /сверху расположен другой тайл/
  );
});

test('учитывает пересечение исходных и целевых клеток моделей', () => {
  const result = prepare({
    rawUnits: [
      unit('a', 0, { x: 1, y: 1 }),
      unit('b', 0, { x: 2, y: 1 })
    ],

    destination: { x: 2, y: 1 }
  });

  assert.deepEqual(result.cells.deletes, [
    {
      id: '1_1',
      x: 1,
      y: 1,
      unitId: 'a_0'
    }
  ]);

  assert.deepEqual(result.cells.updates, [
    {
      id: '2_1',
      x: 2,
      y: 1,
      beforeUnitId: 'b_0',
      unitId: 'a_0'
    }
  ]);

  assert.deepEqual(result.cells.creates, [
    {
      id: '3_1',
      x: 3,
      y: 1,
      unitId: 'b_0'
    }
  ]);
});

test('сохраняет параметры исходной сетевой формы', () => {
  const result = prepare({
    rawTiles: [
      tile('corner', {
        shape: 'corner',
        width: 3,
        depth: 2,
        rotation: 1
      })
    ],

    tileId: 'corner',
    turns: 3
  });

  assert.equal(result.tile.after.shape, 'corner');
  assert.equal(result.tile.after.width, 3);
  assert.equal(result.tile.after.depth, 2);
  assert.equal(result.tile.after.rotation, 0);
});

test('отклоняет неизвестную форму', () => {
  assert.throws(
    () => prepare({
      rawTiles: [
        tile('t1', { shape: 'unknown' })
      ]
    }),
    /неподдерживаемые данные/
  );
});

test('отклоняет дробный или слишком большой размер', () => {
  for (const width of [1.5, 15]) {
    assert.throws(
      () => prepare({
        rawTiles: [
          tile('t1', { width })
        ]
      }),
      /неподдерживаемые данные/
    );
  }
});

test('отклоняет неизвестное поле документа тайла', () => {
  assert.throws(
    () => prepare({
      rawTiles: [
        tile('t1', { extra: true })
      ]
    }),
    /неподдерживаемую структуру/
  );
});

test('отклоняет некорректный существующий фронт', () => {
  assert.throws(
    () => prepare({
      rawUnits: [
        unit('a', 0, { x: 1, y: 1 })
      ],

      facingRecords: new Map([
        ['a_0', facing('a', 0, 'invalid')]
      ])
    }),
    /Направление модели a_0/
  );
});

test('отклоняет явно указанную опору, несовпадающую с поверхностью', () => {
  assert.throws(
    () => prepare({
      rawUnits: [
        unit(
          'a',
          0,
          { x: 1, y: 1 },
          { supportTileId: null }
        )
      ]
    }),
    /Опора модели a_0/
  );
});

test('принимает явно указанную корректную опору', () => {
  const result = prepare({
    rawUnits: [
      unit(
        'a',
        0,
        { x: 1, y: 1 },
        { supportTileId: 't1' }
      )
    ]
  });

  assert.deepEqual(result.carriedIds, ['a_0']);
});

test('отклоняет null как клетку назначения', () => {
  assert.throws(
    () => prepare({ destination: null }),
    /Некорректная клетка назначения/
  );
});

test('не изменяет переданные документы и позиции', () => {
  const rawTiles = [tile('t1')];
  const rawUnits = [
    unit('a', 0, { x: 1, y: 1 })
  ];

  const originalTile = { ...rawTiles[0].data };
  const originalPosition = {
    ...rawUnits[0].data.position
  };

  prepare({
    rawTiles,
    rawUnits,
    turns: 1
  });

  assert.deepEqual(rawTiles[0].data, originalTile);
  assert.deepEqual(
    rawUnits[0].data.position,
    originalPosition
  );
});