const MESSAGES = Object.freeze({
  send: 'Не удалось отправить изменения в комнату. Соперник может их не видеть.',
  receive: 'Не удалось получать обновления комнаты. Данные могут быть неактуальны.'
});

const ADVICE = 'Сохраните важные заметки отдельно и проверьте соединение.';

export function createRoomSyncWarning() {
  const active = new Set();

  return {
    add(type) {
      if (!Object.hasOwn(MESSAGES, type)) {
        throw new TypeError('Неизвестный тип ошибки синхронизации.');
      }
      active.add(type);
    },

    clear() {
      active.clear();
    },

    text() {
      const messages = Object.keys(MESSAGES)
        .filter(type => active.has(type))
        .map(type => MESSAGES[type]);

      return messages.length ? [...messages, ADVICE].join(' ') : '';
    }
  };
}
