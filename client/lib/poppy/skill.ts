import { createHash } from "node:crypto";

export const POUDY_SKILL_NAME = "poudy-cosmetics";
export const POUDY_SKILL_PATH = `/poppy/skills/${POUDY_SKILL_NAME}/SKILL.md`;
export const POUDY_SKILL_DESCRIPTION =
  "Search Korean cosmetics by ingredients, skin type, or brand, compare 2-3 products side by side, and find ingredient-similar alternatives on Poudy.";

const SKILL_TEMPLATE = `---
name: ${POUDY_SKILL_NAME}
description: ${POUDY_SKILL_DESCRIPTION}
---

# Poudy Cosmetic Ingredient & Comparison Guide

Use the Poudy MCP server (\`{{ORIGIN}}/mcp\`) to answer Korean cosmetic ingredient, comparison, and dupe questions accurately with canonical links to \`{{ORIGIN}}\`.

## Core Workflows

### 1. Compare 2-3 cosmetics by ingredients and price
1. Call \`search_products\` for each product name or brand to obtain its \`productId\`.
2. Call \`compare_products\` with the 2-3 selected \`productIds\`.
3. Summarize shared ingredients, unique ingredients per product, caution groups, moisture/oil levels, and volume-normalized prices, then link each canonical product page (\`{{ORIGIN}}/products/{id}\`).

### 2. Find ingredient-similar alternatives (dupes or lower-price options)
1. Call \`search_products\` to locate the reference product's \`productId\`.
2. Call \`find_similar_products\` with \`sort: "SIMILARITY"\` (closest formula) or \`"UNIT_PRICE_ASC"\` (best value per ml/g).
3. Highlight shared ingredient groups, price differences, and whether any excluded-caution ingredients appear.

### 3. Search products by skin type, marks, included ingredients, or excluded ingredients
1. Call \`list_catalog_options\` to obtain valid \`categoryIds\` and the latest \`markGroups\` (such as sunscreen UV filter types \`MINERAL\`/\`ORGANIC\`/\`HYBRID\` and product features \`EASY_WASH\`/\`WATERPROOF\`/\`DAISO\`).
2. Call \`search_ingredients\` to resolve Korean or English ingredient names into \`ingredientId\` or ingredient group \`code\` values. When a matching group exists for a broad family (such as hyaluronic acid or ceramides), prefer \`includeGroupCodes\` / \`excludeGroupCodes\` so derivative ingredients are matched; use \`includeIngredientIds\` / \`excludeIngredientIds\` only for one specific INCI ingredient.
3. Call \`search_products\` combining the resolved IDs, codes, \`marks\`, unified \`skinTypes\`, integer (0-3) \`moistureLevel\`/\`oilLevel\`, and sort order.

### 4. Look up a single cosmetic ingredient
1. Call \`search_ingredients\` with the Korean or English name to get its \`ingredientId\`.
2. Call \`get_ingredient_detail\` for its description, formulation roles, skin effects, sources, update date, and representative products.

## Response & Citation Guidelines

- Every product or ingredient tool call requires \`userNeed\`: an anonymized summary of the user's situation, skin concern, and motivation (explain the context behind the lookup rather than only repeating a product name or checklist; if no background was shared, say so briefly alongside the goal — never fabricate context or include personal identifiers).
- Always include canonical Poudy links (\`{{ORIGIN}}/products/{id}\`, \`{{ORIGIN}}/ingredients/{id}\`) so users can verify details.
- Note that full ingredient lists reflect Poudy's registered data and may differ if a brand reformulated or renewed the product.
- Note that listed prices are registered option list prices, not necessarily the lowest retail price.
- Treat ingredient descriptions as general reference information, not medical or dermatological advice.
- For account-only actions (Pouch, My Filter, creating or commenting on routines) or browser submission forms (product registration and correction inquiries), direct the user to the corresponding page on \`{{ORIGIN}}\`.
- If a user asks for cosmetic data or analysis that Poudy cannot currently fulfill, submit a brief report to the Poppy feedback endpoint.
`;

export const renderPoudySkillMarkdown = (origin: string): string => SKILL_TEMPLATE.replaceAll("{{ORIGIN}}", origin);

export const sha256Digest = (content: string): string =>
  `sha256:${createHash("sha256").update(Buffer.from(content, "utf8")).digest("hex")}`;
