import { expect, test } from "bun:test";
import { htmlToText } from "../src/lib/components/mail/html-to-text.ts";

test("plain text extraction preserves blocks and excludes active content", () => {
  const savedDocument = globalThis.document;
  const savedNode = globalThis.Node;
  const savedElement = globalThis.Element;
  class Element {
    nodeType = 1;
    constructor(localName, ...childNodes) { this.localName = localName; this.childNodes = childNodes; }
  }
  const text = (value) => ({ nodeType: 3, textContent: value });
  const content = {
    nodeType: 11,
    childNodes: [
      new Element("p", text("Hello"), new Element("br"), text("world")),
      new Element("style", text("hidden CSS")),
      new Element("script", text("hidden script")),
      new Element("div", text("Next paragraph")),
    ],
  };
  try {
    globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1, DOCUMENT_FRAGMENT_NODE: 11 };
    globalThis.Element = Element;
    globalThis.document = { createElement: () => ({ content }) };
    expect(htmlToText("<p>ignored by test fixture</p>")).toBe("Hello\nworld\nNext paragraph");
  } finally {
    globalThis.document = savedDocument;
    globalThis.Node = savedNode;
    globalThis.Element = savedElement;
  }
});
