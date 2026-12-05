// Чистый расчёт сдвига центра SVG-камеры.
// Не меняет переданные объекты и состояние партии.

export function panCamera({ base, zoom, center, direction }) {
  if (
    !base ||
    !center ||
    !Number.isFinite(base.x) ||
    !Number.isFinite(base.y) ||
    !Number.isFinite(base.width) ||
    !Number.isFinite(base.height) ||
    base.width <= 0 ||
    base.height <= 0 ||
    !Number.isFinite(zoom) ||
    zoom < 1 ||
    !Number.isFinite(center.x) ||
    !Number.isFinite(center.y)
  ) {
    throw new Error('Некорректное состояние камеры.');
  }

  const directions = {
    left: [-1, 0],
    right: [1, 0],
    up: [0, -1],
    down: [0, 1]
  };

  if (!Object.hasOwn(directions, direction)) {
    throw new Error('Неизвестное направление камеры.');
  }

  const width = base.width / zoom;
  const height = base.height / zoom;
  const [dx, dy] = directions[direction];

  const clamp = (value, min, max) =>
    Math.max(min, Math.min(max, value));

  return {
    x: clamp(
      center.x + dx * width * 0.4,
      base.x + width / 2,
      base.x + base.width - width / 2
    ),
    y: clamp(
      center.y + dy * height * 0.4,
      base.y + height / 2,
      base.y + base.height - height / 2
    )
  };
}
