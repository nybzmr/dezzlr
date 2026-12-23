import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import { AppConfig } from '../config/env';
import { APP_CONFIG } from '../database/database.service';
import { hmacSha256Hex, timingSafeEqualString } from './crypto';
import { Errors } from './errors';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

function detectMagicMime(buf: Buffer): string | null {
  if (buf.length >= 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) {
    return 'application/pdf'; // %PDF
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

@Injectable()
export class PrivateStorageService {
  private readonly baseDir: string;
  private readonly publicMediaDir: string;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.baseDir = path.isAbsolute(config.PRIVATE_UPLOAD_DIR)
      ? config.PRIVATE_UPLOAD_DIR
      : path.resolve(process.cwd(), config.PRIVATE_UPLOAD_DIR);
    this.publicMediaDir = path.resolve(this.baseDir, '../public-media');
  }

  async savePublicImage(input: {
    merchantId: string;
    originalName: string;
    buffer: Buffer;
  }): Promise<{
    storageKey: string;
    mimeType: string;
    fileSizeBytes: number;
    sha256Hex: string;
  }> {
    if (input.buffer.length === 0) {
      throw Errors.badRequest('EMPTY_FILE', 'Uploaded image file is empty');
    }
    if (input.buffer.length > this.config.MAX_UPLOAD_BYTES) {
      throw Errors.badRequest(
        'FILE_TOO_LARGE',
        `Image exceeds maximum size of ${Math.round(this.config.MAX_UPLOAD_BYTES / (1024 * 1024))} MB`,
      );
    }

    const detectedMime = detectMagicMime(input.buffer);
    if (!detectedMime || !ALLOWED_IMAGE_MIME_TYPES.has(detectedMime)) {
      throw Errors.badRequest(
        'UNSUPPORTED_FILE_TYPE',
        'Only valid JPEG, PNG, or WebP images are permitted',
      );
    }

    const ext =
      detectedMime === 'image/png'
        ? 'png'
        : detectedMime === 'image/webp'
          ? 'webp'
          : 'jpg';

    const sha256Hex = crypto.createHash('sha256').update(input.buffer).digest('hex');
    const safeMerchantDir = input.merchantId.replace(/[^a-zA-Z0-9_-]/g, '');
    const storageKey = `${safeMerchantDir}/${sha256Hex}.${ext}`;
    const fullPath = path.resolve(this.publicMediaDir, storageKey);
    if (!fullPath.startsWith(this.publicMediaDir)) {
      throw Errors.badRequest('INVALID_STORAGE_PATH', 'Invalid storage key');
    }

    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    try {
      await fs.access(fullPath);
    } catch {
      await fs.writeFile(fullPath, input.buffer, { mode: 0o644 });
    }

    return {
      storageKey,
      mimeType: detectedMime,
      fileSizeBytes: input.buffer.length,
      sha256Hex,
    };
  }

  async readPublicImage(storageKey: string): Promise<Buffer> {
    const fullPath = path.resolve(this.publicMediaDir, storageKey);
    if (!fullPath.startsWith(this.publicMediaDir)) {
      throw Errors.forbidden('INVALID_STORAGE_PATH', 'Access denied');
    }
    try {
      return await fs.readFile(fullPath);
    } catch {
      throw Errors.notFound('MEDIA_FILE_MISSING', 'Image file not found in storage');
    }
  }

  async savePrivateDocument(input: {
    merchantId: string;
    originalName: string;
    declaredMimeType: string;
    buffer: Buffer;
  }): Promise<{
    storageKey: string;
    mimeType: string;
    fileSizeBytes: number;
    sha256Hex: string;
  }> {
    if (input.buffer.length === 0) {
      throw Errors.badRequest('EMPTY_FILE', 'Uploaded file is empty');
    }
    if (input.buffer.length > this.config.MAX_UPLOAD_BYTES) {
      throw Errors.badRequest(
        'FILE_TOO_LARGE',
        `File exceeds maximum size of ${Math.round(this.config.MAX_UPLOAD_BYTES / (1024 * 1024))} MB`,
      );
    }

    const detectedMime = detectMagicMime(input.buffer);
    if (!detectedMime || !ALLOWED_MIME_TYPES.has(detectedMime)) {
      throw Errors.badRequest(
        'UNSUPPORTED_FILE_TYPE',
        'Only valid PDF, JPEG, PNG, or WebP documents are permitted',
      );
    }

    const ext =
      detectedMime === 'application/pdf'
        ? 'pdf'
        : detectedMime === 'image/png'
          ? 'png'
          : detectedMime === 'image/webp'
            ? 'webp'
            : 'jpg';

    const safeMerchantDir = input.merchantId.replace(/[^a-zA-Z0-9_-]/g, '');
    let storageKey: string;
    for (let attempt = 1; ; attempt++) {
      storageKey = `${safeMerchantDir}/${crypto.randomUUID()}.${ext}`;
      const fullPath = path.resolve(this.baseDir, storageKey);
      if (!fullPath.startsWith(this.baseDir)) {
        throw Errors.badRequest('INVALID_STORAGE_PATH', 'Invalid storage key');
      }
      await fs.mkdir(path.dirname(fullPath), { recursive: true, mode: 0o700 });
      try {
        await fs.writeFile(fullPath, input.buffer, { mode: 0o600, flag: 'wx' });
        break;
      } catch (error) {
        if (attempt >= 3 || (error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }

    const sha256 = crypto.createHash('sha256').update(input.buffer).digest('hex');

    return {
      storageKey,
      mimeType: detectedMime,
      fileSizeBytes: input.buffer.length,
      sha256Hex: sha256,
    };
  }

  async readPrivateDocument(storageKey: string): Promise<Buffer> {
    const fullPath = path.resolve(this.baseDir, storageKey);
    if (!fullPath.startsWith(this.baseDir)) {
      throw Errors.forbidden('INVALID_STORAGE_PATH', 'Access denied');
    }
    try {
      return await fs.readFile(fullPath);
    } catch {
      throw Errors.notFound('DOCUMENT_FILE_MISSING', 'Document binary not found in storage');
    }
  }

  createSignedAccessQuery(documentId: string, ttlSeconds = 300): {
    expires: number;
    sig: string;
  } {
    const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
    const sig = hmacSha256Hex(
      this.config.DOCUMENT_SIGNING_SECRET,
      `${documentId}:${expires}`,
    );
    return { expires, sig };
  }

  verifySignedAccessQuery(
    documentId: string,
    expires: number,
    sig: string,
  ): boolean {
    if (!Number.isFinite(expires) || expires < Math.floor(Date.now() / 1000)) {
      return false;
    }
    const expected = hmacSha256Hex(
      this.config.DOCUMENT_SIGNING_SECRET,
      `${documentId}:${expires}`,
    );
    return timingSafeEqualString(sig, expected);
  }
}
