import { readFileSync, writeFileSync } from "node:fs";
import openapiTS, { astToString } from "openapi-typescript";
const spec = JSON.parse(readFileSync(new URL("../spec/openapi.json", import.meta.url)));
const schemas = spec.components.schemas;
// Quote documents contain the invoice's fiscal fields, not its issuing instructions.
const quoteDocument = structuredClone(schemas.CreateInvoice);
for (const field of [
  "establishment",
  "emission_point",
  "allow_negative_stock",
  "collect_later",
  "metadata",
  "deliver_to",
  "simulate",
]) {
  quoteDocument.properties[field] = false;
}
delete quoteDocument.example;
schemas.QuoteDocument = quoteDocument;
for (const name of ["Quote", "CreateQuote", "UpdateQuote"]) {
  schemas[name].properties.document = { $ref: "#/components/schemas/QuoteDocument" };
}
// Only an internal reference can supply missing buyer or line details.
for (const name of ["CreateCreditNote", "ResubmitCreditNote"]) {
  const internal = structuredClone(schemas[name]);
  const external = structuredClone(schemas[name]);
  const references = internal.properties.modified_document.anyOf;
  internal.properties.modified_document = references.find((x) =>
    x.$ref?.endsWith("/DocumentReference"),
  );
  external.properties.modified_document = references.find((x) => x.properties?.number);
  external.properties.lines.items = external.properties.lines.items.anyOf.find(
    (x) => x.properties?.unit_price,
  );
  if (
    !internal.properties.modified_document ||
    !external.properties.modified_document ||
    !external.properties.lines.items
  ) {
    throw new Error("Credit note reference schema changed");
  }
  external.required.push("buyer");
  schemas[name] = { oneOf: [internal, external] };
}
writeFileSync(
  new URL("../src/contract.ts", import.meta.url),
  astToString(await openapiTS(spec, { defaultNonNullable: false })),
);
await import("./event-names.mjs");
