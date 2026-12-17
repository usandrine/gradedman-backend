import { createHash } from 'crypto';
import { env } from '../config/env';

// Original files live on Cloudinary: Render's disk is wiped on every deploy.
// Called over its HTTPS API directly — signing a request is a few lines, no SDK needed.

interface CloudinaryConfig {
  apiKey: string;
  apiSecret: string;
  cloudName: string;
}

const config: CloudinaryConfig | null = (() => {
  const match = env.CLOUDINARY_URL?.match(/^cloudinary:\/\/([^:]+):([^@]+)@(.+)$/);
  return match ? { apiKey: match[1], apiSecret: match[2], cloudName: match[3] } : null;
})();

export const isFileStorageEnabled = () => config !== null;

// PDFs are stored as images, so Cloudinary can turn each page into a picture.
// Word and PowerPoint files are stored as they are ("raw").
export type ResourceType = 'image' | 'raw';

const FOLDER = 'gradedman/materials';

// Cloudinary's signature: the parameters sorted by name, joined, followed by the secret, hashed with SHA-1
function sign(params: Record<string, string>, secret: string) {
  const payload = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  return createHash('sha1').update(payload + secret).digest('hex');
}

async function call(path: string, params: Record<string, string>, file?: { data: Buffer; name: string }) {
  if (!config) throw new Error('File storage is not configured (CLOUDINARY_URL)');

  const signed = { ...params, timestamp: String(Math.floor(Date.now() / 1000)) };
  const form = new FormData();
  for (const [key, value] of Object.entries(signed)) form.append(key, value);
  form.append('api_key', config.apiKey);
  form.append('signature', sign(signed, config.apiSecret));
  if (file) form.append('file', new Blob([new Uint8Array(file.data)]), file.name);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${config.cloudName}/${path}`, {
    method: 'POST',
    body: form,
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, any>;

  if (!response.ok) {
    throw new Error(`Cloudinary ${path} failed (${response.status}): ${body.error?.message ?? 'unknown error'}`);
  }
  return body;
}

export interface StoredFile {
  url: string;
  publicId: string;
  resourceType: ResourceType;
  pageCount: number | null;
}

// name: a unique name for the file, with its extension (e.g. "3f2c….pptx")
export async function storeFile(data: Buffer, name: string): Promise<StoredFile> {
  const isPdf = name.toLowerCase().endsWith('.pdf');
  const resourceType: ResourceType = isPdf ? 'image' : 'raw';
  // Raw files keep their extension in the id, so the link ends in .docx / .pptx and viewers recognise it
  const publicId = isPdf ? name.replace(/\.pdf$/i, '') : name;

  const result = await call(`${resourceType}/upload`, { folder: FOLDER, public_id: publicId }, { data, name });

  return {
    url: result.secure_url,
    publicId: result.public_id,
    resourceType,
    pageCount: isPdf ? (result.pages ?? null) : null,
  };
}

export async function deleteFile(publicId: string, resourceType: ResourceType) {
  await call(`${resourceType}/destroy`, { public_id: publicId, invalidate: 'true' });
}

// Picture of one page of a stored PDF (pages start at 1)
export function pdfPageUrl(publicId: string, page: number) {
  if (!config) return null;
  return `https://res.cloudinary.com/${config.cloudName}/image/upload/pg_${page},w_1400,q_auto/${publicId}.jpg`;
}
