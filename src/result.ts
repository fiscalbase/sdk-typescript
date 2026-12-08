import type { components } from "./contract.js";
type Problem = components["schemas"]["Problem"];
type WireResult = { response: Response; error?: unknown; data?: unknown };
type Data<R> = R extends { data: infer T } ? T : never;
export type FiscalbaseResult<T> = (
  | { data: T; error?: undefined }
  | { data?: undefined; error: Problem }
) & { response: Response; requestId: string | null };

function isProblem(value: unknown): value is Problem {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof value.type === "string" &&
    "title" in value &&
    typeof value.title === "string" &&
    "status" in value &&
    typeof value.status === "number"
  );
}

export function result<R extends WireResult>(
  answer: R,
  allowNoContent = false,
): FiscalbaseResult<Data<R>> {
  const { data, response } = answer;
  const requestId =
    response.headers.get("x-request-id") ??
    (isProblem(answer.error) ? (answer.error.request_id ?? null) : null);
  if (
    response.ok &&
    (data === null || data === undefined) &&
    !(allowNoContent && response.status === 204)
  ) {
    return {
      error: {
        type: "protocol_error",
        title: "Expected a response body from Fiscalbase",
        status: response.status,
        ...(requestId && { request_id: requestId }),
      },
      response,
      requestId,
    };
  }
  if (response.ok) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The generated client supplies the success type; `Response.ok` does not narrow its result union.
    return { data: data as Data<R>, response, requestId };
  }
  const error: Problem = isProblem(answer.error)
    ? answer.error
    : {
        type: "http_error",
        title: response.statusText || `HTTP ${response.status}`,
        status: response.status,
        ...(requestId && { request_id: requestId }),
      };
  return { error, response, requestId };
}
