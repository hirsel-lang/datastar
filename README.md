# hirsel.ai/datastar

Server-rendered live HTML for Hirsel: a renderer that turns any Place query into
[Datastar](https://data-star.dev) events over Server-Sent Events.

The server owns the state, the browser keeps a DOM, and no client kernel runs in
the page. A page built this way needs the Datastar script and nothing else from
Hirsel. Its dependency graph is `hirsel.ai/html`, `std`, `store` and `runner`.

## What it does

`datastar.renderer` plugs into a Runner managed HTTP subscription route
(`runner.HttpHandlerRoute.renderer`). Runner hands it each Batch of the query's
answer. It sends:

- **The first image, and every repair, as one event.** A complete Batch becomes
  one `datastar-patch-elements` event holding the whole region:
  `<div id="{region}">`, a value element `{region}-value` and one list
  `{region}-{slot}` per slot, rows in key order. Datastar morphs by id, so
  rows the Batch does not hold leave the DOM. A reconnecting browser needs no
  history: whatever it missed, the next complete replaces it.
- **Deltas as keyed patches.** A removed row is a `remove` event on its id. A
  changed row patches its own element. A new row goes after its predecessor in
  key order. The connection's image holds only slots and keys, never row values.
- **Stable element ids from row keys.** A row's id is
  `{region}-{slot}-{lowercase hex of its key}` (`datastar.row_id`). It does not
  change while the row lives, so focus, selection and in-progress input on a
  row survive patches around it.
- **A withdrawal when authority ends.** When the Caller's credential expires or
  is revoked, Runner sends `datastar.withdrawal`: the region with nothing in
  it and `data-withdrawn` set. Private HTML leaves the page.
- **Signals only as the reply to a command.** `datastar.signals_reply` answers the
  request that ran a command with one `datastar-patch-signals` event. Signals
  never travel on the subscription, so another caller's write cannot clear this
  browser's draft.

Markup comes from [`hirsel.ai/html`](https://github.com/hirsel-lang/html). Your
`draw` function writes each part's element with `datastar.div`, which opens a
`div` with the id the package derives and hands you html's attribute list and
content writer. html balances tags by construction, escapes each value for its
context by type, and builds Datastar expressions from static code and typed
values. A part `draw` leaves alone is an empty element that keeps its id. html
writes no CR or LF, so every fragment is one SSE `data:` line.

Runner enforces the route's allowance. A render that exceeds it is refused
before headers with `503 {"refused":"reset"}` on the first image, or ends the
stream on a later one, and the browser's reconnect starts from a complete.

## Rocket components

Define a record for the host props. Each `datastar.field` pairs a browser codec
with a typed getter on the record. Pass these fields to `datastar.component`.
Use the resulting component in both `declare` (its template) and `instance`
(its custom element). See [the complete component](examples/rocket/component.hirsel).

The eight codec constructors cover strings, finite binary64 numbers, booleans,
millisecond timestamps, typed JSON, arrays, shaped objects and literal choices.
A true boolean emits a present attribute. False omits it. The JSON codec refuses
a top-level null because upstream decodes it as an empty object.

Serve `module_reply(Runtime)` as `datastar-rocket.js` and
`module_reply(Registration)` as `register.js` in the same directory. Pass the
registration URL to `datastar.mount`. Both modules ship inside the package.
The registration module implements the package's `<template data-rocket:tag-name>`
syntax through the upstream `rocket(tag, options)` API. It exposes decoded props
as `$$props` and leaves other `$$` signals to the component. Choose open or
closed shadow DOM, or light DOM. Morph ownership can cover the host, its
children, or neither. Set `ignore_morph` on both versions of a DOM node to
preserve it through a morph. A `Root` signal binding emits `__root`.

## Route and command constructors

- `datastar.page(path, id, key, open, render_batch, allowance, steps)` builds a managed
  `GET` `runner.HttpHandlerRoute` for one live Datastar region, wiring its subscription key
  and `datastar.renderer`.
- `datastar.command(path, key, handler)` builds a managed `POST` `runner.HttpHandlerRoute`
  for one Datastar command, wiring its call key and request bounds.
- `datastar.run(req, context, key, want, deadline_ms, reply)` reads `Idempotency-Key`,
  encodes `want`, calls the recovered command, decodes `Result[R, E]` into
  `Result[R, datastar.CommandError[E]]`, and answers with one `datastar-patch-signals`
  response.

See [examples/dispatch/board.hirsel](examples/dispatch/board.hirsel) for all three in use.

## One-shot HTTP responses

`elements_reply(status, options, body)` accepts a typed HTML writer.
`patch_options()` selects outer morphing by ID. Set a checked selector for
inner, before, after, append, prepend or remove. Options also carry the
namespace, view transition and transition selector. `signals_reply(status,
signals, only_if_missing)` sends one signal patch. Both return a finite
`text/event-stream` response with `Cache-Control: no-store`.

## Example

A board row: a ticket with a click handler, a selected class and its title.

```hirsel
const TICKET: html.Name = option.unwrap(html.name("ticket"))

const CLICK: html.Name = option.unwrap(html.name("click"))

const SELECTED: html.Name = option.unwrap(html.name("selected"))

fn draw(part: datastar.Part, mut el: datastar.Element) {
    match part {
        Value(_) => {},
        Row(value, ..) => {
            let codec: std.codec.Codec[Ticket] = std.codec.of()
            let ticket = result.unwrap(std.codec.decode(codec, value))
            datastar.div(mut el, scoped fn(mut a: html.Attrs) {
                html.class(mut a, "ticket")
                html.data_u64(mut a, TICKET, ticket.id)
                datastar.on(mut a, CLICK, scoped fn(mut e: html.Expr) {
                    html.js(mut e, b"$_sel = ")
                    html.js_u64(mut e, ticket.id)
                })
                datastar.ds_key(mut a, Class, SELECTED, Local, scoped fn(mut e: html.Expr) {
                    html.js(mut e, b"$_sel == ")
                    html.js_u64(mut e, ticket.id)
                })
            }, scoped fn(mut c: html.Writer) {
                html.strong(mut c, html.plain, scoped fn(mut t: html.Writer) {
                    html.text(mut t, "#")
                    html.text_u64(mut t, ticket.id)
                    html.text(mut t, " ")
                    html.text(mut t, ticket.title)
                })
            })
        },
    }
}

fn render(batch: runner.HttpRenderBatch, previous: Bytes) -> runner.HttpRendered {
    datastar.render("board", 1, batch, previous, draw)
}

// Managed route for GET /board:
//   datastar.page("/board", "board", board_key(), open_board, render, 1048576, runner.DEFAULT_STEPS)
```

Ticket 17 titled `Fix <login>` becomes one line of the event:

```html
<div id="board-0-{hex of the key}" class="ticket" data-ticket="17" data-on:click="$_sel = 17" data-class:selected="$_sel == 17"><strong>#17 Fix &lt;login&gt;</strong></div>
```

The page holds the region and opens the stream:

```html
<script type="module" src="/datastar.js"></script>
<div data-init="@get('/board', {retry: 'always'})"></div>
<div id="board"></div>
```

`retry: 'always'` makes Datastar reconnect after any end of the stream, which is
what lets a reset or a dropped link repair itself.

## The dispatch board

[examples/dispatch](examples/dispatch) is a complete application: a dispatcher
creates, assigns and deletes tickets while technicians watch their own work in
other browsers.

```sh
hirsel build examples/dispatch --frozen -o board --grant Clock --grant Random --grant Tasks \
    --grant Stderr --grant Telemetry --grant 'Net=Listen 127.0.0.1/32 8787-8787'
./board
```

The repository is a workspace: the examples and `tools/embed` are members that
bind this checkout's `hirsel.ai/datastar` by path.

Open `http://127.0.0.1:8787/?as=dispatcher` in one browser and
`http://127.0.0.1:8787/?as=tech-1` in another. `?ttl=5000` gives a credential
that expires after five seconds. The sign-in is a demo: the token is the role
name.

It shows the parts an application has to get right:

- **Restricted Callers.** A technician's query covers only their own range of
  the `assigned` table. Tickets assigned to someone else are in neither their
  DOM nor the bytes of their stream.
- **Local state that the server does not own.** The selected ticket and the
  note being typed are Datastar signals with a `_` prefix. Board patches never
  touch them. Only the reply to the command that saved a note clears the draft.
- **Commands.** Each `@post` starts its own Runner stream at position zero.
  A retry uses the same `Idempotency-Key`. A malformed form returns field
  errors before calling Runner. The Unassign action explicitly clears a
  ticket's technician.
- **Other reads on the same page.** A button reads `/summary` with a plain
  `fetch` and gets JSON from the same Place. `?shift=<url>` calls a service
  that is not Hirsel.

## Laws

`hirsel test . --all --frozen --grant Fs` runs the package laws in
[laws/render.hirsel](laws/render.hirsel) and [laws/rocket.hirsel](laws/rocket.hirsel):

- Signal text stays inside its JSON string, against bytes written by hand from
  the Datastar SSE reference.
- Folding: a complete followed by deltas (inserts out of key order, changes,
  deletes, a delete of a row never held) produces the same document as a fresh
  complete of the final rows, and leaves an image that places the next delta
  the same way.

Escaping is html's and is proved by html's laws. Documents are computed by one
reference DOM model,
[examples/dispatch/laws/dom.hirsel](examples/dispatch/laws/dom.hirsel), which reads only the wire.

`hirsel test examples/dispatch --all --frozen --grant Clock --grant Random --grant Tasks --grant Stderr
--grant Telemetry --grant Net --grant Fs` runs the laws that need a served board, in
[examples/dispatch/laws/served.hirsel](examples/dispatch/laws/served.hirsel):

- A board over its route's allowance is refused before headers.
- A technician who disconnects, misses an insert and then a delete of a ticket
  they held, reconnects to the right document.
- An invalid assignment reports the affected fields and preserves the
  ticket and its technician index. An explicit unassign clears the technician
  on the ticket and removes it from that technician's view.

The example binds the package with an empty authority ceiling, so a Datastar
export that reached any authority would not compile.

`tools/embed` writes `assets.hirsel` and `examples/dispatch/assets.hirsel` from
the files under `web/` and `examples/dispatch/web/`; run `hirsel run tools/embed
--frozen` after changing one. A law in each package fails when they differ.

[examples/dispatch/evidence/browser.mjs](examples/dispatch/evidence/browser.mjs)
drives two real browsers through the board with Playwright: collaboration,
restricted disclosure in the DOM and in the raw stream bytes, repair after a cut
link, the unsent draft, slow delivery and credential expiry.

[examples/rocket/browser.mjs](examples/rocket/browser.mjs) takes the URL that the
built example (`hirsel build examples/rocket --frozen -o rocket --grant Clock --grant Stderr
--grant Stdout --grant Tasks --grant 'Net=Listen 127.0.0.1/32 0-65535'`) prints, with
`PLAYWRIGHT` pointing to a project containing `playwright-core`. Set `CHROMIUM` to use a
sandboxed system Chrome. It checks all eight prop types, two canvas bitmaps, a local signal, a root
binding and both one-shot responses in Chromium.

## Toolchain

The workflows run every check offline on the Direct engine with the pinned
bootstrap seed from the shared `hirsel-lang/.github` actions.

## License

MIT. See [LICENSE](LICENSE) and [NOTICES.md](NOTICES.md).
