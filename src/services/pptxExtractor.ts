import { inflateRawSync } from 'zlib';

// Text from a PowerPoint (.pptx) file. A .pptx is a zip archive of XML files: each slide is
// ppt/slides/slideN.xml and its speaker notes ppt/notesSlides/notesSlideN.xml. The text sits in <a:t> tags.
// Old binary .ppt files are not supported — they have to be saved as .pptx first.

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

class InvalidPptxError extends Error {}

// Reads the zip's table of contents and returns the files whose names match `wanted`
function readZipEntries(zip: Buffer, wanted: (name: string) => boolean): Map<string, Buffer> {
  // The end-of-central-directory record sits in the last 64KB (its comment can be up to 65535 bytes)
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) {
    if (zip.readUInt32LE(i) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) throw new InvalidPptxError('Not a zip archive');

  const entryCount = zip.readUInt16LE(eocd + 10);
  let offset = zip.readUInt32LE(eocd + 16);
  const files = new Map<string, Buffer>();

  for (let i = 0; i < entryCount; i++) {
    if (zip.readUInt32LE(offset) !== CENTRAL_SIGNATURE) throw new InvalidPptxError('Broken zip directory');

    const method = zip.readUInt16LE(offset + 10);
    const compressedSize = zip.readUInt32LE(offset + 20);
    const nameLength = zip.readUInt16LE(offset + 28);
    const extraLength = zip.readUInt16LE(offset + 30);
    const commentLength = zip.readUInt16LE(offset + 32);
    const localOffset = zip.readUInt32LE(offset + 42);
    const name = zip.toString('utf8', offset + 46, offset + 46 + nameLength);

    if (wanted(name)) {
      if (zip.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) throw new InvalidPptxError('Broken zip entry');

      const dataStart = localOffset + 30 + zip.readUInt16LE(localOffset + 26) + zip.readUInt16LE(localOffset + 28);
      const data = zip.subarray(dataStart, dataStart + compressedSize);

      // 0 = stored as is, 8 = deflate. Office uses nothing else.
      if (method === 0) files.set(name, data);
      else if (method === 8) files.set(name, inflateRawSync(data));
      else throw new InvalidPptxError(`Unsupported zip compression ${method}`);
    }

    offset += 46 + nameLength + extraLength + commentLength;
  }

  return files;
}

const decodeXml = (text: string) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, '&');

// One line per paragraph (<a:p>), the runs of text (<a:t>) inside it joined together
function xmlToText(xml: string): string {
  const paragraphs = xml.match(/<a:p[\s>][\s\S]*?<\/a:p>/g) ?? [];

  return paragraphs
    .map((paragraph) =>
      [...paragraph.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((match) => decodeXml(match[1])).join('')
    )
    .filter((line) => line.trim())
    .join('\n');
}

const slideNumber = (name: string) => Number(/(\d+)\.xml$/.exec(name)?.[1] ?? 0);

export function extractPptxText(file: Buffer): string {
  const slidePattern = /^ppt\/slides\/slide\d+\.xml$/;
  const notesPattern = /^ppt\/notesSlides\/notesSlide\d+\.xml$/;

  const entries = readZipEntries(file, (name) => slidePattern.test(name) || notesPattern.test(name));

  const textOf = (pattern: RegExp) =>
    new Map(
      [...entries]
        .filter(([name]) => pattern.test(name))
        .map(([name, data]) => [slideNumber(name), xmlToText(data.toString('utf8'))])
    );

  const slides = textOf(slidePattern);
  const notes = textOf(notesPattern);

  // Slides in presentation order, each followed by its speaker notes (often where the real explanation is)
  return [...slides.keys()]
    .sort((a, b) => a - b)
    .map((number) => [slides.get(number), notes.get(number)].filter(Boolean).join('\n'))
    .filter((text) => text.trim())
    .join('\n\n');
}
