import test from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.ts';
import { setup } from './helpers.ts';

for (const [id, session_id, new_datetime, reason] of [
  ['ST002', 'S006', '2026-12-28T12:00:00Z', 'stale scheduled record'],
  ['ST007', 'S007', '2026-12-28T12:00:00Z', 'UTC session inside notice window'],
  ['ST004', 'S009', '2026-12-28T12:00:00Z', 'cancelled'],
  ['ST001', 'S013', '2026-12-28T12:00:00Z', 'completed'],
  ['ST001', 'S001', '2026-12-20T12:00:00Z', 'past destination'],
  ['ST001', 'S001', '2026-12-22T12:30:00Z', 'unchanged instant'],
  ['ST001', 'S001', '2026-12-29T23:30:00+05:30', 'overlaps winter break'],
  ['ST001', 'S001', '2027-01-03T10:00:00+05:30', 'last break day'],
  ['ST001', 'S001', '2026-12-26T15:30:00+05:30', 'partial mentor overlap'],
  ['ST001', 'S001', '2027-01-05T18:14:00+05:30', 'one minute student overlap'],
]) {
  test('refuse ' + reason, async (t) => {
    const { call, actions } = setup(t);
    const result = await call('reschedule_session', { session_id, new_datetime }, id);
    assert.equal(result.error.code, 'invalid_request');
    assert.deepEqual(actions(), []);
  });
}

test('ambiguous local time requires clarification', async (t) => {
  const { call, actions } = setup(t);
  const result = await call('reschedule_session', {
    session_id: 'S001',
    new_datetime: '2026-12-28T17:30:00',
  });
  assert.equal(result.error.code, 'needs_clarification');
  assert.deepEqual(actions(), []);
});

test('adjacent booking is safe, reads reflect writes, restart replays, reset restores', async (t) => {
  const { app, call, actions, path } = setup(t);
  const args = { student_id: 'ST001', status: 'upcoming' };
  const before = await call('list_sessions', args);
  const new_datetime = '2026-12-26T16:45:00+05:30';
  const move = await call('reschedule_session', { session_id: 'S001', new_datetime });
  assert.equal(move.data.session.start, new_datetime);
  const after = await call('list_sessions', args);
  assert.equal(after.data.sessions[0].start, new_datetime);
  assert.equal(actions().length, 1);
  const restarted = buildApp(path);
  const response = await restarted.inject({
    method: 'POST',
    url: '/tools/list_sessions',
    payload: { caller_id: 'ST001', role: 'teen', args },
  });
  assert.deepEqual(response.json(), after);
  await restarted.close();
  await app.inject({ method: 'POST', url: '/reset' });
  assert.deepEqual(actions(), []);
  assert.deepEqual(await call('list_sessions', args), before);
});

test('monthly allowance shared by parent and teen, fourth move leaves schedule untouched', async (t) => {
  const { call, actions } = setup(t);
  for (const day of [23, 24, 25, 26]) {
    const args = { session_id: 'S001', new_datetime: '2026-12-' + day + 'T09:00:00+05:30' };
    const result =
      day === 26
        ? await call('reschedule_session', args, 'P001', 'parent')
        : await call('reschedule_session', args);
    assert.equal(result.ok, day !== 26);
  }
  assert.equal(actions().length, 3);
  assert.equal(
    (await call('list_sessions', { student_id: 'ST001', status: 'upcoming' })).data.sessions[0].start,
    '2026-12-25T09:00:00+05:30',
  );
});

test('task routing uses the selected child and feedback IDs are unique', async (t) => {
  const { call, actions } = setup(t);
  for (const student_id of ['ST005', 'ST006']) {
    const result = await call(
      'escalate_to_coach',
      { student_id, reason: 'mentor', summary: 'Please help' },
      'P004',
      'parent',
    );
    assert.equal(result.data.task.coach_id, student_id === 'ST005' ? 'C01' : 'C02');
  }
  for (let i = 0; i < 2; i++)
    await call('log_feedback', { student_id: 'ST001', text: 'line one\nline two' });
  const rows = actions();
  assert.equal(rows.length, 4);
  assert.equal(rows[0].summary, 'Please help');
  assert.equal(rows[2].text, 'line one\nline two');
  assert.notEqual(rows[2].feedback_id, rows[3].feedback_id);
});

test('deduplicate S057 and exclude cancelled and stale bookings from upcoming', async (t) => {
  const { call } = setup(t);
  for (const [student_id, excluded] of [
    ['ST002', 'S006'],
    ['ST004', 'S009'],
  ]) {
    const result = await call('list_sessions', { student_id, status: 'upcoming' }, student_id);
    assert.ok(!JSON.stringify(result).includes(excluded));
  }
  const result = await call('list_sessions', { student_id: 'ST012', status: 'past' }, 'ST012');
  assert.equal(
    result.data.sessions.filter((s: { session_id: string }) => s.session_id === 'S057').length,
    1,
  );
});

for (const [student_id, date, log_id] of [
  ['ST002', '2026-12-17', 'L006'],
  ['ST003', '2026-11-02', 'L010'],
  ['ST006', '2026-12-07', 'L023'],
  ['ST011', '2026-11-09', 'L042'],
]) {
  test('inclusive date bounds and normalization: ' + log_id, async (t) => {
    const result = await setup(t).call('get_progress', { student_id, from: date, to: date }, student_id);
    assert.equal(result.data.entries.length, 1);
    assert.equal(result.data.entries[0].log_id, log_id);
    assert.equal(result.data.entries[0].student_id, student_id);
  });
}
test('missing roadmap differs from an empty progress history', async (t) => {
  const { call } = setup(t);
  const args = { student_id: 'ST015' };
  assert.equal((await call('get_roadmap', args, 'ST015')).error.code, 'not_found');
  assert.deepEqual((await call('get_progress', args, 'ST015')).data.entries, []);
});

test('two competing moves cannot reserve the same mentor slot', async (t) => {
  const { call, actions } = setup(t);
  const new_datetime = '2026-12-28T11:00:00+05:30';
  const results = await Promise.all([
    call('reschedule_session', { session_id: 'S001', new_datetime }),
    call('reschedule_session', { session_id: 'S002', new_datetime }, 'ST005'),
  ]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.equal(actions().length, 1);
});
