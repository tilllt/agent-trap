# Traefik middleware for agent-trap

A thin Traefik v3 middleware (Go, Yaegi v2) that attaches an
[agent-trap](../) engine to any routed service:

- requests whose path matches the engine's **effective** trap set are forwarded
  to the engine's trap port and the engine's decoy response is returned; the
  application never sees them;
- everything else is passed through to the next handler untouched;
- the effective trap regex is read from the engine's admin API
  (`GET /api/trap-paths`), so paths the engine's app probe (or `appRoutes`)
  removed are never trapped by the middleware either;
- if the engine is unreachable, trap paths are still answered by a small
  embedded static decoy (`.env`, `.git/config`, `.aws/credentials`, generic
  404), and normal requests keep working;
- optional client escalation (off by default): after a number of distinct 404
  responses within a window, that client is held and sees the engine's maze
  entry instead of the application.

Requires Traefik >= 3.8 (Yaegi v2, selected with `runtimeVersion: v2` in
`.traefik.yml`). The plugin was verified end-to-end with Traefik 3.8.3 and
agent-trap 0.6.7; the `examples/` files are the configuration used for that run.

## The collision question

Traefik itself does not know your application's routes: its API only exposes
router rules (`Host()`, `PathPrefix()`) and service URLs, not the route table the
app serves. The plugin therefore does **not** read paths from Traefik. Instead:

1. the engine checks its trap patterns against `appRoutes` at startup and
   refuses to start on an overlap;
2. with `AGENT_TRAP_APP_URL` (or `AGENT_TRAP_UPSTREAM`) the engine probes the
   app and drops every trap path the app answers with anything but 404/410,
   moving the maze mounts to `/_...` when the app owns `/admin` etc.;
3. the plugin reads exactly that effective set from `GET /api/trap-paths` and
   refreshes it every `refreshInterval`;
4. `excludePaths` in the middleware always win (defaults: ACME
   `/.well-known/acme-challenge/*` and `/healthz`).

See `openspec/specs/trap-path-introspection/spec.md` and
`openspec/specs/traefik-middleware/spec.md` for the exact requirements.

## Configuration

```yaml
engineURL: http://agent-trap:8080 # trap port (required for decoys)
engineAdminURL: http://agent-trap:9090 # admin port; reads the effective regex
engineAdminToken: <admin bearer token> # same token as AGENT_TRAP_ADMIN_TOKEN
trapRegex: '...' # fallback, from `agent-trap snippet traefik`
excludePaths: ['/healthz'] # exact or "/prefix/*"
mazeEntry: /_admin # default: engine mount "admin"
engineTimeout: 2s
refreshInterval: 5m
disableForwardedHeaders: false # use right-most X-Forwarded-For
escalateAfter: 0 # 0 = off
escalateWindow: 10m
holdFor: 30m
exemptCookies: ['session'] # never escalate these sessions
maxSessions: 10000
maxInFlight: 128
maxRequestBody: 1048576
```

Notes:

- Without `engineAdminURL` the middleware only knows `trapRegex`; copy it from the
  engine's `agent-trap snippet traefik` output and refresh it yourself when the
  engine's paths change.
- The engine's admin port and token are required for `engineAdminURL`. Keep the
  admin port on a private network; the plugin needs no other credentials.
- The middleware is a proxy layer, not a substitute for the engine: it embeds
  only minimal static decoys and forwards the real maze, canaries and
  classification to agent-trap.

## Traefik configuration

Static (local development with the plugin directory in
`./plugins-local/src/github.com/iam1980/agent-trap/traefik`):

```yaml
entryPoints:
  web:
    address: :80

experimental:
  localPlugins:
    agenttrap:
      moduleName: github.com/iam1980/agent-trap/traefik

providers:
  file:
    directory: /etc/traefik/dynamic
```

Static (after publishing a tagged module through the Traefik plugin catalog or
the Go module proxy):

```yaml
experimental:
  plugins:
    agenttrap:
      moduleName: github.com/iam1980/agent-trap/traefik
      version: v0.6.8 # a git tag that contains this directory as its module
```

Dynamic (attach to every router of a service):

```yaml
http:
  middlewares:
    agenttrap:
      plugin:
        agenttrap:
          engineURL: http://agent-trap:8080
          engineAdminURL: http://agent-trap:9090
          engineAdminToken: <token>
          escalateAfter: 0

  routers:
    app:
      rule: Host(`app.example`)
      service: app
      middlewares: [agenttrap]
```

The same middleware name can be attached to many routers or set as an
entryPoint default middleware. It is also the middleware equivalent of the
zero-code router snippet from `agent-trap snippet traefik`, which remains the
better choice if only path decoys are wanted and no state is needed.

## Engine setup

Give the engine the real app URL so its probe can drop colliding paths:

```yaml
agent-trap:
  environment:
    AGENT_TRAP_APP_URL: http://app:3000
    AGENT_TRAP_ADMIN_TOKEN: <token>
    AGENT_TRAP_SECRET: <secret>
  # volumes: agent-trap-data:/data
```

One engine can serve many hosts; its effective path set is global. If two apps
need different trap path sets (different real routes), run one engine per app
and point each middleware at its engine.

## Local test

The `examples/` directory is the setup used for the end-to-end verification
(origin app, real engine, Traefik with the local plugin). Start an origin on
`127.0.0.1:18081`, the engine on trap `18080` / admin `19090` with
`AGENT_TRAP_APP_URL=http://127.0.0.1:18081`, copy this directory to
`plugins-local/src/github.com/iam1980/agent-trap/traefik`, and run Traefik with
`examples/traefik.yml`. Verified results:

| Request (Traefik :18000)                 | Answer                                                                                     |
| ---------------------------------------- | ------------------------------------------------------------------------------------------ |
| `/`                                      | origin home                                                                                |
| `/admin`                                 | origin admin — the engine probed the app, left `/admin` to it, moved the maze to `/_admin` |
| `/healthz`                               | origin health (middleware exclude)                                                         |
| `/.well-known/acme-challenge/t`          | origin 404 (middleware exclude)                                                            |
| `/.env`, `/wp-login.php`, `/.git/config` | engine decoy; origin log unchanged                                                         |
| after stopping the engine: `/.env`       | built-in static `.env` decoy, `X-Robots-Tag: noindex`                                      |
| after stopping the engine: `/`           | origin home                                                                                |

Escalation (`escalateAfter: 3`, entry point `:18001`): three distinct 404 paths
from one client are answered by the origin, the fourth request is rewritten to
the engine's `/_admin` maze entry; `/api/orders` in `excludePaths` still reaches
the origin.

## Limitations

- Yaegi plugin code runs inside the Traefik process; keep the module pinned and
  audit changes. Yaegi v2 adds guardrails but is not a sandbox.
- The middleware does not call the engine's `observe()` for real-route traffic,
  so canary reuse on real routes is only visible in agent-trap itself (or its
  SIEM exports).
- Publishing to the Traefik plugin catalog requires a repository with
  `.traefik.yml` at its root and the `traefik-plugin` topic; the monorepo is not
  such a repository. Use local mode, or move this directory into its own repo
  once the maintainer decides where it should live.

License: Apache-2.0 (same as the repository).
