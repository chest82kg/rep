// src/virtual-table/local-bootstrap.js
//
// Запуск существующего локального стола.
//
// Этот модуль импортирует index.js, который:
// — восстанавливает локальную партию;
// — подключает обработчики моделей;
// — инициализирует локальные сохранения и историю.
//
// Не импортировать этот модуль при запуске будущего
// самостоятельного онлайн-поля.

import './index.js';

import { initRuler } from './ruler.js';
import { initNoteDrafts } from './note-drafts.js';
import { initObjectives } from './objectives.js';

import { initTableLayout } from './layout.js';
import {
  initMobileLayout,
  showFieldInMobileLayout
} from './mobile-layout.js';

import { focusIsometricCell } from './isometric.js';

import { initFieldTools } from './field-tools.js';
import { initFullscreen } from './fullscreen.js';
import { initTableInterface } from './interface.js';

import {
  initWorkspaceMode
} from './workspace-mode.js';

import { initPartyBar } from './party-bar.js';

let initialized = false;
let objectiveLocateFrame = null;

// Поиск КТ — только представление, без игровых нажатий и записи партии.
function locateObjective({ x, y, title }) {
  const board = document.getElementById('vt-board');
  const status = document.getElementById('vt-message');

  function setStatus(text, error = false) {
    if (!status) return;

    status.textContent = text;
    status.classList.toggle('is-error', error);
  }

  if (objectiveLocateFrame !== null) {
    cancelAnimationFrame(objectiveLocateFrame);
    objectiveLocateFrame = null;
  }

  if (!board) {
    setStatus('Поле не найдено.', true);
    return;
  }

  // На мобильном показываем поле до измерения SVG.
  const mobile = showFieldInMobileLayout();

  if (mobile) {
    document.querySelector(
      '.vt-mobile-navigation [data-mobile-area="field"]'
    )?.focus({ preventScroll: true });
  }

  // На десктопе штатная оболочка закрывает панели поверх поля.
  document.dispatchEvent(new Event('vt:objective-locate-start'));

  objectiveLocateFrame = requestAnimationFrame(() => {
    objectiveLocateFrame = null;

    const isoVisible = board.classList.contains('vt-iso-grid-hidden');
    let found = false;

    if (isoVisible) {
      found = focusIsometricCell(x, y);

      if (found) {
        document.querySelector('.vt-iso-scene')?.scrollIntoView({
          block: 'nearest',
          inline: 'nearest',
          behavior: 'instant'
        });
      }
    } else {
      const cell = board.querySelector(
        `button[data-x="${x}"][data-y="${y}"]`
      );

      if (cell) {
        board.querySelectorAll('.vt-cell.is-located')
          .forEach(element => element.classList.remove('is-located'));

        cell.classList.remove('is-located');
        void cell.getBoundingClientRect();
        cell.classList.add('is-located');

        const token = {};
        cell._vtLocateToken = token;

        window.setTimeout(() => {
          if (cell._vtLocateToken !== token) return;

          cell.classList.remove('is-located');
          delete cell._vtLocateToken;
        }, 2200);

        cell.scrollIntoView({
          block: 'center',
          inline: 'center',
          behavior: 'instant'
        });

        found = true;
      }
    }

    setStatus(
      found
        ? `КТ «${title}» показана на поле.`
        : 'Не удалось найти КТ на поле. Переключите вид карты и повторите поиск.',
      !found
    );
  });
}

export function initLocalTable() {
  if (initialized) return;

  // Ставим флаг до запуска обработчиков:
  // повторный вызов не создаёт второй комплект интерфейса.
  initialized = true;

  initRuler();
  initNoteDrafts();
  initObjectives({ locatePoint: locateObjective });

  initTableLayout();
  initMobileLayout();

  initFieldTools();
  initFullscreen();

  initTableInterface();
  initWorkspaceMode();
  initPartyBar();
}