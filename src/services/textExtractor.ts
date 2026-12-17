import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import { extractPptxText } from './pptxExtractor';

async function extractPdf(data: Buffer): Promise<string> {
  const parser = new PDFParse({ data });
  try {
    const result = await parser.getText();
    return result.text;
  } finally {
    await parser.destroy();
  }
}

async function extractDocx(data: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({ buffer: data });
  return result.value;
}

// File → plain text. Add a new format here and in ALLOWED_FILE_TYPES (middleware/upload.ts).
// ext: the file's extension, e.g. ".pdf"
export async function extractText(data: Buffer, ext: string): Promise<string> {
  const raw =
    ext === '.pdf' ? await extractPdf(data) : ext === '.pptx' ? extractPptxText(data) : await extractDocx(data);

  return raw
    .replace(/\u0000/g, '') // Postgres text columns reject null bytes
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
