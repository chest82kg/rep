import test, { before, beforeEach, after } from 'node:test';

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment
} from '@firebase/rules-unit-testing';

import {
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc
} from 'firebase/firestore';

const PROJECT_ID = 'demo-mft-log-rules';
const ROOM_ID = 'log-test-room';
const INSTANCE_ID = 'abcdefghijklmnopqrst';
const OTHER_INSTANCE_ID = 'zyxwvutsrqponmlkjihg';

let env;

function participant(uid, verified = true) {
  return env.authenticatedContext(uid, {
    email: `${uid}@example.test`,
    email_verified: verified
  }).firestore();
}

function entryRef(db, entryId, instanceId = INSTANCE_ID) {
  return doc(
    db,
    'rooms', ROOM_ID,
    'battleLogInstances', instanceId,
    'entries', entryId
  );
}

function entry(uid, changes = {}) {
  return {
    authorId: uid,
    author: uid,
    round: 1,
    unitTitle: '',
    text: 'Тестовая запись',
    createdAt: serverTimestamp(),
    ...changes
  };
}

async function seedEntry(entryId, instanceId = INSTANCE_ID) {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(entryRef(context.firestore(), entryId, instanceId), {
      authorId: 'host',
      author: 'host',
      round: 1,
      unitTitle: '',
      text: 'Существующая запись',
      createdAt: new Date()
    });
  });
}

before(async () => {
  const port = Number(process.env.MFT_LOG_RULES_PORT);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(
      'Укажите MFT_LOG_RULES_PORT для отдельного тестового эмулятора.'
    );
  }

  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: '127.0.0.1',
      port
    }
  });
});

beforeEach(async () => {
  // Очищается только тестовый проект в указанном эмуляторе.
  await env.clearFirestore();

  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'rooms', ROOM_ID), {
      hostId: 'host',
      guestId: 'guest',
      instanceId: INSTANCE_ID
    });
  });
});

after(async () => {
  if (env) await env.cleanup();
});

test('текущие Rules разрешают участникам заменять legacy-лог комнаты', async () => {
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), 'rooms', ROOM_ID), {
      hostEmail: 'host@example.test',
      guestEmail: 'guest@example.test',
      battleState: {
        battleLog: [{ id: 'initial', text: 'Исходная запись' }]
      }
    });
  });

  for (const uid of ['host', 'guest']) {
    const db = participant(uid);
    const ref = doc(db, 'rooms', ROOM_ID);
    const replacement = [{ id: uid, text: `Запись ${uid}` }];

    await assertSucceeds(updateDoc(ref, {
      'battleState.battleLog': replacement
    }));

    const snapshot = await assertSucceeds(getDoc(ref));
    if (JSON.stringify(snapshot.data().battleState.battleLog) !==
        JSON.stringify(replacement)) {
      throw new Error(`Legacy-лог не заменён участником ${uid}.`);
    }
  }
});

test('хост и гость создают и читают записи', async () => {
  const host = participant('host');
  const guest = participant('guest');

  await assertSucceeds(setDoc(entryRef(host, 'host-entry'), entry('host')));
  await assertSucceeds(setDoc(entryRef(guest, 'guest-entry'), entry('guest')));
  await assertSucceeds(getDoc(entryRef(host, 'guest-entry')));
  await assertSucceeds(getDoc(entryRef(guest, 'host-entry')));
});

test('посторонний и участник без подтверждённой почты не имеют доступа', async () => {
  await seedEntry('existing');

  for (const [uid, db] of [
    ['outsider', participant('outsider')],
    ['host', participant('host', false)]
  ]) {
    await assertFails(getDoc(entryRef(db, 'existing')));
    await assertFails(setDoc(entryRef(db, 'new-entry'), entry(uid)));
    await assertFails(deleteDoc(entryRef(db, 'existing')));
  }
});

test('неверный instanceId запрещает чтение, создание и удаление', async () => {
  const host = participant('host');
  await seedEntry('existing', OTHER_INSTANCE_ID);

  await assertFails(getDoc(entryRef(host, 'existing', OTHER_INSTANCE_ID)));
  await assertFails(
    setDoc(entryRef(host, 'new-entry', OTHER_INSTANCE_ID), entry('host'))
  );
  await assertFails(deleteDoc(entryRef(host, 'existing', OTHER_INSTANCE_ID)));
});

test('комната без instanceId не даёт доступ к адресному логу', async () => {
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), 'rooms', ROOM_ID), {
      instanceId: deleteField()
    });
  });

  const host = participant('host');
  await assertFails(setDoc(entryRef(host, 'new-entry'), entry('host')));
});

test('автор должен совпадать с пользователем и поля должны быть точными', async () => {
  const host = participant('host');
  const missingText = entry('host');
  delete missingText.text;

  await assertFails(setDoc(entryRef(host, 'wrong-author'), entry('guest')));
  await assertFails(setDoc(entryRef(host, 'extra-field'), entry('host', {
    extra: true
  })));
  await assertFails(setDoc(entryRef(host, 'missing-field'), missingText));
});

test('проверяются границы полей и серверное время', async () => {
  const host = participant('host');

  const invalidCases = [
    { author: '' },
    { author: 'a'.repeat(121) },
    { round: 0 },
    { round: 1.5 },
    { unitTitle: 'a'.repeat(201) },
    { text: '' },
    { text: 'a'.repeat(2001) },
    { createdAt: new Date('2020-01-01T00:00:00Z') }
  ];

  for (let i = 0; i < invalidCases.length; i += 1) {
    await assertFails(
      setDoc(entryRef(host, `invalid-${i}`), entry('host', invalidCases[i]))
    );
  }

  await assertSucceeds(setDoc(entryRef(host, 'boundaries'), entry('host', {
    author: 'a'.repeat(120),
    unitTitle: 'a'.repeat(200),
    text: 'a'.repeat(2000)
  })));
});

test('редактирование запрещено; оба участника могут удалять', async () => {
  const host = participant('host');
  const guest = participant('guest');

  await seedEntry('for-host');
  await seedEntry('for-guest');

  await assertFails(updateDoc(entryRef(host, 'for-host'), {
    text: 'Изменённый текст'
  }));
  await assertFails(setDoc(entryRef(host, 'for-host'), entry('host')));

  await assertSucceeds(deleteDoc(entryRef(host, 'for-host')));
  await assertSucceeds(deleteDoc(entryRef(guest, 'for-guest')));
});
