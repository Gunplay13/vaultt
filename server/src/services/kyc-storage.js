import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';

const MAX_DOWNLOAD_URL_SECONDS = 60;

function isProductionS3() {
  return process.env.NODE_ENV === 'production' || process.env.KYC_STORAGE === 's3';
}

function localUploadDir() {
  return path.resolve(process.env.UPLOAD_DIR || './data/uploads');
}

let s3Client;
async function getS3Client() {
  if (s3Client) return s3Client;
  const { S3Client } = await import('@aws-sdk/client-s3');
  s3Client = new S3Client({ region: process.env.AWS_REGION || 'us-east-1' });
  return s3Client;
}

function s3Config() {
  const bucket = process.env.KYC_S3_BUCKET;
  if (!bucket) throw new Error('KYC_S3_BUCKET must be configured for S3 KYC storage.');
  const encryption = process.env.KYC_S3_ENCRYPTION || 'AES256';
  if (!['AES256', 'aws:kms'].includes(encryption)) {
    throw new Error('KYC_S3_ENCRYPTION must be AES256 or aws:kms.');
  }
  if (encryption === 'aws:kms' && !process.env.KYC_S3_KMS_KEY_ID) {
    throw new Error('KYC_S3_KMS_KEY_ID is required when using KMS encryption.');
  }
  return { bucket, encryption };
}

export function validateKycStorageConfig() {
  if (process.env.NODE_ENV === 'production' || process.env.KYC_STORAGE === 's3') s3Config();
  if (process.env.NODE_ENV === 'production' && !process.env.CLAMAV_HOST) {
    throw new Error('CLAMAV_HOST must be configured in production.');
  }
}

export function newKycStorageKey() {
  return `${crypto.randomUUID()}`;
}

export async function storeKycDocument(storageKey, buffer, contentType) {
  if (!isProductionS3()) {
    const dir = localUploadDir();
    const fullPath = path.join(dir, storageKey);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, buffer, { flag: 'wx', mode: 0o600 });
    return;
  }

  const { Upload } = await import('@aws-sdk/lib-storage');
  const { bucket, encryption } = s3Config();
  const client = await getS3Client();
  const upload = new Upload({
    client,
    params: {
      Bucket: bucket,
      Key: storageKey,
      Body: Readable.from([buffer]),
      ContentType: contentType,
      ServerSideEncryption: encryption,
      ...(encryption === 'aws:kms' ? { SSEKMSKeyId: process.env.KYC_S3_KMS_KEY_ID } : {})
    },
    leavePartsOnError: false
  });
  await upload.done();
}

export async function getKycDownloadUrl(storageKey, filename, contentType) {
  if (!isProductionS3()) {
    const fullPath = path.join(localUploadDir(), storageKey);
    try {
      await fs.access(fullPath);
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
    return { localPath: fullPath };
  }

  const { GetObjectCommand } = await import('@aws-sdk/client-s3');
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
  const { bucket } = s3Config();
  const configuredTtl = Number(process.env.KYC_DOWNLOAD_URL_TTL_SECONDS || 60);
  if (!Number.isInteger(configuredTtl) || configuredTtl < 1 || configuredTtl > MAX_DOWNLOAD_URL_SECONDS) {
    throw new Error(`KYC_DOWNLOAD_URL_TTL_SECONDS must be between 1 and ${MAX_DOWNLOAD_URL_SECONDS}.`);
  }
  const client = await getS3Client();
  const url = await getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: bucket,
      Key: storageKey,
      ResponseContentType: contentType,
      ResponseContentDisposition: `attachment; filename="${filename.replace(/["\\\r\n]/g, '_')}"`
    }),
    { expiresIn: configuredTtl }
  );
  return { url };
}

export async function deleteKycDocument(storageKey) {
  if (!isProductionS3()) {
    await fs.rm(path.join(localUploadDir(), storageKey), { force: true });
    return;
  }
  const { DeleteObjectCommand } = await import('@aws-sdk/client-s3');
  const { bucket } = s3Config();
  const client = await getS3Client();
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: storageKey }));
}

export const newSupportStorageKey = () => `support/${crypto.randomUUID()}`;
export const storePrivateObject = storeKycDocument;
export const getPrivateObjectUrl = getKycDownloadUrl;
export const deletePrivateObject = deleteKycDocument;
