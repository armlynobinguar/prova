// Turns one guide from docs/ into the HTML of its page. The guides are written to be read on GitHub too,
// so headings get the ids GitHub gives them and a link to #a-section works in both places.
import { Marked } from 'marked';

const escape = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The id GitHub gives a heading: lower case, spaces to dashes, punctuation gone, repeats numbered. */
export function slugs() {
  const seen = new Map();
  return (text) => {
    const base = text
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .replace(/\s/g, '-');
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}-${n}`;
  };
}

/** A token's words, without its markup. */
const plain = (tokens) =>
  tokens.map((t) => (t.tokens ? plain(t.tokens) : t.type === 'html' ? '' : (t.text ?? ''))).join('');

const decode = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

/**
 * @param {string} markdown
 * @param {{ link?: (href: string) => string, image?: (src: string) => string }} [o] where links and pictures lead
 * @returns {{ title: string, summary: string, html: string, headings: { id: string, text: string }[] }}
 */
export function render(markdown, { link = (href) => href, image = (src) => src } = {}) {
  const slug = slugs();
  const headings = [];
  let title = '';
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth }) {
        const text = decode(plain(tokens));
        const id = slug(text);
        const inner = this.parser.parseInline(tokens);
        if (depth === 1) return `<h1 tabindex="-1">${inner}</h1>\n`;
        if (depth === 2) headings.push({ id, text });
        return `<h${depth} id="${id}">${inner} <a class="anchor" href="#${id}" aria-label="Link to ${escape(text)}">#</a></h${depth}>\n`;
      },
      link({ href, tokens }) {
        return `<a href="${escape(link(href))}">${this.parser.parseInline(tokens)}</a>`;
      },
      image({ href, text }) {
        return `<img src="${escape(image(href))}" alt="${escape(text)}" loading="lazy" />`;
      },
      // The guides size some pictures with an <img> of their own.
      html({ text }) {
        return text
          .replace(/(<img[^>]*\ssrc=")([^"]+)"/g, (_, before, src) => `${before}${escape(image(src))}"`)
          .replace(/<img /g, '<img loading="lazy" ');
      },
      code({ text, lang }) {
        return `<div class="code"${lang ? ` data-lang="${escape(lang)}"` : ''}><pre tabindex="0"><code>${escape(text)}</code></pre></div>\n`;
      },
    },
  });
  const tokens = marked.lexer(markdown);
  const h1 = tokens.find((t) => t.type === 'heading' && t.depth === 1);
  if (h1) title = decode(plain(h1.tokens));
  const first = tokens.find((t) => t.type === 'paragraph');
  const summary = first ? decode(plain(first.tokens)).replace(/\s+/g, ' ').trim().replace(/:$/, '.') : '';
  // A wide table scrolls by itself, not the page.
  const html = marked
    .parser(tokens)
    .replace(/<table>/g, '<div class="table" tabindex="0"><table>')
    .replace(/<\/table>/g, '</table></div>');
  return { title, summary, html, headings };
}
