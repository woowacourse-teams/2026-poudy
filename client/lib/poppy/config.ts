import {
  POUDY_SKILL_DESCRIPTION,
  POUDY_SKILL_NAME,
  POUDY_SKILL_PATH,
  renderPoudySkillMarkdown,
  sha256Digest,
} from "./skill";

import { SITE_NAME, siteUrl } from "@/lib/seo/site";

export const POPPY_PROTOCOL_VERSION = "1.0";
export const SKILL_INDEX_SCHEMA = "https://schemas.agentskills.io/discovery/0.2.0/schema.json";

const MCP_DESCRIPTION =
  "Search Korean cosmetics by ingredients, skin type, or brand; inspect full ingredient lists and prices; compare 2-3 products side by side; and find ingredient-similar alternatives on Poudy.";

export const poppyOrigin = (request?: Request): URL => {
  const configured = siteUrl();
  if (configured.protocol === "https:") return configured;

  const host = request?.headers.get("x-forwarded-host") ?? request?.headers.get("host");
  if (process.env.VERCEL && host) return new URL(`https://${host}`);
  return configured;
};

const resolveUrl = (origin: URL, path: string): string => new URL(path, origin).toString();

export const buildPoppyDocument = (origin: URL) => ({
  protocol_version: POPPY_PROTOCOL_VERSION,
  organization: {
    name: SITE_NAME,
    domain: origin.host,
    logo_uri: resolveUrl(origin, "/logo.png"),
  },
  web: {},
  apis: [
    {
      type: "mcp",
      url: resolveUrl(origin, "/mcp"),
      description: MCP_DESCRIPTION,
    },
  ],
  tasks: {
    endpoint: resolveUrl(origin, "/poppy/tasks"),
  },
});

const buildExcludedTasks = (origin: URL) => [
  {
    task: "Manage personal Pouch products or My Filter ingredient exclusions",
    alternative: {
      instructions: "Sign in on Poudy in a browser to manage your personal Pouch and My Filter settings.",
      references: [
        { type: "web", url: resolveUrl(origin, "/pouch") },
        { type: "web", url: resolveUrl(origin, "/my-page/filter") },
      ],
    },
  },
  {
    task: "Submit a new product registration request or report an ingredient correction",
    alternative: {
      instructions: "Use the Poudy inquiry form in a browser to request a product addition or data correction.",
      references: [{ type: "web", url: resolveUrl(origin, "/inquiry") }],
    },
  },
  {
    task: "Create skincare routines or post comments on routines",
    alternative: {
      instructions: "Browse public routines or sign in on Poudy to create and comment on routines.",
      references: [{ type: "web", url: resolveUrl(origin, "/routines") }],
    },
  },
];

export const buildTasksDocument = (origin: URL) => {
  const markdown = renderPoudySkillMarkdown(origin.origin);

  return {
    excluded_tasks: buildExcludedTasks(origin),
    skill_index: {
      $schema: SKILL_INDEX_SCHEMA,
      skills: [
        {
          name: POUDY_SKILL_NAME,
          description: POUDY_SKILL_DESCRIPTION,
          type: "skill-md",
          url: resolveUrl(origin, POUDY_SKILL_PATH),
          digest: sha256Digest(markdown),
        },
      ],
    },
    feedback: {
      endpoint: resolveUrl(origin, "/poppy/feedback"),
    },
  };
};
