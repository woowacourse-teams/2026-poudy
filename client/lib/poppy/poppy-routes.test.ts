import { createHash } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import { GET as getPoppy } from "@/app/.well-known/poppy.json/route";
import { POST as postFeedback } from "@/app/poppy/feedback/route";
import { GET as getSkill } from "@/app/poppy/skills/poudy-cosmetics/SKILL.md/route";
import { GET as getTasks } from "@/app/poppy/tasks/route";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Poppy discovery, tasks, skill, and feedback routes", () => {
  it("serves a valid Poppy 1.0 discovery document matching the deployment host", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://poudy.site");

    const response = getPoppy(new Request("https://poudy.site/.well-known/poppy.json"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("application/json");
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect(body).toEqual({
      protocol_version: "1.0",
      organization: {
        name: "Poudy",
        domain: "poudy.site",
        logo_uri: "https://poudy.site/logo.png",
      },
      web: {},
      apis: [
        {
          type: "mcp",
          url: "https://poudy.site/mcp",
          description: expect.stringContaining("Korean cosmetics"),
        },
      ],
      tasks: {
        endpoint: "https://poudy.site/poppy/tasks",
      },
    });
    expect(body.auth).toBeUndefined();
  });

  it("adapts organization.domain and URLs for staging", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://staging.poudy.site");

    const response = getPoppy(new Request("https://staging.poudy.site/.well-known/poppy.json"));
    const body = await response.json();

    expect(body.organization.domain).toBe("staging.poudy.site");
    expect(body.apis[0].url).toBe("https://staging.poudy.site/mcp");
    expect(body.tasks.endpoint).toBe("https://staging.poudy.site/poppy/tasks");
  });

  it("uses request host on Vercel preview when NEXT_PUBLIC_SITE_URL is not https", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    vi.stubEnv("VERCEL", "1");

    const response = getPoppy(
      new Request("https://pr-1374.preview.poudy.site/.well-known/poppy.json", {
        headers: { host: "pr-1374.preview.poudy.site" },
      }),
    );
    const body = await response.json();

    expect(body.organization.domain).toBe("pr-1374.preview.poudy.site");
    expect(body.apis[0].url).toBe("https://pr-1374.preview.poudy.site/mcp");
  });

  it("serves tasks with excluded_tasks, feedback endpoint, and a matching skill SHA-256 digest", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://poudy.site");

    const tasksRes = getTasks(new Request("https://poudy.site/poppy/tasks"));
    const tasks = await tasksRes.json();

    expect(tasksRes.status).toBe(200);
    expect(tasks.excluded_tasks.length).toBeGreaterThanOrEqual(3);
    expect(tasks.feedback).toEqual({ endpoint: "https://poudy.site/poppy/feedback" });
    expect(tasks.skill_index.$schema).toBe("https://schemas.agentskills.io/discovery/0.2.0/schema.json");
    expect(tasks.skill_index.skills).toHaveLength(1);

    const skillEntry = tasks.skill_index.skills[0];
    expect(skillEntry.url).toBe("https://poudy.site/poppy/skills/poudy-cosmetics/SKILL.md");

    const skillRes = getSkill(new Request(skillEntry.url));
    const skillText = await skillRes.text();
    const expectedDigest = `sha256:${createHash("sha256").update(Buffer.from(skillText, "utf8")).digest("hex")}`;

    expect(skillRes.status).toBe(200);
    expect(skillRes.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
    expect(skillEntry.digest).toBe(expectedDigest);
    expect(skillText).toContain("https://poudy.site/mcp");
  });

  it("accepts valid Poppy feedback reports with 202 empty body and never logs secret headers", async () => {
    const logSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    const response = await postFeedback(
      new Request("https://poudy.site/poppy/feedback", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Poppy-Session": "secret-session-jwt-value",
          Authorization: "Bearer secret-token",
          Cookie: "JSESSIONID=secret-cookie",
          "Poppy-Version": "1.0",
        },
        body: JSON.stringify({
          task: "Compare UV filter ratings",
          description: "User asked for SPF/PA comparison across sunscreens.",
        }),
      }),
    );

    expect(response.status).toBe(202);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.text()).toBe("");

    expect(logSpy).toHaveBeenCalledTimes(1);
    const logged = String(logSpy.mock.calls[0]?.[0]);
    expect(logged).toContain("poppy_feedback");
    expect(logged).toContain("Compare UV filter ratings");
    expect(logged).not.toContain("secret-session-jwt-value");
    expect(logged).not.toContain("secret-token");
    expect(logged).not.toContain("secret-cookie");
  });

  it.each([
    ["malformed JSON", "{not-json"],
    ["wrong types", JSON.stringify({ task: 42 })],
    ["missing description", JSON.stringify({ task: "Only task" })],
    ["overlong task (201 chars)", JSON.stringify({ task: "x".repeat(201), description: "desc" })],
    ["overlong description (2001 chars)", JSON.stringify({ task: "task", description: "x".repeat(2001) })],
  ])("rejects invalid feedback (%s) with 400 invalid_request", async (_label, body) => {
    const response = await postFeedback(
      new Request("https://poudy.site/poppy/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_request" });
  });
});
