import { readFileSync, writeFileSync } from "node:fs";
const spec = JSON.parse(readFileSync(new URL("../spec/openapi.json", import.meta.url)));
writeFileSync(
  new URL("../src/event-names.ts", import.meta.url),
  `// Generated from the public contract.\nexport const eventNames = ${JSON.stringify(Object.keys(spec.webhooks).sort(), null, 2)} as const;\n`,
);
