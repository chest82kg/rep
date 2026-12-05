// Преобразование подтверждённой адресной записи для интерфейса.
// Не подключено к действующей синхронизации и миграции.

export function logEntryFromServer(id, data) {
  if (typeof id !== 'string' || id.length === 0) {
    throw new TypeError('У записи отсутствует ID документа.');
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new TypeError('Некорректные данные записи.');
  }

  if (
    typeof data.authorId !== 'string' || data.authorId.length === 0 ||
    typeof data.author !== 'string' || data.author.length === 0 ||
    !Number.isSafeInteger(data.round) || data.round < 1 ||
    typeof data.unitTitle !== 'string' ||
    typeof data.text !== 'string' || data.text.length === 0
  ) {
    throw new TypeError('Некорректные поля записи.');
  }

  if (!data.createdAt || typeof data.createdAt.toDate !== 'function') {
    throw new TypeError('Серверное время записи ещё недоступно.');
  }

  const date = data.createdAt.toDate();

  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new TypeError('Некорректное серверное время записи.');
  }

  return {
    id,
    authorId: data.authorId,
    author: data.author,
    round: data.round,
    unitTitle: data.unitTitle,
    text: data.text,
    timestamp: date.toISOString()
  };
}
