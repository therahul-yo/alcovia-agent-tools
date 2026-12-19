import test from 'node:test';
import assert from 'node:assert/strict';
import samples from '../data/sample_calls.json' with { type: 'json' };
import { setup } from './helpers.ts';

for (const { tool, request, response } of samples) {
  test('Alcovia example: ' + tool, async (t) => {
    const { call } = setup(t);
    const actual = await call(tool, request.args, request.caller_id, request.role);
    if (tool === 'escalate_to_coach') {
      assert.ok(actual.data.task.task_id);
      actual.data.task.task_id = response.data.task?.task_id;
    }
    if (tool === 'log_feedback') {
      assert.ok(actual.data.feedback.feedback_id);
      actual.data.feedback.feedback_id = response.data.feedback?.feedback_id;
    }
    assert.deepEqual(actual, response);
  });
}

test('discovery exposes all eight strict argument schemas', async (t) => {
  const catalog = (await setup(t).app.inject('/tools')).json();
  assert.deepEqual(
    catalog.map((x: { name: string }) => x.name).sort(),
    samples.map((s) => s.tool).sort(),
  );
  for (const tool of catalog) {
    assert.ok(tool.description.length > 40);
    assert.equal(tool.parameters.type, 'object');
    assert.equal(tool.parameters.additionalProperties, false);
  }
});

for (const [tool, args] of [
  ['list_students', { name: ' ' }],
  ['get_progress', { student_id: 'ST001', from: '2026-02-29' }],
  ['get_progress', { student_id: 'ST001', from: '2026-10-01', to: '2026-09-01' }],
  ['list_sessions', { student_id: 'ST001', status: 'today' }],
  ['get_roadmap', {}],
  ['search_faqs', { query: ' ' }],
  ['escalate_to_coach', { student_id: 'ST001', reason: 'x', summary: '' }],
  ['log_feedback', { student_id: 'ST001', text: '  ' }],
  ['list_students', { role: 'coach' }],
  ['reschedule_session', { session_id: 'S001', new_datetime: 'tomorrow' }],
] as const) {
  test('invalid ' + tool + JSON.stringify(args), async (t) => {
    const { call, actions } = setup(t);
    assert.equal((await call(tool, args)).error.code, 'invalid_request');
    assert.deepEqual(actions(), []);
  });
}
test('unknown tool and malformed JSON use the error envelope', async (t) => {
  const { app, call } = setup(t);
  assert.equal((await call('delete')).error.code, 'not_found');
  const res = await app.inject({
    method: 'POST',
    url: '/tools/list_students',
    headers: { 'content-type': 'application/json' },
    payload: '{',
  });
  assert.equal(res.json().error.code, 'invalid_request');
});
