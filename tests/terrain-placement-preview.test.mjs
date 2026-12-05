import test from 'node:test';
import assert from 'node:assert/strict';
import { previewTerrainPlacement } from '../src/workshop/terrain-placement-preview.mjs';
import { validWorkshopTerrain } from '../src/workshop/terrain-editor.js';

const SIZE = 14;

const tile = (id, x, y, cells = [{ x: 0, y: 0 }]) => ({
  id, type: 'meadow', x, y, height: 0, cells
});

function actualValidity(terrain, selectedId, mode, x, y) {
  const selected = terrain.find(item => item.id === selectedId);
  let copyId = '__preview_test__';

  while (terrain.some(item => item.id === copyId)) copyId += '_';

  const candidate = {
    ...selected,
    id: mode === 'copy' ? copyId : selected.id,
    x,
    y
  };

  const next = mode === 'copy'
    ? [...terrain, candidate]
    : terrain.map(item => item.id === selectedId ? candidate : item);

  return validWorkshopTerrain(next);
}

test('перенос и копирование по-разному учитывают исходный тайл', () => {
  const terrain = [
    tile('shape', 2, 2, [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 3, y: 1 }
    ])
  ];

  assert.equal(validWorkshopTerrain(terrain), true);
  assert.equal(previewTerrainPlacement(terrain, 'shape', 'move', 3, 2).valid, true);
  assert.equal(previewTerrainPlacement(terrain, 'shape', 'copy', 3, 2).reason, 'overlap');
});

test('причины отказа и координаты формы', () => {
  const terrain = [
    tile('shape', 0, 0, [{ x: 1, y: 0 }, { x: 0, y: 1 }]),
    tile('other', 4, 0)
  ];

  assert.deepEqual(
    previewTerrainPlacement(terrain, 'shape', 'copy', 7, 7),
    { valid: true, reason: null, cells: [{ x: 8, y: 7 }, { x: 7, y: 8 }] }
  );

  assert.equal(previewTerrainPlacement(terrain, 'shape', 'move', 3, 0).reason, 'overlap');
  assert.equal(previewTerrainPlacement(terrain, 'shape', 'move', 13, 0).reason, 'bounds');
  assert.equal(previewTerrainPlacement(terrain, 'shape', 'copy', 14, 0).reason, 'bounds');
  assert.equal(previewTerrainPlacement(terrain, 'missing', 'move', 0, 0).reason, 'context');
});

test('предел числа тайлов при копировании', () => {
  const terrain = [];

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      terrain.push(tile(`cell-${x}-${y}`, x, y));
    }
  }

  assert.equal(validWorkshopTerrain(terrain), true);
  assert.equal(
    previewTerrainPlacement(terrain, 'cell-0-0', 'copy', 0, 0).reason,
    'tile-limit'
  );
  assert.equal(actualValidity(terrain, 'cell-0-0', 'copy', 0, 0), false);
});

test('все клетки назначения на примере карты совпадают с валидатором', () => {
  const terrain = [
    tile('shape', 2, 2, [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 3, y: 1 }
    ]),
    tile('other', 7, 5)
  ];

  assert.equal(validWorkshopTerrain(terrain), true);
  const before = JSON.stringify(terrain);

  for (const mode of ['move', 'copy']) {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        assert.equal(
          previewTerrainPlacement(terrain, 'shape', mode, x, y).valid,
          actualValidity(terrain, 'shape', mode, x, y),
          `${mode}: ${x},${y}`
        );
      }
    }
  }

  assert.equal(JSON.stringify(terrain), before);
});
