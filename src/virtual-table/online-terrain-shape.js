// src/virtual-table/online-terrain-shape.js
//
// Построение относительных клеток сетевого тайла.
//
// Чистая функция: без Firebase, DOM и сохранений.
// Декодер проверяет входные данные до вызова функции.
//
// rotation — число поворотов на 90° по часовой стрелке:
// 0, 1, 2 или 3.

export function onlineTerrainShapeCells(
  shape,
  width,
  depth,
  rotation
) {
  let cells = [];

  for (let y = 0; y < depth; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (
        shape === 'corner' &&
        x !== 0 &&
        y !== depth - 1
      ) {
        continue;
      }

      cells.push({ x, y });
    }
  }

  for (let turn = 0; turn < rotation; turn += 1) {
    const maxY = Math.max(
      ...cells.map(cell => cell.y)
    );

    cells = cells.map(cell => ({
      x: maxY - cell.y,
      y: cell.x
    }));
  }

  return cells;
}