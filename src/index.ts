import { result } from "./result.js";
export type { FiscalbaseResult } from "./result.js";
import createClient from "openapi-fetch";
import type { Client } from "openapi-fetch";
import { transport } from "./transport.js";
import type { TransportOptions } from "./transport.js";
import type { components, paths, operations } from "./contract.js";

export type { components, operations, paths, webhooks } from "./contract.js";
export type CreateInvoice = components["schemas"]["CreateInvoice"];
export type FiscalbaseProblem = components["schemas"]["Problem"];

/** Request options for issuing an invoice. The key belongs to your order, not to an attempt. */
export interface IssueOptions {
  idempotencyKey: string;
  previewId?: string;
  emissionPoint?: string;
  draft?: string;
  cashShift?: string;
  signal?: AbortSignal;
}

export type ClientOptions = TransportOptions;
export type DocumentFilters = NonNullable<operations["ecListDocuments"]["parameters"]["query"]>;
export type QuoteFilters = NonNullable<operations["ecListQuotes"]["parameters"]["query"]>;
type ReadOptions = { signal?: AbortSignal };
type PreviewOptions = ReadOptions & { emissionPoint?: string };
type CommandOptions = ReadOptions & { idempotencyKey?: string };
type ConvertOptions = Pick<
  IssueOptions,
  "idempotencyKey" | "cashShift" | "emissionPoint" | "signal"
>;

function commandHeaders(key?: string) {
  if (key === undefined) {
    return {};
  }
  if (typeof key !== "string" || !key || key.trim() !== key || key.length > 255) {
    throw new TypeError("Expected a stable idempotencyKey of 1–255 characters");
  }
  return { "idempotency-key": key };
}

function issueHeaders(options: ConvertOptions) {
  if (!options?.idempotencyKey) {
    throw new TypeError("Issuance requires an idempotencyKey");
  }
  return {
    ...commandHeaders(options.idempotencyKey),
    "idempotency-key": options.idempotencyKey,
    ...(options.cashShift !== undefined && { "fiscalbase-cash-shift": options.cashShift }),
    ...(options.emissionPoint !== undefined && {
      "Fiscalbase-Emission-Point": options.emissionPoint,
    }),
  };
}

function issuing(opts: IssueOptions) {
  return {
    params: {
      header: {
        ...issueHeaders(opts),
        ...(opts.draft !== undefined && { "fiscalbase-draft": opts.draft }),
      },
      query: { preview_id: opts.previewId },
    },
    signal: opts.signal,
  };
}

export class FiscalbasePageError extends Error {
  constructor(
    readonly problem: unknown,
    readonly response: Response,
  ) {
    super(`Document listing failed (HTTP ${response.status})`);
    this.name = "FiscalbasePageError";
  }
  get requestId() {
    return this.response.headers.get("x-request-id");
  }
}

export class Fiscalbase {
  /** Escape hatch: all paths in the public OpenAPI document, typed end to end. */
  readonly api: Client<paths>;

  constructor(apiKey: string, options: ClientOptions = {}) {
    if (typeof apiKey !== "string" || !/^fb_(sandbox|live|test)_\S+$/.test(apiKey)) {
      throw new TypeError(
        "Expected a Fiscalbase server API key (fb_sandbox_, fb_test_, or fb_live_).",
      );
    }
    if (typeof window !== "undefined" && typeof document !== "undefined") {
      throw new Error("Keep your Fiscalbase API key on your server.");
    }
    const baseUrl = apiKey.startsWith("fb_sandbox_")
      ? "https://api-sandbox.fiscalbase.io"
      : "https://api.fiscalbase.io";
    this.api = createClient<paths>({
      baseUrl,
      headers: { Authorization: `Bearer ${apiKey}` },
      redirect: "error",
      querySerializer: (query) => {
        const params = new URLSearchParams();
        for (const [name, value] of Object.entries(query)) {
          if (value === null || value === undefined) {
            continue;
          }
          if (Array.isArray(value)) {
            for (const item of value) {
              params.append(name, String(item));
            }
          } else if (typeof value === "object") {
            for (const [key, item] of Object.entries(value)) {
              params.append(`${name}[${key}]`, String(item));
            }
          } else {
            params.append(name, String(value));
          }
        }
        return params.toString();
      },
      fetch: transport(baseUrl, options),
    });
  }

  readonly account = {
    me: (options: { signal?: AbortSignal } = {}) => this.api.GET("/v1/me", options).then(result),
  };

  readonly taxpayers = {
    lookup: (identification: string, options: ReadOptions = {}) =>
      this.api
        .GET("/v1/ec/taxpayers/{identification}", {
          params: { path: { identification } },
          signal: options.signal,
        })
        .then(result),
  };

  readonly invoices = {
    preview: (body: components["schemas"]["CreateInvoice"], opts: PreviewOptions = {}) =>
      this.api
        .POST("/v1/ec/invoices/preview", {
          body,
          signal: opts.signal,
          params: { header: { "Fiscalbase-Emission-Point": opts.emissionPoint } },
        })
        .then(result),
    create: (body: components["schemas"]["CreateInvoice"], opts: IssueOptions) =>
      this.api.POST("/v1/ec/invoices", { body, ...issuing(opts) }).then(result),
    resubmit: (
      id: string,
      body: components["schemas"]["ResubmitInvoice"],
      opts: Pick<IssueOptions, "idempotencyKey" | "signal">,
    ) =>
      this.api
        .POST("/v1/ec/invoices/{id}/resubmit", {
          body,
          signal: opts.signal,
          params: { path: { id }, header: issueHeaders(opts) },
        })
        .then(result),
    returnable: (id: string, opts: ReadOptions = {}) =>
      this.api
        .GET("/v1/ec/invoices/{id}/returnable", { params: { path: { id } }, signal: opts.signal })
        .then(result),
  };

  readonly creditNotes = {
    preview: (body: components["schemas"]["CreateCreditNote"], opts: PreviewOptions = {}) =>
      this.api
        .POST("/v1/ec/credit-notes/preview", {
          body,
          signal: opts.signal,
          params: { header: { "Fiscalbase-Emission-Point": opts.emissionPoint } },
        })
        .then(result),
    create: (body: components["schemas"]["CreateCreditNote"], opts: IssueOptions) =>
      this.api.POST("/v1/ec/credit-notes", { body, ...issuing(opts) }).then(result),
    resubmit: (
      id: string,
      body: components["schemas"]["ResubmitCreditNote"],
      opts: Pick<IssueOptions, "idempotencyKey" | "signal">,
    ) =>
      this.api
        .POST("/v1/ec/credit-notes/{id}/resubmit", {
          body,
          signal: opts.signal,
          params: { path: { id }, header: issueHeaders(opts) },
        })
        .then(result),
  };

  readonly debitNotes = {
    preview: (body: components["schemas"]["CreateDebitNote"], opts: PreviewOptions = {}) =>
      this.api
        .POST("/v1/ec/debit-notes/preview", {
          body,
          signal: opts.signal,
          params: { header: { "Fiscalbase-Emission-Point": opts.emissionPoint } },
        })
        .then(result),
    create: (body: components["schemas"]["CreateDebitNote"], opts: IssueOptions) =>
      this.api.POST("/v1/ec/debit-notes", { body, ...issuing(opts) }).then(result),
    resubmit: (
      id: string,
      body: components["schemas"]["ResubmitDebitNote"],
      opts: Pick<IssueOptions, "idempotencyKey" | "signal">,
    ) =>
      this.api
        .POST("/v1/ec/debit-notes/{id}/resubmit", {
          body,
          signal: opts.signal,
          params: { path: { id }, header: issueHeaders(opts) },
        })
        .then(result),
  };

  readonly deliveryNotes = {
    preview: (body: components["schemas"]["CreateDeliveryNote"], opts: PreviewOptions = {}) =>
      this.api
        .POST("/v1/ec/delivery-notes/preview", {
          body,
          signal: opts.signal,
          params: { header: { "Fiscalbase-Emission-Point": opts.emissionPoint } },
        })
        .then(result),
    create: (body: components["schemas"]["CreateDeliveryNote"], opts: IssueOptions) =>
      this.api.POST("/v1/ec/delivery-notes", { body, ...issuing(opts) }).then(result),
    resubmit: (
      id: string,
      body: components["schemas"]["ResubmitDeliveryNote"],
      opts: Pick<IssueOptions, "idempotencyKey" | "signal">,
    ) =>
      this.api
        .POST("/v1/ec/delivery-notes/{id}/resubmit", {
          body,
          signal: opts.signal,
          params: { path: { id }, header: issueHeaders(opts) },
        })
        .then(result),
  };

  readonly withholdings = {
    preview: (body: components["schemas"]["CreateWithholding"], opts: PreviewOptions = {}) =>
      this.api
        .POST("/v1/ec/withholdings/preview", {
          body,
          signal: opts.signal,
          params: { header: { "Fiscalbase-Emission-Point": opts.emissionPoint } },
        })
        .then(result),
    create: (body: components["schemas"]["CreateWithholding"], opts: IssueOptions) =>
      this.api.POST("/v1/ec/withholdings", { body, ...issuing(opts) }).then(result),
    resubmit: (
      id: string,
      body: components["schemas"]["ResubmitWithholding"],
      opts: Pick<IssueOptions, "idempotencyKey" | "signal">,
    ) =>
      this.api
        .POST("/v1/ec/withholdings/{id}/resubmit", {
          body,
          signal: opts.signal,
          params: { path: { id }, header: issueHeaders(opts) },
        })
        .then(result),
  };

  readonly purchaseSettlements = {
    preview: (body: components["schemas"]["CreatePurchaseSettlement"], opts: PreviewOptions = {}) =>
      this.api
        .POST("/v1/ec/purchase-settlements/preview", {
          body,
          signal: opts.signal,
          params: { header: { "Fiscalbase-Emission-Point": opts.emissionPoint } },
        })
        .then(result),
    create: (body: components["schemas"]["CreatePurchaseSettlement"], opts: IssueOptions) =>
      this.api.POST("/v1/ec/purchase-settlements", { body, ...issuing(opts) }).then(result),
    resubmit: (
      id: string,
      body: components["schemas"]["ResubmitPurchaseSettlement"],
      opts: Pick<IssueOptions, "idempotencyKey" | "signal">,
    ) =>
      this.api
        .POST("/v1/ec/purchase-settlements/{id}/resubmit", {
          body,
          signal: opts.signal,
          params: { path: { id }, header: issueHeaders(opts) },
        })
        .then(result),
  };

  readonly quotes = {
    create: (body: components["schemas"]["CreateQuote"], opts: CommandOptions = {}) =>
      this.api
        .POST("/v1/ec/quotes", {
          body,
          signal: opts.signal,
          params: { header: commandHeaders(opts.idempotencyKey) },
        })
        .then(result),
    list: (query: QuoteFilters = {}, opts: ReadOptions = {}) =>
      this.api.GET("/v1/ec/quotes", { params: { query }, signal: opts.signal }).then(result),
    get: (id: string, opts: ReadOptions = {}) =>
      this.api
        .GET("/v1/ec/quotes/{id}", { params: { path: { id } }, signal: opts.signal })
        .then(result),
    update: (id: string, body: components["schemas"]["UpdateQuote"], opts: ReadOptions = {}) =>
      this.api
        .PATCH("/v1/ec/quotes/{id}", { params: { path: { id } }, body, signal: opts.signal })
        .then(result),
    delete: (id: string, opts: ReadOptions = {}) =>
      this.api
        .DELETE("/v1/ec/quotes/{id}", { params: { path: { id } }, signal: opts.signal })
        .then((answer) => result(answer, true)),
    send: (id: string, body: components["schemas"]["SendQuote"], opts: CommandOptions = {}) =>
      this.api
        .POST("/v1/ec/quotes/{id}/send", {
          params: { path: { id }, header: commandHeaders(opts.idempotencyKey) },
          body,
          signal: opts.signal,
        })
        .then(result),
    accept: (id: string, opts: CommandOptions = {}) =>
      this.api
        .POST("/v1/ec/quotes/{id}/accept", {
          params: { path: { id }, header: commandHeaders(opts.idempotencyKey) },
          signal: opts.signal,
        })
        .then(result),
    duplicate: (id: string, opts: CommandOptions = {}) =>
      this.api
        .POST("/v1/ec/quotes/{id}/duplicate", {
          params: { path: { id }, header: commandHeaders(opts.idempotencyKey) },
          signal: opts.signal,
        })
        .then(result),
    convert: (id: string, body: components["schemas"]["ConvertQuote"], opts: ConvertOptions) =>
      this.api
        .POST("/v1/ec/quotes/{id}/convert", {
          params: { path: { id }, header: issueHeaders(opts) },
          body,
          signal: opts.signal,
        })
        .then(result),
    pdf: (id: string, opts: ReadOptions = {}) =>
      this.api
        .GET("/v1/ec/quotes/{id}/pdf", {
          params: { path: { id } },
          parseAs: "arrayBuffer",
          signal: opts.signal,
        })
        .then(result),
  };

  private async *iterateDocuments(query: DocumentFilters = {}, opts: ReadOptions = {}) {
    const seen = new Set<string>();
    let cursor = query.cursor;
    do {
      if (cursor && seen.has(cursor)) {
        throw new Error("The API returned a repeated document cursor");
      }
      if (cursor) {
        seen.add(cursor);
      }
      const { data, error, response } = await this.documents.list({ ...query, cursor }, opts);
      if (!data) {
        throw new FiscalbasePageError(error, response);
      }
      for (const item of data.data) {
        opts.signal?.throwIfAborted();
        yield item;
      }
      cursor = data.next_cursor ?? undefined;
    } while (cursor);
  }

  readonly documents = {
    list: (query: DocumentFilters = {}, opts: ReadOptions = {}) =>
      this.api.GET("/v1/ec/documents", { params: { query }, signal: opts.signal }).then(result),
    iterate: (query?: DocumentFilters, opts?: ReadOptions) =>
      this.iterateDocuments(structuredClone(query), opts),
    get: (id: string, options: { signal?: AbortSignal } = {}) =>
      this.api
        .GET("/v1/ec/documents/{id}", { params: { path: { id } }, signal: options.signal })
        .then(result),
    xml: (id: string, options: { signal?: AbortSignal } = {}) =>
      this.api
        .GET("/v1/ec/documents/{id}/xml", {
          params: { path: { id } },
          parseAs: "text",
          signal: options.signal,
        })
        .then(result),
    pdf: (id: string, options: { signal?: AbortSignal } = {}) =>
      this.api
        .GET("/v1/ec/documents/{id}/pdf", {
          params: { path: { id } },
          parseAs: "arrayBuffer",
          signal: options.signal,
        })
        .then(result),
  };
}
