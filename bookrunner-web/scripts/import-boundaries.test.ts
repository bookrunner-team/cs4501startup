// @vitest-environment node

import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("..", import.meta.url));
const { ESLint } = require("eslint");
const lint = new ESLint({ cwd: root });

async function lintSample(source: string, filePath: string) {
  const [result] = await lint.lintText(source, { filePath });
  return result.messages;
}

it.each([
  ["components/Example.tsx", "@/lib/db/db-contract"],
  ["components/nested/Example.tsx", "../../lib/ai/schema"],
  ["lib/ai/Example.ts", "../db/server"],
  ["lib/ai/Example.ts", "@/lib/db/server"],
])("reports a boundary violation in %s for %s", async (filePath, source) => {
  expect(await lintSample(`import "${source}";`, filePath)).toEqual([
    expect.objectContaining({ ruleId: "bookrunner/import-boundaries", severity: 2 }),
  ]);
});

it("allows components to import the shared contracts", async () => {
  expect(await lintSample('import type { Db } from "@/lib/contracts";', "components/Example.tsx")).toEqual([]);
});
