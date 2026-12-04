import createClient, { type Client } from 'openapi-fetch';
import type { components, paths } from './contract.js';

export type { components, operations, paths } from './contract.js';
export type CreateInvoice = components['schemas']['CreateInvoice'];
export type FiscalbaseProblem = components['schemas']['Problem'];

/** Request options for issuing an invoice. The key belongs to your order, not to an attempt. */
export interface IssueOptions {
  idempotencyKey: string;
  previewId?: string;
  signal?: AbortSignal;
}

export interface ClientOptions {
  fetch?: (request: Request) => Promise<Response>;
}

export class Fiscalbase {
  /** Escape hatch: all paths in the public OpenAPI document, typed end to end. */
  readonly api: Client<paths>;

  constructor(apiKey: string, options: ClientOptions = {}) {
    if (typeof apiKey !== 'string' || !/^fb_(sandbox|live|test)_\S+$/.test(apiKey)) {
      throw new TypeError('Expected a Fiscalbase server API key (fb_sandbox_, fb_test_, or fb_live_).');
    }
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      throw new Error('Keep your Fiscalbase API key on your server.');
    }
    const baseUrl = apiKey.startsWith('fb_sandbox_')
      ? 'https://api-sandbox.fiscalbase.io'
      : 'https://api.fiscalbase.io';
    this.api = createClient<paths>({
      baseUrl,
      headers: { Authorization: `Bearer ${apiKey}` },
      redirect: 'error',
      fetch: options.fetch,
    });
  }

  readonly account = {
    me: (options: { signal?: AbortSignal } = {}) => this.api.GET('/v1/me', options),
  };

  readonly invoices = {
    preview: (body: CreateInvoice, options: { signal?: AbortSignal } = {}) =>
      this.api.POST('/v1/ec/invoices/preview', { body, signal: options.signal }),
    create: (body: CreateInvoice, options: IssueOptions) => {
      const key = options?.idempotencyKey;
      if (typeof key !== 'string' || key.trim() !== key || !key || key.length > 255) {
        throw new TypeError('Pass a stable idempotencyKey of 1–255 characters for this order.');
      }
      return this.api.POST('/v1/ec/invoices', {
        body,
        signal: options.signal,
        params: { header: { 'idempotency-key': key }, query: { preview_id: options.previewId } },
      });
    },
  };

  readonly documents = {
    get: (id: string, options: { signal?: AbortSignal } = {}) =>
      this.api.GET('/v1/ec/documents/{id}', { params: { path: { id } }, signal: options.signal }),
    xml: (id: string, options: { signal?: AbortSignal } = {}) =>
      this.api.GET('/v1/ec/documents/{id}/xml', { params: { path: { id } }, parseAs: 'text', signal: options.signal }),
    pdf: (id: string, options: { signal?: AbortSignal } = {}) =>
      this.api.GET('/v1/ec/documents/{id}/pdf', { params: { path: { id } }, parseAs: 'arrayBuffer', signal: options.signal }),
  };
}
