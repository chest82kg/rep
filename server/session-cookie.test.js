import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createSessionCookie,
  clearSessionCookie
} from './session-cookie.js';

// Искусственное значение, не используемое для реального входа.
const token = Buffer.alloc(32, 1).toString('base64url');

const now = new Date('2026-01-01T00:00:00.000Z');
const expiresAt = new Date('2026-01-31T00:00:00.000Z');

test('cookie для HTTPS содержит необходимые атрибуты', () => {
  const cookie = createSessionCookie({
    token,
    expiresAt,
    now,
    mode: 'https'
  });

  assert.equal(
    cookie,
    `mt_session=${token}; ` +
      'Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=2592000'
  );
});

test('локальная cookie не содержит Secure', () => {
  const cookie = createSessionCookie({
    token,
    expiresAt,
    now,
    mode: 'local'
  });

  assert.equal(
    cookie,
    `mt_session=${token}; ` +
      'Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000'
  );
});

test('срок cookie не округляется вверх', () => {
  const cookie = createSessionCookie({
    token,
    now,
    expiresAt: new Date(now.getTime() + 2500),
    mode: 'https'
  });

  assert.match(cookie, /(?:^|; )Max-Age=2$/);
});

test('нельзя выпустить cookie для истёкшей или почти истёкшей сессии', () => {
  for (const offset of [-1000, 0, 999]) {
    assert.throws(() => {
      createSessionCookie({
        token,
        now,
        expiresAt: new Date(now.getTime() + offset),
        mode: 'https'
      });
    }, /Срок сессии/);
  }
});

test('неверные токены и настройки отклоняются', () => {
  const options = {
    token,
    expiresAt,
    now,
    mode: 'https'
  };

  assert.throws(() => {
    createSessionCookie({ ...options, token: 'неверный' });
  }, /Некорректный токен/);

  // 43 допустимых символа, но неканоническое кодирование.
  const nonCanonical = `${token.slice(0, -1)}B`;

  assert.throws(() => {
    createSessionCookie({ ...options, token: nonCanonical });
  }, /Некорректный токен/);

  assert.throws(() => {
    createSessionCookie({ ...options, mode: undefined });
  }, /явно указать режим/);

  assert.throws(() => {
    createSessionCookie({ ...options, mode: 'production' });
  }, /явно указать режим/);

  assert.throws(() => {
    createSessionCookie({ ...options, expiresAt: new Date('ошибка') });
  }, /Некорректный срок/);

  assert.throws(() => {
    createSessionCookie({ ...options, now: '2026-01-01' });
  }, /Некорректное текущее время/);
});

test('удаление cookie сохраняет область действия и настройки режима', () => {
  assert.equal(
    clearSessionCookie({ mode: 'https' }),
    'mt_session=; Path=/; HttpOnly; SameSite=Lax; Secure; ' +
      'Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT'
  );

  assert.equal(
    clearSessionCookie({ mode: 'local' }),
    'mt_session=; Path=/; HttpOnly; SameSite=Lax; ' +
      'Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT'
  );

  assert.throws(() => {
    clearSessionCookie({ mode: undefined });
  }, /явно указать режим/);
});