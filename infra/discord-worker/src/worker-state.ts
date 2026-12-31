import { z } from "zod";

import {
  expirationTtlMs,
  followCommit,
  mergeOutcome,
  messageSchema,
  outcomeSchema,
  type PullRequestMessage,
  type WorkflowOutcome,
} from "./workflow-group.ts";

const stateInstanceName = "default";

const prGetSchema = z.object({ repo: z.string(), number: z.number().int().positive() });
const prPutSchema = z.object({ repo: z.string(), message: messageSchema });
const prMergeSchema = z.object({
  repo: z.string(),
  numbers: z.array(z.number().int().positive()),
  headSha: z.string(),
  runCreatedAt: z.string().optional(),
  outcome: outcomeSchema,
});
const prUpdateIdSchema = z.object({
  repo: z.string(),
  number: z.number().int().positive(),
  messageId: z.string(),
});
const opsKeySchema = z.object({ key: z.string() });
const opsPutSchema = z.object({ key: z.string(), value: z.string() });

export type MergeOutcomeResult =
  | { readonly kind: "unlinked" }
  | { readonly kind: "missing" }
  | { readonly kind: "superseded" }
  | { readonly kind: "merged"; readonly message: PullRequestMessage };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function parseStoredPayload(raw: unknown): PullRequestMessage | undefined {
  if (typeof raw !== "string") {
    return undefined;
  }

  try {
    return messageSchema.parse(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

export class DiscordWorkerState implements DurableObject {
  readonly #sql: SqlStorage;

  constructor(ctx: DurableObjectState) {
    this.#sql = ctx.storage.sql;
    this.#initSchema();
  }

  #initSchema(): void {
    // PR 번호 조회(PRIMARY KEY)와 닫힌 뒤 커밋 SHA 역조회(idx_pr_messages_sha)를
    // 단일 행에 인덱스 두 개로 처리한다. KV 처럼 별도 역참조 키를 유지할 필요가 없다.
    this.#sql.exec(`
      CREATE TABLE IF NOT EXISTS pr_messages (
        repo TEXT NOT NULL,
        pr_number INTEGER NOT NULL,
        head_sha TEXT NOT NULL,
        payload TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        PRIMARY KEY (repo, pr_number)
      )
    `);
    this.#sql.exec("CREATE INDEX IF NOT EXISTS idx_pr_messages_sha ON pr_messages (repo, head_sha)");
    this.#sql.exec("CREATE TABLE IF NOT EXISTS ops_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  }

  #selectByNumber(repo: string, number: number, now: number): PullRequestMessage | undefined {
    const rows = this.#sql
      .exec<{ payload: string }>(
        "SELECT payload FROM pr_messages WHERE repo = ? AND pr_number = ? AND expires_at > ?",
        repo,
        number,
        now,
      )
      .toArray();

    return parseStoredPayload(rows[0]?.payload);
  }

  #selectBySha(repo: string, headSha: string, now: number): PullRequestMessage | undefined {
    const rows = this.#sql
      .exec<{ payload: string }>(
        "SELECT payload FROM pr_messages WHERE repo = ? AND head_sha = ? AND expires_at > ? ORDER BY pr_number DESC LIMIT 1",
        repo,
        headSha,
        now,
      )
      .toArray();

    return parseStoredPayload(rows[0]?.payload);
  }

  #upsertMessage(repo: string, message: PullRequestMessage, now: number): void {
    this.#sql.exec(
      "INSERT OR REPLACE INTO pr_messages (repo, pr_number, head_sha, payload, expires_at) VALUES (?, ?, ?, ?, ?)",
      repo,
      message.number,
      message.head_sha,
      JSON.stringify(message),
      now + expirationTtlMs,
    );
    this.#sql.exec("DELETE FROM pr_messages WHERE expires_at <= ?", now);
  }

  #findForMerge(input: z.infer<typeof prMergeSchema>, now: number): PullRequestMessage | undefined {
    if (input.numbers.length === 0) {
      return this.#selectBySha(input.repo, input.headSha, now);
    }

    for (const number of input.numbers) {
      const found = this.#selectByNumber(input.repo, number, now);
      if (found) {
        return found;
      }
    }

    return undefined;
  }

  #handleMergeOutcome(input: z.infer<typeof prMergeSchema>, now: number): MergeOutcomeResult {
    const stored = this.#findForMerge(input, now);

    if (!stored) {
      return input.numbers.length > 0 ? { kind: "missing" } : { kind: "unlinked" };
    }

    const current = followCommit(stored, { head_sha: input.headSha, created_at: input.runCreatedAt });

    if (!current) {
      return { kind: "superseded" };
    }

    const updated: PullRequestMessage = {
      ...current,
      outcomes: mergeOutcome(current.outcomes, input.outcome),
    };
    this.#upsertMessage(input.repo, updated, now);
    return { kind: "merged", message: updated };
  }

  #handlePrRoute(pathname: string, body: unknown, now: number): Response | undefined {
    if (pathname === "/pr/get") {
      const { repo, number } = prGetSchema.parse(body);
      return jsonResponse({ message: this.#selectByNumber(repo, number, now) ?? null });
    }

    if (pathname === "/pr/put") {
      const { repo, message } = prPutSchema.parse(body);
      this.#upsertMessage(repo, message, now);
      return jsonResponse({ ok: true });
    }

    if (pathname === "/pr/merge-outcome") {
      return jsonResponse(this.#handleMergeOutcome(prMergeSchema.parse(body), now));
    }

    if (pathname === "/pr/update-message-id") {
      const { repo, number, messageId } = prUpdateIdSchema.parse(body);
      const existing = this.#selectByNumber(repo, number, now);
      if (existing) {
        this.#upsertMessage(repo, { ...existing, messageId }, now);
      }
      return jsonResponse({ ok: true });
    }

    return undefined;
  }

  #handleOpsRoute(pathname: string, body: unknown): Response | undefined {
    if (pathname === "/ops/get") {
      const { key } = opsKeySchema.parse(body);
      const rows = this.#sql.exec<{ value: string }>("SELECT value FROM ops_state WHERE key = ?", key).toArray();
      const value = typeof rows[0]?.value === "string" ? rows[0].value : null;
      return jsonResponse({ value });
    }

    if (pathname === "/ops/put") {
      const { key, value } = opsPutSchema.parse(body);
      this.#sql.exec("INSERT OR REPLACE INTO ops_state (key, value) VALUES (?, ?)", key, value);
      return jsonResponse({ ok: true });
    }

    if (pathname === "/ops/delete") {
      const { key } = opsKeySchema.parse(body);
      this.#sql.exec("DELETE FROM ops_state WHERE key = ?", key);
      return jsonResponse({ ok: true });
    }

    return undefined;
  }

  async fetch(request: Request): Promise<Response> {
    const pathname = new URL(request.url).pathname;
    const body: unknown = await request.json();
    const now = Date.now();
    const response = this.#handlePrRoute(pathname, body, now) ?? this.#handleOpsRoute(pathname, body);
    return response ?? new Response("Not found", { status: 404 });
  }
}

async function callState<T>(
  namespace: DurableObjectNamespace | undefined,
  pathname: string,
  payload: unknown,
): Promise<T | undefined> {
  if (!namespace) {
    return undefined;
  }

  try {
    const stub = namespace.get(namespace.idFromName(stateInstanceName));
    const response = await stub.fetch(`https://worker-state.internal${pathname}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    return response.ok ? ((await response.json()) as T) : undefined;
  } catch {
    return undefined;
  }
}

export async function readPullRequestMessage(
  namespace: DurableObjectNamespace | undefined,
  repo: string,
  number: number,
): Promise<PullRequestMessage | undefined> {
  const result = await callState<{ readonly message: PullRequestMessage | null }>(namespace, "/pr/get", {
    repo,
    number,
  });

  return result?.message ?? undefined;
}

export async function writePullRequestMessage(
  namespace: DurableObjectNamespace | undefined,
  repo: string,
  message: PullRequestMessage,
): Promise<void> {
  await callState(namespace, "/pr/put", { repo, message });
}

export async function mergePullRequestOutcome(
  namespace: DurableObjectNamespace | undefined,
  input: {
    readonly repo: string;
    readonly numbers: readonly number[];
    readonly headSha: string;
    readonly runCreatedAt?: string | undefined;
    readonly outcome: WorkflowOutcome;
  },
): Promise<MergeOutcomeResult> {
  const result = await callState<MergeOutcomeResult>(namespace, "/pr/merge-outcome", input);

  if (result) {
    return result;
  }

  return input.numbers.length > 0 ? { kind: "missing" } : { kind: "unlinked" };
}

export async function updatePullRequestMessageId(
  namespace: DurableObjectNamespace | undefined,
  input: { readonly repo: string; readonly number: number; readonly messageId: string },
): Promise<void> {
  await callState(namespace, "/pr/update-message-id", input);
}

export async function readOpsState(
  namespace: DurableObjectNamespace | undefined,
  key: string,
): Promise<string | undefined> {
  const result = await callState<{ readonly value: string | null }>(namespace, "/ops/get", { key });

  return result?.value ?? undefined;
}

export async function writeOpsState(
  namespace: DurableObjectNamespace | undefined,
  key: string,
  value: string,
): Promise<void> {
  await callState(namespace, "/ops/put", { key, value });
}

export async function deleteOpsState(namespace: DurableObjectNamespace | undefined, key: string): Promise<void> {
  await callState(namespace, "/ops/delete", { key });
}
