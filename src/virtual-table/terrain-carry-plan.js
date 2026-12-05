// src/virtual-table/terrain-carry-plan.js
//
// Чистый расчёт переноса многослойного тайла вместе с моделями.
//
// Не работает с Firebase, DOM и сохранениями.
// Не применяет изменения и не расходует перенос за раунд.
//
// Условия:
// — переносится только тайл без перекрытия сверху;
// — модели на его верхней поверхности определяются автоматически;
// — модели обеих сторон могут переноситься вместе с тайлом;
// — тайл может накладываться на другие тайлы;
// — тайл не может накрывать посторонние модели;
// — поворот выполняется по часовой стрелке;
// — фронт переносимых моделей поворачивается вместе с тайлом.
//
// Важно:
// этот модуль рассчитывает план по переданному снимку.
// При сетевом сохранении все проверки нужно повторить
// на актуальных данных в согласованной операции.

import {
  buildTerrainLayers,
  readLayeredSurface,
  terrainTileMovement
} from './terrain-layers.js';

const SIZE = 14;
const DIRECTIONS = ['n', 'e', 's', 'w'];

function pointKey(x, y) {
  return `${x}:${y}`;
}

function validPoint(point) {
  return Boolean(
    point &&
    Number.isInteger(point.x) &&
    Number.isInteger(point.y) &&
    point.x >= 0 &&
    point.x < SIZE &&
    point.y >= 0 &&
    point.y < SIZE
  );
}

function validateModels(models) {
  if (!Array.isArray(models)) {
    throw new Error('Модели должны быть массивом.');
  }

  const ids = new Set();
  const occupied = new Set();

  for (const model of models) {
    if (
      !model ||
      typeof model !== 'object' ||
      typeof model.id !== 'string' ||
      model.id.length === 0
    ) {
      throw new Error('Некорректный идентификатор модели.');
    }

    if (ids.has(model.id)) {
      throw new Error(`Повторяется модель ${model.id}.`);
    }

    ids.add(model.id);

    if (
      model.facing !== null &&
      model.facing !== undefined &&
      !DIRECTIONS.includes(model.facing)
    ) {
      throw new Error(
        `Некорректное направление модели ${model.id}.`
      );
    }

    if (model.position === null) continue;

    if (!validPoint(model.position)) {
      throw new Error(
        `Некорректная позиция модели ${model.id}.`
      );
    }

    const key = pointKey(
      model.position.x,
      model.position.y
    );

    if (occupied.has(key)) {
      throw new Error(
        'Две модели занимают одну клетку.'
      );
    }

    occupied.add(key);
  }
}

function rotateFacing(facing, turns) {
  if (facing === null || facing === undefined) {
    return facing;
  }

  const index = DIRECTIONS.indexOf(facing);

  return DIRECTIONS[
    (index + turns) % DIRECTIONS.length
  ];
}

function copyCells(cells) {
  return cells.map(cell => ({
    x: cell.x,
    y: cell.y
  }));
}

/**
 * Рассчитать перенос, не меняя входные данные.
 *
 * @param {Object} options
 * @param {Array} options.tiles Нормализованные многослойные тайлы.
 * @param {string} options.tileId ID переносимого тайла.
 * @param {{x: number, y: number}} options.destination
 *   Новый верхний левый угол габарита после поворота.
 * @param {number} options.turns
 *   Количество поворотов по часовой стрелке: 0, 1, 2 или 3.
 * @param {Array} options.models
 *   Модели вида:
 *   { id, position: { x, y } | null, facing: 'n'|'e'|'s'|'w'|null }
 *
 * @returns {Object}
 *   {
 *     changed,
 *     tile: { id, x, y, layer, cells },
 *     models: [{ id, position, facing }],
 *     layers
 *   }
 *
 * models в результате содержит только переносимые модели.
 * layers — рассчитанное состояние после переноса.
 */
export function planTerrainCarry({
  tiles,
  tileId,
  destination,
  turns = 0,
  models
}) {
  if (
    !Number.isInteger(turns) ||
    turns < 0 ||
    turns > 3
  ) {
    throw new Error(
      'Поворот должен быть числом от 0 до 3.'
    );
  }

  if (!validPoint(destination)) {
    throw new Error(
      'Некорректная начальная клетка назначения.'
    );
  }

  validateModels(models);

  const original = buildTerrainLayers(tiles);
  const source = original.byId.get(tileId);

  if (!source) {
    throw new Error('Переносимый тайл не найден.');
  }

  if (!terrainTileMovement(original, tileId).allowed) {
    throw new Error(
      'Тайл нельзя переместить: сверху расположен другой тайл.'
    );
  }

  // Модель переносится, если выбранный тайл является
  // верхней поверхностью её текущей клетки.
  const carried = models.filter(model => {
    if (model.position === null) return false;

    return readLayeredSurface(
      original,
      model.position
    ).tileId === tileId;
  });

  const carriedIds = new Set(
    carried.map(model => model.id)
  );

  let rotatedCells = copyCells(source.cells);

  // Относительные позиции моделей вращаются по той же
  // формуле и с тем же габаритом, что и клетки тайла.
  let relativeModels = carried.map(model => ({
    id: model.id,
    x: model.position.x - source.x,
    y: model.position.y - source.y,
    facing: model.facing
  }));

  for (let turn = 0; turn < turns; turn += 1) {
    const maxY = Math.max(
      ...rotatedCells.map(cell => cell.y)
    );

    rotatedCells = rotatedCells.map(cell => ({
      x: maxY - cell.y,
      y: cell.x
    }));

    relativeModels = relativeModels.map(model => ({
      ...model,
      x: maxY - model.y,
      y: model.x
    }));
  }

  const changed = Boolean(
    destination.x !== source.x ||
    destination.y !== source.y ||
    turns !== 0
  );

  // Полная отмена без изменения положения и ориентации
  // не повышает layer и не расходует действие.
  if (!changed) {
    return {
      changed: false,
      tile: {
        id: source.id,
        x: source.x,
        y: source.y,
        layer: source.layer,
        cells: copyCells(source.cells)
      },
      models: carried.map(model => ({
        id: model.id,
        position: {
          x: model.position.x,
          y: model.position.y
        },
        facing: model.facing
      })),
      layers: original
    };
  }

  const highestLayer = original.tiles.reduce(
    (highest, tile) => Math.max(highest, tile.layer),
    -1
  );

  if (highestLayer >= Number.MAX_SAFE_INTEGER) {
    throw new Error(
      'Исчерпан диапазон порядка слоёв.'
    );
  }

  const nextTiles = original.tiles.map(tile =>
    tile.id === source.id
      ? {
          ...tile,
          x: destination.x,
          y: destination.y,
          layer: highestLayer + 1,
          cells: rotatedCells
        }
      : tile
  );

  // Проверяет границы, уникальность слоёв
  // и точность итоговых высот.
  const nextLayers = buildTerrainLayers(nextTiles);
  const movedTile = nextLayers.byId.get(source.id);

  const destinationCells = new Set(
    movedTile.cells.map(cell =>
      pointKey(
        movedTile.x + cell.x,
        movedTile.y + cell.y
      )
    )
  );

  // Проверяется вся фактическая форма тайла,
  // а не прямоугольник его габарита.
  for (const model of models) {
    if (
      model.position === null ||
      carriedIds.has(model.id)
    ) {
      continue;
    }

    if (
      destinationCells.has(
        pointKey(model.position.x, model.position.y)
      )
    ) {
      throw new Error(
        `Тайл накрывает постороннюю модель ${model.id}.`
      );
    }
  }

  const planned = [];
  const plannedCells = new Set();

  for (const model of relativeModels) {
    const position = {
      x: destination.x + model.x,
      y: destination.y + model.y
    };

    if (!validPoint(position)) {
      throw new Error(
        `Перенос выводит модель ${model.id} за границы поля.`
      );
    }

    const key = pointKey(position.x, position.y);

    if (plannedCells.has(key)) {
      throw new Error(
        'После переноса две модели занимают одну клетку.'
      );
    }

    const surface = readLayeredSurface(
      nextLayers,
      position
    );

    if (surface.tileId !== source.id) {
      throw new Error(
        `Модель ${model.id} теряет верхнюю поверхность тайла.`
      );
    }

    plannedCells.add(key);

    planned.push({
      id: model.id,
      position,
      facing: rotateFacing(model.facing, turns)
    });
  }

  return {
    changed: true,
    tile: {
      id: movedTile.id,
      x: movedTile.x,
      y: movedTile.y,
      layer: movedTile.layer,
      cells: copyCells(movedTile.cells)
    },
    models: planned,
    layers: nextLayers
  };
}