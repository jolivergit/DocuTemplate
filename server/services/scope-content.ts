import { Parser } from "htmlparser2";
import { AccessError } from "../workspace-context";

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const allowed = new Set("p div span h1 h2 h3 h4 h5 h6 ul ol li strong b em i u s strike blockquote br hr code pre a".split(" "));
const blocked = new Set("script style iframe object embed svg math template".split(" "));
const styleProperties = new Set(["font-family", "font-size", "font-weight", "font-style", "text-decoration", "text-align", "color", "background-color", "margin-left"]);

/** Allow only formatting understood by our rich-text pipeline, never executable markup. */
export function sanitizeScopeHtml(input: string): string {
  let output = "", hidden = 0;
  const parser = new Parser({
    onopentag(name, attrs) {
      if (blocked.has(name)) { hidden++; return; }
      if (hidden || !allowed.has(name)) return;
      let attributes = "";
      const style = (attrs.style || "").split(";").map(part => {
        const colon = part.indexOf(":");
        const property = part.slice(0, colon).trim().toLowerCase(), value = part.slice(colon + 1).trim();
        return colon > 0 && styleProperties.has(property) && /^[\w\s#.,%()'"+-]+$/.test(value) &&
          !/url|expression|javascript|import/i.test(value) ? `${property}:${value}` : "";
      }).filter(Boolean).join(";");
      if (style) attributes += ` style="${escape(style)}"`;
      if (name === "a" && /^(https?:\/\/|mailto:)/i.test(attrs.href || "")) attributes += ` href="${escape(attrs.href)}"`;
      output += `<${name}${attributes}>`;
    },
    ontext(text) { if (!hidden) output += escape(text); },
    onclosetag(name) {
      if (blocked.has(name)) { hidden = Math.max(0, hidden - 1); return; }
      if (!hidden && allowed.has(name) && name !== "br" && name !== "hr") output += `</${name}>`;
    },
  }, { decodeEntities: true });
  parser.write(input); parser.end();
  let visible = "";
  const reader = new Parser({ ontext: text => { visible += text; } }, { decodeEntities: true });
  reader.write(output); reader.end();
  if (!visible.trim()) throw new AccessError("Enter scope wording or explicitly choose no narrative.", 400);
  return output;
}
