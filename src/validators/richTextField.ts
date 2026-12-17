import { z } from 'zod';
import { sanitizeRichText, toPlainText } from '../helpers/richText';

interface RichTextOptions {
  // What the field is called in error messages
  label: string;
  // Most characters of visible text (formatting does not count)
  max: number;
  // Message when it has no visible text; leave out for an optional field
  required?: string;
}

// A text field written with the rich text editor: cleaned of anything unsafe, limited by its visible length.
// Plain text passes through unchanged.
export function richTextField({ label, max, required }: RichTextOptions) {
  return z
    .string()
    .trim()
    .max(max * 10 + 2000, `${label} has too much formatting`)
    .transform(sanitizeRichText)
    .refine((value) => !required || toPlainText(value).trim().length > 0, required ?? '')
    .refine((value) => toPlainText(value).length <= max, `${label} must be at most ${max} characters`)
    // An editor left with only empty paragraphs counts as empty
    .transform((value) => (toPlainText(value).trim() ? value : ''));
}
