(function (root) {
  "use strict";
  function unique(doc, selector, target) {
    try {
      if (root.ZapperRules) root.ZapperRules.selector(selector);
      const found = doc.querySelectorAll(selector);
      return found.length === 1 && found[0] === target;
    } catch { return false; }
  }
  function stable(value) {
    return value.length <= 80 && !/\d{5,}|[a-f\d]{10,}|^(css|jsx|sc)-[\w\d]{5,}|^(hover|focus|active|selected|is-|has-)/i.test(value);
  }
  function selectorFor(element) {
    const doc = element.ownerDocument;
    if (!element || element === doc.documentElement || element === doc.body || element.getRootNode() !== doc) throw new Error("Select an element within the page, or select the shadow component itself.");
    const escape = root.CSS.escape;
    function candidates(node) {
      const tag = escape(node.localName);
      const result = [];
      if (node.id && stable(node.id)) result.push(`#${escape(node.id)}`);
      for (const attribute of ["data-testid", "data-test", "data-qa", "aria-label", "name"]) {
        const value = node.getAttribute(attribute);
        if (value && value.length < 120) result.push(`${tag}[${attribute}="${escape(value)}"]`);
      }
      const classes = [...node.classList].filter(stable).slice(0, 5);
      if (classes.length) {
        result.push(tag + classes.map(value => `.${escape(value)}`).join(""));
        for (const value of classes) result.push(`${tag}.${escape(value)}`);
      }
      // An otherwise anonymous tag needs structural context: a currently unique
      // bare div or span is likely to target something else on the next page.
      if (!["div", "span", "p", "a", "button", "img", "section", "article", "li"].includes(node.localName)) result.push(tag);
      return result;
    }
    for (const candidate of candidates(element)) if (unique(doc, candidate, element)) return candidate;
    const parts = [];
    let node = element;
    while (node && node !== doc.documentElement) {
      const tag = escape(node.localName);
      const siblings = node.parentElement ? [...node.parentElement.children].filter(sibling => sibling.localName === node.localName) : [node];
      const part = tag + (siblings.length > 1 ? `:nth-of-type(${siblings.indexOf(node) + 1})` : "");
      parts.unshift(part);
      const parent = node.parentElement;
      if (parent) {
        for (const anchor of candidates(parent)) {
          const candidate = `${anchor} > ${parts.join(" > ")}`;
          if (unique(doc, candidate, element)) return candidate;
        }
      }
      const candidate = parts.join(" > ");
      if (parts.length > 1 && unique(doc, candidate, element)) return candidate;
      node = parent;
    }
    const fallback = `html > ${parts.join(" > ")}`;
    if (unique(doc, fallback, element)) return fallback;
    throw new Error("Couldn't build a selector for this element.");
  }
  root.ZapperSelector = { selectorFor };
})(globalThis);
