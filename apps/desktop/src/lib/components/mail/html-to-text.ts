import { emailLinkUrl } from "../../email-links";

// A template keeps email markup inert: no scripts run and remote resources are not loaded.
export function htmlToText(html: string, preserveLinks = false): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  const blocks = new Set(["address", "article", "blockquote", "div", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "li", "p", "pre", "section", "table", "tr"]);
  const ignored = new Set(["head", "script", "style", "template", "svg", "math", "iframe", "object"]);
  let text = "";

  function visit(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent ?? "";
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
    const tag = node instanceof Element ? node.localName : "";
    if (ignored.has(tag)) return;
    if (tag === "br") {
      text += "\n";
      return;
    }
    if (blocks.has(tag) && text && !text.endsWith("\n")) text += "\n";
    const start = text.length;
    for (const child of node.childNodes) visit(child);
    if (preserveLinks && tag === "a" && node instanceof Element) {
      const url = emailLinkUrl(node.getAttribute("href"));
      if (url && emailLinkUrl(text.slice(start)) !== url) text += " (" + url + ")";
    }
    if (blocks.has(tag) && text && !text.endsWith("\n")) text += "\n";
  }

  visit(template.content);
  return text.replace(/\n{3,}/g, "\n\n").trim();
}
