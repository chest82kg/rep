// src/battle/tutorial.js
//
// Интерактивный туториал для play.html.
// Запускается кнопкой «❓ Как играть» в шапке.

import { escapeHtml } from '../utils/escape.js';

const STEPS = [
  {
    selector: '#dash-units-container .battle-unit-wrapper',
    title: 'Это ваш отряд',
    text: 'Кнопки −1 и −5 снимают ХП, а +1 и +5 добавляют его. Полоска обновляется автоматически. Кнопка «Карточка» открывает справку о модели.'
  },
  {
    selector: '#battle-tracker',
    title: 'Трекер раунда и ОП',
    text: 'Здесь вы отмечаете раунд и победные очки. Кнопки + и − меняют значения вручную. В комнате раунд меняет только хост.'
  },
  {
    selector: '.status-add-bar',
    title: 'Статусы юнита',
    text: 'Добавляйте статусы, меняйте их значение или удаляйте. При подтверждении «Закончить раунд» центр снимает по 1 ХП за каждую запись «Яд» или «Горение» у модели с ХП выше нуля; значение статуса на этот урон не влияет.'
  },
  {
    selector: '.unit-bottom-bar',
    title: 'Активация и заметки',
    text: 'Кнопка «Активировать» отмечает модель. «Заметка» открывает форму записи в лог боя. При подтверждении кнопки «Закончить раунд» активации снимаются; записи в логе не очищаются.'
  },
  {
    selector: '#btn-phase-helper',
    title: 'Фаза раунда',
    text: 'Открывает чек-лист фаз. После подтверждения «Закончить раунд» центр применяет тикающие статусы, снимает усталость и активации, начисляет ресурсы и сбрасывает чек-лист. Счётчик увеличивается не выше 5.'
  },
  {
    selector: '#btn-battle-log',
    title: 'Лог боя',
    text: 'Здесь находятся ваши ручные записи о бое. При сохранении результата лог добавится к записи матча.'
  },
  {
    selector: '#btn-finish-match',
    title: 'Завершить матч',
    text: 'Откройте форму, укажите результат и сохраните матч. Для гостя запись останется в этом браузере, для вошедшего игрока — в аккаунте.'
  }
];

let currentStep = 0;

export function initTutorial() {
  const btn = document.getElementById('btn-tutorial');
  if (btn) {
    btn.addEventListener('click', startTutorial);
  }
}

export function startTutorial() {
  const dashboard = document.getElementById('battle-dashboard');
  if (!dashboard || dashboard.classList.contains('hidden')) {
    alert('Сначала войдите в игровой центр.');
    return;
  }
  currentStep = 0;
  showStep();
}

function showStep() {
  document.querySelectorAll('.tutorial-highlight').forEach(el => {
    el.classList.remove('tutorial-highlight');
  });

  if (currentStep >= STEPS.length) {
    endTutorial();
    return;
  }

  const step = STEPS[currentStep];
  const target = document.querySelector(step.selector);

  if (!target) {
    currentStep++;
    showStep();
    return;
  }

  target.classList.add('tutorial-highlight');
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });

  let overlay = document.getElementById('tutorial-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'tutorial-overlay';
    overlay.className = 'tutorial-overlay';
    document.body.appendChild(overlay);
  }

  overlay.innerHTML = `
    <div class="tutorial-box">
      <div class="tutorial-step-counter">Шаг ${currentStep + 1} из ${STEPS.length}</div>
      <h3>${escapeHtml(step.title)}</h3>
      <p>${escapeHtml(step.text)}</p>
      <div class="tutorial-actions">
        <button id="tut-skip" type="button">Пропустить</button>
        <button id="tut-next" type="button">${currentStep === STEPS.length - 1 ? 'Завершить' : 'Дальше →'}</button>
      </div>
    </div>
  `;

  document.getElementById('tut-next').addEventListener('click', () => {
    currentStep++;
    showStep();
  });

  document.getElementById('tut-skip').addEventListener('click', endTutorial);
}

function endTutorial() {
  document.querySelectorAll('.tutorial-highlight').forEach(el => {
    el.classList.remove('tutorial-highlight');
  });
  const overlay = document.getElementById('tutorial-overlay');
  if (overlay) overlay.remove();
}