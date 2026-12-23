import { insertId } from '../../database/identifiers';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { Errors } from '../../common/errors';
import { PrivateStorageService } from '../../common/storage.service';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { DatabaseService } from '../../database/database.service';
import { CurrentUser, Public, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { RequestWithContext } from '../observability/request-context.middleware';
import { MerchantsService } from './merchants.service';

const uploadMediaFieldsSchema = z.object({
  purpose: z.enum(['PRODUCT_IMAGE', 'STORE_LOGO', 'STORE_COVER']).default('PRODUCT_IMAGE'),
});

@ApiTags('merchant-media')
@ApiBearerAuth()
@Roles('MERCHANT_OWNER', 'MERCHANT_STAFF')
@Controller('merchant/media')
export class MerchantMediaController {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(MerchantsService) private readonly merchants: MerchantsService,
    @Inject(PrivateStorageService) private readonly storage: PrivateStorageService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get()
  async listMedia(
    @CurrentUser() user: AuthUser,
    @Query('purpose') purpose?: string,
  ) {
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);
    const validPurpose =
      purpose && ['PRODUCT_IMAGE', 'STORE_LOGO', 'STORE_COVER'].includes(purpose)
        ? purpose
        : null;
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT id, purpose, original_filename, mime_type, file_size_bytes, sha256_hex, public_url, created_at
       FROM media_assets
       WHERE merchant_id = ?
         ${validPurpose ? 'AND purpose = ?' : ''}
       ORDER BY created_at DESC
       LIMIT 100`,
      validPurpose ? [merchantId, validPurpose] : [merchantId],
    );
    return rows.map((r) => ({
      id: String(r.id),
      purpose: String(r.purpose),
      originalFilename: String(r.original_filename),
      mimeType: String(r.mime_type),
      fileSizeBytes: Number(r.file_size_bytes),
      sha256Hex: String(r.sha256_hex),
      url: String(r.public_url),
      createdAt: r.created_at,
    }));
  }

  @Post('upload')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  async uploadImage(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(uploadMediaFieldsSchema))
    body: z.infer<typeof uploadMediaFieldsSchema>,
    @UploadedFile()
    file:
      | { originalname: string; mimetype: string; buffer: Buffer }
      | undefined,
    @Req() req: RequestWithContext,
  ) {
    if (!file) {
      throw new BadRequestException({
        code: 'FILE_REQUIRED',
        message: 'A JPEG, PNG, or WebP image file is required',
      });
    }
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);
    const saved = await this.storage.savePublicImage({
      merchantId,
      originalName: file.originalname,
      buffer: file.buffer,
    });

    const existingRows = await this.db.query<RowDataPacket[]>(
      `SELECT id, purpose, original_filename, mime_type, file_size_bytes, public_url, created_at
       FROM media_assets
       WHERE merchant_id = ? AND sha256_hex = ?
       LIMIT 1`,
      [merchantId, saved.sha256Hex],
    );

    if (existingRows[0]) {
      const existing = existingRows[0];
      return {
        id: String(existing.id),
        purpose: String(existing.purpose),
        originalFilename: String(existing.original_filename),
        mimeType: String(existing.mime_type),
        fileSizeBytes: Number(existing.file_size_bytes),
        url: String(existing.public_url),
        deduplicated: true,
        createdAt: existing.created_at,
      };
    }

    const mediaId = await insertId('media_assets', mediaId => this.db.execute(
      `INSERT INTO media_assets
        (id, merchant_id, purpose, original_filename, mime_type, file_size_bytes, sha256_hex, storage_key, public_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        mediaId,
        merchantId,
        body.purpose,
        file.originalname.slice(0, 180) || 'image',
        saved.mimeType,
        saved.fileSizeBytes,
        saved.sha256Hex,
        saved.storageKey,
        `/api/v1/media/${mediaId}`,
      ],
    ));

    const publicUrl = `/api/v1/media/${mediaId}`;
    await this.audit.record({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'MERCHANT_MEDIA_UPLOADED',
      entityType: 'media_asset',
      entityId: mediaId,
      after: {
        merchantId,
        purpose: body.purpose,
        mimeType: saved.mimeType,
        fileSizeBytes: saved.fileSizeBytes,
      },
      ipAddress: req.ip,
      requestId: req.requestId,
    });

    return {
      id: mediaId,
      purpose: body.purpose,
      originalFilename: file.originalname.slice(0, 180) || 'image',
      mimeType: saved.mimeType,
      fileSizeBytes: saved.fileSizeBytes,
      url: publicUrl,
      deduplicated: false,
      createdAt: new Date().toISOString(),
    };
  }
}

@ApiTags('public-media')
@Public()
@Controller('media')
export class PublicMediaController {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(PrivateStorageService) private readonly storage: PrivateStorageService,
  ) {}

  @Get(':id')
  @Header('Cache-Control', 'public, max-age=31536000, immutable')
  @Header('Cross-Origin-Resource-Policy', 'cross-origin')
  async servePublicImage(@Param('id') id: string, @Res() res: Response) {
    const rows = await this.db.query<RowDataPacket[]>(
      'SELECT storage_key, mime_type FROM media_assets WHERE id = ? LIMIT 1',
      [id],
    );
    const asset = rows[0];
    if (!asset) {
      throw Errors.notFound('MEDIA_NOT_FOUND', 'Image not found');
    }
    const buf = await this.storage.readPublicImage(String(asset.storage_key));
    res.setHeader('Content-Type', String(asset.mime_type));
    res.send(buf);
  }
}
