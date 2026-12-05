import test, {
  before,
  beforeEach,
  after
} from 'node:test';

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment
} from '@firebase/rules-unit-testing';

import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch
} from 'firebase/firestore';

const PROJECT_ID = 'demo-mft-rules';

let env;

function roomRef(db) {
  return doc(db, 'rooms', 'test-room');
}

function unitRef(db, id) {
  return doc(db, 'rooms', 'test-room', 'tableUnits', id);
}

function cellRef(db, id) {
  return doc(db, 'rooms', 'test-room', 'tableCells', id);
}

function facingRef(db, id) {
  return doc(db, 'rooms', 'test-room', 'tableFacing', id);
}

function tileRef(db, id) {
  return doc(db, 'rooms', 'test-room', 'tableTerrain', id);
}

function participant(uid) {
  return env.authenticatedContext(uid, {
    email: `${uid}@example.test`,
    email_verified: true
  }).firestore();
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: '127.0.0.1',
      port: 8080
    }
  });
});

beforeEach(async () => {
  await env.clearFirestore();

  // Только подготовка фикстур обходит Rules.
  // Действия в тестах выполняются от лица участника.
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();

    await setDoc(roomRef(db), {
      hostId: 'host',
      guestId: 'guest',
      hostRoster: {
        units: [{}, {}]
      },
      guestRoster: {
        units: [{}, {}]
      },
      tableLocked: true
    });

    const batch = writeBatch(db);

    batch.set(unitRef(db, 'a_0'), {
      side: 'a',
      unitIndex: 0,
      position: { x: 1, y: 1 },
      updatedAt: new Date()
    });

    batch.set(cellRef(db, '1_1'), {
      unitId: 'a_0',
      x: 1,
      y: 1
    });

    batch.set(unitRef(db, 'b_0'), {
      side: 'b',
      unitIndex: 0,
      position: { x: 2, y: 1 },
      updatedAt: new Date()
    });

    batch.set(cellRef(db, '2_1'), {
      unitId: 'b_0',
      x: 2,
      y: 1
    });

    batch.set(facingRef(db, 'b_0'), {
      side: 'b',
      unitIndex: 0,
      facing: 'n',
      updatedAt: new Date()
    });

    batch.set(tileRef(db, 'tile-1'), {
      type: 'meadow',
      shape: 'rectangle',
      width: 2,
      depth: 1,
      rotation: 0,
      x: 1,
      y: 1,
      height: 1,
      schemaVersion: 2,
      layer: 0,
      updatedAt: new Date()
    });

    await batch.commit();
  });
});

after(async () => {
  if (env) {
    await env.cleanup();
  }
});

test('участник читает тайл и модели', async () => {
  const db = participant('host');

  await assertSucceeds(getDoc(tileRef(db, 'tile-1')));
  await assertSucceeds(getDoc(unitRef(db, 'b_0')));
});

test('посторонний не читает тайл', async () => {
  const db = participant('outsider');

  await assertFails(getDoc(tileRef(db, 'tile-1')));
});

test('хост может изменить корректный тайл', async () => {
  const db = participant('host');

  await assertSucceeds(
    updateDoc(tileRef(db, 'tile-1'), {
      x: 4,
      y: 4,
      updatedAt: serverTimestamp()
    })
  );
});

test('гость не может изменить тайл', async () => {
  const db = participant('guest');

  await assertFails(
    updateDoc(tileRef(db, 'tile-1'), {
      x: 4,
      y: 4,
      updatedAt: serverTimestamp()
    })
  );
});

test('хост не может изменить фронт модели гостя', async () => {
  const db = participant('host');

  await assertFails(
    updateDoc(facingRef(db, 'b_0'), {
      facing: 'e',
      updatedAt: serverTimestamp()
    })
  );
});

test('хост не может сдвинуть чужую модель с согласованными клетками', async () => {
  const db = participant('host');
  const batch = writeBatch(db);

  batch.update(unitRef(db, 'b_0'), {
    position: { x: 3, y: 1 },
    updatedAt: serverTimestamp()
  });

  batch.delete(cellRef(db, '2_1'));

  batch.set(cellRef(db, '3_1'), {
    unitId: 'b_0',
    x: 3,
    y: 1
  });

  await assertFails(batch.commit());
});

test('хост может передвинуть свою модель с согласованными клетками', async () => {
  const db = participant('host');
  const batch = writeBatch(db);

  batch.update(unitRef(db, 'a_0'), {
    position: { x: 3, y: 1 },
    updatedAt: serverTimestamp()
  });

  batch.delete(cellRef(db, '1_1'));

  batch.set(cellRef(db, '3_1'), {
    unitId: 'a_0',
    x: 3,
    y: 1
  });

  await assertSucceeds(batch.commit());
});

test('существующую клетку нельзя обновить', async () => {
  const db = participant('host');

  await assertFails(
    updateDoc(cellRef(db, '1_1'), {
      unitId: 'a_1'
    })
  );
});

test('поле supportTileId нельзя добавить в запись модели', async () => {
  const db = participant('host');

  await assertFails(
    updateDoc(unitRef(db, 'a_0'), {
      supportTileId: 'tile-1',
      updatedAt: serverTimestamp()
    })
  );
});