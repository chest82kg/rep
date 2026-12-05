// tests/terrain-carry-plan.test.mjs
//
// Проверки чистого расчёта переноса тайла.
//
// Запуск:
// node --experimental-default-type=module --test tests/terrain-carry-plan.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  planTerrainCarry
} from '../src/virtual-table/terrain-carry-plan.js';

import {
  onlineTerrainShapeCells as networkShapeCells
} from '../src/virtual-table/online-terrain-shape.js';

function tile(overrides = {}) {
  return {
    id: 'moving',
    type: 'forest',
    x: 1,
    y: 1,
    height: 2,
    layer: 0,
    cells: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: 1, y: 1 }
    ],
    ...overrides
  };
}

function model(id, x, y, facing = 'n') {
  return {
    id,
    position: { x, y },
    facing
  };
}

test('переносит модели обеих сторон автоматически', () => {
  const result = planTerrainCarry({
    tiles: [tile()],
    tileId: 'moving',
    destination: { x: 5, y: 5 },
    turns: 0,
    models: [
      model('a_0', 1, 1, 'n'),
      model('b_0', 2, 2, 'w'),
      model('b_1', 10, 10, 's')
    ]
  });

  assert.equal(result.changed, true);

  assert.deepEqual(result.models, [
    {
      id: 'a_0',
      position: { x: 5, y: 5 },
      facing: 'n'
    },
    {
      id: 'b_0',
      position: { x: 6, y: 6 },
      facing: 'w'
    }
  ]);
});

test('поворот на 90° меняет положение и фронт модели', () => {
  const result = planTerrainCarry({
    tiles: [tile()],
    tileId: 'moving',
    destination: { x: 5, y: 5 },
    turns: 1,
    models: [
      model('a_0', 1, 1, 'n')
    ]
  });

  assert.deepEqual(result.models, [
    {
      id: 'a_0',
      position: { x: 6, y: 5 },
      facing: 'e'
    }
  ]);
});

test('поворот на месте считается изменением', () => {
  const result = planTerrainCarry({
    tiles: [tile()],
    tileId: 'moving',
    destination: { x: 1, y: 1 },
    turns: 1,
    models: [
      model('a_0', 1, 1, 'n')
    ]
  });

  assert.equal(result.changed, true);
  assert.equal(result.models[0].facing, 'e');
  assert.deepEqual(
    result.models[0].position,
    { x: 2, y: 1 }
  );
});

test('прежнее место без поворота не меняет слой', () => {
  const result = planTerrainCarry({
    tiles: [tile({ layer: 4 })],
    tileId: 'moving',
    destination: { x: 1, y: 1 },
    turns: 0,
    models: [
      model('a_0', 1, 1, 'n')
    ]
  });

  assert.equal(result.changed, false);
  assert.equal(result.tile.layer, 4);
});

test('частично перекрытый тайл нельзя перенести', () => {
  const upper = tile({
    id: 'upper',
    x: 2,
    y: 2,
    layer: 1,
    cells: [{ x: 0, y: 0 }]
  });

  assert.throws(() => {
    planTerrainCarry({
      tiles: [tile(), upper],
      tileId: 'moving',
      destination: { x: 5, y: 5 },
      turns: 0,
      models: []
    });
  }, /сверху расположен/);
});

test('тайл можно положить на другой тайл без моделей', () => {
  const lower = tile({
    id: 'lower',
    x: 5,
    y: 5,
    height: 3,
    layer: 1
  });

  const result = planTerrainCarry({
    tiles: [tile(), lower],
    tileId: 'moving',
    destination: { x: 5, y: 5 },
    turns: 0,
    models: [
      model('a_0', 1, 1, 'n')
    ]
  });

  assert.equal(result.tile.layer, 2);

  const surface = result.layers.cells.get('5:5');

  assert.equal(surface.top.id, 'moving');
  assert.equal(surface.height, 5);
});

test('посторонняя модель под тайлом блокирует перенос', () => {
  assert.throws(() => {
    planTerrainCarry({
      tiles: [tile()],
      tileId: 'moving',
      destination: { x: 5, y: 5 },
      turns: 0,
      models: [
        model('a_0', 1, 1),
        model('b_0', 6, 6)
      ]
    });
  }, /накрывает постороннюю модель b_0/);
});

test('старые клетки переносимых моделей не мешают сдвигу', () => {
  const result = planTerrainCarry({
    tiles: [tile()],
    tileId: 'moving',
    destination: { x: 2, y: 1 },
    turns: 0,
    models: [
      model('a_0', 1, 1),
      model('b_0', 2, 1)
    ]
  });

  assert.deepEqual(
    result.models.map(item => item.position),
    [
      { x: 2, y: 1 },
      { x: 3, y: 1 }
    ]
  );
});

test('угловой тайл не занимает пустую часть габарита', () => {
  const corner = tile({
    cells: [
      { x: 0, y: 0 },
      { x: 0, y: 1 },
      { x: 1, y: 1 }
    ]
  });

  const result = planTerrainCarry({
    tiles: [corner],
    tileId: 'moving',
    destination: { x: 5, y: 5 },
    turns: 0,
    models: [
      model('b_0', 6, 5)
    ]
  });

  assert.equal(result.changed, true);
  assert.deepEqual(result.models, []);
});

test('поворот учитывает форму прямоугольника', () => {
  const rectangle = tile({
    cells: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 0, y: 1 },
      { x: 1, y: 1 },
      { x: 2, y: 1 }
    ]
  });

  const result = planTerrainCarry({
    tiles: [rectangle],
    tileId: 'moving',
    destination: { x: 5, y: 5 },
    turns: 1,
    models: [
      model('a_0', 3, 2, 'w')
    ]
  });

  assert.deepEqual(result.models[0], {
    id: 'a_0',
    position: { x: 5, y: 7 },
    facing: 'n'
  });
});

test('модель без известного фронта остаётся без него', () => {
  const result = planTerrainCarry({
    tiles: [tile()],
    tileId: 'moving',
    destination: { x: 5, y: 5 },
    turns: 1,
    models: [
      model('a_0', 1, 1, null)
    ]
  });

  assert.equal(result.models[0].facing, null);
});

test('выход тайла за поле отклоняется', () => {
  assert.throws(() => {
    planTerrainCarry({
      tiles: [tile()],
      tileId: 'moving',
      destination: { x: 13, y: 13 },
      turns: 0,
      models: []
    });
  }, /границы поля/);
});

test('исходные тайлы и модели не изменяются', () => {
  const tiles = [tile()];
  const models = [model('a_0', 1, 1, 'n')];

  const originalTiles = structuredClone(tiles);
  const originalModels = structuredClone(models);

  planTerrainCarry({
    tiles,
    tileId: 'moving',
    destination: { x: 5, y: 5 },
    turns: 1,
    models
  });

  assert.deepEqual(tiles, originalTiles);
  assert.deepEqual(models, originalModels);
});

test('две модели на одной клетке отклоняются', () => {
  assert.throws(() => {
    planTerrainCarry({
      tiles: [tile()],
      tileId: 'moving',
      destination: { x: 5, y: 5 },
      models: [
        model('a_0', 1, 1),
        model('b_0', 1, 1)
      ]
    });
  }, /Две модели занимают одну клетку/);
});

/*
 * Совместимость плана переноса с сетевым описанием тайла.
 *
 * Тесты используют ту же функцию построения клеток,
 * которую вызывает decodeOnlineTerrainTile().
 * Сам декодер и чтение из Firebase здесь не проверяются.
 */


function sortedCells(cells) {
  return cells
    .map(cell => `${cell.x}:${cell.y}`)
    .sort();
}

for (const shapeCase of [
  {
    title: 'прямоугольник 3 × 2',
    shape: 'rectangle',
    width: 3,
    depth: 2
  },
  {
    title: 'угол 3 × 2',
    shape: 'corner',
    width: 3,
    depth: 2
  },
  {
    title: 'линия длиной 3',
    shape: 'line',
    width: 3,
    depth: 1
  }
]) {
  test(
    `сетевое описание: ${shapeCase.title}, ` +
    'все исходные положения и повороты',
    () => {
      for (
        let initialRotation = 0;
        initialRotation < 4;
        initialRotation += 1
      ) {
        const originalCells = networkShapeCells(
          shapeCase.shape,
          shapeCase.width,
          shapeCase.depth,
          initialRotation
        );

        for (let turns = 0; turns < 4; turns += 1) {
          const result = planTerrainCarry({
            tiles: [
              tile({
                x: 1,
                y: 1,
                cells: originalCells
              })
            ],

            tileId: 'moving',

            // Другая точка, чтобы проверялся реальный
            // перенос даже при turns === 0.
            destination: { x: 5, y: 5 },
            turns,
            models: []
          });

          const savedRotation =
            (initialRotation + turns) % 4;

          const restoredCells = networkShapeCells(
            shapeCase.shape,
            shapeCase.width,
            shapeCase.depth,
            savedRotation
          );

          assert.deepEqual(
            sortedCells(result.tile.cells),
            sortedCells(restoredCells),
            [
              `Форма: ${shapeCase.title}.`,
              `Исходный поворот: ${initialRotation}.`,
              `Дополнительный поворот: ${turns}.`,
              `Сохраняемый rotation: ${savedRotation}.`
            ].join(' ')
          );
        }
      }
    }
  );
}

test(
  'угловой тайл: модель остаётся на его клетке ' +
  'после каждого поворота',
  () => {
    const shape = 'corner';
    const width = 3;
    const depth = 2;

    for (
      let initialRotation = 0;
      initialRotation < 4;
      initialRotation += 1
    ) {
      const initialCells = networkShapeCells(
        shape,
        width,
        depth,
        initialRotation
      );

      // Проверяем модель на каждой клетке формы.
      for (const initialCell of initialCells) {
        for (let turns = 0; turns < 4; turns += 1) {
          const result = planTerrainCarry({
            tiles: [
              tile({
                x: 1,
                y: 1,
                cells: initialCells
              })
            ],

            tileId: 'moving',
            destination: { x: 5, y: 5 },
            turns,

            models: [
              model(
                'a_0',
                1 + initialCell.x,
                1 + initialCell.y,
                'n'
              )
            ]
          });

          assert.equal(result.models.length, 1);

          const savedRotation =
            (initialRotation + turns) % 4;

          const restoredCells = networkShapeCells(
            shape,
            width,
            depth,
            savedRotation
          );

          const relativePosition = {
            x: result.models[0].position.x - 5,
            y: result.models[0].position.y - 5
          };

          assert.ok(
            restoredCells.some(cell =>
              cell.x === relativePosition.x &&
              cell.y === relativePosition.y
            ),
            [
              'Модель не попала на восстановленную форму.',
              `Исходный поворот: ${initialRotation}.`,
              `Дополнительный поворот: ${turns}.`,
              `Исходная клетка: ${initialCell.x}:${initialCell.y}.`
            ].join(' ')
          );

          assert.equal(
            result.models[0].facing,
            ['n', 'e', 's', 'w'][turns]
          );
        }
      }
    }
  }
);