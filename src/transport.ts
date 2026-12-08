export interface TransportOptions {
  fetch?: (request: Request) => Promise<Response>;
  /** Total deadline for one SDK operation, including retries. */
  timeoutMs?: number;
  /** Extra attempts after the first. Set to zero to disable retries. */
  maxRetries?: number;
}

function wait(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
  });
}

async function transient(response: Response): Promise<boolean> {
  if (response.status === 409) {
    const problem: unknown = await response
      .clone()
      .json()
      .catch(() => null);
    return (
      typeof problem === "object" &&
      problem !== null &&
      "code" in problem &&
      problem.code === "idempotency_key_in_progress"
    );
  }
  return [429, 500, 502, 503, 504].includes(response.status);
}

export function transport(origin: string, options: TransportOptions) {
  const { timeoutMs = 30_000, maxRetries = 2, fetch: send = globalThis.fetch } = options;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
    throw new RangeError("Invalid timeoutMs");
  }
  if (!Number.isSafeInteger(maxRetries) || maxRetries < 0 || maxRetries > 5) {
    throw new RangeError("maxRetries must be 0–5");
  }
  return async (request: Request) => {
    if (new URL(request.url).origin !== origin) {
      throw new TypeError("Request origin does not match the API key");
    }
    const deadline = Date.now() + timeoutMs;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)]);
    // Do not replay arbitrary uploads/streams or unkeyed commands, even on connection loss.
    const retryable =
      ["GET", "HEAD"].includes(request.method) ||
      (request.method === "POST" &&
        !!request.headers.get("Idempotency-Key") &&
        /^application\/json\b/i.test(request.headers.get("content-type") ?? ""));
    const attempts = retryable ? maxRetries + 1 : 1;
    for (let i = 0; ; i++) {
      signal.throwIfAborted();
      let delay = Math.min(200 * 2 ** i, 2000);
      let response: Response;
      try {
        const input = i + 1 < attempts ? request.clone() : request;
        response = await send(new Request(input, { signal, redirect: "error" }));
        // A keyed write can commit before its response stream breaks. Consume one branch
        // inside the retry boundary; the parser gets the unchanged original Response.
        if (response.ok && request.method === "POST" && i + 1 < attempts && response.body) {
          await response.clone().arrayBuffer();
        }
      } catch (error) {
        signal.throwIfAborted();
        if (i + 1 >= attempts || !(error instanceof TypeError)) {
          throw error;
        }
        await wait(delay, signal);
        continue;
      }
      if (i + 1 >= attempts || !(await transient(response))) {
        return response;
      }
      const header = response.headers.get("retry-after");
      if (header !== null) {
        const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
        if (Number.isFinite(ms)) {
          delay = Math.max(delay, ms);
        }
      }
      if (delay >= deadline - Date.now()) {
        return response;
      }
      if (response.body) {
        void response.body.cancel().catch(() => {});
      }
      await wait(delay, signal);
    }
  };
}
