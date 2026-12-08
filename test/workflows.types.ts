import type { CreateInvoice, Fiscalbase } from "../src/index.js";
import { verifyWebhook } from "../src/webhooks.js";
declare const c: Fiscalbase, sale: CreateInvoice, headers: Headers, secret: string;
const q = await c.quotes.create({
  document: { buyer: sale.buyer, lines: sale.lines, payments: sale.payments },
  valid_until: "2026-12-15",
});
if (q.data) {
  q.data.document.lines.map((line) => line.description);
}
// @ts-expect-error A quote needs an invoice-shaped document.
void c.quotes.create({ document: { bogus: true }, valid_until: "2026-12-15" });
void c.quotes.create({
  // @ts-expect-error Collection instructions belong to issuance.
  document: { buyer: sale.buyer, lines: sale.lines, payments: sale.payments, collect_later: true },
  valid_until: "2026-12-15",
});
const short = { code: "CAFE", quantity: "1" };
void c.creditNotes.create(
  { modified_document: { document_id: "id" }, reason: "Devolución", lines: [short] },
  { idempotencyKey: "return" },
);
// @ts-expect-error Short lines are only valid for an internal invoice reference.
void c.creditNotes.preview({
  modified_document: {
    document_type: "factura",
    number: "001-001-000000042",
    issue_date: "2026-12-04",
  },
  reason: "Devolución",
  lines: [short],
});
const result = verifyWebhook("{}", headers, secret);
if (result.known) {
  if (result.event.type === "quote.converted") {
    void result.event.data.invoice?.id;
  }
  if (result.event.type === "credit_note.authorized") {
    void result.event.data.access_key;
  }
}
// @ts-expect-error An invoice variable can include metadata and placement fields that quotes reject.
void c.quotes.create({ document: sale, valid_until: "2026-12-15" });
// @ts-expect-error Invoice metadata goes beside the quote document, not inside it.
void c.quotes.update("id", { document: { ...sale, metadata: { deal: "A" } } });
const taxpayer = await c.taxpayers.lookup("1790012345001");
if (taxpayer.data) {
  const name: string = taxpayer.data.name;
  const status: string | undefined = taxpayer.data.registration?.status;
  void [name, status];
}
