import test from 'node:test';
import assert from 'node:assert/strict';
import { panCamera } from '../src/virtual-table/isometric-camera-pan.mjs';

const base = { x: 10, y: 20, width: 100, height: 80 };
const center = { x: 60, y: 60 };

function pan(direction, extra = {}) {
  return panCamera({ base, zoom: 2, center, direction, ...extra });
}

test('сдвигает центр в четырёх экранных направлениях', () => {
  assert.deepEqual(pan('left'),  { x: 40, y: 60 });
  assert.deepEqual(pan('right'), { x: 80, y: 60 });
  assert.deepEqual(pan('up'),    { x: 60, y: 44 });
  assert.deepEqual(pan('down'),  { x: 60, y: 76 });
});

test('ограничивает центр краями камеры', () => {
  assert.deepEqual(pan('left',  { center: { x: 35, y: 60 } }), { x: 35, y: 60 });
  assert.deepEqual(pan('right', { center: { x: 85, y: 60 } }), { x: 85, y: 60 });
  assert.deepEqual(pan('up',    { center: { x: 60, y: 40 } }), { x: 60, y: 40 });
  assert.deepEqual(pan('down',  { center: { x: 60, y: 80 } }), { x: 60, y: 80 });
});

test('на минимальном масштабе сдвиг ограничен всеми краями', () => {
  for (const direction of ['left', 'right', 'up', 'down']) {
    assert.deepEqual(pan(direction, { zoom: 1 }), center);
  }
});

test('шаг зависит от видимой области', () => {
  assert.deepEqual(pan('right', { zoom: 4 }), { x: 70, y: 60 });
  assert.deepEqual(pan('down', { zoom: 4 }), { x: 60, y: 68 });
});

test('не изменяет исходные объекты', () => {
  const before = structuredClone({ base, center });
  pan('right');
  assert.deepEqual({ base, center }, before);
});

test('отклоняет неизвестное направление и некорректный масштаб', () => {
  assert.throws(() => pan('diagonal'), /направление/);
  assert.throws(() => pan('left', { zoom: 0 }), /состояние/);
});
