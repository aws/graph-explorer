/**
 * The URL of the proxy server the Vite dev server forwards API requests to.
 * When the dev servers run through Portless, Portless sets
 * PORTLESS_URL_API_GRAPH_EXPLORER to the proxy server's URL, which wins.
 * Otherwise PROXY_SERVER_PORT wins over the deprecated PROXY_SERVER_HTTP_PORT.
 */
export function proxyServerUrl(env: Record<string, string>) {
  if (env.PORTLESS_URL_API_GRAPH_EXPLORER) {
    return env.PORTLESS_URL_API_GRAPH_EXPLORER;
  }
  const proxyPort =
    Number(env.PROXY_SERVER_PORT || env.PROXY_SERVER_HTTP_PORT) || 80;
  const portSuffix = proxyPort !== 80 ? `:${proxyPort}` : "";
  return `http://localhost${portSuffix}`;
}
