# Tasks: Traefik middleware

## 1. Engine path introspection (`GET /api/trap-paths`)

- [x] 1.1 Add `GET /api/trap-paths` to the core admin handler returning
      `patterns`, `regex` (via `combinedRegexSource`), `caseInsensitive`, `count`
      and `mounts`; document it in the handler header.
- [x] 1.2 Add a core unit test: authenticated request returns the effective
      patterns/regex; no token returns 401; an app-served path removed by
      `applyProbe` is absent from the response and from the regex; the regex
      compiles in Go and matches a trap path.

## 2. Traefik middleware plugin (`traefik/`)

- [x] 2.1 Add the Go module (`go.mod`, package `traefik`), manifest
      `.traefik.yml` (`type: middleware`, `runtimeVersion: v2`, `testData`), and
      `CreateConfig`/`New` with config validation.
- [x] 2.2 Implement effective-regex resolution: initial fetch from
      `/api/trap-paths` (bearer token), timestamp-guarded periodic refresh, fallback
      to configured `trapRegex`, compile case-insensitively, fail startup when
      neither is usable.
- [x] 2.3 Implement trap-path handover: request proxy to `engineURL` preserving
      method/path/query/body/host, forwarding client IP, stripping hop-by-hop and
      fingerprint headers, timeout, copying status/headers/body; never call `next`
      for a trap path.
- [x] 2.4 Implement embedded static decoy fallback (`/.env`, `/.git/config`,
      generic 404 decoy) with `X-Robots-Tag: noindex`; fail-open for non-trap
      requests.
- [x] 2.5 Implement excludes (default ACME + `/healthz`, configurable),
      HEAD/OPTIONS handling and exempt cookies.
- [x] 2.6 Implement opt-in escalation: capture 404 statuses on non-trap
      requests via a ResponseWriter wrapper that preserves Flusher/Hijacker/Pusher;
      count distinct paths per client (bounded LRU with TTL); hold client for
      `holdFor`; rewrite held non-excluded, non-asset requests to the engine maze
      entry; disabled by default; exempt cookies/browser signal opt-out.
- [x] 2.7 Bound memory and concurrency: max sessions, TTLs, max in-flight
      engine requests, max copied body size, no plugin-created goroutines.
- [x] 2.8 Unit tests with `httptest`: matching/proxy, excludes, pass-through,
      engine-down fallback, regex refresh, escalation on/off, state cap, headers,
      malformed paths, `go test` green.

## 3. Deployment docs & local example

- [x] 3.1 Add `traefik/README.md` with static (local/dev and published) and
      dynamic configuration, engine env (`AGENT_TRAP_APP_URL`, `AGENT_TRAP_ADMIN_TOKEN`),
      collision notes, and the zero-code router-snippet alternative.
- [x] 3.2 Add a runnable local Traefik config (`traefik/examples/`) with
      `plugins-local` layout and file provider routing.

## 4. End-to-end verification (real Traefik 3.8 + local plugin)

- [x] 4.1 Start Traefik 3.8.3 with local plugin, an origin app, and a stub
      engine exposing `/api/trap-paths`; verify `/.env` → engine, `/` → origin,
      `/healthz` and ACME → origin, engine stopped → static decoy for `/.env` and
      origin for `/`.
- [x] 4.2 Verify escalation: 3 distinct 404 paths from one client → maze entry
      on the fourth request; a second client still reaches origin.
- [x] 4.3 Report the actual command output in the PR/issue; no "verified" claim
      without it.

## 5. Upstream coordination

- [x] 5.1 Open a short issue (English) asking whether the maintainer wants the
      middleware; link the fork branch and the OpenSpec tree; note that the plugin
      is AI-authored and that no PR is sent before a decision.
      Issue: https://github.com/iam1980/agent-trap/issues/1
