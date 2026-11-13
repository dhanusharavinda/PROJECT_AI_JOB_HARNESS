"use client";

import { useEffect } from "react";

const punctuation = /[\t ]*\u2014[\t ]*/g;
const attributes = ["title", "placeholder", "aria-label", "alt"];
const skip = "script,style,textarea,[contenteditable]:not([contenteditable=false])";

function isHydrated(node: Node) {
  // React attaches a host fiber to elements it owns, including elements inside
  // lazily hydrated boundaries. Leave their server markup alone until then.
  return Object.keys(node).some(key => key.startsWith("__reactFiber$"));
}

export function LocallyNormalizedCopy() {
  useEffect(() => {
    function clean(node: Node) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (!node.parentElement || node.parentElement.closest(skip) || !node.nodeValue?.includes("\u2014")
          || !(isHydrated(node) || isHydrated(node.parentElement))) return;
        node.nodeValue = node.nodeValue.replace(punctuation, " - ");
      }
      if (!(node instanceof Element) || node.closest(skip) || !isHydrated(node)) return;
      for (const attribute of attributes) {
        const value = node.getAttribute(attribute);
        if (value?.includes("\u2014")) node.setAttribute(attribute, value.replace(punctuation, " - "));
      }
    }

    function scan(root: Node) {
      clean(root);
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) clean(walker.currentNode);
    }

    const initialScan = window.setTimeout(() => scan(document.body), 300);
    const observer = new MutationObserver(records => {
      for (const record of records) {
        if (record.type === "childList") {
          for (const node of record.addedNodes) scan(node);
        } else {
          clean(record.target);
        }
      }
    });
    observer.observe(document.body, {
      subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: attributes,
    });
    return () => { window.clearTimeout(initialScan); observer.disconnect(); };
  }, []);
  return null;
}
