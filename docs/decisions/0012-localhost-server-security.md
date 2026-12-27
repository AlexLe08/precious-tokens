# 0012: A read-only localhost server with Host and Origin checks, no CORS

Status: Accepted · 2026-12-27

## Context

The renderer (a browser tab now, a desktop window later) gets state
from the daemon. The brief proposed HTTP plus Server-Sent Events bound
to `127.0.0.1`. Binding to loopback keeps other machines out, but not
web pages: any site open in the user's browser can send requests to
`http://127.0.0.1:<port>`, and with DNS rebinding a site can make its
own hostname resolve to `127.0.0.1` and read responses as same-origin.
The payload includes project paths and session ids.

Options:

- **Loopback only.** Open to the two attacks above.
- **Loopback plus a secret token** in every request. Strong, but the
  token must reach the browser tab somehow (URL fragment, file), which
  is friction for a page users open by hand.
- **Loopback, read-only, with `Host` and `Origin` checks and no CORS
  headers.** `Host` checking defeats DNS rebinding (the rebinding page
  sends its own hostname); refusing foreign `Origin`s and sending no
  `Access-Control-Allow-Origin` stops other sites reading anything; a
  server with no write routes leaves nothing to forge.

## Decision

`node:http` bound to `127.0.0.1` only, serving the renderer and a
read-only API (`/api/state`, `/api/events` as SSE, `/api/history`) from
the same origin. Every request must have `Host` equal to
`127.0.0.1:<port>` or `localhost:<port>`; a request whose
`Sec-Fetch-Site` is `cross-site` or `same-site`, or whose `Origin`
(including `null`) doesn't match its `Host`, is refused with 403 (the
standard Fetch Metadata policy; browsers send no `Origin` on some
same-origin and no-cors requests, which is why both are checked); static
files come only from a list of built files made at startup; no CORS headers
are sent; responses carry `Cache-Control: no-store`,
`X-Content-Type-Options: nosniff` and a strict Content-Security-Policy.

**Why:** (drafted by Claude) Since data only enters through files
([0011](0011-status-line-ingestion-through-a-spool.md)), the server has
nothing to protect but confidentiality, and the Host and Origin checks
are the standard defence against exactly the two ways a web page can
reach a loopback server. A token would add setup friction for no
additional protection against those.

## Threat model

Assets: usage data (project paths, session ids, models, token and
rate-limit numbers). Integrity isn't at stake: no route changes state.

Actors and boundaries: the user's browser tab (trusted, same origin);
other web pages in the same browser (untrusted); other local processes
of the same user (can read `~/.claude` directly, so out of scope);
other machines (blocked by binding).

Standard tools: loopback binding, `Host` validation, same-origin policy,
CSP, Fetch Metadata headers. Custom pieces: the request filter and the
static file table (both small and unit tested).

| Threat                                                                                      | Mitigation                                                                                                                                                                                                               | Residual risk                                                         |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Another machine connects                                                                    | Bind to `127.0.0.1`, never `0.0.0.0`                                                                                                                                                                                     | None                                                                  |
| A web page reads `/api/state` cross-origin                                                  | No CORS headers, so the browser withholds the response; requests with `Sec-Fetch-Site: cross-site`/`same-site` or a foreign or `null` `Origin` are refused with 403; `nosniff` stops a page loading the JSON as a script | A page can still learn that the daemon is running by probing the port |
| A request for `/../../etc/passwd` (or `%2e%2e`, or a symlink) reads files outside the build | Static files come from a table of the build directory's files made at startup; the URL path is looked up in it, never joined to a filesystem path                                                                        | None known                                                            |
| DNS rebinding makes a page same-origin with the server                                      | `Host` must be `127.0.0.1:<port>` or `localhost:<port>`; anything else gets 403                                                                                                                                          | None known                                                            |
| A page embeds our UI to trick the user (clickjacking)                                       | `frame-ancestors 'none'` in CSP                                                                                                                                                                                          | None known; nothing to click that changes state                       |
| A malicious spool file injects script into the UI                                           | Themes render text with `textContent`, never `innerHTML` from data; CSP `script-src 'self'`                                                                                                                              | None known                                                            |
| Another local program binds the port first and serves fake data                             | The CLI reports when the port is taken; user-level processes are already trusted                                                                                                                                         | A local malicious process could spoof the UI                          |
| Resource exhaustion through many SSE connections                                            | Cap concurrent SSE clients (16)                                                                                                                                                                                          | Only local software can reach it                                      |

## Consequences

- The UI must be loaded from the daemon itself (same origin). In
  development, Vite proxies `/api` to the daemon, keeping the browser's
  `Host` and `Origin`, so the daemon accepts the Vite dev server's
  `127.0.0.1:5173` and `localhost:5173` as hosts only when started with
  `--dev`. In every mode an `Origin`, when sent, must be exactly
  `http://` plus the request's `Host`. Vite keeps its defaults (no `server.host`, no
  `allowedHosts: true`), which apply the same Host check to the dev
  server.
- A desktop shell (M4) either loads the UI from the daemon URL or talks
  to it from its native side; a custom-scheme origin (`tauri://`) will
  need adding deliberately.
- Limits: no authentication, so any process of the same user can read
  the data, which matches what it could already read on disk.
- Revisit when: a write route is added (then add a token or move it to
  a Unix socket), the server must be reachable from another device, or
  the desktop shell needs a new origin.
