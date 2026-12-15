import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import mysql, { RowDataPacket } from 'mysql2/promise';
import { encryptField, hashPassword } from '../common/crypto';
import { AppConfig } from '../config/env';
import { hashQrToken, signQrToken } from '../modules/qr-collection/qr-token.util';
import { pointWkt } from './database.service';

export const SEED_IDS = {
  // Users
  adminUser: '00000000-0000-4000-8000-000000000001',
  customerUser: '00000000-0000-4000-8000-000000000002',
  customer2User: '00000000-0000-4000-8000-000000000003',
  customer3User: '00000000-0000-4000-8000-000000000004',
  customerUnverifiedUser: '00000000-0000-4000-8000-000000000005',

  bakeryOwnerUser: '00000000-0000-4000-8000-000000000010',
  bakeryStaffUser: '00000000-0000-4000-8000-000000000011',
  cafeOwnerUser: '00000000-0000-4000-8000-000000000012',
  kitchenOwnerUser: '00000000-0000-4000-8000-000000000013',
  pendingOwnerUser: '00000000-0000-4000-8000-000000000014',
  bakeryManagerUser: '00000000-0000-4000-8000-000000000015',
  patisserieOwnerUser: '00000000-0000-4000-8000-000000000016',
  bakeryInactiveStaffUser: '00000000-0000-4000-8000-000000000017',

  // Merchants
  bakeryMerchant: '00000000-0000-4000-8000-000000000101',
  cafeMerchant: '00000000-0000-4000-8000-000000000102',
  kitchenMerchant: '00000000-0000-4000-8000-000000000103',
  pendingMerchant: '00000000-0000-4000-8000-000000000104',
  patisserieMerchant: '00000000-0000-4000-8000-000000000105',

  // Store Locations
  bakeryLocation: '00000000-0000-4000-8000-000000000201',
  bakeryLocationCivilLines: '00000000-0000-4000-8000-000000000202',
  cafeLocation: '00000000-0000-4000-8000-000000000203',
  kitchenLocation: '00000000-0000-4000-8000-000000000204',
  pendingLocation: '00000000-0000-4000-8000-000000000205',
  patisserieLocation: '00000000-0000-4000-8000-000000000206',

  // Active & Lifecycle Listings
  listingSourdough: '00000000-0000-4000-8000-000000000301',
  listingCroissantBox: '00000000-0000-4000-8000-000000000302',
  listingPastryBag: '00000000-0000-4000-8000-000000000303',
  listingColdBrewMeal: '00000000-0000-4000-8000-000000000304',
  listingThali: '00000000-0000-4000-8000-000000000305',
  listingProduceCrate: '00000000-0000-4000-8000-000000000306',
  listingEgglessCake: '00000000-0000-4000-8000-000000000307',
  listingDraftPuffBox: '00000000-0000-4000-8000-000000000308',
  listingExpiredSourdough: '00000000-0000-4000-8000-000000000309',
  listingExpiredGulabJamun: '00000000-0000-4000-8000-000000000310',
  listingArchivedMuffins: '00000000-0000-4000-8000-000000000311',
  listingSoldOutBrownies: '00000000-0000-4000-8000-000000000312',
  listingModeratedBlocked: '00000000-0000-4000-8000-000000000313',
  listingPausedSandwich: '00000000-0000-4000-8000-000000000314',

  // Media Assets
  mediaBakehouseLoaf: '00000000-0000-4000-8000-000000000701',
  mediaPatisserieCover: '00000000-0000-4000-8000-000000000702',

  // Orders across lifecycle
  orderCollectedPaidBatch1: '00000000-0000-4000-8000-000000000901',
  orderCollectedProcessingBatch2: '00000000-0000-4000-8000-000000000902',
  orderConfirmedQrTicket: '00000000-0000-4000-8000-000000000903',
  orderPaymentPendingHold: '00000000-0000-4000-8000-000000000904',
  orderCollectedCafePaid: '00000000-0000-4000-8000-000000000905',
  orderCollectedEligibleBakehouse: '00000000-0000-4000-8000-000000000906',
  orderCollectedUnverifiedKitchen: '00000000-0000-4000-8000-000000000907',
  orderCollectedPendingHoldCafe: '00000000-0000-4000-8000-000000000908',
  orderNoShowPendingDispute: '00000000-0000-4000-8000-000000000909',
  orderNoShowForfeitedDisputed: '00000000-0000-4000-8000-000000000910',
  orderRefundedEarlyCancelFull: '00000000-0000-4000-8000-000000000911',
  orderRefundRequiredFailedGateway: '00000000-0000-4000-8000-000000000912',
  orderRefundedResoldFoodOnlyVoid: '00000000-0000-4000-8000-000000000913',
  orderExpiredUnpaidHold: '00000000-0000-4000-8000-000000000914',
  orderCancelledUnpaidHold: '00000000-0000-4000-8000-000000000915',
  orderCollectedPostPayoutAdjusted: '00000000-0000-4000-8000-000000000916',

  // Payout Batches
  batchPaid: '00000000-0000-4000-8000-000000000c01',
  batchExportedProcessing: '00000000-0000-4000-8000-000000000c02',
};

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function buildDevPngBuffer(
  width: number,
  height: number,
  rgbTop: [number, number, number],
  rgbBottom: [number, number, number],
): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB color type
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowStride = 1 + width * 3;
  const raw = Buffer.alloc(rowStride * height);
  for (let y = 0; y < height; y++) {
    const t = y / Math.max(1, height - 1);
    const r = Math.round(rgbTop[0] + (rgbBottom[0] - rgbTop[0]) * t);
    const g = Math.round(rgbTop[1] + (rgbBottom[1] - rgbTop[1]) * t);
    const b = Math.round(rgbTop[2] + (rgbBottom[2] - rgbTop[2]) * t);
    const rowStart = y * rowStride;
    raw[rowStart] = 0; // no filter
    for (let x = 0; x < width; x++) {
      const idx = rowStart + 1 + x * 3;
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
    }
  }

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', zlib.deflateSync(raw)),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildMinimalPdfBuffer(title: string, details: string): Buffer {
  const safeTitle = title.replace(/[()\\]/g, '');
  const safeDetails = details.replace(/[()\\]/g, '');
  const streamText = `BT /F1 14 Tf 50 740 Td (Dezzlr Dev KYC Fixture) Tj 0 -24 Td (${safeTitle}) Tj /F1 11 Tf 0 -22 Td (${safeDetails}) Tj ET`;
  const pdf = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length ${Buffer.byteLength(streamText, 'utf8')} >>
stream
${streamText}
endstream
endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000241 00000 n 
0000000420 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
490
%%EOF
`;
  return Buffer.from(pdf, 'utf8');
}

function resolveDevStorageDirs(config: AppConfig): {
  privateDir: string;
  publicMediaDir: string;
} {
  const apiRoot = path.resolve(__dirname, '../..');
  const privateDir = path.isAbsolute(config.PRIVATE_UPLOAD_DIR)
    ? config.PRIVATE_UPLOAD_DIR
    : path.resolve(apiRoot, config.PRIVATE_UPLOAD_DIR);
  const publicMediaDir = path.resolve(privateDir, '../public-media');
  return { privateDir, publicMediaDir };
}

/**
 * Seeds comprehensive, domain-valid development fixtures for Lakhimpur, Uttar Pradesh.
 * Never executed in production. Idempotent when run against an already-seeded database.
 */
export async function runSeed(config: AppConfig): Promise<void> {
  if (config.NODE_ENV === 'production') {
    throw new Error('Development demo fixtures must NOT be seeded into production.');
  }

  const conn = await mysql.createConnection({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
    timezone: 'Z',
    allowPublicKeyRetrieval: true,
  });

  try {
    await conn.query("SET time_zone = '+00:00'");
    const [existing] = await conn.query<RowDataPacket[]>(
      'SELECT COUNT(*) AS cnt FROM users',
    );
    if (Number(existing[0]?.cnt ?? 0) > 0) {
      console.log('Database already seeded; skipping duplicate seed insert.');
      return;
    }

    const { privateDir, publicMediaDir } = resolveDevStorageDirs(config);
    const attemptProvider =
      config.PAYMENT_PROVIDER === 'razorpay' ? 'RAZORPAY' : 'SIMULATED_RAZORPAY';

    await conn.beginTransaction();

    // Update default platform settings contact info for clean dev display
    await conn.execute(
      `UPDATE platform_settings
       SET grievance_officer_name = 'Ananya Sharma (Dev Grievance Officer)',
           grievance_officer_email = 'grievance@dezzlr.local',
           grievance_officer_phone = '+91-80000-12345'
       WHERE id = 'default'`,
    );

    const adminHash = hashPassword('AdminPass123!');
    const customerHash = hashPassword('CustomerPass123!');
    const merchantHash = hashPassword('MerchantPass123!');

    const now = new Date();
    const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600_000);
    const daysAgo = (d: number) => new Date(now.getTime() - d * 86400_000);
    const minsAgo = (m: number) => new Date(now.getTime() - m * 60_000);
    const minsFromNow = (m: number) => new Date(now.getTime() + m * 60_000);
    const hoursFromNow = (h: number) => new Date(now.getTime() + h * 3600_000);

    // 1. Users (Customers, Merchant Owners, Managers, Counter Staff, Admin)
    const users: Array<{
      id: string;
      email: string;
      emailVerified: boolean;
      phone: string | null;
      phoneVerified: boolean;
      hash: string;
      fullName: string;
      role: 'ADMIN' | 'CUSTOMER' | 'MERCHANT_OWNER' | 'MERCHANT_STAFF';
      locale: 'en' | 'hi';
      diet: 'ALL' | 'VEG' | 'EGG' | 'NON_VEG';
      locality: string;
      address: string;
      lat: number;
      lng: number;
      referredBy?: string;
    }> = [
      {
        id: SEED_IDS.adminUser,
        email: 'admin@dezzlr.local',
        emailVerified: true,
        phone: '+919800000001',
        phoneVerified: true,
        hash: adminHash,
        fullName: 'Aarav Admin',
        role: 'ADMIN',
        locale: 'en',
        diet: 'ALL',
        locality: 'lakhimpur-sadar',
        address: 'Sadar Bazar Admin Desk, Lakhimpur',
        lat: 27.9462,
        lng: 80.7787,
      },
      {
        id: SEED_IDS.customerUser,
        email: 'customer@dezzlr.local',
        emailVerified: true,
        phone: '+919800000002',
        phoneVerified: true,
        hash: customerHash,
        fullName: 'Diya Verma',
        role: 'CUSTOMER',
        locale: 'en',
        diet: 'VEG',
        locality: 'lakhimpur-sadar',
        address: 'House 18, Hospital Road, Sadar Bazar',
        lat: 27.9465,
        lng: 80.7791,
      },
      {
        id: SEED_IDS.customer2User,
        email: 'rahul@dezzlr.local',
        emailVerified: true,
        phone: '+919800000003',
        phoneVerified: true,
        hash: customerHash,
        fullName: 'Rahul Mishra',
        role: 'CUSTOMER',
        locale: 'en',
        diet: 'ALL',
        locality: 'lakhimpur-civil-lines',
        address: '42 Civil Lines Opp. District Court',
        lat: 27.9515,
        lng: 80.7735,
        referredBy: SEED_IDS.customerUser,
      },
      {
        id: SEED_IDS.customer3User,
        email: 'neha@dezzlr.local',
        emailVerified: true,
        phone: '+919800000004',
        phoneVerified: true,
        hash: customerHash,
        fullName: 'Neha Kapoor',
        role: 'CUSTOMER',
        locale: 'en',
        diet: 'EGG',
        locality: 'lakhimpur-station',
        address: '12 Station Road Near Kotwali',
        lat: 27.9425,
        lng: 80.7851,
      },
      {
        id: SEED_IDS.customerUnverifiedUser,
        email: 'newuser@dezzlr.local',
        emailVerified: false,
        phone: null,
        phoneVerified: false,
        hash: customerHash,
        fullName: 'Kabir Joshi',
        role: 'CUSTOMER',
        locale: 'hi',
        diet: 'NON_VEG',
        locality: 'lakhimpur-gola-road',
        address: 'Gola Road Crossing',
        lat: 27.9571,
        lng: 80.7691,
      },
      {
        id: SEED_IDS.bakeryOwnerUser,
        email: 'bakery@dezzlr.local',
        emailVerified: true,
        phone: '+919800000010',
        phoneVerified: true,
        hash: merchantHash,
        fullName: 'Meera Gupta',
        role: 'MERCHANT_OWNER',
        locale: 'en',
        diet: 'ALL',
        locality: 'lakhimpur-sadar',
        address: 'Shop 14, Sadar Bazar Main Market',
        lat: 27.9462,
        lng: 80.7787,
      },
      {
        id: SEED_IDS.bakeryStaffUser,
        email: 'staff@dezzlr.local',
        emailVerified: true,
        phone: '+919800000011',
        phoneVerified: true,
        hash: merchantHash,
        fullName: 'Karthik Counter',
        role: 'MERCHANT_STAFF',
        locale: 'en',
        diet: 'ALL',
        locality: 'lakhimpur-sadar',
        address: 'Sadar Bazar Counter',
        lat: 27.9462,
        lng: 80.7787,
      },
      {
        id: SEED_IDS.bakeryManagerUser,
        email: 'manager@dezzlr.local',
        emailVerified: true,
        phone: '+919800000015',
        phoneVerified: true,
        hash: merchantHash,
        fullName: 'Priya Manager',
        role: 'MERCHANT_STAFF',
        locale: 'en',
        diet: 'ALL',
        locality: 'lakhimpur-civil-lines',
        address: 'Civil Lines Outlet',
        lat: 27.9518,
        lng: 80.7731,
      },
      {
        id: SEED_IDS.bakeryInactiveStaffUser,
        email: 'former.staff@dezzlr.local',
        emailVerified: true,
        phone: '+919800000017',
        phoneVerified: true,
        hash: merchantHash,
        fullName: 'Amit Seasonal',
        role: 'MERCHANT_STAFF',
        locale: 'en',
        diet: 'ALL',
        locality: 'lakhimpur-sadar',
        address: 'Sadar Bazar',
        lat: 27.9462,
        lng: 80.7787,
      },
      {
        id: SEED_IDS.cafeOwnerUser,
        email: 'cafe@dezzlr.local',
        emailVerified: true,
        phone: '+919800000012',
        phoneVerified: true,
        hash: merchantHash,
        fullName: 'Rohan Srivastava',
        role: 'MERCHANT_OWNER',
        locale: 'en',
        diet: 'ALL',
        locality: 'lakhimpur-station',
        address: '22 Station Road',
        lat: 27.9421,
        lng: 80.7854,
      },
      {
        id: SEED_IDS.kitchenOwnerUser,
        email: 'kitchen@dezzlr.local',
        emailVerified: true,
        phone: '+919800000013',
        phoneVerified: true,
        hash: merchantHash,
        fullName: 'Ananya Tiwari',
        role: 'MERCHANT_OWNER',
        locale: 'en',
        diet: 'ALL',
        locality: 'lakhimpur-lrp',
        address: 'Plot 8 Near LRP Chauraha',
        lat: 27.9345,
        lng: 80.7892,
      },
      {
        id: SEED_IDS.pendingOwnerUser,
        email: 'pending@dezzlr.local',
        emailVerified: true,
        phone: '+919800000014',
        phoneVerified: true,
        hash: merchantHash,
        fullName: 'Vikram Singh',
        role: 'MERCHANT_OWNER',
        locale: 'en',
        diet: 'ALL',
        locality: 'lakhimpur-gola-road',
        address: '9 Gola Road',
        lat: 27.9574,
        lng: 80.7689,
      },
      {
        id: SEED_IDS.patisserieOwnerUser,
        email: 'patisserie@dezzlr.local',
        emailVerified: false,
        phone: '+919800000016',
        phoneVerified: true,
        hash: merchantHash,
        fullName: 'Sana Khan',
        role: 'MERCHANT_OWNER',
        locale: 'en',
        diet: 'ALL',
        locality: 'lakhimpur-sadar',
        address: '15 Kutchery Road',
        lat: 27.9491,
        lng: 80.7755,
      },
    ];

    for (const u of users) {
      const referralCode = `DZ${u.id.slice(-6).toUpperCase()}`;
      await conn.execute(
        `INSERT INTO users
          (id, email, email_verified_at, phone, verified_phone, phone_verified_at, password_hash, full_name, role, status, preferred_locale, diet_preference, preferred_city, preferred_locality_id, preferred_address, preferred_lat, preferred_lng, notifications_enabled, referral_code, referred_by_user_id, referred_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, 'Lakhimpur', ?, ?, ?, ?, 1, ?, ?, ?)`,
        [
          u.id,
          u.email,
          u.emailVerified ? daysAgo(10) : null,
          u.phone,
          u.phoneVerified ? u.phone : null,
          u.phoneVerified ? daysAgo(10) : null,
          u.hash,
          u.fullName,
          u.role,
          u.locale,
          u.diet,
          u.locality,
          u.address,
          u.lat,
          u.lng,
          referralCode,
          u.referredBy ?? null,
          u.referredBy ? daysAgo(8) : null,
        ],
      );
    }

    // 2. Write valid real dev media PNGs & Private KYC PDFs
    const bakehousePng = buildDevPngBuffer(160, 120, [11, 93, 59], [243, 198, 79]);
    const patisseriePng = buildDevPngBuffer(160, 120, [180, 83, 9], [254, 243, 214]);
    const bakehousePngHash = crypto.createHash('sha256').update(bakehousePng).digest('hex');
    const patisseriePngHash = crypto.createHash('sha256').update(patisseriePng).digest('hex');
    const bakehouseMediaKey = `${SEED_IDS.bakeryMerchant}/${bakehousePngHash}.png`;
    const patisserieMediaKey = `${SEED_IDS.patisserieMerchant}/${patisseriePngHash}.png`;

    await fs.mkdir(path.dirname(path.resolve(publicMediaDir, bakehouseMediaKey)), { recursive: true });
    await fs.mkdir(path.dirname(path.resolve(publicMediaDir, patisserieMediaKey)), { recursive: true });
    await fs.writeFile(path.resolve(publicMediaDir, bakehouseMediaKey), bakehousePng, { mode: 0o644 });
    await fs.writeFile(path.resolve(publicMediaDir, patisserieMediaKey), patisseriePng, { mode: 0o644 });

    const bakehouseMediaUrl = `/api/v1/media/${SEED_IDS.mediaBakehouseLoaf}`;
    const patisserieMediaUrl = `/api/v1/media/${SEED_IDS.mediaPatisserieCover}`;

    // 3. Merchants (VERIFIED, PENDING, UNDER_REVIEW, with realistic FSSAI & review_flag states)
    const verifiedAt = daysAgo(14);
    const fssaiValidUntil = '2028-12-31';

    await conn.execute(
      `INSERT INTO merchants
        (id, owner_user_id, business_name, legal_name, business_type, public_description, cover_image_url, opening_hours_text, public_contact_phone, fssai_license_no, fssai_valid_until, fssai_status, gst_no, contact_phone, verification_status, verification_notes, verified_by_admin_id, verified_at, commission_bps, is_demo_fixture, review_flag, review_flag_reason)
       VALUES
        (?, ?, 'Sadar Artisan Bakehouse', 'Sadar Artisan Bakehouse', 'BAKERY', 'Neighbourhood bakery crafting slow-fermented sourdough loaves, eggless cream cakes, and flaky evening pastries.', '/assets/food-bakery.svg', 'Daily evening pickup · 5:00 pm – 10:00 pm IST', '+919800000010', '12724000000001', ?, 'VERIFIED', NULL, '+919800000010', 'VERIFIED', 'FSSAI license and shop registration verified', ?, ?, 0, 1, 0, NULL),
        (?, ?, 'Civil Lines Brew & Bites', 'Civil Lines Brew & Bites', 'CAFE', 'Specialty brew counter serving grilled paninis, house cold coffee, and evening cafe combos.', '/assets/food-cafe.svg', 'Daily evening pickup · 5:00 pm – 10:00 pm IST', '+919800000012', '12724000000002', ?, 'VERIFIED', NULL, '+919800000012', 'VERIFIED', 'FSSAI license verified', ?, ?, 0, 1, 0, NULL),
        (?, ?, 'Station Road Homestyle Kitchen', 'Station Road Homestyle Kitchen', 'RESTAURANT', 'Warm North Indian thalis, paneer bowls, and fresh daily produce packs cooked cleanly.', '/assets/food-meals.svg', 'Daily evening pickup · 5:00 pm – 10:00 pm IST', '+919800000013', '12724000000003', ?, 'VERIFIED', NULL, '+919800000013', 'VERIFIED', 'Verified with quality monitoring', ?, ?, 0, 1, 1, 'Recent customer pickup dispute under monitoring'),
        (?, ?, 'Gola Road Fresh Basket', 'Gola Road Fresh Basket', 'GROCERY', 'Chilled fresh vegetables, seasonal fruits, and dairy essentials curated nightly.', '/assets/food-groceries.svg', 'Daily evening pickup · 5:00 pm – 9:30 pm IST', '+919800000014', '12724000000004', ?, 'PENDING', NULL, '+919800000014', 'PENDING', 'Awaiting initial FSSAI certificate review', NULL, NULL, 0, 1, 0, NULL),
        (?, ?, 'Kutchery Craft Patisserie', 'Kutchery Craft Patisserie LLP', 'BAKERY', 'Small-batch French croissants, walnut brownies, and celebration tarts baked in civil lines.', '/assets/food-desserts.svg', 'Evening counter · 6:00 pm – 9:30 pm IST', '+919800000016', '12724000000005', ?, 'PENDING', NULL, '+919800000016', 'UNDER_REVIEW', 'Documents uploaded; final address inspection pending', NULL, NULL, 0, 1, 0, NULL)`,
      [
        SEED_IDS.bakeryMerchant, SEED_IDS.bakeryOwnerUser, fssaiValidUntil, SEED_IDS.adminUser, verifiedAt,
        SEED_IDS.cafeMerchant, SEED_IDS.cafeOwnerUser, fssaiValidUntil, SEED_IDS.adminUser, verifiedAt,
        SEED_IDS.kitchenMerchant, SEED_IDS.kitchenOwnerUser, fssaiValidUntil, SEED_IDS.adminUser, verifiedAt,
        SEED_IDS.pendingMerchant, SEED_IDS.pendingOwnerUser, fssaiValidUntil,
        SEED_IDS.patisserieMerchant, SEED_IDS.patisserieOwnerUser, fssaiValidUntil,
      ],
    );

    // Insert media assets rows after merchants exist
    await conn.execute(
      `INSERT INTO media_assets
        (id, merchant_id, purpose, original_filename, mime_type, file_size_bytes, sha256_hex, storage_key, public_url)
       VALUES
        (?, ?, 'PRODUCT_IMAGE', 'sourdough-evening-batch.png', 'image/png', ?, ?, ?, ?),
        (?, ?, 'STORE_COVER', 'kutchery-patisserie-display.png', 'image/png', ?, ?, ?, ?)`,
      [
        SEED_IDS.mediaBakehouseLoaf, SEED_IDS.bakeryMerchant, bakehousePng.length, bakehousePngHash, bakehouseMediaKey, bakehouseMediaUrl,
        SEED_IDS.mediaPatisserieCover, SEED_IDS.patisserieMerchant, patisseriePng.length, patisseriePngHash, patisserieMediaKey, patisserieMediaUrl,
      ],
    );

    // Write valid minimal PDF KYC documents on disk so View Document works in UI
    const kycDocs: Array<{
      merchantId: string;
      docType: 'FSSAI_LICENSE' | 'BUSINESS_REGISTRATION' | 'ID_PROOF';
      docNumber: string;
      fileName: string;
      status: 'APPROVED' | 'PENDING';
      reviewedAt: Date | null;
      notes: string | null;
    }> = [
      { merchantId: SEED_IDS.bakeryMerchant, docType: 'FSSAI_LICENSE', docNumber: '12724000000001', fileName: 'sadar-bakehouse-fssai.pdf', status: 'APPROVED', reviewedAt: verifiedAt, notes: 'FSSAI license approved' },
      { merchantId: SEED_IDS.bakeryMerchant, docType: 'BUSINESS_REGISTRATION', docNumber: 'UP-LMP-2024-101', fileName: 'sadar-bakehouse-udyam.pdf', status: 'APPROVED', reviewedAt: verifiedAt, notes: 'Shop Act certificate verified' },
      { merchantId: SEED_IDS.cafeMerchant, docType: 'FSSAI_LICENSE', docNumber: '12724000000002', fileName: 'civil-lines-cafe-fssai.pdf', status: 'APPROVED', reviewedAt: verifiedAt, notes: 'FSSAI license approved' },
      { merchantId: SEED_IDS.kitchenMerchant, docType: 'FSSAI_LICENSE', docNumber: '12724000000003', fileName: 'homestyle-kitchen-fssai.pdf', status: 'APPROVED', reviewedAt: verifiedAt, notes: 'FSSAI license approved' },
      { merchantId: SEED_IDS.pendingMerchant, docType: 'FSSAI_LICENSE', docNumber: '12724000000004', fileName: 'gola-road-basket-fssai.pdf', status: 'PENDING', reviewedAt: null, notes: null },
      { merchantId: SEED_IDS.patisserieMerchant, docType: 'FSSAI_LICENSE', docNumber: '12724000000005', fileName: 'kutchery-patisserie-fssai.pdf', status: 'PENDING', reviewedAt: null, notes: 'Uploaded for review' },
      { merchantId: SEED_IDS.patisserieMerchant, docType: 'ID_PROOF', docNumber: 'PAN-DEV-KCP99', fileName: 'kutchery-owner-kyc.pdf', status: 'PENDING', reviewedAt: null, notes: 'Owner PAN card copy' },
    ];

    for (const d of kycDocs) {
      const pdfBuf = buildMinimalPdfBuffer(`${d.docType} - ${d.docNumber}`, `File: ${d.fileName}`);
      const pdfSha = crypto.createHash('sha256').update(pdfBuf).digest('hex');
      const docId = crypto.randomUUID();
      const storageKey = `${d.merchantId}/${docId}.pdf`;
      const fullPath = path.resolve(privateDir, storageKey);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, pdfBuf, { mode: 0o600 });

      await conn.execute(
        `INSERT INTO merchant_documents
          (id, merchant_id, doc_type, document_number, file_name, storage_key, mime_type, file_size_bytes, sha256_hex, file_url, status, reviewed_by_admin_id, reviewed_at, notes)
         VALUES (?, ?, ?, ?, ?, ?, 'application/pdf', ?, ?, NULL, ?, ?, ?, ?)`,
        [
          docId,
          d.merchantId,
          d.docType,
          d.docNumber,
          d.fileName,
          storageKey,
          pdfBuf.length,
          pdfSha,
          d.status,
          d.reviewedAt ? SEED_IDS.adminUser : null,
          d.reviewedAt,
          d.notes,
        ],
      );
    }

    // 4. Merchant Locations (Multi-branch for Bakehouse)
    const defaultSlotsJson = JSON.stringify(['17:00', '18:00', '19:00', '20:00', '20:45', '21:00']);
    const locations = [
      [SEED_IDS.bakeryLocation, SEED_IDS.bakeryMerchant, 'Sadar Bazar Counter', 'Shop 14, Sadar Bazar Main Market', 'Sadar Bazar', 'Lakhimpur', '262701', 27.9462, 80.7787, pointWkt(80.7787, 27.9462), '+919800000010', 'Show QR code at bakery counter to collect your prepaid order', 4.85, 2],
      [SEED_IDS.bakeryLocationCivilLines, SEED_IDS.bakeryMerchant, 'Civil Lines Outlet', 'Near Collectorate Gate, Civil Lines', 'Civil Lines', 'Lakhimpur', '262701', 27.9518, 80.7731, pointWkt(80.7731, 27.9518), '+919800000015', 'Ask Priya at main dessert billing counter', 4.70, 0],
      [SEED_IDS.cafeLocation, SEED_IDS.cafeMerchant, 'Station Road Cafe', '22, Station Road Opp. Railway Crossing', 'Station Road', 'Lakhimpur', '262701', 27.9421, 80.7854, pointWkt(80.7854, 27.9421), '+919800000012', 'Pickup at espresso counter with your order QR', 4.80, 1],
      [SEED_IDS.kitchenLocation, SEED_IDS.kitchenMerchant, 'LRP Chauraha Kitchen', 'Plot 8, Near LRP Chauraha', 'LRP Chauraha', 'Lakhimpur', '262701', 27.9345, 80.7892, pointWkt(80.7892, 27.9345), '+919800000013', 'Show QR at pickup window B', 4.20, 1],
      [SEED_IDS.pendingLocation, SEED_IDS.pendingMerchant, 'Gola Road Store', '9, Gola Road Mandi Stretch', 'Gola Road', 'Lakhimpur', '262701', 27.9574, 80.7689, pointWkt(80.7689, 27.9574), '+919800000014', 'Chilled produce counter', 0.0, 0],
      [SEED_IDS.patisserieLocation, SEED_IDS.patisserieMerchant, 'Kutchery Road Boutique', '15, Kutchery Road Near Town Hall', 'Kutchery Road', 'Lakhimpur', '262701', 27.9491, 80.7755, pointWkt(80.7755, 27.9491), '+919800000016', 'Show QR at pastry glass counter', 0.0, 0],
    ];

    for (const loc of locations) {
      await conn.execute(
        `INSERT INTO merchant_locations
          (id, merchant_id, name, address_line1, neighborhood, city, postal_code, lat, lng, location, phone, pickup_instructions, pickup_slots_json, is_active, avg_rating, review_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ST_GeomFromText(?, 4326, 'axis-order=long-lat'), ?, ?, ?, 1, ?, ?)`,
        [...loc.slice(0, 12), defaultSlotsJson, ...loc.slice(12)],
      );
    }

    // 5. Merchant Staff (Managers + Counter Staff + Inactive example)
    await conn.execute(
      `INSERT INTO merchant_staff (id, merchant_id, location_id, user_id, staff_role, is_active)
       VALUES
        (?, ?, NULL, ?, 'MANAGER', 1),
        (?, ?, ?, ?, 'COUNTER_STAFF', 1),
        (?, ?, ?, ?, 'MANAGER', 1),
        (?, ?, ?, ?, 'COUNTER_STAFF', 0)`,
      [
        crypto.randomUUID(), SEED_IDS.bakeryMerchant, SEED_IDS.bakeryOwnerUser,
        crypto.randomUUID(), SEED_IDS.bakeryMerchant, SEED_IDS.bakeryLocation, SEED_IDS.bakeryStaffUser,
        crypto.randomUUID(), SEED_IDS.bakeryMerchant, SEED_IDS.bakeryLocationCivilLines, SEED_IDS.bakeryManagerUser,
        crypto.randomUUID(), SEED_IDS.bakeryMerchant, SEED_IDS.bakeryLocation, SEED_IDS.bakeryInactiveStaffUser,
      ],
    );

    // 6. Merchant Payout Accounts (2 Verified, 1 Unverified awaiting admin verification)
    const bakeBankEnc = encryptField('34980011224821', config.PAYOUT_DATA_KEY);
    const cafeBankEnc = encryptField('50100088449104', config.PAYOUT_DATA_KEY);
    const kitchenBankEnc = encryptField('11220099337755', config.PAYOUT_DATA_KEY);

    await conn.execute(
      `INSERT INTO merchant_payout_accounts
        (id, merchant_id, account_holder_name, upi_vpa, bank_account_enc, bank_ifsc, bank_account_last4, verified_at, verified_by_admin_id)
       VALUES
        (?, ?, 'Sadar Artisan Bakehouse', 'sadarbakehouse@okicici', ?, 'ICIC0001234', '4821', ?, ?),
        (?, ?, 'Civil Lines Brew & Bites', 'civillinescafe@ybl', ?, 'HDFC0004567', '9104', ?, ?),
        (?, ?, 'Station Road Homestyle Kitchen', 'homestylelmp@oksbi', ?, 'SBIN0007890', '7755', NULL, NULL)`,
      [
        crypto.randomUUID(), SEED_IDS.bakeryMerchant, bakeBankEnc, verifiedAt, SEED_IDS.adminUser,
        crypto.randomUUID(), SEED_IDS.cafeMerchant, cafeBankEnc, verifiedAt, SEED_IDS.adminUser,
        crypto.randomUUID(), SEED_IDS.kitchenMerchant, kitchenBankEnc,
      ],
    );

    // 7. Reusable Products & Multi-State Daily Listings
    // Ensure pickup window is active NOW + 3 hours so QR scanner & checkout both work cleanly
    const pickupStartActive = minsAgo(15);
    const pickupEndActive = hoursFromNow(3);
    const pickupStartLater = minsFromNow(45);
    const pickupEndLater = hoursFromNow(5);
    const expiredStart = hoursAgo(28);
    const expiredEnd = hoursAgo(25);
    const preparedAtRecent = hoursAgo(2);
    const bestBeforeFuture = hoursFromNow(18);
    const bestBeforePast = hoursAgo(20);

    interface SeedListingSpec {
      id: string;
      productId: string;
      merchantId: string;
      locationId: string;
      title: string;
      description: string;
      category: 'BAKERY' | 'MEALS' | 'CAFE' | 'GROCERIES' | 'DESSERTS';
      listingType:
        | 'PASTRY'
        | 'CAKE'
        | 'BREAD_BUN'
        | 'SAVOURY_SNACK'
        | 'DESSERT'
        | 'MEAL'
        | 'CAFE_COMBO'
        | 'GROCERY_PACK'
        | 'ITEM';
      imageUrl: string;
      originalPricePaise: number;
      discountedPricePaise: number;
      totalQty: number;
      availableQty: number;
      reservedQty: number;
      collectedQty: number;
      maxPerOrder: number;
      pickupStart: Date;
      pickupEnd: Date;
      preparedAt: Date;
      bestBefore: Date;
      allergens: string[];
      dietaryTags: string[];
      dietaryType: 'VEG' | 'EGG' | 'NON_VEG';
      storageInstructions: string;
      collectionInstructions: string;
      batchCode: string;
      portionLabel: string;
      status:
        | 'DRAFT'
        | 'ACTIVE'
        | 'PAUSED'
        | 'SOLD_OUT'
        | 'EXPIRED'
        | 'WITHDRAWN'
        | 'MODERATED_BLOCKED';
      moderationReason?: string;
      archivedAt?: Date;
      reuseProductId?: string;
    }

    const pId = (suffix: string) => `00000000-0000-4000-8000-0000000004${suffix}`;

    const listingSpecs: SeedListingSpec[] = [
      {
        id: SEED_IDS.listingSourdough,
        productId: pId('01'),
        merchantId: SEED_IDS.bakeryMerchant,
        locationId: SEED_IDS.bakeryLocation,
        title: 'Fresh Whole-Wheat Loaf & Garlic Buns',
        description: 'Oven-fresh evening batch: 1 whole-wheat sourdough bread loaf and 2 herb garlic buns.',
        category: 'BAKERY',
        listingType: 'BREAD_BUN',
        imageUrl: '/assets/food-bakery.svg',
        originalPricePaise: 26000,
        discountedPricePaise: 15000,
        totalQty: 14,
        availableQty: 11,
        reservedQty: 0,
        collectedQty: 3, // order 0901 (qty 2) + order 0902 (qty 1)
        maxPerOrder: 4,
        pickupStart: pickupStartActive,
        pickupEnd: pickupEndActive,
        preparedAt: preparedAtRecent,
        bestBefore: bestBeforeFuture,
        allergens: ['GLUTEN', 'DAIRY'],
        dietaryTags: ['VEG'],
        dietaryType: 'VEG',
        storageInstructions: 'Store in breathable paper bag; warm 3 mins before serving.',
        collectionInstructions: 'Show QR code at Sadar Bazar counter.',
        batchCode: 'BATCH-LMP-BK-01',
        portionLabel: '1 loaf + 2 buns (~550g)',
        status: 'ACTIVE',
      },
      {
        id: SEED_IDS.listingCroissantBox,
        productId: pId('02'),
        merchantId: SEED_IDS.bakeryMerchant,
        locationId: SEED_IDS.bakeryLocation,
        title: 'Butter Patties & Vanilla Cream Rolls (4 pcs)',
        description: '2 flaky baked paneer patties and 2 fresh vanilla cream rolls from our afternoon bake.',
        category: 'BAKERY',
        listingType: 'SAVOURY_SNACK',
        imageUrl: '/assets/food-bakery.svg',
        originalPricePaise: 34000,
        discountedPricePaise: 18000,
        totalQty: 10,
        availableQty: 9,
        reservedQty: 1, // order 0903 CONFIRMED QR ticket
        collectedQty: 0,
        maxPerOrder: 3,
        pickupStart: pickupStartActive,
        pickupEnd: pickupEndActive,
        preparedAt: preparedAtRecent,
        bestBefore: bestBeforeFuture,
        allergens: ['GLUTEN', 'DAIRY'],
        dietaryTags: ['VEG'],
        dietaryType: 'VEG',
        storageInstructions: 'Keep in cool dry container; consume same evening.',
        collectionInstructions: 'Show QR code at Sadar Bazar pastry counter.',
        batchCode: 'BATCH-LMP-BK-02',
        portionLabel: 'Box of 4 pcs (~320g)',
        status: 'ACTIVE',
      },
      {
        id: SEED_IDS.listingPastryBag,
        productId: pId('03'),
        merchantId: SEED_IDS.bakeryMerchant,
        locationId: SEED_IDS.bakeryLocationCivilLines,
        title: 'Belgian Chocolate Truffle Pastry (2 pcs)',
        description: 'Two rich dark chocolate sponge & ganache truffle pastry slices baked with fresh farm eggs.',
        category: 'DESSERTS',
        listingType: 'PASTRY',
        imageUrl: '/assets/food-desserts.svg',
        originalPricePaise: 42000,
        discountedPricePaise: 19900,
        totalQty: 8,
        availableQty: 7,
        reservedQty: 0,
        collectedQty: 1, // order 0908 collected
        maxPerOrder: 2,
        pickupStart: pickupStartActive,
        pickupEnd: pickupEndActive,
        preparedAt: preparedAtRecent,
        bestBefore: bestBeforeFuture,
        allergens: ['GLUTEN', 'DAIRY', 'EGGS'],
        dietaryTags: ['EGG'],
        dietaryType: 'EGG',
        storageInstructions: 'Keep refrigerated at 4°C; best consumed within 12 hours.',
        collectionInstructions: 'Show pickup QR at Civil Lines dessert counter.',
        batchCode: 'BATCH-LMP-DS-01',
        portionLabel: '2 pastry slices (~240g)',
        status: 'ACTIVE',
      },
      {
        id: SEED_IDS.listingEgglessCake,
        productId: pId('04'),
        merchantId: SEED_IDS.bakeryMerchant,
        locationId: SEED_IDS.bakeryLocationCivilLines,
        title: 'Eggless Pineapple Fresh Cream Cake (500g)',
        description: 'Whole 500g pure eggless vanilla sponge layered with pineapple compote and whipped cream.',
        category: 'DESSERTS',
        listingType: 'CAKE',
        imageUrl: '/assets/food-desserts.svg',
        originalPricePaise: 55000,
        discountedPricePaise: 27500,
        totalQty: 6,
        availableQty: 5,
        reservedQty: 0,
        collectedQty: 1, // order 0906 collected
        maxPerOrder: 2,
        pickupStart: pickupStartLater,
        pickupEnd: pickupEndLater,
        preparedAt: preparedAtRecent,
        bestBefore: bestBeforeFuture,
        allergens: ['GLUTEN', 'DAIRY'],
        dietaryTags: ['VEG'],
        dietaryType: 'VEG',
        storageInstructions: 'Refrigerate immediately at 2–5°C; consume within 24 hours.',
        collectionInstructions: 'Show pickup QR at Civil Lines main cake counter.',
        batchCode: 'BATCH-LMP-DS-02',
        portionLabel: 'Whole cake · 500g',
        status: 'ACTIVE',
      },
      {
        id: SEED_IDS.listingColdBrewMeal,
        productId: pId('05'),
        merchantId: SEED_IDS.cafeMerchant,
        locationId: SEED_IDS.cafeLocation,
        title: 'Smoked Chicken Herb Panini + Iced Coffee',
        description: 'Freshly grilled herb-roasted chicken & cheese panini paired with chilled house coffee.',
        category: 'CAFE',
        listingType: 'CAFE_COMBO',
        imageUrl: '/assets/food-cafe.svg',
        originalPricePaise: 36000,
        discountedPricePaise: 17900,
        totalQty: 12,
        availableQty: 9,
        reservedQty: 1, // order 0904 PAYMENT_PENDING
        collectedQty: 2, // order 0905 qty 2
        maxPerOrder: 3,
        pickupStart: pickupStartActive,
        pickupEnd: pickupEndActive,
        preparedAt: preparedAtRecent,
        bestBefore: bestBeforeFuture,
        allergens: ['GLUTEN', 'DAIRY'],
        dietaryTags: ['NON_VEG'],
        dietaryType: 'NON_VEG',
        storageInstructions: 'Refrigerate coffee if not consumed immediately; enjoy panini warm.',
        collectionInstructions: 'Pickup at Station Road espresso counter.',
        batchCode: 'BATCH-LMP-CF-01',
        portionLabel: '1 panini + 300ml coffee',
        status: 'ACTIVE',
      },
      {
        id: SEED_IDS.listingThali,
        productId: pId('06'),
        merchantId: SEED_IDS.kitchenMerchant,
        locationId: SEED_IDS.kitchenLocation,
        title: 'Homestyle North Indian Veg Thali Box',
        description: 'Dal tadka, seasonal paneer sabzi, jeera rice, 4 tawa rotis, and boondi raita packed hot.',
        category: 'MEALS',
        listingType: 'MEAL',
        imageUrl: '/assets/food-meals.svg',
        originalPricePaise: 24000,
        discountedPricePaise: 12000,
        totalQty: 16,
        availableQty: 13,
        reservedQty: 1, // order 0909 NO_SHOW hold still unresolved
        collectedQty: 2, // order 0907 qty 2
        maxPerOrder: 4,
        pickupStart: pickupStartActive,
        pickupEnd: pickupEndActive,
        preparedAt: preparedAtRecent,
        bestBefore: bestBeforeFuture,
        allergens: ['DAIRY', 'GLUTEN'],
        dietaryTags: ['VEG'],
        dietaryType: 'VEG',
        storageInstructions: 'Consume within 3 hours or refrigerate and reheat above 75°C.',
        collectionInstructions: 'Show QR at LRP Chauraha kitchen window B.',
        batchCode: 'BATCH-LMP-ML-01',
        portionLabel: '1 full meal thali (~650g)',
        status: 'ACTIVE',
      },
      {
        id: SEED_IDS.listingProduceCrate,
        productId: pId('07'),
        merchantId: SEED_IDS.kitchenMerchant,
        locationId: SEED_IDS.kitchenLocation,
        title: 'Fresh Chopped Salad & Greens Pack (500g)',
        description: 'Crisp cucumber, lettuce, tomatoes, and coriander prepped fresh today.',
        category: 'GROCERIES',
        listingType: 'GROCERY_PACK',
        imageUrl: '/assets/food-groceries.svg',
        originalPricePaise: 16000,
        discountedPricePaise: 8000,
        totalQty: 8,
        availableQty: 6,
        reservedQty: 0,
        collectedQty: 2, // order 0912 qty 2
        maxPerOrder: 3,
        pickupStart: pickupStartLater,
        pickupEnd: pickupEndLater,
        preparedAt: preparedAtRecent,
        bestBefore: bestBeforeFuture,
        allergens: ['NONE'],
        dietaryTags: ['VEG', 'VEGAN', 'GLUTEN_FREE', 'DAIRY_FREE'],
        dietaryType: 'VEG',
        storageInstructions: 'Keep refrigerated at 2-4°C; rinse before use.',
        collectionInstructions: 'Show QR at LRP Chauraha kitchen window B.',
        batchCode: 'BATCH-LMP-GR-01',
        portionLabel: '500g chilled pack',
        status: 'ACTIVE',
      },
      {
        id: SEED_IDS.listingDraftPuffBox,
        productId: pId('08'),
        merchantId: SEED_IDS.bakeryMerchant,
        locationId: SEED_IDS.bakeryLocation,
        title: 'Multigrain Focaccia & Herb Focaccia Pair',
        description: 'Draft batch for late evening oven release: rosemary-olive oil multigrain focaccia squares.',
        category: 'BAKERY',
        listingType: 'BREAD_BUN',
        imageUrl: '/assets/food-bakery.svg',
        originalPricePaise: 30000,
        discountedPricePaise: 16500,
        totalQty: 6,
        availableQty: 6,
        reservedQty: 0,
        collectedQty: 0,
        maxPerOrder: 2,
        pickupStart: pickupStartLater,
        pickupEnd: pickupEndLater,
        preparedAt: preparedAtRecent,
        bestBefore: bestBeforeFuture,
        allergens: ['GLUTEN'],
        dietaryTags: ['VEG', 'VEGAN'],
        dietaryType: 'VEG',
        storageInstructions: 'Keep in airtight box; toast 2 mins before serving.',
        collectionInstructions: 'Collect at Sadar Bazar bread shelf.',
        batchCode: 'BATCH-LMP-BK-DRAFT',
        portionLabel: '2 focaccia squares (~380g)',
        status: 'DRAFT',
      },
      {
        id: SEED_IDS.listingExpiredSourdough,
        productId: pId('01'), // Reuses sourdough product so merchant sees product reuse history
        reuseProductId: pId('01'),
        merchantId: SEED_IDS.bakeryMerchant,
        locationId: SEED_IDS.bakeryLocation,
        title: 'Fresh Whole-Wheat Loaf & Garlic Buns',
        description: 'Yesterday evening oven batch (ready for one-click reuse tonight).',
        category: 'BAKERY',
        listingType: 'BREAD_BUN',
        imageUrl: '/assets/food-bakery.svg',
        originalPricePaise: 26000,
        discountedPricePaise: 15000,
        totalQty: 5,
        availableQty: 0,
        reservedQty: 0,
        collectedQty: 0,
        maxPerOrder: 3,
        pickupStart: expiredStart,
        pickupEnd: expiredEnd,
        preparedAt: hoursAgo(30),
        bestBefore: bestBeforePast,
        allergens: ['GLUTEN', 'DAIRY'],
        dietaryTags: ['VEG'],
        dietaryType: 'VEG',
        storageInstructions: 'Store in breathable paper bag; warm 3 mins before serving.',
        collectionInstructions: 'Show QR code at Sadar Bazar counter.',
        batchCode: 'BATCH-LMP-BK-YEST',
        portionLabel: '1 loaf + 2 buns (~550g)',
        status: 'EXPIRED',
      },
      {
        id: SEED_IDS.listingExpiredGulabJamun,
        productId: pId('09'),
        merchantId: SEED_IDS.bakeryMerchant,
        locationId: SEED_IDS.bakeryLocationCivilLines,
        title: 'Warm Khoya Gulab Jamun Box (6 pcs)',
        description: 'Traditional soft milk-solid dumplings in light cardamom sugar syrup from yesterday batch.',
        category: 'DESSERTS',
        listingType: 'DESSERT',
        imageUrl: '/assets/food-desserts.svg',
        originalPricePaise: 28000,
        discountedPricePaise: 14000,
        totalQty: 6,
        availableQty: 0,
        reservedQty: 0,
        collectedQty: 0,
        maxPerOrder: 2,
        pickupStart: expiredStart,
        pickupEnd: expiredEnd,
        preparedAt: hoursAgo(30),
        bestBefore: bestBeforePast,
        allergens: ['DAIRY', 'GLUTEN', 'TREE_NUTS'],
        dietaryTags: ['VEG'],
        dietaryType: 'VEG',
        storageInstructions: 'Keep chilled; warm gently for 20 seconds before serving.',
        collectionInstructions: 'Ask for dessert counter at Civil Lines outlet.',
        batchCode: 'BATCH-LMP-GJ-YEST',
        portionLabel: '6 pcs syrup box (~400g)',
        status: 'EXPIRED',
      },
      {
        id: SEED_IDS.listingArchivedMuffins,
        productId: pId('10'),
        merchantId: SEED_IDS.bakeryMerchant,
        locationId: SEED_IDS.bakeryLocation,
        title: 'Double Chocolate Walnut Muffin (2 pcs)',
        description: 'Archived seasonal batch retained for historical order receipts.',
        category: 'BAKERY',
        listingType: 'PASTRY',
        imageUrl: '/assets/food-bakery.svg',
        originalPricePaise: 22000,
        discountedPricePaise: 11000,
        totalQty: 4,
        availableQty: 0,
        reservedQty: 0,
        collectedQty: 2,
        maxPerOrder: 2,
        pickupStart: expiredStart,
        pickupEnd: expiredEnd,
        preparedAt: hoursAgo(32),
        bestBefore: bestBeforePast,
        allergens: ['GLUTEN', 'DAIRY', 'TREE_NUTS'],
        dietaryTags: ['VEG'],
        dietaryType: 'VEG',
        storageInstructions: 'Store airtight at room temperature.',
        collectionInstructions: 'Collect at Sadar Bazar bakery counter.',
        batchCode: 'BATCH-LMP-ARC-01',
        portionLabel: '2 muffins (~220g)',
        status: 'EXPIRED',
        archivedAt: hoursAgo(12),
      },
      {
        id: SEED_IDS.listingSoldOutBrownies,
        productId: pId('10'),
        reuseProductId: pId('10'),
        merchantId: SEED_IDS.cafeMerchant,
        locationId: SEED_IDS.cafeLocation,
        title: 'Espresso Fudge Brownie Squares (2 pcs)',
        description: 'Rich espresso-infused fudge brownies topped with toasted walnuts — tonight batch sold out.',
        category: 'DESSERTS',
        listingType: 'DESSERT',
        imageUrl: '/assets/food-cafe.svg',
        originalPricePaise: 26000,
        discountedPricePaise: 13000,
        totalQty: 4,
        availableQty: 0,
        reservedQty: 0,
        collectedQty: 4,
        maxPerOrder: 2,
        pickupStart: pickupStartActive,
        pickupEnd: pickupEndActive,
        preparedAt: preparedAtRecent,
        bestBefore: bestBeforeFuture,
        allergens: ['GLUTEN', 'DAIRY', 'TREE_NUTS'],
        dietaryTags: ['VEG'],
        dietaryType: 'VEG',
        storageInstructions: 'Keep in cool dry container.',
        collectionInstructions: 'Station Road espresso counter.',
        batchCode: 'BATCH-LMP-SOLDOUT',
        portionLabel: '2 brownie squares (~200g)',
        status: 'SOLD_OUT',
      },
      {
        id: SEED_IDS.listingPausedSandwich,
        productId: pId('11'),
        merchantId: SEED_IDS.cafeMerchant,
        locationId: SEED_IDS.cafeLocation,
        title: 'Spinach Corn & Cheese Grilled Club',
        description: 'Temporarily paused while evening panini grill batch is replenished.',
        category: 'CAFE',
        listingType: 'CAFE_COMBO',
        imageUrl: '/assets/food-cafe.svg',
        originalPricePaise: 22000,
        discountedPricePaise: 12000,
        totalQty: 5,
        availableQty: 5,
        reservedQty: 0,
        collectedQty: 0,
        maxPerOrder: 2,
        pickupStart: pickupStartActive,
        pickupEnd: pickupEndActive,
        preparedAt: preparedAtRecent,
        bestBefore: bestBeforeFuture,
        allergens: ['GLUTEN', 'DAIRY'],
        dietaryTags: ['VEG'],
        dietaryType: 'VEG',
        storageInstructions: 'Enjoy warm or grill lightly for 90 seconds.',
        collectionInstructions: 'Station Road espresso counter.',
        batchCode: 'BATCH-LMP-PAUSE',
        portionLabel: '2 grilled halves (~280g)',
        status: 'PAUSED',
      },
      {
        id: SEED_IDS.listingModeratedBlocked,
        productId: pId('12'),
        merchantId: SEED_IDS.kitchenMerchant,
        locationId: SEED_IDS.kitchenLocation,
        title: 'Chef Special Surprise Mixed Platter',
        description: 'Blocked by compliance moderation: Dezzlr requires exact itemized food declarations instead of unlabelled mixed platters.',
        category: 'MEALS',
        listingType: 'MEAL',
        imageUrl: '/assets/food-meals.svg',
        originalPricePaise: 30000,
        discountedPricePaise: 15000,
        totalQty: 4,
        availableQty: 0,
        reservedQty: 0,
        collectedQty: 0,
        maxPerOrder: 2,
        pickupStart: pickupStartActive,
        pickupEnd: pickupEndActive,
        preparedAt: preparedAtRecent,
        bestBefore: bestBeforeFuture,
        allergens: ['DAIRY'],
        dietaryTags: ['VEG'],
        dietaryType: 'VEG',
        storageInstructions: 'Refrigerate promptly.',
        collectionInstructions: 'Window B.',
        batchCode: 'BATCH-LMP-MOD-01',
        portionLabel: 'Mixed platter',
        status: 'MODERATED_BLOCKED',
        moderationReason: 'Item description must specify exact dish names and allergens per Dezzlr policy.',
      },
    ];

    const insertedProducts = new Set<string>();
    for (const l of listingSpecs) {
      if (!insertedProducts.has(l.productId)) {
        insertedProducts.add(l.productId);
        await conn.execute(
          `INSERT INTO products
            (id, merchant_id, title, description, category, listing_type, dietary_type,
             portion_label, image_url, allergens_json, dietary_tags_json,
             storage_instructions, collection_instructions, is_demo_fixture)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [
            l.productId,
            l.merchantId,
            l.title,
            l.description,
            l.category,
            l.listingType,
            l.dietaryType,
            l.portionLabel,
            l.imageUrl,
            JSON.stringify(l.allergens),
            JSON.stringify(l.dietaryTags),
            l.storageInstructions,
            l.collectionInstructions,
          ],
        );
      }

      await conn.execute(
        `INSERT INTO food_listings
          (id, merchant_id, product_id, location_id, title, description, category, listing_type, image_url,
           original_price_paise, discounted_price_paise, total_qty, available_qty, reserved_qty, collected_qty,
           max_per_order, pickup_start, pickup_end, prepared_at, best_before,
           allergens_json, dietary_tags_json, dietary_type, storage_instructions, collection_instructions,
           batch_code, portion_label, status, moderation_reason, archived_at, is_demo_fixture)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          l.id,
          l.merchantId,
          l.productId,
          l.locationId,
          l.title,
          l.description,
          l.category,
          l.listingType,
          l.imageUrl,
          l.originalPricePaise,
          l.discountedPricePaise,
          l.totalQty,
          l.availableQty,
          l.reservedQty,
          l.collectedQty,
          l.maxPerOrder,
          l.pickupStart,
          l.pickupEnd,
          l.preparedAt,
          l.bestBefore,
          JSON.stringify(l.allergens),
          JSON.stringify(l.dietaryTags),
          l.dietaryType,
          l.storageInstructions,
          l.collectionInstructions,
          l.batchCode,
          l.portionLabel,
          l.status,
          l.moderationReason ?? null,
          l.archivedAt ?? null,
        ],
      );
    }

    // 8. Customer Favorites
    await conn.execute(
      `INSERT INTO user_favorites (id, user_id, location_id)
       VALUES (?, ?, ?), (?, ?, ?), (?, ?, ?)`,
      [
        crypto.randomUUID(), SEED_IDS.customerUser, SEED_IDS.bakeryLocation,
        crypto.randomUUID(), SEED_IDS.customerUser, SEED_IDS.cafeLocation,
        crypto.randomUUID(), SEED_IDS.customer2User, SEED_IDS.bakeryLocationCivilLines,
      ],
    );

    // 9. Payout Batches (1 Completed PAID Batch + 1 Processing EXPORTED Batch)
    await conn.execute(
      `INSERT INTO payout_batches
        (id, created_by_admin_id, status, total_paise, merchant_count, notes, created_at, paid_at)
       VALUES
        (?, ?, 'PAID', 65800, 2, 'Dev Weekly Settlement Batch #1 — completed UPI/NEFT cycle', ?, ?),
        (?, ?, 'EXPORTED', 15000, 1, 'Dev Weekly Settlement Batch #2 — exported CSV, awaiting UTR confirmation', ?, NULL)`,
      [
        SEED_IDS.batchPaid, SEED_IDS.adminUser, daysAgo(4), daysAgo(4),
        SEED_IDS.batchExportedProcessing, SEED_IDS.adminUser, daysAgo(1),
      ],
    );

    await conn.execute(
      `INSERT INTO payout_batch_items
        (id, batch_id, merchant_id, amount_paise, payable_count, payout_method, destination_snapshot, utr, paid_at)
       VALUES
        (?, ?, ?, 30000, 1, 'UPI', 'sadarbakehouse@okicici (Sadar Artisan Bakehouse)', 'DEVUTR20261210BAK01', ?),
        (?, ?, ?, 35800, 1, 'UPI', 'civillinescafe@ybl (Civil Lines Brew & Bites)', 'DEVUTR20261210CAF02', ?),
        (?, ?, ?, 15000, 1, 'UPI', 'sadarbakehouse@okicici (Sadar Artisan Bakehouse)', NULL, NULL)`,
      [
        crypto.randomUUID(), SEED_IDS.batchPaid, SEED_IDS.bakeryMerchant, daysAgo(4),
        crypto.randomUUID(), SEED_IDS.batchPaid, SEED_IDS.cafeMerchant, daysAgo(4),
        crypto.randomUUID(), SEED_IDS.batchExportedProcessing, SEED_IDS.bakeryMerchant,
      ],
    );

    // 10. Orders Across Complete Lifecycle (Strictly honoring financial conservation checkPaise === 0!)
    const confirmedNonce = '00112233445566778899aabbccddeeff';
    const confirmedQrToken = signQrToken(
      {
        v: 1,
        oid: SEED_IDS.orderConfirmedQrTicket,
        mid: SEED_IDS.bakeryMerchant,
        lid: SEED_IDS.bakeryLocation,
        uid: SEED_IDS.customerUser,
        nonce: confirmedNonce,
        exp: Math.floor(pickupEndActive.getTime() / 1000),
      },
      config.QR_SIGNING_SECRET,
    );
    const confirmedQrHash = hashQrToken(confirmedQrToken);

    const policyText =
      'Cancel at least 30 minutes before pickup start for a full refund (food + platform fee).';

    interface SeedOrderSpec {
      id: string;
      orderNumber: string;
      customerId: string;
      merchantId: string;
      locationId: string;
      status:
        | 'RESERVED'
        | 'FEE_PENDING'
        | 'PAYMENT_PENDING'
        | 'CONFIRMED'
        | 'COLLECTED'
        | 'EXPIRED'
        | 'CANCELLED'
        | 'NO_SHOW'
        | 'NO_SHOW_FORFEITED'
        | 'REFUND_REQUIRED'
        | 'REFUNDED';
      feePayStatus: 'UNPAID' | 'PENDING' | 'PAID' | 'FAILED' | 'REFUND_PENDING' | 'REFUNDED';
      settlementOutcome: 'COLLECTED' | 'FORFEITED_TO_MERCHANT' | 'REFUNDED_FOOD' | 'REFUNDED_FULL' | null;
      disputeStatus?: 'NONE' | 'OPEN' | 'RESOLVED_CUSTOMER' | 'RESOLVED_MERCHANT';
      sellerDecision?: 'PENDING' | 'RESOLD' | 'UNSOLD' | 'DEFAULT_REFUND' | null;
      sellerDecisionDeadlineAt?: Date | null;
      sellerDecisionAt?: Date | null;
      sellerDecisionNote?: string | null;
      foodPaise: number;
      feePaise: number;
      refundedPaise: number;
      chargedPaise: number;
      pickupStart: Date;
      pickupEnd: Date;
      expiresAt: Date;
      createdAt: Date;
      confirmedAt?: Date | null;
      collectedAt?: Date | null;
      collectedBy?: string | null;
      cancelledAt?: Date | null;
      cancellationReason?: string | null;
      noShowAt?: Date | null;
      pickupCode?: string | null;
      qrNonce?: string | null;
      qrTokenHash?: string | null;
      receiptNumber?: string | null;
      listing: SeedListingSpec;
      qty: number;
      attempt?: {
        status: 'CREATED' | 'CAPTURED' | 'FAILED' | 'REFUND_PENDING' | 'PARTIALLY_REFUNDED' | 'REFUNDED';
        refundedPaise?: number;
        failureCode?: string;
        failureReason?: string;
      };
      refund?: {
        kind: 'FULL' | 'FOOD_ONLY' | 'FEE_ONLY' | 'PARTIAL';
        amountPaise: number;
        status: 'PENDING' | 'PROCESSED' | 'FAILED';
        gatewayRefundId?: string;
        attempts?: number;
        lastError?: string;
        reason: string;
      };
      payable?: {
        kind?: 'PAYABLE' | 'ADJUSTMENT';
        amountPaise: number;
        status: 'PENDING_HOLD' | 'ELIGIBLE' | 'HELD_DISPUTE' | 'BATCHED' | 'PAID' | 'VOID';
        eligibleAt: Date;
        batchId?: string | null;
      };
      adjustmentPayable?: {
        amountPaise: number;
        status: 'ELIGIBLE' | 'BATCHED' | 'PAID';
        eligibleAt: Date;
      };
    }

    const orders: SeedOrderSpec[] = [
      // #1 Confirmed QR Pickup Ticket (Ready to scan right now for Diya / Bakery Counter!)
      {
        id: SEED_IDS.orderConfirmedQrTicket,
        orderNumber: 'DZ-20261215-QR01',
        customerId: SEED_IDS.customerUser,
        merchantId: SEED_IDS.bakeryMerchant,
        locationId: SEED_IDS.bakeryLocation,
        status: 'CONFIRMED',
        feePayStatus: 'PAID',
        settlementOutcome: null,
        foodPaise: 18000,
        feePaise: 900,
        chargedPaise: 18900,
        refundedPaise: 0,
        pickupStart: pickupStartActive,
        pickupEnd: pickupEndActive,
        expiresAt: pickupStartActive,
        createdAt: minsAgo(25),
        confirmedAt: minsAgo(22),
        pickupCode: 'BAK401',
        qrNonce: confirmedNonce,
        qrTokenHash: confirmedQrHash,
        receiptNumber: 'DZ-FEE-20261215-BAK401',
        listing: listingSpecs[1]!, // Butter Patties & Cream Rolls
        qty: 1,
        attempt: { status: 'CAPTURED' },
      },
      // #2 Payment Pending Active Hold (Rahul — has FAILED previous attempt so Retry initiates a clean new Razorpay order!)
      {
        id: SEED_IDS.orderPaymentPendingHold,
        orderNumber: 'DZ-20261215-HOLD',
        customerId: SEED_IDS.customer2User,
        merchantId: SEED_IDS.cafeMerchant,
        locationId: SEED_IDS.cafeLocation,
        status: 'PAYMENT_PENDING',
        feePayStatus: 'PENDING',
        settlementOutcome: null,
        foodPaise: 17900,
        feePaise: 900,
        chargedPaise: 0,
        refundedPaise: 0,
        pickupStart: pickupStartActive,
        pickupEnd: pickupEndActive,
        expiresAt: minsFromNow(15),
        createdAt: minsAgo(2),
        listing: listingSpecs[4]!, // Panini + Iced Coffee
        qty: 1,
        attempt: {
          status: 'FAILED',
          failureCode: 'PAYMENT_CANCELLED',
          failureReason: 'Customer exited checkout before completing UPI authorization',
        },
      },
      // #3 Collected + Paid Batch 1 (Bakehouse)
      {
        id: SEED_IDS.orderCollectedPaidBatch1,
        orderNumber: 'DZ-20261209-0901',
        customerId: SEED_IDS.customer2User,
        merchantId: SEED_IDS.bakeryMerchant,
        locationId: SEED_IDS.bakeryLocation,
        status: 'COLLECTED',
        feePayStatus: 'PAID',
        settlementOutcome: 'COLLECTED',
        foodPaise: 30000,
        feePaise: 1500,
        chargedPaise: 31500,
        refundedPaise: 0,
        pickupStart: daysAgo(6),
        pickupEnd: new Date(daysAgo(6).getTime() + 7200_000),
        expiresAt: daysAgo(6),
        createdAt: daysAgo(6),
        confirmedAt: daysAgo(6),
        collectedAt: daysAgo(6),
        collectedBy: SEED_IDS.bakeryStaffUser,
        pickupCode: 'PK901A',
        receiptNumber: 'DZ-FEE-20261209-0901',
        listing: listingSpecs[0]!, // Sourdough qty 2
        qty: 2,
        attempt: { status: 'CAPTURED' },
        payable: {
          amountPaise: 30000,
          status: 'PAID',
          eligibleAt: daysAgo(5),
          batchId: SEED_IDS.batchPaid,
        },
      },
      // #4 Collected + Paid Batch 1 (Cafe)
      {
        id: SEED_IDS.orderCollectedCafePaid,
        orderNumber: 'DZ-20261210-0905',
        customerId: SEED_IDS.customerUser,
        merchantId: SEED_IDS.cafeMerchant,
        locationId: SEED_IDS.cafeLocation,
        status: 'COLLECTED',
        feePayStatus: 'PAID',
        settlementOutcome: 'COLLECTED',
        foodPaise: 35800,
        feePaise: 1500,
        chargedPaise: 37300,
        refundedPaise: 0,
        pickupStart: daysAgo(5),
        pickupEnd: new Date(daysAgo(5).getTime() + 7200_000),
        expiresAt: daysAgo(5),
        createdAt: daysAgo(5),
        confirmedAt: daysAgo(5),
        collectedAt: daysAgo(5),
        collectedBy: SEED_IDS.cafeOwnerUser,
        pickupCode: 'CF905A',
        receiptNumber: 'DZ-FEE-20261210-0905',
        listing: listingSpecs[4]!, // Panini + Coffee qty 2
        qty: 2,
        attempt: { status: 'CAPTURED' },
        payable: {
          amountPaise: 35800,
          status: 'PAID',
          eligibleAt: daysAgo(4),
          batchId: SEED_IDS.batchPaid,
        },
      },
      // #5 Collected + Batch 2 EXPORTED Processing (Bakehouse)
      {
        id: SEED_IDS.orderCollectedProcessingBatch2,
        orderNumber: 'DZ-20261212-0902',
        customerId: SEED_IDS.customerUser,
        merchantId: SEED_IDS.bakeryMerchant,
        locationId: SEED_IDS.bakeryLocation,
        status: 'COLLECTED',
        feePayStatus: 'PAID',
        settlementOutcome: 'COLLECTED',
        foodPaise: 15000,
        feePaise: 800,
        chargedPaise: 15800,
        refundedPaise: 0,
        pickupStart: daysAgo(3),
        pickupEnd: new Date(daysAgo(3).getTime() + 7200_000),
        expiresAt: daysAgo(3),
        createdAt: daysAgo(3),
        confirmedAt: daysAgo(3),
        collectedAt: daysAgo(3),
        collectedBy: SEED_IDS.bakeryStaffUser,
        pickupCode: 'DIYA01',
        receiptNumber: 'DZ-FEE-20261212-0902',
        listing: listingSpecs[0]!, // Sourdough qty 1
        qty: 1,
        attempt: { status: 'CAPTURED' },
        payable: {
          amountPaise: 15000,
          status: 'BATCHED',
          eligibleAt: daysAgo(2),
          batchId: SEED_IDS.batchExportedProcessing,
        },
      },
      // #6 Collected + Eligible Unbatched (Bakehouse)
      {
        id: SEED_IDS.orderCollectedEligibleBakehouse,
        orderNumber: 'DZ-20261213-0906',
        customerId: SEED_IDS.customer3User,
        merchantId: SEED_IDS.bakeryMerchant,
        locationId: SEED_IDS.bakeryLocationCivilLines,
        status: 'COLLECTED',
        feePayStatus: 'PAID',
        settlementOutcome: 'COLLECTED',
        foodPaise: 27500,
        feePaise: 1400,
        chargedPaise: 28900,
        refundedPaise: 0,
        pickupStart: daysAgo(2),
        pickupEnd: new Date(daysAgo(2).getTime() + 7200_000),
        expiresAt: daysAgo(2),
        createdAt: daysAgo(2),
        confirmedAt: daysAgo(2),
        collectedAt: daysAgo(2),
        collectedBy: SEED_IDS.bakeryManagerUser,
        pickupCode: 'CL906B',
        receiptNumber: 'DZ-FEE-20261213-0906',
        listing: listingSpecs[3]!, // Eggless Pineapple Cake
        qty: 1,
        attempt: { status: 'CAPTURED' },
        payable: {
          amountPaise: 27500,
          status: 'ELIGIBLE',
          eligibleAt: daysAgo(1),
        },
      },
      // #7 Collected + Eligible but Unverified Payout Account (Kitchen — demonstrates payout blocked)
      {
        id: SEED_IDS.orderCollectedUnverifiedKitchen,
        orderNumber: 'DZ-20261213-0907',
        customerId: SEED_IDS.customer2User,
        merchantId: SEED_IDS.kitchenMerchant,
        locationId: SEED_IDS.kitchenLocation,
        status: 'COLLECTED',
        feePayStatus: 'PAID',
        settlementOutcome: 'COLLECTED',
        foodPaise: 24000,
        feePaise: 1200,
        chargedPaise: 25200,
        refundedPaise: 0,
        pickupStart: daysAgo(2),
        pickupEnd: new Date(daysAgo(2).getTime() + 7200_000),
        expiresAt: daysAgo(2),
        createdAt: daysAgo(2),
        confirmedAt: daysAgo(2),
        collectedAt: daysAgo(2),
        collectedBy: SEED_IDS.kitchenOwnerUser,
        pickupCode: 'KT907C',
        receiptNumber: 'DZ-FEE-20261213-0907',
        listing: listingSpecs[5]!, // Veg Thali qty 2
        qty: 2,
        attempt: { status: 'CAPTURED' },
        payable: {
          amountPaise: 24000,
          status: 'ELIGIBLE',
          eligibleAt: daysAgo(1),
        },
      },
      // #8 Collected + PENDING_HOLD inside 24h window (Bakehouse Civil Lines)
      {
        id: SEED_IDS.orderCollectedPendingHoldCafe,
        orderNumber: 'DZ-20261215-0908',
        customerId: SEED_IDS.customerUser,
        merchantId: SEED_IDS.bakeryMerchant,
        locationId: SEED_IDS.bakeryLocationCivilLines,
        status: 'COLLECTED',
        feePayStatus: 'PAID',
        settlementOutcome: 'COLLECTED',
        foodPaise: 19900,
        feePaise: 1000,
        chargedPaise: 20900,
        refundedPaise: 0,
        pickupStart: hoursAgo(4),
        pickupEnd: hoursAgo(2),
        expiresAt: hoursAgo(4),
        createdAt: hoursAgo(5),
        confirmedAt: hoursAgo(5),
        collectedAt: hoursAgo(3),
        collectedBy: SEED_IDS.bakeryManagerUser,
        pickupCode: 'DS908P',
        receiptNumber: 'DZ-FEE-20261215-0908',
        listing: listingSpecs[2]!, // Belgian Chocolate Truffle Pastry
        qty: 1,
        attempt: { status: 'CAPTURED' },
        payable: {
          amountPaise: 19900,
          status: 'PENDING_HOLD',
          eligibleAt: hoursFromNow(21),
        },
      },
      // #9 NO_SHOW awaiting seller decision + Open Dispute
      {
        id: SEED_IDS.orderNoShowPendingDispute,
        orderNumber: 'DZ-20261215-0909',
        customerId: SEED_IDS.customer2User,
        merchantId: SEED_IDS.kitchenMerchant,
        locationId: SEED_IDS.kitchenLocation,
        status: 'NO_SHOW',
        feePayStatus: 'PAID',
        settlementOutcome: null,
        disputeStatus: 'OPEN',
        sellerDecision: 'PENDING',
        sellerDecisionDeadlineAt: hoursFromNow(10),
        foodPaise: 12000,
        feePaise: 600,
        chargedPaise: 12600,
        refundedPaise: 0,
        pickupStart: hoursAgo(5),
        pickupEnd: hoursAgo(2),
        expiresAt: hoursAgo(5),
        createdAt: hoursAgo(6),
        confirmedAt: hoursAgo(6),
        noShowAt: hoursAgo(2),
        pickupCode: 'NS909D',
        receiptNumber: 'DZ-FEE-20261215-0909',
        listing: listingSpecs[5]!, // Veg Thali
        qty: 1,
        attempt: { status: 'CAPTURED' },
      },
      // #10 NO_SHOW_FORFEITED + HELD_DISPUTE payable
      {
        id: SEED_IDS.orderNoShowForfeitedDisputed,
        orderNumber: 'DZ-20261214-0910',
        customerId: SEED_IDS.customer3User,
        merchantId: SEED_IDS.bakeryMerchant,
        locationId: SEED_IDS.bakeryLocation,
        status: 'NO_SHOW_FORFEITED',
        feePayStatus: 'PAID',
        settlementOutcome: 'FORFEITED_TO_MERCHANT',
        disputeStatus: 'OPEN',
        sellerDecision: 'UNSOLD',
        sellerDecisionAt: hoursAgo(12),
        sellerDecisionDeadlineAt: hoursAgo(6),
        sellerDecisionNote: 'Perishable cream patties remained packed until closing; unsold.',
        foodPaise: 18000,
        feePaise: 900,
        chargedPaise: 18900,
        refundedPaise: 0,
        pickupStart: hoursAgo(20),
        pickupEnd: hoursAgo(18),
        expiresAt: hoursAgo(20),
        createdAt: hoursAgo(22),
        confirmedAt: hoursAgo(22),
        noShowAt: hoursAgo(18),
        pickupCode: 'NF910E',
        receiptNumber: 'DZ-FEE-20261214-0910',
        listing: listingSpecs[1]!, // Butter Patties box
        qty: 1,
        attempt: { status: 'CAPTURED' },
        payable: {
          amountPaise: 18000,
          status: 'HELD_DISPUTE',
          eligibleAt: hoursFromNow(6),
        },
      },
      // #11 Early Cancel Full Refund Processed (food + fee)
      {
        id: SEED_IDS.orderRefundedEarlyCancelFull,
        orderNumber: 'DZ-20261211-0911',
        customerId: SEED_IDS.customer3User,
        merchantId: SEED_IDS.cafeMerchant,
        locationId: SEED_IDS.cafeLocation,
        status: 'REFUNDED',
        feePayStatus: 'REFUNDED',
        settlementOutcome: 'REFUNDED_FULL',
        foodPaise: 17900,
        feePaise: 900,
        chargedPaise: 18800,
        refundedPaise: 18800,
        pickupStart: daysAgo(4),
        pickupEnd: new Date(daysAgo(4).getTime() + 7200_000),
        expiresAt: daysAgo(4),
        createdAt: daysAgo(4),
        confirmedAt: daysAgo(4),
        cancelledAt: daysAgo(4),
        cancellationReason: 'Customer cancelled 2 hours before pickup start (eligible for full refund)',
        pickupCode: 'RF911F',
        receiptNumber: 'DZ-FEE-20261211-0911',
        listing: listingSpecs[4]!,
        qty: 1,
        attempt: { status: 'REFUNDED', refundedPaise: 18800 },
        refund: {
          kind: 'FULL',
          amountPaise: 18800,
          status: 'PROCESSED',
          gatewayRefundId: 'rfnd_dev_processed_0911',
          attempts: 1,
          reason: 'Customer early cancellation before cutoff window',
        },
      },
      // #12 REFUND_REQUIRED with FAILED gateway refund attempt (visible in Admin Refunds & Dead-Letter retry)
      {
        id: SEED_IDS.orderRefundRequiredFailedGateway,
        orderNumber: 'DZ-20261214-0912',
        customerId: SEED_IDS.customer2User,
        merchantId: SEED_IDS.kitchenMerchant,
        locationId: SEED_IDS.kitchenLocation,
        status: 'REFUND_REQUIRED',
        feePayStatus: 'REFUND_PENDING',
        settlementOutcome: null,
        foodPaise: 16000,
        feePaise: 800,
        chargedPaise: 16800,
        refundedPaise: 0,
        pickupStart: daysAgo(1),
        pickupEnd: new Date(daysAgo(1).getTime() + 7200_000),
        expiresAt: daysAgo(1),
        createdAt: daysAgo(1),
        confirmedAt: daysAgo(1),
        cancelledAt: daysAgo(1),
        cancellationReason: 'Merchant closed counter unexpectedly; full refund queued',
        pickupCode: 'RR912G',
        receiptNumber: 'DZ-FEE-20261214-0912',
        listing: listingSpecs[6]!, // Greens pack qty 2
        qty: 2,
        attempt: { status: 'REFUND_PENDING', refundedPaise: 0 },
        refund: {
          kind: 'FULL',
          amountPaise: 16800,
          status: 'FAILED',
          attempts: 3,
          lastError: 'RAZORPAY_TEST_GATEWAY_TIMEOUT: Retry via admin refund queue',
          reason: 'Merchant counter closure refund retry needed',
        },
      },
      // #13 Resold Food-Only Refund + VOID payable row (platform fee kept; checkPaise === 0)
      {
        id: SEED_IDS.orderRefundedResoldFoodOnlyVoid,
        orderNumber: 'DZ-20261211-0913',
        customerId: SEED_IDS.customerUser,
        merchantId: SEED_IDS.bakeryMerchant,
        locationId: SEED_IDS.bakeryLocation,
        status: 'REFUNDED',
        feePayStatus: 'PAID',
        settlementOutcome: 'REFUNDED_FOOD',
        disputeStatus: 'RESOLVED_CUSTOMER',
        sellerDecision: 'RESOLD',
        sellerDecisionAt: daysAgo(3),
        sellerDecisionDeadlineAt: daysAgo(3),
        sellerDecisionNote: 'Counter resold batch in evening walk-in queue.',
        foodPaise: 20000,
        feePaise: 1000,
        chargedPaise: 21000,
        refundedPaise: 20000,
        pickupStart: daysAgo(3),
        pickupEnd: new Date(daysAgo(3).getTime() + 7200_000),
        expiresAt: daysAgo(3),
        createdAt: daysAgo(3),
        confirmedAt: daysAgo(3),
        noShowAt: daysAgo(3),
        pickupCode: 'VD913H',
        receiptNumber: 'DZ-FEE-20261211-0913',
        listing: listingSpecs[10]!, // Archived Muffins qty 2
        qty: 2,
        attempt: { status: 'PARTIALLY_REFUNDED', refundedPaise: 20000 },
        refund: {
          kind: 'FOOD_ONLY',
          amountPaise: 20000,
          status: 'PROCESSED',
          gatewayRefundId: 'rfnd_dev_food_0913',
          attempts: 1,
          reason: 'Resold missed pickup — food subtotal refunded, platform fee retained',
        },
        payable: {
          amountPaise: 20000,
          status: 'VOID',
          eligibleAt: daysAgo(2),
        },
      },
      // #14 Post-payout dispute resolved for customer (PAID payable + ADJUSTMENT negative row -> net 0 -> checkPaise === 0!)
      {
        id: SEED_IDS.orderCollectedPostPayoutAdjusted,
        orderNumber: 'DZ-20261208-0916',
        customerId: SEED_IDS.customer2User,
        merchantId: SEED_IDS.bakeryMerchant,
        locationId: SEED_IDS.bakeryLocation,
        status: 'REFUNDED',
        feePayStatus: 'PAID',
        settlementOutcome: 'REFUNDED_FOOD',
        disputeStatus: 'RESOLVED_CUSTOMER',
        foodPaise: 15000,
        feePaise: 800,
        chargedPaise: 15800,
        refundedPaise: 15000,
        pickupStart: daysAgo(7),
        pickupEnd: new Date(daysAgo(7).getTime() + 7200_000),
        expiresAt: daysAgo(7),
        createdAt: daysAgo(7),
        confirmedAt: daysAgo(7),
        collectedAt: daysAgo(7),
        collectedBy: SEED_IDS.bakeryStaffUser,
        pickupCode: 'AJ916J',
        receiptNumber: 'DZ-FEE-20261208-0916',
        listing: listingSpecs[0]!,
        qty: 1,
        attempt: { status: 'PARTIALLY_REFUNDED', refundedPaise: 15000 },
        refund: {
          kind: 'FOOD_ONLY',
          amountPaise: 15000,
          status: 'PROCESSED',
          gatewayRefundId: 'rfnd_dev_adj_0916',
          attempts: 1,
          reason: 'Post-collection quality adjustment resolved in customer favour',
        },
        payable: {
          kind: 'PAYABLE',
          amountPaise: 15000,
          status: 'VOID',
          eligibleAt: daysAgo(6),
        },
      },
      // #15 EXPIRED unpaid hold (Not charged)
      {
        id: SEED_IDS.orderExpiredUnpaidHold,
        orderNumber: 'DZ-20261213-0914',
        customerId: SEED_IDS.customer2User,
        merchantId: SEED_IDS.cafeMerchant,
        locationId: SEED_IDS.cafeLocation,
        status: 'EXPIRED',
        feePayStatus: 'UNPAID',
        settlementOutcome: null,
        foodPaise: 17900,
        feePaise: 900,
        chargedPaise: 0,
        refundedPaise: 0,
        pickupStart: daysAgo(2),
        pickupEnd: new Date(daysAgo(2).getTime() + 7200_000),
        expiresAt: daysAgo(2),
        createdAt: daysAgo(2),
        cancellationReason: 'Reservation hold expired after 5 minutes without payment',
        pickupCode: 'EX914K',
        listing: listingSpecs[4]!,
        qty: 1,
      },
      // #16 CANCELLED unpaid hold (Not charged)
      {
        id: SEED_IDS.orderCancelledUnpaidHold,
        orderNumber: 'DZ-20261214-0915',
        customerId: SEED_IDS.customer3User,
        merchantId: SEED_IDS.bakeryMerchant,
        locationId: SEED_IDS.bakeryLocation,
        status: 'CANCELLED',
        feePayStatus: 'UNPAID',
        settlementOutcome: null,
        foodPaise: 15000,
        feePaise: 800,
        chargedPaise: 0,
        refundedPaise: 0,
        pickupStart: daysAgo(1),
        pickupEnd: new Date(daysAgo(1).getTime() + 7200_000),
        expiresAt: daysAgo(1),
        createdAt: daysAgo(1),
        cancelledAt: daysAgo(1),
        cancellationReason: 'Customer released hold before payment',
        pickupCode: 'CN915L',
        listing: listingSpecs[0]!,
        qty: 1,
      },
    ];

    const attemptIdsByOrder = new Map<string, string>();
    for (const o of orders) {
      const totalPaise = o.foodPaise + o.feePaise;
      await conn.execute(
        `INSERT INTO orders
          (id, order_number, customer_id, merchant_id, location_id,
           status, reservation_fee_payment_status, merchant_payment_status,
           food_handed_over_at, settlement_outcome, dispute_status,
           seller_decision, seller_decision_at, seller_decision_deadline_at, seller_decision_note,
           dezzlr_receipt_number, cancellation_policy_snapshot,
           subtotal_paise, food_subtotal_paise, reservation_fee_paise, reservation_fee_tax_paise,
           platform_fee_paise, merchant_payout_paise, total_paise, amount_charged_paise, refunded_paise,
           reservation_expires_at, pickup_slot_start, pickup_slot_end,
           confirmed_at, collected_at, collected_by_user_id, cancelled_at, cancellation_reason, no_show_at,
           qr_nonce, qr_token_hash, pickup_code, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'UNPAID', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          o.id,
          o.orderNumber,
          o.customerId,
          o.merchantId,
          o.locationId,
          o.status,
          o.feePayStatus,
          o.collectedAt ?? null,
          o.settlementOutcome,
          o.disputeStatus ?? 'NONE',
          o.sellerDecision ?? null,
          o.sellerDecisionAt ?? null,
          o.sellerDecisionDeadlineAt ?? null,
          o.sellerDecisionNote ?? null,
          o.receiptNumber ?? null,
          policyText,
          o.foodPaise,
          o.foodPaise,
          o.feePaise,
          o.feePaise,
          o.foodPaise,
          totalPaise,
          o.chargedPaise,
          o.refundedPaise,
          o.expiresAt,
          o.pickupStart,
          o.pickupEnd,
          o.confirmedAt ?? null,
          o.collectedAt ?? null,
          o.collectedBy ?? null,
          o.cancelledAt ?? null,
          o.cancellationReason ?? null,
          o.noShowAt ?? null,
          o.qrNonce ?? null,
          o.qrTokenHash ?? null,
          o.pickupCode ?? null,
          o.createdAt,
        ],
      );

      // Order Item snapshot
      await conn.execute(
        `INSERT INTO order_items
          (id, order_id, listing_id, title_snapshot, unit_original_price_paise, unit_discounted_price_paise, quantity, line_total_paise, food_safety_snapshot_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          o.id,
          o.listing.id,
          o.listing.title,
          o.listing.originalPricePaise,
          o.listing.discountedPricePaise,
          o.qty,
          o.foodPaise,
          JSON.stringify({
            allergens: lSliceAllergens(o.listing),
            dietaryTags: o.listing.dietaryTags,
            dietaryType: o.listing.dietaryType,
            portionLabel: o.listing.portionLabel,
            batchCode: o.listing.batchCode,
            imageUrl: o.listing.imageUrl,
            preparedAt: o.listing.preparedAt.toISOString(),
            bestBefore: o.listing.bestBefore.toISOString(),
          }),
        ],
      );

      // Order Events timeline
      await conn.execute(
        `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason, created_at)
         VALUES (?, ?, NULL, ?, 'SYSTEM', ?, ?, ?)`,
        [
          crypto.randomUUID(),
          o.id,
          o.status,
          o.customerId,
          `Seeded lifecycle fixture (${o.status})`,
          o.createdAt,
        ],
      );

      // Payment Attempt
      if (o.attempt) {
        const attemptId = crypto.randomUUID();
        attemptIdsByOrder.set(o.id, attemptId);
        const totalAttemptPaise = o.foodPaise + o.feePaise;
        const shortRef = o.orderNumber.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
        await conn.execute(
          `INSERT INTO payment_attempts
            (id, order_id, provider, idempotency_key, gateway_order_id, gateway_payment_id, amount_paise, currency, status, refunded_paise, failure_code, failure_reason, captured_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?, ?)`,
          [
            attemptId,
            o.id,
            attemptProvider,
            `seed-idem-${shortRef}`,
            `gw_ord_seed_${shortRef}`,
            o.attempt.status === 'FAILED' || o.attempt.status === 'CREATED'
              ? null
              : `gw_pay_seed_${shortRef}`,
            totalAttemptPaise,
            o.attempt.status,
            o.attempt.refundedPaise ?? 0,
            o.attempt.failureCode ?? null,
            o.attempt.failureReason ?? null,
            o.attempt.status === 'FAILED' ? null : o.confirmedAt ?? o.createdAt,
            o.createdAt,
          ],
        );
      }

      // Refund record
      if (o.refund) {
        const attemptId = attemptIdsByOrder.get(o.id)!;
        await conn.execute(
          `INSERT INTO refunds
            (id, order_id, payment_attempt_id, gateway_refund_id, amount_paise, kind, reason, idempotency_key, initiated_by_user_id, status, attempts, last_error, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            o.id,
            attemptId,
            o.refund.gatewayRefundId ?? null,
            o.refund.amountPaise,
            o.refund.kind,
            o.refund.reason,
            `seed-ref-${o.id.slice(-4)}`,
            SEED_IDS.adminUser,
            o.refund.status,
            o.refund.attempts ?? 1,
            o.refund.lastError ?? null,
            o.createdAt,
          ],
        );
      }

      // Merchant Payable record
      if (o.payable) {
        await conn.execute(
          `INSERT INTO merchant_payables
            (id, order_id, kind, merchant_id, amount_paise, status, eligible_at, batch_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            o.id,
            o.payable.kind ?? 'PAYABLE',
            o.merchantId,
            o.payable.amountPaise,
            o.payable.status,
            o.payable.eligibleAt,
            o.payable.batchId ?? null,
          ],
        );
      }
    }

    // 11. Reviews (matching location review counts)
    await conn.execute(
      `INSERT INTO reviews (id, order_id, customer_id, merchant_id, location_id, rating, comment, created_at)
       VALUES
        (?, ?, ?, ?, ?, 5, 'Crisp warm sourdough and garlic buns packed cleanly at Sadar Bazar.', ?),
        (?, ?, ?, ?, ?, 5, 'Smooth pickup with QR scan! Freshly baked pastries right at 5 PM.', ?),
        (?, ?, ?, ?, ?, 5, 'Grilled chicken panini & iced coffee were fresh and super value.', ?),
        (?, ?, ?, ?, ?, 4, 'Warm rotis and good quantity paneer thali at LRP kitchen.', ?)`,
      [
        crypto.randomUUID(), SEED_IDS.orderCollectedPaidBatch1, SEED_IDS.customer2User, SEED_IDS.bakeryMerchant, SEED_IDS.bakeryLocation, daysAgo(6),
        crypto.randomUUID(), SEED_IDS.orderCollectedProcessingBatch2, SEED_IDS.customerUser, SEED_IDS.bakeryMerchant, SEED_IDS.bakeryLocation, daysAgo(3),
        crypto.randomUUID(), SEED_IDS.orderCollectedCafePaid, SEED_IDS.customerUser, SEED_IDS.cafeMerchant, SEED_IDS.cafeLocation, daysAgo(5),
        crypto.randomUUID(), SEED_IDS.orderCollectedUnverifiedKitchen, SEED_IDS.customer2User, SEED_IDS.kitchenMerchant, SEED_IDS.kitchenLocation, daysAgo(2),
      ],
    );

    // 12. Merchant Profile Requests (Pending, Approved, Rejected)
    await conn.execute(
      `INSERT INTO merchant_profile_requests
        (id, merchant_id, requested_by_user_id, business_name, public_description, cover_image_url, opening_hours_text, public_contact_phone, status, reviewed_by_admin_id, review_notes, reviewed_at, created_at)
       VALUES
        (?, ?, ?, 'Civil Lines Brew & Bites', 'Specialty espresso, grilled focaccia paninis, and fresh cafe combos baked nightly near Station Road.', NULL, 'Daily evening pickup · 5:30 pm – 10:30 pm IST', '+919800000012', 'PENDING', NULL, NULL, NULL, ?),
        (?, ?, ?, 'Sadar Artisan Bakehouse', 'Neighbourhood bakery crafting slow-fermented sourdough loaves, eggless cream cakes, and flaky evening pastries.', NULL, 'Daily evening pickup · 5:00 pm – 10:00 pm IST', '+919800000010', 'APPROVED', ?, 'Approved updated public storefront tagline and hours', ?, ?),
        (?, ?, ?, 'Station Road Discount Kitchen', 'Cheap leftover restaurant food.', NULL, NULL, NULL, 'REJECTED', ?, 'Storefront bio should describe freshly prepared daily batches clearly.', ?, ?)`,
      [
        crypto.randomUUID(), SEED_IDS.cafeMerchant, SEED_IDS.cafeOwnerUser, hoursAgo(3),
        crypto.randomUUID(), SEED_IDS.bakeryMerchant, SEED_IDS.bakeryOwnerUser, SEED_IDS.adminUser, daysAgo(5), daysAgo(6),
        crypto.randomUUID(), SEED_IDS.kitchenMerchant, SEED_IDS.kitchenOwnerUser, SEED_IDS.adminUser, daysAgo(4), daysAgo(5),
      ],
    );

    // 13. Order Disputes (2 OPEN + 1 RESOLVED_CUSTOMER historical)
    await conn.execute(
      `INSERT INTO order_disputes
        (id, order_id, customer_id, kind, description, status, resolution, admin_note, resolved_by_admin_id, created_at, resolved_at)
       VALUES
        (?, ?, ?, 'I_WAS_THERE', 'Reached pickup window B at 9:40 PM and shutter appeared closed — would like a review.', 'OPEN', NULL, NULL, NULL, ?, NULL),
        (?, ?, ?, 'STORE_CLOSED', 'Traffic held me 10 minutes past closing, counter said item remained unsold.', 'OPEN', NULL, NULL, NULL, ?, NULL),
        (?, ?, ?, 'WRONG_FOOD', 'Eggless pastry requested but chocolate slice appeared different from listing.', 'RESOLVED_CUSTOMER', 'REFUND_FOOD_ONLY', 'Verified photo from customer; food subtotal refunded.', ?, ?, ?)`,
      [
        crypto.randomUUID(), SEED_IDS.orderNoShowPendingDispute, SEED_IDS.customer2User, hoursAgo(1),
        crypto.randomUUID(), SEED_IDS.orderNoShowForfeitedDisputed, SEED_IDS.customer3User, hoursAgo(10),
        crypto.randomUUID(), SEED_IDS.orderCollectedPostPayoutAdjusted, SEED_IDS.customer2User, SEED_IDS.adminUser, daysAgo(6), daysAgo(5),
      ],
    );

    // 14. Food Safety Incidents
    await conn.execute(
      `INSERT INTO food_safety_incidents
        (id, order_id, listing_id, merchant_id, reported_by_user_id, severity, summary, status, action_taken, resolved_by_admin_id, created_at)
       VALUES
        (?, ?, ?, ?, ?, 'HIGH', 'Automated compliance flag: Surprise/unlabelled platter listed without specific allergen and dish names.', 'OPEN', NULL, NULL, ?),
        (?, ?, ?, ?, ?, 'MEDIUM', 'Customer reported slight packaging seal tear during rain transit; verifying counter packing tape.', 'INVESTIGATING', 'Requested kitchen tamper-evident sticker photo verification.', ?, ?)`,
      [
        crypto.randomUUID(), null, SEED_IDS.listingModeratedBlocked, SEED_IDS.kitchenMerchant, SEED_IDS.adminUser, daysAgo(1),
        crypto.randomUUID(), SEED_IDS.orderCollectedUnverifiedKitchen, SEED_IDS.listingThali, SEED_IDS.kitchenMerchant, SEED_IDS.customer2User, SEED_IDS.adminUser, hoursAgo(14),
      ],
    );

    // 15. Support Tickets
    await conn.execute(
      `INSERT INTO support_tickets
        (id, user_id, order_id, merchant_id, category, subject, description, status, resolution_notes, resolved_by_admin_id, created_at)
       VALUES
        (?, ?, ?, ?, 'REFUND_REQUEST', 'Status of refund for closed kitchen counter', 'My evening salad order was cancelled due to counter closure yesterday, checking refund settlement timeline.', 'OPEN', NULL, NULL, ?),
        (?, ?, ?, ?, 'ORDER_ISSUE', 'Counter pickup clarification for Station Road no-show', 'I arrived near LRP Chauraha around closing time and want clarity before seller decision deadline.', 'IN_REVIEW', 'Dispute desk reviewing pickup log and merchant hours.', ?, ?),
        (?, ?, ?, ?, 'ORDER_ISSUE', 'Early cancellation full refund confirmation', 'Cancelled early before 30 min cutoff and received full ₹188 refund.', 'RESOLVED', 'Refund ID rfnd_dev_processed_0911 settled cleanly back to original payment method.', ?, ?)`,
      [
        crypto.randomUUID(), SEED_IDS.customer2User, SEED_IDS.orderRefundRequiredFailedGateway, SEED_IDS.kitchenMerchant, hoursAgo(8),
        crypto.randomUUID(), SEED_IDS.customer2User, SEED_IDS.orderNoShowPendingDispute, SEED_IDS.kitchenMerchant, SEED_IDS.adminUser, hoursAgo(1),
        crypto.randomUUID(), SEED_IDS.customer3User, SEED_IDS.orderRefundedEarlyCancelFull, SEED_IDS.cafeMerchant, SEED_IDS.adminUser, daysAgo(3),
      ],
    );

    // 16. Notifications
    await conn.execute(
      `INSERT INTO notifications
        (id, user_id, type, title, body, metadata_json, is_read, created_at)
       VALUES
        (?, ?, 'ORDER_CONFIRMED', 'Pickup QR ready for Sadar Artisan Bakehouse', 'Your order DZ-20261215-QR01 is confirmed. Show code BAK401 at the Sadar Bazar counter.', ?, 0, ?),
        (?, ?, 'STORE_BATCH_LIVE', 'Fresh evening cakes live at Civil Lines Outlet', 'Eggless Pineapple Fresh Cream Cake (500g) just went live at 50% off for tonight pickup.', ?, 0, ?),
        (?, ?, 'ORDER_COLLECTED', 'Order DZ-20261212-0902 collected!', 'Thanks for rescuing fresh sourdough loaves. View your food waste savings in Impact.', ?, 1, ?),
        (?, ?, 'DISPUTE_OPENED', 'No-show dispute filed for LRP Chauraha Kitchen', 'Customer Rahul Mishra filed an I_WAS_THERE dispute on DZ-20261215-0909.', ?, 0, ?)`,
      [
        crypto.randomUUID(), SEED_IDS.customerUser, JSON.stringify({ orderId: SEED_IDS.orderConfirmedQrTicket }), minsAgo(20),
        crypto.randomUUID(), SEED_IDS.customerUser, JSON.stringify({ locationId: SEED_IDS.bakeryLocationCivilLines }), minsAgo(15),
        crypto.randomUUID(), SEED_IDS.customerUser, JSON.stringify({ orderId: SEED_IDS.orderCollectedProcessingBatch2 }), daysAgo(3),
        crypto.randomUUID(), SEED_IDS.kitchenOwnerUser, JSON.stringify({ orderId: SEED_IDS.orderNoShowPendingDispute }), hoursAgo(1),
      ],
    );

    // 17. Background Jobs (COMPLETED, future PENDING, and 1 DEAD_LETTER retry candidate)
    await conn.execute(
      `INSERT INTO background_jobs
        (id, job_type, dedupe_key, payload_json, status, attempts, max_attempts, run_at, last_error, completed_at, created_at)
       VALUES
        (?, 'AUTO_REFUND', ?, ?, 'DEAD_LETTER', 5, 5, ?, 'RAZORPAY_TEST_GATEWAY_TIMEOUT after 5 attempts — retry from Admin Jobs or Refunds', NULL, ?),
        (?, 'PAYOUT_ELIGIBILITY', ?, ?, 'PENDING', 0, 5, ?, NULL, NULL, ?),
        (?, 'SELLER_DECISION_TIMEOUT', ?, ?, 'PENDING', 0, 5, ?, NULL, NULL, ?),
        (?, 'EXPIRE_RESERVATION', ?, ?, 'COMPLETED', 1, 5, ?, NULL, ?, ?)`,
      [
        crypto.randomUUID(),
        `auto-refund:${SEED_IDS.orderRefundRequiredFailedGateway}`,
        JSON.stringify({ orderId: SEED_IDS.orderRefundRequiredFailedGateway, reason: 'Merchant closure refund retry' }),
        hoursAgo(6),
        hoursAgo(12),
        crypto.randomUUID(),
        `payout-eligibility:seed-hold-0908`,
        JSON.stringify({ payableOrderId: SEED_IDS.orderCollectedPendingHoldCafe }),
        hoursFromNow(21),
        hoursAgo(3),
        crypto.randomUUID(),
        `seller-decision-timeout:${SEED_IDS.orderNoShowPendingDispute}`,
        JSON.stringify({ orderId: SEED_IDS.orderNoShowPendingDispute }),
        hoursFromNow(10),
        hoursAgo(2),
        crypto.randomUUID(),
        `expire-reservation:${SEED_IDS.orderExpiredUnpaidHold}`,
        JSON.stringify({ orderId: SEED_IDS.orderExpiredUnpaidHold }),
        daysAgo(2),
        daysAgo(2),
        daysAgo(2),
      ],
    );

    // 18. Audit Logs
    await conn.execute(
      `INSERT INTO audit_logs
        (id, actor_user_id, actor_role, action, entity_type, entity_id, after_json, request_id, created_at)
       VALUES
        (?, ?, 'ADMIN', 'MERCHANT_VERIFICATION_VERIFIED', 'merchant', ?, ?, 'seed-audit-1', ?),
        (?, ?, 'ADMIN', 'ADMIN_PAYOUT_BATCH_MARKED_PAID', 'payout_batch', ?, ?, 'seed-audit-2', ?),
        (?, ?, 'ADMIN', 'ADMIN_PAYOUT_BATCH_EXPORTED', 'payout_batch', ?, ?, 'seed-audit-3', ?),
        (?, ?, 'SYSTEM', 'PAYOUT_TRANSFER_BLOCKED_UNVERIFIED_ACCOUNT', 'merchant_payout_account', ?, ?, 'seed-audit-4', ?),
        (?, ?, 'ADMIN', 'LISTING_MODERATED_BLOCK', 'food_listing', ?, ?, 'seed-audit-5', ?),
        (?, ?, 'MERCHANT_OWNER', 'LISTING_CREATED', 'food_listing', ?, ?, 'seed-audit-6', ?)`,
      [
        crypto.randomUUID(), SEED_IDS.adminUser, SEED_IDS.bakeryMerchant, JSON.stringify({ verificationStatus: 'VERIFIED', city: 'Lakhimpur' }), daysAgo(14),
        crypto.randomUUID(), SEED_IDS.adminUser, SEED_IDS.batchPaid, JSON.stringify({ status: 'PAID', totalPaise: 65800, utrs: ['DEVUTR20261210BAK01', 'DEVUTR20261210CAF02'] }), daysAgo(4),
        crypto.randomUUID(), SEED_IDS.adminUser, SEED_IDS.batchExportedProcessing, JSON.stringify({ status: 'EXPORTED', totalPaise: 15000 }), daysAgo(1),
        crypto.randomUUID(), null, SEED_IDS.kitchenMerchant, JSON.stringify({ eligiblePaise: 24000, reason: 'Payout destination uploaded but awaiting admin verification' }), daysAgo(1),
        crypto.randomUUID(), SEED_IDS.adminUser, SEED_IDS.listingModeratedBlocked, JSON.stringify({ status: 'MODERATED_BLOCKED', reason: 'Unlabelled platter' }), daysAgo(1),
        crypto.randomUUID(), SEED_IDS.bakeryOwnerUser, SEED_IDS.listingSourdough, JSON.stringify({ title: 'Fresh Whole-Wheat Loaf & Garlic Buns', status: 'ACTIVE', totalQty: 14 }), hoursAgo(5),
      ],
    );

    await conn.commit();
    console.log(
      'Lakhimpur development fixture seed inserted successfully (13 users, 5 merchants, 6 locations, 12 products, 14 listings, 16 orders, 2 payout batches, disputes, tickets, incidents, jobs).',
    );
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn.end();
  }
}

function lSliceAllergens(listing: { allergens: string[] }): string[] {
  return listing.allergens;
}
