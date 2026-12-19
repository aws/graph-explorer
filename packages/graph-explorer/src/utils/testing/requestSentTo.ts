import { expect, type Mock } from "vite-plus/test";

import { normalizeHeaders } from "./normalizeHeaders";

// Fails with a readable message when no call matches, rather than the
// confusing "Cannot read properties of undefined" a plain `.find(...)!`
// produces.
function requestInitSentTo(mockFetch: Mock<typeof fetch>, url: string) {
  const call = mockFetch.mock.calls.find(
    ([input]) => (input instanceof Request ? input.url : String(input)) === url,
  );
  expect(call, `no request to ${url}`).toBeDefined();
  return call?.[1];
}

/**
 * The normalized headers of the call to `mockFetch` whose URL (string or
 * `URL`) matches `url`.
 */
export function headersSentTo(
  mockFetch: Mock<typeof fetch>,
  url: string,
): Record<string, string> {
  const headers = requestInitSentTo(mockFetch, url)?.headers;
  if (headers instanceof Headers || Array.isArray(headers)) {
    throw new Error(`fetch to ${url} was not called with a headers object`);
  }
  return normalizeHeaders(headers);
}

/** The body of the call to `mockFetch` whose URL (string or `URL`) matches `url`. */
export function bodySentTo(
  mockFetch: Mock<typeof fetch>,
  url: string,
): RequestInit["body"] {
  return requestInitSentTo(mockFetch, url)?.body;
}
