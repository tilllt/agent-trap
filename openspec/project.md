# agent-trap

## Purpose

Drop-in web deception for scanners and autonomous AI-agent attackers: fake
application surfaces, canary credentials, behavioural classification and
per-visitor attribution. Implemented as a TypeScript monorepo (`packages/*`)
with a standalone server, framework adapters, a Docker image and a Helm chart.

## Capability index

- `specs/traefik-middleware/spec.md` — Traefik middleware plugin that hands
  trap-path requests to the engine (added by `changes/add-traefik-middleware`).
- `specs/trap-path-introspection/spec.md` — admin API endpoint exposing the
  engine's effective trap patterns (added by `changes/add-traefik-middleware`).

## External systems

- agent-trap engine (Node container or in-process adapter) on the trap port
  (`8080` by default) and admin port (`9090` by default).
- Reverse proxies: generated snippets for Traefik, nginx and Caddy; this change
  adds the Traefik plugin path.

## Conventions

- Specs and change proposals are written in English.
- Tests: Vitest for the TypeScript packages; Go `go test` for the plugin.
- OpenSpec changes live under `openspec/changes/<id>/` and are archived by hand
  when the CLI would refuse to apply ADDED deltas on already-delivered live
  specs.
