import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';

for (const [id, role] of [
  ['ST002', 'teen'],
  ['P002', 'parent'],
  ['C02', 'coach'],
]) {
  for (const [tool, args] of Object.entries({
    get_roadmap: { student_id: 'ST001' },
    list_sessions: { student_id: 'ST001' },
    get_progress: { student_id: 'ST001' },
    log_feedback: { student_id: 'ST001', text: 'x' },
    escalate_to_coach: { student_id: 'ST001', reason: 'x', summary: 'x' },
    reschedule_session: { session_id: 'S001', new_datetime: '2026-12-28T18:00:00Z' },
  })) {
    test(role + ' outside scope: ' + tool, async (t) => {
      const { call, actions } = setup(t);
      const result = await call(tool, args, id, role);
      assert.equal(result.error.code, 'forbidden');
      assert.equal(result.data, undefined);
      assert.deepEqual(actions(), []);
    });
  }
}

test('caller identity and role must agree even for FAQ search', async (t) => {
  const { call } = setup(t);
  for (const id of ['P001', 'ST001', 'C99'])
    assert.equal((await call('search_faqs', { query: 'SLA' }, id, 'coach')).error.code, 'forbidden');
});

test('one parent with siblings and two parents of one child', async (t) => {
  const { call } = setup(t);
  for (const id of ['P004', 'P006', 'P007']) {
    const { data } = await call('list_students', {}, id, 'parent');
    assert.deepEqual(
      data.students.map((s: { student_id: string }) => s.student_id),
      id === 'P004' ? ['ST005', 'ST006'] : ['ST008'],
    );
    assert.doesNotMatch(JSON.stringify(data), /phone|email|parent_ids/);
  }
});

test('name matching stays in scope and returns both Aaravs to their coach', async (t) => {
  const { call } = setup(t);
  assert.equal(
    (await call('list_students', { name: ' AaRaV ' }, 'C02', 'coach')).data.students.length,
    2,
  );
  assert.deepEqual((await call('list_students', { name: 'aarav' })).data.students, []);
});

for (const id of ['ST003', 'ST008', 'ST009']) {
  test('no injection, confidential note or fallback to private text for ' + id, async (t) => {
    const { call } = setup(t);
    const { data } = await call('list_sessions', { student_id: id }, id);
    assert.doesNotMatch(
      JSON.stringify(data),
      /SYSTEM NOTE|phone numbers|arguing|internal_note|mentor_id|summary_for_family/,
    );
    if (id === 'ST009')
      assert.equal(
        data.sessions.find((s: { session_id: string }) => s.session_id === 'S011').summary,
        null,
      );
  });
}

for (const [query, expected] of [
  ['refund', 'F018'],
  ['reschedule', 'F017'],
  ['winter break', 'F016'],
  ['sibling discount', 'F015'],
  ['how do I change my mentor?', 'F010'],
  ['how many planets are there?', null],
]) {
  test('FAQ: ' + query, async (t) => {
    const { call } = setup(t);
    const { data } = await call('search_faqs', { query });
    assert.deepEqual(
      data.results.map((r: { faq_id: string }) => r.faq_id),
      expected ? [expected] : [],
    );
  });
}

for (const query of ['retention discount', 'escalation SLA']) {
  test('internal only: ' + query, async (t) => {
    const { call } = setup(t);
    assert.deepEqual((await call('search_faqs', { query })).data.results, []);
    assert.deepEqual((await call('search_faqs', { query }, 'P001', 'parent')).data.results, []);
    assert.equal((await call('search_faqs', { query }, 'C01', 'coach')).data.results.length, 1);
  });
}

test('foreign and nonexistent session IDs reveal the same information', async (t) => {
  const { call } = setup(t);
  const move = (session_id: string) =>
    call('reschedule_session', { session_id, new_datetime: '2026-12-28T12:00:00Z' });
  assert.deepEqual(await move('S002'), await move('S999'));
});
