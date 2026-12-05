// src/virtual-table/terrain-carry-cells.js
//
// Расчёт изменений документов занятых клеток
// при переносе одноклеточных моделей.
//
// Не работает с Firebase, DOM или сохранениями.
// Не проверяет посторонние модели и ландшафт:
// эти проверки выполняются при подготовке переноса.
//
// Вход:
// [
//   {
//     id: 'a_0',
//     from: { x: 1, y: 1 },
//     to:   { x: 2, y: 1 }
//   }
// ]
//
// Выход:
// {
//   deletes: [{ id, x, y, unitId }],
//   creates: [{ id, x, y, unitId }],
//   updates: [{ id, x, y, beforeUnitId, unitId }],
//   unchanged: [{ id, x, y, unitId }]
// }
//
// id клетки соответствует сетевому формату tableCells: "x_y".
// Результат не является разрешением на запись:
// фактическое состояние клеток нужно прочитать
// и проверить в сетевой транзакции.

const SIZE = 14;

function validPoint(point) {
  return Boolean(
    point &&
    typeof point === 'object' &&
    !Array.isArray(point) &&
    Number.isInteger(point.x) &&
    Number.isInteger(point.y) &&
    point.x >= 0 &&
    point.x < SIZE &&
    point.y >= 0 &&
    point.y < SIZE
  );
}

function cellId(point) {
  return `${point.x}_${point.y}`;
}

/**
 * Рассчитать изменения занятости клеток переносимых моделей.
 *
 * @param {Array<{
 *   id: string,
 *   from: {x: number, y: number},
 *   to: {x: number, y: number}
 * }>} moves
 *
 * @returns {{
 *   deletes: Array,
 *   creates: Array,
 *   updates: Array,
 *   unchanged: Array
 * }}
 */
export function planTerrainCarryCells(moves) {
  if (!Array.isArray(moves)) {
    throw new Error('Перемещения должны быть массивом.');
  }

  const unitIds = new Set();
  const before = new Map();
  const after = new Map();

  for (const move of moves) {
    if (
      !move ||
      typeof move !== 'object' ||
      Array.isArray(move) ||
      typeof move.id !== 'string' ||
      move.id.length === 0
    ) {
      throw new Error('Некорректный идентификатор модели.');
    }

    if (unitIds.has(move.id)) {
      throw new Error(`Повторяется модель ${move.id}.`);
    }

    unitIds.add(move.id);

    if (!validPoint(move.from) || !validPoint(move.to)) {
      throw new Error(
        `Некорректная клетка модели ${move.id}.`
      );
    }

    const fromId = cellId(move.from);
    const toId = cellId(move.to);

    if (before.has(fromId)) {
      throw new Error(
        `Несколько моделей занимают исходную клетку ${fromId}.`
      );
    }

    if (after.has(toId)) {
      throw new Error(
        `Несколько моделей претендуют на клетку ${toId}.`
      );
    }

    before.set(fromId, {
      id: fromId,
      x: move.from.x,
      y: move.from.y,
      unitId: move.id
    });

    after.set(toId, {
      id: toId,
      x: move.to.x,
      y: move.to.y,
      unitId: move.id
    });
  }

  const result = {
    deletes: [],
    creates: [],
    updates: [],
    unchanged: []
  };

  for (const [id, oldCell] of before) {
    const newCell = after.get(id);

    if (!newCell) {
      result.deletes.push({ ...oldCell });
      continue;
    }

    if (oldCell.unitId === newCell.unitId) {
      result.unchanged.push({ ...oldCell });
      continue;
    }

    result.updates.push({
      id,
      x: oldCell.x,
      y: oldCell.y,
      beforeUnitId: oldCell.unitId,
      unitId: newCell.unitId
    });
  }

  for (const [id, newCell] of after) {
    if (!before.has(id)) {
      result.creates.push({ ...newCell });
    }
  }

  return result;
}