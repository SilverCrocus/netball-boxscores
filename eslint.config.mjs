import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // The Workers front end is a Vite/React app with its own History router.
    files: ["src/site/**/*.tsx"],
    rules: {"@next/next/no-html-link-for-pages":"off"},
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "graphify-out/**",
    ".cloudflare/**",
    "dist/**",
  ]),
  {
    files: ["**/*.test.ts", "**/*.test.tsx", "scripts/**/*.ts"],
    rules: {
      // Test doubles and one-off data repair scripts intentionally mirror
      // loosely typed external payloads; production application code stays strict.
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
]);

export default eslintConfig;
