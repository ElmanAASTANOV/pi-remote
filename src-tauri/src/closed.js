// Runs first in every frame of Pi Remote, before anything an app from the Store brings. See closed.rs.
(() => {
  const { apply, defineProperty, getOwnPropertyDescriptor, ownKeys } = Reflect
  const fix = (on, name, how) => { try { defineProperty(on, name, { configurable: false, enumerable: true, ...how }) } catch {} }
  const gone = (on, name) => {
    try { delete on[name] } catch {}
    fix(on, name, { value: undefined, writable: false })
  }

  // WebRTC goes around the policy, and WebKit does not know the word that forbids it. Pi Remote itself needs none.
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'RTCIceTransport', 'WebTransport']) gone(window, name)
  if (window === window.top) return

  // Android and Windows give each frame the way to call the app. The app refuses such calls, but why offer it.
  for (const name of ['ipc', '__TAURI__', '__TAURI_INTERNALS__']) gone(window, name)

  // <link rel="dns-prefetch"> looks up a name although the policy forbids each connection, and a name can carry data out.
  // So no link here gets to be more than a stylesheet. The policy stops elements made from text, and closed.rs looks at the
  // files of the app. What is left are the ways below. Each reads a value once, so that it can't change after the look.
  const text = String, lower = String.prototype.toLowerCase
  const isRel = (name) => apply(lower, name, []) === 'rel'
  const isFine = (value) => value === 'stylesheet' || value === ''
  const getter = (on, name) => getOwnPropertyDescriptor(on, name)?.get
  const rel = getOwnPropertyDescriptor(HTMLLinkElement.prototype, 'rel')
  const isLink = (node) => { try { apply(rel.get, node, []); return true } catch { return false } }
  const nameOf = getter(Attr.prototype, 'localName'), valueOf = getter(Attr.prototype, 'value')
  /** An attribute that would make something else of a link. */
  const isBad = (attribute) => { try { return isRel(apply(nameOf, attribute, [])) && !isFine(apply(valueOf, attribute, [])) } catch { return false } }

  fix(HTMLLinkElement.prototype, 'rel', { get: rel.get, set(value) { value = text(value); if (isFine(value)) apply(rel.set, this, [value]) } })
  gone(HTMLLinkElement.prototype, 'relList')
  const wrap = (on, name, make) => { const old = on[name]; if (old) fix(on, name, { value: make(old), writable: false }) }
  wrap(Element.prototype, 'setAttribute', (old) => function setAttribute(name, value) {
    name = text(name); value = text(value)
    if (!(isRel(name) && isLink(this) && !isFine(value))) apply(old, this, [name, value])
  })
  wrap(Element.prototype, 'setAttributeNS', (old) => function setAttributeNS(space, name, value) {
    space = space == null ? null : text(space); name = text(name); value = text(value)
    if (!(isRel(name) && isLink(this) && !isFine(value))) apply(old, this, [space, name, value])
  })
  for (const [on, name] of [[Element.prototype, 'setAttributeNode'], [Element.prototype, 'setAttributeNodeNS'], [NamedNodeMap.prototype, 'setNamedItem'], [NamedNodeMap.prototype, 'setNamedItemNS']])
    wrap(on, name, (old) => function (attribute) { return isBad(attribute) ? null : apply(old, this, [attribute]) })
  // The same attribute again, once it hangs on a link.
  for (const [on, name] of [[Attr.prototype, 'value'], [Node.prototype, 'nodeValue'], [Node.prototype, 'textContent']]) {
    const old = getOwnPropertyDescriptor(on, name)
    fix(on, name, { get: old.get, set(value) {
      let mine = null
      try { mine = apply(nameOf, this, []) } catch {}
      if (mine === null) return apply(old.set, this, [value])
      value = value == null ? '' : text(value)
      if (!isRel(mine) || isFine(value)) apply(old.set, this, [value])
    } })
  }

  // Ways to make elements out of text or of other elements that the policy does not know, or not on every system.
  gone(window, 'XSLTProcessor')
  gone(window, 'Sanitizer')
  for (const on of [Element.prototype, ShadowRoot.prototype, Document.prototype, Document, Range.prototype, DocumentFragment.prototype])
    for (const name of ownKeys(on)) if (typeof name === 'string' && /HTML/.test(name) && !['innerHTML', 'outerHTML', 'getHTML'].includes(name)) gone(on, name)
  // It could insert HTML. Only copying what is marked is left, and the system wants a click for that.
  wrap(Document.prototype, 'execCommand', (old) => function execCommand(name) { return apply(lower, text(name), []) === 'copy' && apply(old, this, ['copy']) })
  gone(Document.prototype, 'write')
  gone(Document.prototype, 'writeln')
  gone(Range.prototype, 'createContextualFragment')
  gone(window, 'DOMParser')
  // Reading them is harmless.
  for (const [on, name] of [[Element.prototype, 'innerHTML'], [Element.prototype, 'outerHTML'], [ShadowRoot.prototype, 'innerHTML'], [HTMLIFrameElement.prototype, 'srcdoc']]) {
    const old = getOwnPropertyDescriptor(on, name)
    if (old) fix(on, name, { get: old.get, set() { throw new TypeError('An app from the Store makes its elements with createElement, not from text') } })
  }
})()
