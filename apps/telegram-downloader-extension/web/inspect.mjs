// Serialized by chrome.scripting. Never return text, URLs or peer identifiers.
export function inspectView(client, expected, root = document) {
  if (root === globalThis.document && location.href !== expected) return null;
  const webA = client === "a";
  const selector = webA ? "#MiddleColumn [data-message-id]" : ".bubbles-inner .bubble[data-mid][data-peer-id]";
  const messages = new Set(), restricted = new Set();
  for (const node of root.querySelectorAll(selector)) {
    const id = webA ? node.dataset.messageId : node.dataset.mid;
    if (!id) continue;
    messages.add(id);
    if (node.closest(webA ? ".is-protected" : ".no-forwards")) restricted.add(id);
  }
  // Absence of restriction markers is not proof of permission.
  return { rendered: messages.size, restricted: restricted.size };
}
