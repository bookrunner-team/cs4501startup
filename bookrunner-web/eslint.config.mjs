import tsParser from "@typescript-eslint/parser";
import reactHooks from "eslint-plugin-react-hooks";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const projectPath = (path) => relative(root, path).split(sep).join("/");
const within = (path, directory) => path === directory || path.startsWith(`${directory}/`);

const importBoundaries = {
  meta: {
    schema: [],
    messages: {
      forbidden: "{{section}} cannot import '{{source}}'. Use lib/contracts.ts or an entry point available to this layer.",
    },
  },
  create(context) {
    const file = context.physicalFilename;
    const importer = projectPath(file);
    const component = within(importer, "components");
    const ai = within(importer, "lib/ai");
    if (!component && !ai) return {};

    function check(source) {
      if (typeof source?.value !== "string") return;
      const specifier = source.value;
      let target;
      if (specifier.startsWith("@/")) {
        target = projectPath(resolve(root, specifier.slice(2)));
      } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
        target = projectPath(resolve(dirname(file), specifier));
      } else {
        return;
      }

      if (within(target, "lib/db") || (component && within(target, "lib/ai"))) {
        context.report({
          node: source,
          messageId: "forbidden",
          data: { section: component ? "components/" : "lib/ai/", source: specifier },
        });
      }
    }

    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      TSImportEqualsDeclaration: (node) => {
        if (node.moduleReference.type === "TSExternalModuleReference") {
          check(node.moduleReference.expression);
        }
      },
      CallExpression: (node) => {
        if (node.callee.type === "Identifier" && node.callee.name === "require") {
          check(node.arguments[0]);
        }
      },
    };
  },
};

export default [
  { ignores: [".next/**", "coverage/**", "next-env.d.ts"] },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { parser: tsParser },
    plugins: { "react-hooks": reactHooks },
  },
  {
    files: ["components/**/*.{js,jsx,mjs,cjs,ts,tsx}", "lib/ai/**/*.{js,jsx,mjs,cjs,ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { bookrunner: { rules: { "import-boundaries": importBoundaries } } },
    rules: { "bookrunner/import-boundaries": "error" },
  },
];
