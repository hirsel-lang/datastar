# Working in this repository

This is the source of the Hirsel package `hirsel.ai/datastar`. It is one module,
[datastar.hirsel](datastar.hirsel), with its laws in [laws](laws) and one
application in [examples/dispatch](examples/dispatch).

## Rules

- **The package owns escaping.** `Html` has no way to append raw bytes. Do not
  add one, and do not add a public function that takes markup.
- **Signals answer commands.** Do not send `datastar-patch-signals` on a
  subscription.
- **The dependency graph is `std`, `store` and `runner`.** `tools/check-packed`
  fails on any other package. No client kernel, no generated client.
- **The image holds slots and keys only.** A row's value is never kept per
  connection.
- **No compatibility code.** Change the event shape or the image format
  outright. An old image is never read: a new connection starts from a complete.
- **Reference clones stay outside the checkout**, for example the Datastar
  source in `/tmp/ref-datastar`. The only vendored file is the browser bundle
  the example serves, listed in [NOTICES.md](NOTICES.md).

## Checks

```sh
hirsel fmt .
hirsel test . --locked --test-timeout 300
hirsel laws check .
tools/check-packed
```

`tools/prepare-example` writes the example's generated files (the packed
archive, its manifest and lock, the embedded page and a copy of the reference
DOM model). They are ignored by git. Run it again after changing the package,
the page or `laws/dom.hirsel`.

The browser evidence needs the example running and a Playwright install:

```sh
PLAYWRIGHT=/path/to/project/with/playwright-core node examples/dispatch/evidence/browser.mjs
```

## Laws

A law is worth the real bug it alone catches. Expected bytes are written by
hand from the HTML standard or the Datastar SSE reference, never pasted from a
run. Documents are compared through [laws/dom.hirsel](laws/dom.hirsel), the one
reference DOM model, so add a case to an existing law before writing a new one.
Laws that need Runner serving live in the example, because a package has no
test-only dependencies.

## Releases

`.github/workflows/publish.yml` publishes from `refs/heads/main` by
`workflow_dispatch`. The toolchain in both workflows is pinned by version and
archive checksum. Commits carry no AI attribution.
