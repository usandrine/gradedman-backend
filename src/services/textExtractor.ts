import fs from 'fs/promises';
import path from 'path';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import { extractPptxText } from './pptxExtractor';

async function extractPdf(filePath: string): Promise<string> {
  const parser = new PDFParse({ data: await fs.readFile(filePath) });
  try {
    const result = await parser.getText();
    return result.text;
  } finally {
    await parser.destroy();
  }
}

async function extractDocx(filePath: string): Promise<string> {
  const result = await mammoth.extractRawText({ path: filePath });
  return result.value;
}

// File → plain text. Add a new format here and in ALLOWED_FILE_TYPES (middleware/upload.ts).
export async function extractText(filePath: string): Promise<string> {
  const ext = path.extname(filePath).toLowerCase();

  const raw =
    ext === '.pdf'
      ? await extractPdf(filePath)
      : ext === '.pptx'
        ? extractPptxText(await fs.readFile(filePath))
        : await extractDocx(filePath);

  return raw
    .replace(/\u0000/g, '') // Postgres text columns reject null bytes
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
