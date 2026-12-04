import { describe, expect, it } from "vitest";
import { containsQuote, htmlToText, normalize } from "@/lib/text";

const html = `<html><head><script>var x = "Send email on your behalf";</script><style>.a{}</style></head>
<body><h3>Sensitive scopes</h3><table><tr><td><code>https://www.googleapis.com/auth/gmail.send</code></td>
<td>Send email on your behalf.</td></tr></table><p>It can&rsquo;t be changed &amp; it&#39;s   <em>final</em>.</p></body></html>`;

describe("text normalisation", () => {
  it("strips scripts/styles and decodes entities", () => {
    const t = htmlToText(html);
    expect(t).not.toContain("var x");
    expect(t).toContain("It can't be changed & it's");
  });
  it("normalises quotes, dashes, emphasis and whitespace", () => {
    expect(normalize("It can’t  be —  *changed* .")).toBe("it can't be - changed.");
  });
  it("finds a verbatim quote across tags and spacing", () => {
    expect(containsQuote(html, "https://www.googleapis.com/auth/gmail.send Send email on your behalf.")).toBe(true);
    expect(containsQuote(html, "It can't be changed & it's final.")).toBe(true);
  });
  it("rejects altered quotes, text only inside <script>, and empty quotes", () => {
    expect(containsQuote(html, "Send email on behalf of anyone.")).toBe(false);
    expect(containsQuote(html, "var x =")).toBe(false);
    expect(containsQuote(html, "Restricted scopes")).toBe(false);
    expect(containsQuote(html, "   ")).toBe(false);
  });
});
