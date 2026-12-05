import test from 'node:test';
import assert from 'node:assert/strict';

import { createApp } from './app.js';

test('приложение отклоняет неверные настройки до обращения к БД', () => {
  let queryCount = 0;

  const db = {
    async query() {
      queryCount += 1;
      throw new Error('Неожиданное обращение к БД');
    }
  };

  const invalidOptions = [
    undefined,
    null,
    {},
    {
      trustedOrigin: 'http://127.0.0.1:3001',
      cookieMode: undefined
    },
    {
      trustedOrigin: 'http://127.0.0.1:3001',
      cookieMode: 'production'
    },
    {
      trustedOrigin: 'http://127.0.0.1:3001/',
      cookieMode: 'local'
    },
    {
      trustedOrigin: 'не адрес',
      cookieMode: 'https'
    }
  ];

  for (const options of invalidOptions) {
    assert.throws(() => createApp(db, options));
  }

  assert.equal(queryCount, 0);
});

test('приложение создаётся с допустимыми настройками', () => {
  let queryCount = 0;

  const db = {
    async query() {
      queryCount += 1;
      throw new Error('Неожиданное обращение к БД');
    }
  };

  const configurations = [
    {
      trustedOrigin: 'http://127.0.0.1:3001',
      cookieMode: 'local'
    },
    {
      trustedOrigin: 'http://127.0.0.1',
      cookieMode: 'local'
    },
    {
      trustedOrigin: 'http://localhost:3001',
      cookieMode: 'local'
    },
    {
      trustedOrigin: 'http://localhost',
      cookieMode: 'local'
    },
    {
      trustedOrigin: 'https://example.com',
      cookieMode: 'https'
    },
    {
      trustedOrigin: 'https://example.com:8443',
      cookieMode: 'https'
    }
  ];

  for (const options of configurations) {
    const server = createApp(db, options);

    // Сервер создан, но слушать порт не начинал.
    assert.equal(server.listening, false);
  }

  assert.equal(queryCount, 0);
});

test('режим local отклоняет нелокальные адреса и HTTPS', () => {
  let queryCount = 0;

  const db = {
    async query() {
      queryCount += 1;
      throw new Error('Неожиданное обращение к БД');
    }
  };

  const origins = [
    'http://example.com',
    'http://192.168.1.10:3001',
    'http://127.0.0.2:3001',
    'http://localhost.example.com',
    'https://localhost:3001',
    'https://127.0.0.1:3001'
  ];

  for (const trustedOrigin of origins) {
    assert.throws(
      () => createApp(db, {
        trustedOrigin,
        cookieMode: 'local'
      }),
      /Режим local разрешён/
    );
  }

  assert.equal(queryCount, 0);
});

test('режим https отклоняет HTTP origin', () => {
  let queryCount = 0;

  const db = {
    async query() {
      queryCount += 1;
      throw new Error('Неожиданное обращение к БД');
    }
  };

  const origins = [
    'http://example.com',
    'http://127.0.0.1:3001',
    'http://localhost:3001'
  ];

  for (const trustedOrigin of origins) {
    assert.throws(
      () => createApp(db, {
        trustedOrigin,
        cookieMode: 'https'
      }),
      /Режим https требует/
    );
  }

  assert.equal(queryCount, 0);
});