// Rich text written in the app's editor is stored as a small subset of HTML.
// Same file in the frontend: src/lib/richText.ts — keep the two in sync.
//
// Older text (and everything the AI writes) is plain text. A value counts as rich text only when it
// contains one of the allowed tags, so plain text such as "3 < 5" is never touched.

const ALLOWED_TAGS = new Set(['p', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'ul', 'ol', 'li', 'h3', 'h4', 'blockquote', 'div']);
const RENAMED_TAGS: Record<string, string> = { h1: 'h3', h2: 'h3', h5: 'h4', h6: 'h4', strike: 's', del: 's' };

const RICH_TEXT = /<\/?(p|br|b|strong|i|em|u|s|ul|ol|li|h[1-6]|blockquote|div)\b[^>]*>/i;
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g;
// Elements whose content must go too, not only the tags
const DANGEROUS_BLOCKS = /<(script|style|template|iframe|object|embed|textarea|title|svg|math)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const COMMENTS = /<!--[\s\S]*?-->/g;

export function isRichText(value: string | null | undefined): boolean {
  return !!value && RICH_TEXT.test(value);
}

const escapeStray = (text: string) => text.replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Keeps only the allowed tags, without any attribute, so nothing in it can run code or load anything.
// Plain text is returned unchanged.
export function sanitizeRichText(value: string): string {
  if (!isRichText(value)) return value;

  const source = value.replace(COMMENTS, '').replace(DANGEROUS_BLOCKS, '');
  let output = '';
  let last = 0;

  for (const match of source.matchAll(TAG)) {
    output += escapeStray(source.slice(last, match.index));
    last = match.index! + match[0].length;

    const lower = match[2].toLowerCase();
    const name = RENAMED_TAGS[lower] ?? lower;
    if (!ALLOWED_TAGS.has(name)) continue;
    if (name === 'br') output += '<br>';
    else output += match[1] ? `</${name}>` : `<${name}>`;
  }

  return (output + escapeStray(source.slice(last))).trim();
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

// The text without formatting: list items on their own lines, paragraphs separated.
// Used for the AI grader, for length limits and for short previews.
export function toPlainText(value: string | null | undefined): string {
  if (!value) return '';
  if (!isRichText(value)) return value;

  return value
    .replace(COMMENTS, '')
    .replace(DANGEROUS_BLOCKS, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<(ul|ol)\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '- ')
    .replace(/<\/(p|div|li|h[1-6]|blockquote|ul|ol)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (entity, code: string) => {
      if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? entity;
      const point = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
