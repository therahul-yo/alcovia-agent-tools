import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { buildApp } from '../src/app.ts';

export function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'alcovia-'));
  const path = join(dir, 'actions_log.jsonl');
  const app = buildApp(path);
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  async function call(tool: string, args: object = {}, caller_id = 'ST001', role = 'teen') {
    const response = await app.inject({
      method: 'POST',
      url: '/tools/' + tool,
      payload: { caller_id, role, args },
    });
    return response.json();
  }
  function actions() {
    return existsSync(path)
      ? readFileSync(path, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : [];
  }
  return { app, call, path, actions };
}
