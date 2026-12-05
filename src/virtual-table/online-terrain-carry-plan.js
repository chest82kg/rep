// src/virtual-table/online-terrain-carry-plan.js
//
// Подготовка плана сетевого переноса многослойного тайла.
//
// Чистый расчёт по переданному снимку:
// — не обращается к Firebase;
// — не изменяет DOM или хранилища;
// — не записывает данные;
// — не проверяет права и расход действия за раунд;
// — не подтверждает полноту и актуальность снимка.
//
// rawTiles:
// [
//   {
//     id: 'tile-id',
//     data: {
//       type, shape, width, depth, rotation,
//       x, y, height, schemaVersion, layer, updatedAt
//     }
//   }
// ]
//
// rawUnits:
// [
//   {
//     id: 'a_0',
//     data: {
//       side, unitIndex, position, updatedAt,
//       // Необязательное поле:
//       supportTileId
//     }
//   }
// ]
//
// facingRecords — Map:
// key: идентификатор модели, например 'a_0'.
// value: исходный документ tableFacing.
//
// Отсутствие ключа означает отсутствие документа фронта.
// Переданный Map должен представлять полный снимок фронтов.
//
// Примечание об updatedAt:
// в before и after остаётся исходная метка времени.
// Будущая транзакция должна самостоятельно подготовить
// актуальную серверную метку при записи.
//
// Это не разрешение переносить чужие модели.
// Правила доступа и транзакция проверяются отдельно.

import {
  TERRAIN_TYPES,
  validateTerrainTile
} from './terrain.js';

import {
  onlineTerrainShapeCells
} from './online-terrain-shape.js';

import {
  buildTerrainLayers,
  readLayeredSurface
} from './terrain-layers.js';

import {
  planTerrainCarry
} from './terrain-carry-plan.js';

import {
  planTerrainCarryCells
} from './terrain-carry-cells.js';

import {
  validOnlinePosition,
  validOnlineUnitRecord
} from './online-unit-record.js';

const SIZE = 14;

const SHAPES = new Set([
  'rectangle',
  'corner',
  'line'
]);

const DIRECTIONS = new Set([
  'n',
  'e',
  's',
  'w'
]);

const TILE_FIELDS = [
  'type',
  'shape',
  'width',
  'depth',
  'rotation',
  'x',
  'y',
  'height',
  'updatedAt',
  'schemaVersion',
  'layer'
];

function isRecord(value) {
  return Boolean(
    value &&
    typeof value === 'object' &&
    !Array.isArray(value)
  );
}

function validDocumentId(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value !== '.' &&
    value !== '..' &&
    !value.includes('/')
  );
}

function exactKeys(value, keys) {
  return (
    isRecord(value) &&
    Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key))
  );
}

function validTimestamp(value) {
  return typeof value?.toMillis === 'function';
}

function copyPosition(position) {
  return position === null
    ? null
    : {
        x: position.x,
        y: position.y
      };
}

function sameCells(first, second) {
  if (first.length !== second.length) {
    return false;
  }

  const keys = new Set(
    first.map(cell => `${cell.x}:${cell.y}`)
  );

  return second.every(cell =>
    keys.has(`${cell.x}:${cell.y}`)
  );
}

function normalizeRawTile(raw) {
  if (
    !isRecord(raw) ||
    !validDocumentId(raw.id) ||
    !exactKeys(raw.data, TILE_FIELDS)
  ) {
    throw new Error(
      'Сетевой тайл имеет неподдерживаемую структуру.'
    );
  }

  const data = raw.data;

  if (
    !Object.hasOwn(TERRAIN_TYPES, data.type) ||
    !SHAPES.has(data.shape) ||
    !Number.isInteger(data.width) ||
    data.width < 1 ||
    data.width > SIZE ||
    !Number.isInteger(data.depth) ||
    data.depth < 1 ||
    data.depth > SIZE ||
    !Number.isInteger(data.rotation) ||
    data.rotation < 0 ||
    data.rotation > 3 ||
    !Number.isInteger(data.x) ||
    !Number.isInteger(data.y) ||
    !Number.isSafeInteger(data.height) ||
    data.schemaVersion !== 2 ||
    !Number.isSafeInteger(data.layer) ||
    data.layer < 0 ||
    !validTimestamp(data.updatedAt)
  ) {
    throw new Error(
      `Тайл ${raw.id} имеет неподдерживаемые данные.`
    );
  }

  if (data.shape === 'line' && data.depth !== 1) {
    throw new Error(
      `У линейного тайла ${raw.id} глубина должна быть 1.`
    );
  }

  // Размеры и rotation проверены до построения формы.
  const cells = onlineTerrainShapeCells(
    data.shape,
    data.width,
    data.depth,
    data.rotation
  );

  const tile = {
    id: raw.id,
    type: data.type,
    x: data.x,
    y: data.y,
    height: data.height,
    layer: data.layer,
    cells
  };

  if (!validateTerrainTile(tile)) {
    throw new Error(
      `Тайл ${raw.id} некорректен или выходит за границы поля.`
    );
  }

  return tile;
}

function normalizeTiles(rawTiles) {
  if (!Array.isArray(rawTiles) || rawTiles.length === 0) {
    throw new Error(
      'Для переноса нужен непустой многослойный ландшафт.'
    );
  }

  const tiles = rawTiles.map(normalizeRawTile);

  // Проверяет повторения ID и layer, границы,
  // а также точность суммарных высот.
  const layers = buildTerrainLayers(tiles);

  return {
    tiles,
    layers
  };
}

function validateFacingRecord(id, data) {
  if (
    !isRecord(data) ||
    !['a', 'b'].includes(data.side) ||
    !Number.isSafeInteger(data.unitIndex) ||
    data.unitIndex < 0 ||
    id !== `${data.side}_${data.unitIndex}` ||
    !DIRECTIONS.has(data.facing)
  ) {
    throw new Error(
      `Направление модели ${id} имеет неподдерживаемый формат.`
    );
  }

  // Это соответствует проверке validRecord()
  // существующего online-facing.js.
  //
  // Дополнительные поля и updatedAt здесь не проверяются:
  // существующая подписка фронтов тоже их не проверяет.
}

function normalizeUnits(rawUnits, facingRecords) {
  if (!Array.isArray(rawUnits)) {
    throw new Error(
      'Сетевые модели должны быть массивом.'
    );
  }

  if (!(facingRecords instanceof Map)) {
    throw new Error(
      'Направления должны быть переданы как Map.'
    );
  }

  const ids = new Set();
  const units = [];

  for (const raw of rawUnits) {
    if (
      !isRecord(raw) ||
      typeof raw.id !== 'string' ||
      !isRecord(raw.data)
    ) {
      throw new Error(
        'Некорректная запись сетевой модели.'
      );
    }

    if (ids.has(raw.id)) {
      throw new Error(
        `Повторяется модель ${raw.id}.`
      );
    }

    if (!validOnlineUnitRecord(raw.id, raw.data)) {
      throw new Error(
        `Модель ${raw.id} имеет неподдерживаемый формат.`
      );
    }

    ids.add(raw.id);

    let facing = null;

    if (facingRecords.has(raw.id)) {
      const facingRecord = facingRecords.get(raw.id);

      validateFacingRecord(raw.id, facingRecord);
      facing = facingRecord.facing;
    }

    units.push({
      id: raw.id,
      position: copyPosition(raw.data.position),
      facing
    });
  }

  return units;
}

function validateExplicitSupports(rawUnits, layers) {
  for (const raw of rawUnits) {
    const data = raw.data;

    if (
      data.position === null ||
      !Object.hasOwn(data, 'supportTileId')
    ) {
      continue;
    }

    const actualTop = readLayeredSurface(
      layers,
      data.position
    ).tileId;

    // Явная опора должна соответствовать фактической
    // верхней поверхности. Старая запись без поля допустима.
    if (data.supportTileId !== actualTop) {
      throw new Error(
        `Опора модели ${raw.id} не соответствует ` +
        'верхней поверхности её клетки.'
      );
    }
  }
}

function buildTileAfter(sourceData, plannedTile, turns) {
  const rotation = (sourceData.rotation + turns) % 4;

  const rebuiltCells = onlineTerrainShapeCells(
    sourceData.shape,
    sourceData.width,
    sourceData.depth,
    rotation
  );

  // Защита от расхождения между геометрическим планом
  // и исходным сетевым представлением формы.
  if (!sameCells(rebuiltCells, plannedTile.cells)) {
    throw new Error(
      'Поворот сетевой формы не совпадает с планом тайла.'
    );
  }

  return {
    ...sourceData,
    x: plannedTile.x,
    y: plannedTile.y,
    rotation,
    layer: plannedTile.layer
  };
}

/**
 * Подготовить план переноса по переданному снимку.
 *
 * @param {Object} options
 * @param {Array} options.rawTiles
 *   Полный снимок документов tableTerrain.
 * @param {Array} options.rawUnits
 *   Полный снимок существующих документов tableUnits.
 * @param {Map} options.facingRecords
 *   Снимок tableFacing: Map<unitId, documentData>.
 * @param {string} options.tileId
 * @param {{x: number, y: number}} options.destination
 * @param {number} [options.turns=0]
 *
 * @returns {{
 *   changed: boolean,
 *   tile: {
 *     id: string,
 *     before: Object,
 *     after: Object
 *   },
 *   units: Array<{
 *     id: string,
 *     beforePosition: {x: number, y: number},
 *     position: {x: number, y: number},
 *     beforeFacing: string|null,
 *     facing: string|null
 *   }>,
 *   facings: Array<{
 *     id: string,
 *     beforeFacing: string,
 *     facing: string
 *   }>,
 *   carriedIds: string[],
 *   cells: {
 *     deletes: Array,
 *     creates: Array,
 *     updates: Array,
 *     unchanged: Array
 *   }
 * }}
 */
export function prepareOnlineTerrainCarry({
  rawTiles,
  rawUnits,
  facingRecords,
  tileId,
  destination,
  turns = 0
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

  if (
    destination === null ||
    !validOnlinePosition(destination)
  ) {
    throw new Error(
      'Некорректная клетка назначения.'
    );
  }

  const { tiles, layers } = normalizeTiles(rawTiles);

  const units = normalizeUnits(
    rawUnits,
    facingRecords
  );

  validateExplicitSupports(rawUnits, layers);

  const sourceRaw = rawTiles.find(
    raw => raw.id === tileId
  );

  if (!sourceRaw) {
    throw new Error(
      'Переносимый тайл не найден.'
    );
  }

  const prepared = planTerrainCarry({
    tiles,
    tileId,
    destination,
    turns,
    models: units
  });

  if (!prepared.changed) {
    return {
      changed: false,

      tile: {
        id: tileId,
        before: { ...sourceRaw.data },
        after: { ...sourceRaw.data }
      },

      units: [],
      facings: [],
      carriedIds: [],
      cells: planTerrainCarryCells([])
    };
  }

  const unitsById = new Map(
    units.map(unit => [unit.id, unit])
  );

  const plannedUnits = prepared.models.map(model => {
    const original = unitsById.get(model.id);

    if (!original || original.position === null) {
      throw new Error(
        `Исходная позиция модели ${model.id} не найдена.`
      );
    }

    return {
      id: model.id,
      beforePosition: copyPosition(original.position),
      position: copyPosition(model.position),
      beforeFacing: original.facing,
      facing: model.facing ?? null
    };
  });

  // Отсутствующий фронт остаётся отсутствующим.
  // Если фронт не изменился, запись не требуется.
  const facingChanges = plannedUnits
    .filter(unit =>
      unit.beforeFacing !== null &&
      unit.beforeFacing !== unit.facing
    )
    .map(unit => ({
      id: unit.id,
      beforeFacing: unit.beforeFacing,
      facing: unit.facing
    }));

  const moves = plannedUnits.map(unit => ({
    id: unit.id,
    from: unit.beforePosition,
    to: unit.position
  }));

  return {
    changed: true,

    tile: {
      id: tileId,
      before: { ...sourceRaw.data },
      after: buildTileAfter(
        sourceRaw.data,
        prepared.tile,
        turns
      )
    },

    units: plannedUnits,
    facings: facingChanges,
    carriedIds: plannedUnits.map(unit => unit.id),
    cells: planTerrainCarryCells(moves)
  };
}