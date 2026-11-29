// Tiny DOM helpers. Everything is built with textContent, never innerHTML, so text from the server
// or the AI model can never be interpreted as markup.

export const $ = (id) => document.getElementById(id);

/** Creates an element with optional text and class. */
export function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
