import test from 'node:test';
import assert from 'node:assert/strict';

import { hasTrustedOrigin } from './request-origin.js';

function requestWithHeaders(rawHeaders) {
  return { rawHeaders };
}

test('принимается ровно один совпадающий Origin', () => {
  const request = requestWithHeaders([
    'Host', '127.0.0.1:3001',
    'oRiGiN', 'http://127.0.0.1:3001'
  ]);

  assert.equal(
    hasTrustedOrigin(request, 'http://127.0.0.1:3001'),
    true
  );
});

test('отклоняются отсутствующий, чужой и неоднозначный Origin', () => {
  const trusted = 'http://127.0.0.1:3001';

  const cases = [
    [],
    ['Origin', 'http://127.0.0.1:3002'],
    ['Origin', 'https://127.0.0.1:3001'],
    ['Origin', 'http://localhost:3001'],
    ['Origin', 'null'],
    ['Origin', 'http://127.0.0.1:3001/'],
    ['Origin', 'http://127.0.0.1:3001, http://evil.example'],
    [
      'Origin', trusted,
      'origin', trusted
    ]
  ];

  for (const headers of cases) {
    assert.equal(
      hasTrustedOrigin(requestWithHeaders(headers), trusted),
      false
    );
  }

  assert.equal(hasTrustedOrigin({}, trusted), false);
});

test('некорректная серверная настройка вызывает ошибку', () => {
  const request = requestWithHeaders([]);

  const invalidSettings = [
    undefined,
    '',
    'not-a-url',
    'http://127.0.0.1:3001/',
    'http://127.0.0.1:3001/path',
    'http://user@127.0.0.1:3001',
    'http://127.0.0.1:3001?x=1',
    'http://127.0.0.1:3001#part',
    'ftp://example.com',
    'https://EXAMPLE.COM'
  ];

  for (const trusted of invalidSettings) {
    assert.throws(() => hasTrustedOrigin(request, trusted));
  }
});

test('публичный HTTPS origin также сравнивается точно', () => {
  const trusted = 'https://example.com';

  assert.equal(
    hasTrustedOrigin(
      requestWithHeaders(['Origin', 'https://example.com']),
      trusted
    ),
    true
  );

  assert.equal(
    hasTrustedOrigin(
      requestWithHeaders(['Origin', 'http://example.com']),
      trusted
    ),
    false
  );
});