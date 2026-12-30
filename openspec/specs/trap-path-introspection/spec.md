# Trap path introspection

## Purpose

Expose the trap paths an agent-trap engine would actually answer, after probing
and exclusions, to the reverse proxy that forwards traffic to it. This lets a
Traefik middleware match exactly the engine's set instead of keeping a copy that
can shadow real application routes.

## Requirements

### Requirement: Effective trap path introspection

The admin API SHALL serve `GET /api/trap-paths` with the engine's effective trap
patterns, a combined case-insensitive regular expression that matches the same
paths, and the active maze mount points. The response SHALL reflect the engine's
configuration after `paths.exclude` and after the shared-site app probe have
removed paths the application serves, and SHALL require an admin or hub read
token like the other `/api/*` endpoints.

#### Scenario: Admin reads the effective trap paths

- **GIVEN** an agent-trap engine with the default configuration and an admin token
- **WHEN** a client sends `GET /api/trap-paths` with `Authorization: Bearer <token>`
- **THEN** the response is `200` JSON containing `patterns` (non-empty array),
  `regex` (string), `caseInsensitive: true`, `count` matching the pattern array
  length, and `mounts` (object with the maze mount paths)

#### Scenario: App-served paths are absent from the effective set

- **GIVEN** an engine configured with an app URL whose app answers `/admin` and
  `/.env` with a non-404 status
- **WHEN** the engine has probed the app and the client reads `/api/trap-paths`
- **THEN** neither `/admin` nor `/.env` appears in `patterns`, and the combined
  `regex` does not match those paths

#### Scenario: Reading trap paths requires a token

- **GIVEN** an engine with a configured admin token and no hub read token
- **WHEN** a client sends `GET /api/trap-paths` without an `Authorization` header
- **THEN** the response is `401`

#### Scenario: The combined regex is consumable by Go regular expressions

- **GIVEN** any set of effective trap patterns
- **WHEN** the combined `regex` is compiled by RE2/Go `regexp` after adding the
  `(?i)` flag
- **THEN** compilation succeeds and the expression matches every pattern in
  `patterns` and does not match an unrelated path
