# Working in this repository

This is the source of the Hirsel package `hirsel.ai/datastar`. The package includes the subscription renderer, Rocket components and one-shot HTTP responses, with laws in [laws](laws) and applications in [examples](examples).

## Rules

- **Markup is `hirsel.ai/html`'s.** `datastar.div` is the only way a part draws,
  and it hands the caller html's typed writers. Do not add a raw entry, a public
  function that takes markup, or a `String` that becomes an expression.
- **Signals answer commands.** Do not send `datastar-patch-signals` on a
  subscription.
- **The package depends on `hirsel.ai/html`, `std` and `runner`.** The dispatch
  example also uses `store`.
  No client kernel, no generated client.
- **The image holds slots and keys only.** A row's value is never kept per
  connection.
- **No compatibility code.** Change the event shape or the image format
  outright. An old image is never read: a new connection starts from a complete.
- **Reference clones stay outside the checkout**, for example the Datastar
  source in `/tmp/ref-datastar`. The only vendored file is the upstream Rocket browser bundle, listed in [NOTICES.md](NOTICES.md).

## Checks

```sh
hirsel fmt .
hirsel test . --all --frozen --grant Fs
hirsel test examples/dispatch --all --frozen --grant Clock --grant Random --grant Tasks --grant Stderr \
    --grant Telemetry --grant Net --grant Fs
```

The examples and `tools/embed` are workspace members that bind this checkout by
path. Run `hirsel run tools/embed --frozen` after changing a file under `web/`
or `examples/dispatch/web/`.

The browser evidence needs a Playwright install and starts the example itself:

```sh
PLAYWRIGHT=/path/to/project/with/playwright-core node examples/dispatch/evidence/browser.mjs hirsel run examples/dispatch
```

## Laws

A law is worth the real bug it alone catches. Escaping is proved by html's laws;
do not copy them here. Expected bytes are written by
hand from the HTML standard or the Datastar SSE reference, never pasted from a
run. Documents are compared through [laws/dom.hirsel](examples/dispatch/laws/dom.hirsel), the one
reference DOM model, so add a case to an existing law before writing a new one.
Laws that need Runner serving live in the example, because a package has no
test-only dependencies.

## Releases

`.github/workflows/publish.yml` publishes from `refs/heads/main` by
`workflow_dispatch`. The toolchain in both workflows is pinned by version and
archive checksum. Commits carry no AI attribution.
