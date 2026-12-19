import students from '../data/students.json' with { type: 'json' };
import parents from '../data/parents.json' with { type: 'json' };
import coaches from '../data/coaches.json' with { type: 'json' };

export type Caller = { caller_id: string; role: 'teen' | 'parent' | 'coach' };

export class ToolError extends Error {
  code: 'forbidden' | 'not_found' | 'invalid_request' | 'needs_clarification';
  constructor(code: ToolError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

// Start every tool with only the students this identity can access.
export function visibleStudents({ caller_id, role }: Caller) {
  if (role === 'teen') return students.filter((s) => s.student_id === caller_id);
  if (role === 'parent') {
    const parent = parents.find((p) => p.parent_id === caller_id);
    return students.filter(
      (s) => parent?.student_ids.includes(s.student_id) && s.parent_ids.includes(caller_id),
    );
  }
  const coach = coaches.find((c) => c.coach_id === caller_id);
  return students.filter((s) => coach?.student_ids.includes(s.student_id) && s.coach_id === caller_id);
}

export function requireStudent(visible: typeof students, id: string) {
  const student = visible.find((s) => s.student_id === id);
  if (!student)
    throw new ToolError('forbidden', 'This student is outside your access. Use list_students.');
  return student;
}
