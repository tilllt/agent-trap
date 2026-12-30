# Traefik middleware

## Purpose

Let any Traefik-routed service answer scanner and AI-agent probes with
agent-trap without per-host router snippets. The middleware proxies matching
requests to a running agent-trap engine, keeps non-matching traffic untouched,
never shadows a real application route, and degrades safely when the engine is
unreachable.

## Requirements

### Requirement: Trap paths are handed to the engine without origin contact

When a request path matches the effective trap pattern set, the middleware SHALL
forward the request to the configured agent-trap engine and return the engine's
response unchanged in status, headers and body. The request SHALL NOT be passed
to the next handler, so the real application never receives trap-path probes.

#### Scenario: `.env` probe is answered by the engine

- **GIVEN** a Traefik instance with the middleware attached and a reachable engine
- **WHEN** a client requests `GET /.env`
- **THEN** the client receives the engine's response and the application handler
  is not called

#### Scenario: Request context survives the handover

- **GIVEN** a trap path requested with a method, query string, request body,
  host and headers
- **WHEN** the middleware forwards it to the engine
- **THEN** the engine receives the same method, path, query, body and host; the
  client's IP remains visible through the forwarding headers; and hop-by-hop
  headers are not forwarded

### Requirement: Non-trap requests pass through untouched

Requests whose path does not match the effective trap set SHALL be passed to the
next handler without changing method, path, headers or body and without
buffering the response. The middleware SHALL preserve the underlying response
writer's streaming and connection-upgrade capabilities.

#### Scenario: Normal page load reaches the application

- **GIVEN** a request for `/` or any real application path
- **WHEN** the middleware does not hold that client
- **THEN** the application answers normally and the middleware adds no delay and
  modifies neither request nor response body

#### Scenario: Streaming and upgrades still work

- **GIVEN** an application response that flushes chunks or hijacks the
  connection (Server-Sent Events, WebSocket)
- **WHEN** the middleware passes the request to the next handler
- **THEN** the response writer still implements the interfaces the application
  needs and data continues to flow without being buffered by the middleware

### Requirement: Excluded paths are never trapped

Paths matching the configured exclude list SHALL bypass trap matching and
escalation and go to the next handler. The default excludes SHALL cover ACME
HTTP challenges (`/.well-known/acme-challenge/*`) and the health path `/healthz`.

#### Scenario: ACME challenge is not intercepted

- **GIVEN** the default exclude configuration
- **WHEN** a client requests `/.well-known/acme-challenge/token`
- **THEN** the request reaches the application, even if a trap pattern would
  otherwise match its prefix

#### Scenario: Configured exclude wins over a trap match

- **GIVEN** an `excludePaths` entry `/probe-only`
- **WHEN** the effective trap regex also matches `/probe-only` and a client
  requests it
- **THEN** the middleware passes the request to the next handler

### Requirement: Effective trap paths are read from the engine

The middleware SHALL fetch the engine's effective trap pattern set from
`GET /api/trap-paths` when an admin URL is configured, use the returned combined
regex with case-insensitive matching, and refresh it at the configured interval.
If the engine advertises a different pattern set after a restart or
reconfiguration, the middleware SHALL use the new set without a Traefik restart.
A statically configured `trapRegex` SHALL serve as the fallback when no admin
URL is configured or the fetch fails.

#### Scenario: Engine drops a path the app serves

- **GIVEN** the engine is configured to probe an app that serves `/admin`, so
  its effective set no longer contains `/admin`
- **WHEN** the middleware refreshes from `/api/trap-paths` and a client requests
  `/admin`
- **THEN** the request goes to the application, not the engine

#### Scenario: Admin endpoint is unreachable

- **GIVEN** the middleware has a configured `trapRegex` and the admin URL stops
  answering
- **WHEN** the refresh fails
- **THEN** the last successfully fetched regex, or `trapRegex` if none was ever
  fetched, remains in use; the request path is still served without returning an
  error to the client

### Requirement: The middleware degrades safely when the engine is unavailable

If forwarding a trap-path request to the engine fails or times out, the
middleware SHALL answer the request itself with a static built-in decoy (or a
generic not-found decoy for unknown paths) carrying `X-Robots-Tag: noindex` and
SHALL NOT pass the trap path to the application. If the engine is unavailable
for a non-trap request, the request SHALL continue to the application normally.

#### Scenario: Engine down, trap path requested

- **GIVEN** the engine is unreachable
- **WHEN** a client requests `/.env`
- **THEN** the response comes from the built-in static decoy, the application is
  not called, and the middleware does not return `5xx` for the missing engine

#### Scenario: Engine down, normal path requested

- **GIVEN** the engine is unreachable
- **WHEN** a client requests `/`
- **THEN** the application answers normally

### Requirement: Optional client escalation

When escalation is enabled, the middleware SHALL count distinct non-trap paths
that the application answers with `404` (or a configured status set) per client
within a window, and after the threshold SHALL hold that client for the hold
duration. During a hold, non-excluded, non-static-asset requests SHALL be
answered by the engine's maze entry instead of the application, until the hold
expires. Clients presenting a configured exempt cookie or the configured
browser-like exemption SHALL NOT be escalated. Escalation SHALL be disabled by
default.

#### Scenario: Wordlist probing from one client escalates only that client

- **GIVEN** escalation enabled with a threshold of 3 distinct 404 paths
- **WHEN** a client requests three different nonexistent paths that do not match
  the trap regex
- **THEN** that client's next non-excluded request is answered with the engine's
  maze entry, while another client continues to reach the application

#### Scenario: Escalation is off unless configured

- **GIVEN** default configuration (no escalation settings)
- **WHEN** a client requests many distinct nonexistent paths
- **THEN** every response comes from the application and no client is held

### Requirement: Startup validates configuration

Creating the middleware SHALL fail with a clear error when neither an engine URL
nor a usable trap regex is configured, when the fallback `trapRegex` does not
compile, or when the engine URL is not an absolute URL. The middleware SHALL NOT
panic on malformed request paths or on engine responses with unusual status
codes.

#### Scenario: Missing matching configuration is rejected

- **GIVEN** a plugin configuration without `trapRegex` and without
  `engineAdminURL`
- **WHEN** Traefik instantiates the middleware
- **THEN** middleware creation returns an error and Traefik reports the plugin
  as failed to load

#### Scenario: Malformed paths do not crash the proxy

- **GIVEN** any middleware configuration that passed validation
- **WHEN** a client sends a path with unusual encoding or very long input
- **THEN** the middleware returns a normal HTTP response and does not panic
