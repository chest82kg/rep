// Геометрический предпросмотр переноса или копирования тайла.
// Предусловие: terrain прошёл validWorkshopTerrain().
// Функция не изменяет документы и не заменяет полную валидацию.

const SIZE = 14;

export function previewTerrainPlacement(terrain, selectedId, mode, x, y) {
  if (
    !Array.isArray(terrain) ||
    !['move', 'copy'].includes(mode)
  ) {
    return { valid: false, reason: 'context', cells: [] };
  }

  const selected = terrain.find(tile => tile.id === selectedId);

  if (!selected) {
    return { valid: false, reason: 'context', cells: [] };
  }

  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 || y < 0 ||
    x >= SIZE || y >= SIZE
  ) {
    return { valid: false, reason: 'bounds', cells: [] };
  }

  const cells = selected.cells.map(cell => ({
    x: x + cell.x,
    y: y + cell.y
  }));

  if (mode === 'copy' && terrain.length >= SIZE * SIZE) {
    return { valid: false, reason: 'tile-limit', cells };
  }

  if (cells.some(cell =>
    cell.x < 0 || cell.y < 0 ||
    cell.x >= SIZE || cell.y >= SIZE
  )) {
    return { valid: false, reason: 'bounds', cells };
  }

  const occupied = new Set();

  for (const tile of terrain) {
    if (mode === 'move' && tile.id === selectedId) continue;

    for (const cell of tile.cells) {
      occupied.add(`${tile.x + cell.x}:${tile.y + cell.y}`);
    }
  }

  if (cells.some(cell => occupied.has(`${cell.x}:${cell.y}`))) {
    return { valid: false, reason: 'overlap', cells };
  }

  return { valid: true, reason: null, cells };
}
