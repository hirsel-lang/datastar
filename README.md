# hirsel.ai/datastar

Server-rendered live HTML for Hirsel: a renderer that turns any Place query into
[Datastar](https://data-star.dev) events over Server-Sent Events.

The server owns the state, the browser keeps a DOM, and no client kernel runs in
the page. A page built this way needs the Datastar script and nothing else from
Hirsel. Its dependency graph is `std`, `store` and `runner`.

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
- **Signals only as the reply to a command.** `datastar.reply` answers the
  request that ran a command with one `datastar-patch-signals` event. Signals
  never travel on the subscription, so another caller's write cannot clear this
  browser's draft.

Escaping belongs to the package. You never write markup: `datastar.Html` takes
element and attribute names, which are checked, and attribute values and text,
which are escaped. There is no raw entry. `script`, `style`, `template` and
similar elements are refused, as is an `id` on a row's root.

Runner enforces the route's allowance. A render that exceeds it is refused
before headers with `503 {"refused":"reset"}` on the first image, or ends the
stream on a later one, and the browser's reconnect starts from a complete.

## Example

```hirsel
fn draw(part: datastar.Part, mut h: datastar.Html) {
    match part {
        Value(_) => {},
        Row(value, ..) => {
            let codec: std.codec.Codec[Ticket] = std.codec.of()
            let ticket = result.unwrap(std.codec.decode(codec, value))
            datastar.attr(mut h, "class", "ticket")
            datastar.open(mut h, "strong")
            datastar.text(mut h, ticket.title)
            datastar.close(mut h)
        },
    }
}

fn render(batch: runner.HttpRenderBatch, previous: Bytes) -> runner.HttpRendered {
    datastar.render("board", 1, batch, previous, draw)
}

// In the managed route for GET /board:
//   renderer: Some(datastar.renderer("board", render, 1048576, runner.DEFAULT_STEPS))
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
tools/prepare-example
cd examples/dispatch
hirsel run . --locked --grant Clock --grant Random --grant Tasks \
    --grant 'Net=Listen 127.0.0.1/32 8787-8787'
```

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
- **Commands.** Each `@post` carries an `Idempotency-Key` naming a Runner
  stream and position, so a retried request runs once.
- **Other reads on the same page.** A button reads `/summary` with a plain
  `fetch` and gets JSON from the same Place. `?shift=<url>` calls a service
  that is not Hirsel.

## Laws

`hirsel test . --locked --test-timeout 300` runs the package laws in
[laws/render.hirsel](laws/render.hirsel):

- Escaping, against bytes written by hand from the HTML standard: row data in
  text and in attributes, and signal text inside its JSON string.
- Folding: a complete followed by deltas (inserts out of key order, changes,
  deletes, a delete of a row never held) produces the same document as a fresh
  complete of the final rows, and leaves an image that places the next delta
  the same way.

Documents are computed by one reference DOM model,
[laws/dom.hirsel](laws/dom.hirsel), which reads only the wire.

`tools/check-packed` packs the checkout and runs the laws that need a served
board, in [examples/dispatch/laws/served.hirsel](examples/dispatch/laws/served.hirsel):

- A board over its route's allowance is refused before headers.
- A technician who disconnects, misses an insert and then a delete of a ticket
  they held, reconnects to the right document.

It then checks the dependency graph and that the package reaches no authority.

[examples/dispatch/evidence/browser.mjs](examples/dispatch/evidence/browser.mjs)
drives two real browsers through the board with Playwright: collaboration,
restricted disclosure in the DOM and in the raw stream bytes, repair after a cut
link, the unsent draft, slow delivery and credential expiry.

## Toolchain

The package needs Runner's managed HTTP renderer, which is on Hirsel main from
`9e322a54`. It was qualified against a driver built from main at `d3cb9685`.
The workflows pin the latest release whose checksum can be verified,
`v0.4.1-pre`, which predates the renderer. They go green with the first release
that contains it.

## License

MIT. See [LICENSE](LICENSE) and [NOTICES.md](NOTICES.md).
