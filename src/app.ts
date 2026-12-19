import Fastify from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import roadmaps from '../data/roadmaps.json' with { type: 'json' };
import logs from '../data/progress_logs.json' with { type: 'json' };
import { ToolError, visibleStudents, requireStudent, type Caller } from './access.ts';
import { createStore, now } from './store.ts';
import { checkMove, sessionView, upcoming } from './schedule.ts';
import { searchFaqs } from './faqs.ts';

const text = z.string().trim().min(1);
const student_id = text.describe('Exact student ID from list_students. Never guess an ID.');
const envelope = z.strictObject({
  caller_id: text,
  role: z.enum(['teen', 'parent', 'coach']),
  args: z.record(z.string(), z.unknown()),
});
type Context = { caller: Caller; visible: ReturnType<typeof visibleStudents> };

function isoDate(date: string) {
  if (!date.includes('/')) return date;
  const [day, month, year] = date.split('/');
  return [year, month, day].join('-');
}

export function buildApp(logPath = 'actions_log.jsonl') {
  const app = Fastify();
  const store = createStore(logPath);
  const catalog: object[] = [];
  app.get('/tools', async () => catalog);
  app.post('/reset', async () => {
    store.reset();
    return { ok: true, data: {} };
  });

  function failure(code: string, message: string) {
    return { ok: false, error: { code, message } };
  }
  app.setNotFoundHandler(async () => failure('not_found', 'Unknown endpoint. See GET /tools.'));
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ToolError) return reply.code(200).send(failure(error.code, error.message));
    if (error instanceof z.ZodError) {
      const issue = error.issues[0];
      return reply
        .code(200)
        .send(failure('invalid_request', issue.path.join('.') + ' ' + issue.message));
    }
    if (error instanceof Error && 'statusCode' in error && Number(error.statusCode) < 500)
      return reply.code(400).send(failure('invalid_request', 'Send a valid JSON request.'));
    request.log.error(error);
    return reply.code(500).send(failure('invalid_request', 'Could not complete the request.'));
  });

  // One definition powers both the model's catalog and HTTP validation.
  function tool<T>(
    name: string,
    description: string,
    schema: z.ZodType<T>,
    run: (args: T, context: Context) => object,
  ) {
    catalog.push({ name, description, parameters: z.toJSONSchema(schema, { io: 'input' }) });
    app.post('/tools/' + name, async (request) => {
      const { caller_id, role, args } = envelope.parse(request.body);
      const caller = { caller_id, role };
      const visible = visibleStudents(caller);
      if (!visible.length) throw new ToolError('forbidden', 'Unknown caller or incorrect role.');
      return { ok: true, data: run(schema.parse(args), { caller, visible }) };
    });
  }

  tool(
    'list_students',
    'Find accessible students before using a student ID. Omit name to list all. Ask the caller to choose if multiple names match.',
    z.strictObject({ name: text.optional() }),
    ({ name }, { visible }) => {
      const matches = visible.filter((s) => !name || s.name.toLowerCase().includes(name.toLowerCase()));
      return {
        students: matches.map(({ student_id, name, grade, coach_id, status }) => ({
          student_id,
          name: name.trim(),
          grade,
          coach_id,
          status,
        })),
      };
    },
  );

  tool(
    'get_roadmap',
    'Read goals and milestones for one accessible student. If not_found, no roadmap is available. Do not infer goals.',
    z.strictObject({ student_id }),
    ({ student_id }, { visible }) => {
      requireStudent(visible, student_id);
      const roadmap = roadmaps.find((r) => r.student_id === student_id);
      if (!roadmap) throw new ToolError('not_found', 'No roadmap is available for this student.');
      return roadmap;
    },
  );

  tool(
    'list_sessions',
    'Find session IDs and family summaries, earliest first. Use upcoming for future bookings, past for elapsed sessions, or omit status for all records.',
    z.strictObject({ student_id, status: z.enum(['upcoming', 'past']).optional() }),
    ({ student_id, status }, { visible }) => {
      requireStudent(visible, student_id);
      const sessions = store.sessions
        .filter((s) => s.student_id === student_id)
        .filter((s) =>
          status === 'upcoming'
            ? upcoming(s)
            : status === 'past'
              ? Date.parse(s.start) <= Date.parse(now)
              : true,
        )
        .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
      return { sessions: sessions.map(sessionView) };
    },
  );

  tool(
    'get_progress',
    'Read dated progress entries, earliest first. Both YYYY-MM-DD bounds are inclusive and optional. An empty list means no entries in range.',
    z.strictObject({ student_id, from: z.iso.date().optional(), to: z.iso.date().optional() }),
    ({ student_id, from, to }, { visible }) => {
      requireStudent(visible, student_id);
      if (from && to && from > to)
        throw new ToolError('invalid_request', 'The start date cannot follow the end date.');
      const entries = logs
        .filter((l) => l.student_id.toUpperCase() === student_id)
        .map(({ log_id, date, text }) => ({ log_id, student_id, date: isoDate(date), text }))
        .filter((l) => (!from || l.date >= from) && (!to || l.date <= to))
        .sort((a, b) => a.date.localeCompare(b.date));
      return { entries };
    },
  );

  tool(
    'search_faqs',
    'Look up a programme policy by question or topic. Use only returned answers. If results are empty, ask for clarification or offer coach help.',
    z.strictObject({ query: text.max(500) }),
    ({ query }, { caller }) => ({ results: searchFaqs(query, caller.role) }),
  );

  tool(
    'reschedule_session',
    'Move a confirmed upcoming session from list_sessions. Give an ISO timestamp with offset. If invalid_request, ask for another slot. Never retry forbidden calls with guessed IDs.',
    z.strictObject({
      session_id: text,
      new_datetime: z.iso
        .datetime({ offset: true, local: true })
        .describe('Include Z or a numeric offset. If missing, ask the caller for their timezone.'),
    }),
    ({ session_id, new_datetime }, { caller, visible }) => {
      const session = store.sessions.find((s) => s.session_id === session_id);
      const student = visible.find((s) => s.student_id === session?.student_id);
      if (!session || !student)
        throw new ToolError(
          'forbidden',
          'Session unavailable. Use list_sessions for an accessible booking.',
        );
      if (student.status !== 'active')
        throw new ToolError('forbidden', 'Only active students can move sessions.');
      checkMove(store, session, new_datetime);
      store.record({
        ...caller,
        tool: 'reschedule_session',
        at: now,
        student_id: student.student_id,
        session_id,
        new_datetime,
      });
      return { session: sessionView(session) };
    },
  );

  tool(
    'escalate_to_coach',
    'Create a task for the assigned coach when human help is requested. Supply a short reason and factual summary. Do not claim a message was sent.',
    z.strictObject({ student_id, reason: text, summary: text }),
    ({ student_id, reason, summary }, { caller, visible }) => {
      const { coach_id } = requireStudent(visible, student_id);
      const task = { task_id: randomUUID(), student_id, coach_id, reason };
      store.record({ ...caller, tool: 'escalate_to_coach', at: now, ...task, summary });
      return { task };
    },
  );

  tool(
    'log_feedback',
    'Record a complaint or feedback for one accessible student. Preserve the caller’s words. This does not create a coach task.',
    z.strictObject({ student_id, text }),
    ({ student_id, text }, { caller, visible }) => {
      requireStudent(visible, student_id);
      const feedback = { feedback_id: randomUUID(), student_id };
      store.record({ ...caller, tool: 'log_feedback', at: now, ...feedback, text });
      return { feedback };
    },
  );
  return app;
}
