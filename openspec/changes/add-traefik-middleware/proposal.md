# Add a Traefik middleware plugin for agent-trap

## Why

agent-trap is deployed behind Traefik today by generating a separate high-priority
router for its trap paths (`agent-trap snippet traefik`). That works for known
paths, but operators who want the trap attached to many services have to manage
one generated router per host, and the proxy layer cannot make stateful choices
(escalating a client that keeps probing unknown paths, or answering a probe when
the engine is briefly unreachable).

Traefik supports middleware plugins written in Go (Yaegi v2 since Traefik 3.8).
A thin plugin can sit in front of every service through the normal middleware
chain, use the engine's own effective trap-path set, and hand matched requests to
agent-trap without duplicating the decoy catalogue.

The collision question matters most: the engine already probes the real app and
drops trap patterns the app serves, but a plugin with its own copy of the path
list could still shadow a real route. The engine must expose its **effective**
patterns, after probing and excludes, so the plugin matches exactly what the
engine would trap and nothing else.

## What Changes

- The admin API of agent-trap gains a read-only endpoint
  `GET /api/trap-paths` that returns the engine's effective trap patterns, the
  RE2-compatible combined regex, and the maze mount points. It requires the same
  admin or hub read token as the other `/api/*` endpoints.
- A new Traefik middleware plugin (Go, Yaegi v2) proxies requests whose path
  matches the engine's effective trap regex to the agent-trap trap port and
  returns the engine response. Requests that do not match pass through
  untouched. Excluded paths (ACME, health, configured) are never trapped.
- If the engine cannot be reached, trap paths are still answered by a small
  embedded static decoy instead of falling through to the real application;
  non-trap requests continue to the application unchanged.
- Optional escalation: after a configurable number of 404 responses for
  distinct paths from the same client within a window, that client is held for
  a configurable duration and its non-excluded requests are answered with the
  engine's maze entry instead of the application. Escalation is disabled by
  default.
- The plugin's effective trap regex is refreshed from the engine periodically
  and at startup, so changing the engine's persona, includes, excludes or the
  app probe result does not require editing Traefik configuration. A static
  regex can be configured as a fallback.

## Specs-Delta

- ADDED `specs/traefik-middleware/spec.md`: middleware matching, engine
  handover, fallback, exclusions, escalation, pass-through safety, config.
- ADDED `specs/trap-path-introspection/spec.md`: `GET /api/trap-paths` on the
  admin API and its guarantee to reflect effective (post-probe) patterns.

## Archivierungs-Hinweis

The implementation and the live specs land together in this change. The live
specs under `openspec/specs/` already describe the delivered state and carry the
same requirements as the ADDED deltas; archive by hand (move the change to
`openspec/changes/archive/` and keep the live specs as they are). Do not let the
CLI re-apply the ADDED deltas on top of identical live specs ("already exists").
