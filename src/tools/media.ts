import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveSiteKey, createClient } from './sites.js';
import type { AppConfig } from '../types.js';

export interface MediaItem {
  id: number;
  title: string;
  url: string;
  mime_type: string;
  filesize: number;
}

export async function handleMediaList(
  config: AppConfig,
  site: string,
  search?: string,
  mimeType?: string,
  perPage?: number
): Promise<MediaItem[]> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  const params: Record<string, unknown> = {
    per_page: perPage ?? 50,
  };
  if (search) params.search = search;
  if (mimeType) params.mime_type = mimeType;

  const items = await client.get<Array<{
    id: number;
    title: { rendered: string };
    source_url: string;
    mime_type: string;
    media_details?: { filesize?: number };
  }>>('/wp-json/wp/v2/media', params);

  return items.map((item) => ({
    id: item.id,
    title: item.title.rendered,
    url: item.source_url,
    mime_type: item.mime_type,
    filesize: item.media_details?.filesize ?? 0,
  }));
}

export async function handleMediaUpload(
  config: AppConfig,
  site: string,
  filePath: string,
  title?: string,
  altText?: string
): Promise<{ id: number; url: string }> {
  const siteKey = resolveSiteKey(config, site);
  const siteConfig = config.sites[siteKey];

  const absolutePath = path.resolve(filePath);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`File not found: ${absolutePath}`);
  }

  const fileBuffer = fs.readFileSync(absolutePath);
  const fileName = path.basename(absolutePath);

  // Use fetch directly for multipart upload
  const url = `${siteConfig.url.replace(/\/+$/, '')}/wp-json/wp/v2/media`;
  const authHeader =
    'Basic ' + Buffer.from(`${siteConfig.username}:${siteConfig.appPassword}`).toString('base64');

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Content-Type': getMimeType(fileName),
    },
    body: fileBuffer,
    signal: AbortSignal.timeout(config.settings.timeout),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: response.statusText }));
    throw new Error(`Media upload failed (HTTP ${response.status}): ${(error as { message: string }).message}`);
  }

  const result = await response.json() as { id: number; source_url: string };

  // Set alt text if provided
  if (altText) {
    const client = createClient(config, siteKey);
    await client.post(`/wp-json/wp/v2/media/${result.id}`, {
      alt_text: altText,
      ...(title ? { title } : {}),
    });
  } else if (title) {
    const client = createClient(config, siteKey);
    await client.post(`/wp-json/wp/v2/media/${result.id}`, { title });
  }

  return {
    id: result.id,
    url: result.source_url,
  };
}

export async function handleMediaDelete(
  config: AppConfig,
  site: string,
  mediaId: number,
  force?: boolean
): Promise<{ deleted: boolean }> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  const params = force ? '?force=true' : '';
  await client.delete(`/wp-json/wp/v2/media/${mediaId}${params}`);

  return { deleted: true };
}

function getMimeType(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  const mimeTypes: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
  };
  return mimeTypes[ext] ?? 'application/octet-stream';
}
