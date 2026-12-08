import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: [
    ...(cloudflare.ignorePatterns ?? []),
    "dist/**",
    "src/contract.ts",
    "src/event-names.ts",
  ],
  options: {
    reportUnusedDisableDirectives: "error",
    typeAware: true,
  },
  overrides: [
    {
      files: ["test/doc-check.ts"],
      rules: { "no-console": ["error", { allow: ["error", "log"] }] },
    },
  ],
});
