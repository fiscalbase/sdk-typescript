import { Webhook, WebhookVerificationError } from "standardwebhooks";
import type { webhooks } from "./contract.js";
import { eventNames } from "./event-names.js";
export { WebhookVerificationError };

type KnownEvent = webhooks[keyof webhooks]["post"]["requestBody"]["content"]["application/json"];
interface UnrecognizedEvent {
  id: string;
  type: string;
  api_version: string;
  timestamp: string;
  data: unknown;
  replay?: unknown;
}
export type VerifiedEvent =
  | { known: true; event: KnownEvent }
  | { known: false; event: UnrecognizedEvent };
const known = new Set<string>(eventNames);

/** Authenticate the exact request body before JSON parsing. Unknown types remain readable. */
export function verifyWebhook(
  rawBody: string | Uint8Array,
  headers: HeadersInit,
  secret: string,
): VerifiedEvent {
  const h = new Headers(headers);
  const signatureHeaders = Object.fromEntries(
    ["webhook-id", "webhook-signature", "webhook-timestamp"].map((name) => [
      name,
      h.get(name) ?? "",
    ]),
  );
  if (!/^\d+$/.test(signatureHeaders["webhook-timestamp"] ?? ""))
    throw new WebhookVerificationError("Invalid webhook timestamp");
  const payload =
    typeof rawBody === "string"
      ? rawBody
      : new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(rawBody);
  const event: unknown = new Webhook(secret).verify(payload, signatureHeaders);
  if (
    typeof event !== "object" ||
    event === null ||
    !("id" in event) ||
    typeof event.id !== "string" ||
    event.id !== h.get("webhook-id") ||
    !("type" in event) ||
    typeof event.type !== "string" ||
    !("api_version" in event) ||
    typeof event.api_version !== "string" ||
    !("timestamp" in event) ||
    typeof event.timestamp !== "string" ||
    !Number.isFinite(Date.parse(event.timestamp)) ||
    !("data" in event)
  ) {
    throw new TypeError("Invalid Fiscalbase webhook envelope");
  }
  if (event.api_version === "1" && known.has(event.type)) {
    if (
      event.data === null ||
      typeof event.data !== "object" ||
      Array.isArray(event.data) ||
      ("replay" in event && event.replay !== true)
    ) {
      throw new TypeError("Invalid Fiscalbase v1 webhook envelope");
    }
    return { known: true, event: event as KnownEvent };
  }
  return { known: false, event: event as UnrecognizedEvent };
}
