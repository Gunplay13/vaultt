import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { db } from '../src/db.js';
import { storeKycDocument } from '../src/services/kyc-storage.js';
import { scanKycDocument } from '../src/services/clamav.js';

if (process.env.DB_DRIVER !== 'pg' || !process.env.DATABASE_URL) {
  throw new Error('Set DB_DRIVER=pg and DATABASE_URL before migrating local KYC files.');
}
if (!process.env.KYC_S3_BUCKET) {
  throw new Error('Set KYC_S3_BUCKET before migrating local KYC files.');
}
if (!process.env.CLAMAV_HOST) {
  throw new Error('Set CLAMAV_HOST before migrating local KYC files.');
}

process.env.KYC_STORAGE = 's3';
const uploadDir = path.resolve(process.env.UPLOAD_DIR || './data/uploads');

try {
  await db.init();
  const documents = await db.listAllKycDocuments();
  let migrated = 0;

  for (const document of documents) {
    const filePath = path.resolve(uploadDir, document.storage_key);
    const relativePath = path.relative(uploadDir, filePath);
    if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
      throw new Error(`Unsafe local KYC storage key for document ${document.id}.`);
    }

    const contents = await fs.readFile(filePath);
    const sha256 = crypto.createHash('sha256').update(contents).digest('hex');
    if (sha256 !== document.sha256) {
      throw new Error(`Checksum mismatch for KYC document ${document.id}; no object was uploaded.`);
    }

    await scanKycDocument(contents);
    await storeKycDocument(document.storage_key, contents, document.mime_type);
    migrated += 1;
    console.log(`Migrated ${migrated}/${documents.length} KYC documents.`);
  }
} finally {
  await db.close();
}
