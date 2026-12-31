import { DatabaseSync, type SQLInputValue } from "node:sqlite";

import { DiscordWorkerState, readOpsState, readPullRequestMessage } from "../src/worker-state.ts";
import type { PullRequestMessage } from "../src/workflow-group.ts";

// Node 의 내장 SQLite(node:sqlite)로 Cloudflare Durable Object 의 SqlStorage 를 구현한다.
// 실제 CREATE TABLE · PRIMARY KEY · idx_pr_messages_sha 쿼리가 테스트에서도 그대로 실행된다.
export function createTestWorkerState() {
  const db = new DatabaseSync(":memory:");
  const writes: string[] = [];

  const sql = {
    exec(query: string, ...bindings: unknown[]) {
      const trimmed = query.trim();
      const stmt = db.prepare(trimmed);
      const params = bindings as SQLInputValue[];

      if (/^SELECT\b/i.test(trimmed)) {
        const rows = stmt.all(...params) as Record<string, unknown>[];
        return { toArray: () => rows };
      }

      if (/^(INSERT|UPDATE|DELETE)\b/i.test(trimmed) && !/WHERE expires_at <=/i.test(trimmed)) {
        writes.push(trimmed.split(/\s+/).slice(0, 3).join(" "));
      }
      stmt.run(...params);
      return { toArray: () => [] };
    },
  };

  const state = new DiscordWorkerState({
    storage: { sql },
  } as unknown as DurableObjectState);

  const namespace = {
    idFromName: (name: string) => ({ toString: () => name }),
    get: () => ({
      fetch: (input: string | URL | Request, init?: RequestInit) => {
        const request = input instanceof Request ? input : new Request(input, init);
        return state.fetch(request);
      },
    }),
  } as unknown as DurableObjectNamespace;

  return {
    db,
    writes,
    namespace,
    readPr: (repo: string, number: number): Promise<PullRequestMessage | undefined> =>
      readPullRequestMessage(namespace, repo, number),
    readOps: (key: string): Promise<string | undefined> => readOpsState(namespace, key),
  };
}
