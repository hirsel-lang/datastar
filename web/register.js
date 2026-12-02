import { attribute, rocket } from './datastar-rocket.js'

function codec(registry, spec) {
  if (typeof spec === 'string') {
    switch (spec) {
      case 'string': case 'number': case 'bool': case 'date': case 'json':
        return registry[spec]
    }
  } else if (Array.isArray(spec)) {
    const [kind, ...args] = spec
    switch (kind) {
      case 'array': return registry.array(codec(registry, args[0]))
      case 'object': return registry.object(fields(registry, args[0]))
      case 'oneOf': return registry.oneOf(...args)
    }
  }
  throw new TypeError('Unknown Rocket prop codec')
}

function fields(registry, shape) {
  return Object.fromEntries(Object.entries(shape).map(([key, spec]) => [key, codec(registry, spec)]))
}

// Register through Datastar so declarations arriving in a patch work too.
attribute({
  name: 'rocket',
  requirement: 'must',
  apply({ el, rawKey, value }) {
    if (!(el instanceof HTMLTemplateElement)) throw new TypeError('Expected a Rocket template')
    const { mode, ignoredByMorph, props } = JSON.parse(value)
    rocket(rawKey.slice('rocket:'.length), {
      mode,
      ignoredByMorph,
      props: registry => fields(registry, props),
      setup({ $$, props, observeProps }) {
        $$.props = { ...props }
        observeProps(next => { $$.props = { ...next } })
      },
      renderOnPropChange: false,
      render: ({ html }) => html`${document.importNode(el.content, true)}`,
    })
  },
})
