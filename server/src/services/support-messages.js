import { db } from '../db.js';
import { MalwareDetectedError, scanUploadedFile } from './clamav.js';
import {
  deletePrivateObject,
  newSupportStorageKey,
  storePrivateObject
} from './kyc-storage.js';

const ALLOWED_MIME = new Set(['application/pdf', 'image/png', 'image/jpeg']);
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_ATTACHMENTS = 3;

export class SupportUploadError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'SupportUploadError';
    this.status = status;
  }
}

function hasExpectedSignature(buffer, mimeType) {
  if (mimeType === 'application/pdf') return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  if (mimeType === 'image/png') {
    return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
}

export async function prepareSupportAttachments(input) {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > MAX_ATTACHMENTS) {
    throw new SupportUploadError(`Attach no more than ${MAX_ATTACHMENTS} files per message.`);
  }

  const files = [];
  let totalBytes = 0;
  for (const item of input) {
    const mimeType = String(item?.mimeType || '');
    const filename = String(item?.filename || '')
      .trim()
      .slice(0, 160)
      .replace(/[^a-zA-Z0-9._-]/g, '_');
    let contentBase64 = String(item?.contentBase64 || '');
    contentBase64 = contentBase64.replace(/^data:[^;]+;base64,/, '');
    if (!filename || !ALLOWED_MIME.has(mimeType) || !contentBase64 || !/^[A-Za-z0-9+/]*={0,2}$/.test(contentBase64)) {
      throw new SupportUploadError('Attachments must be named PDF, PNG, or JPEG files.');
    }

    const buffer = Buffer.from(contentBase64, 'base64');
    if (
      !buffer.length ||
      buffer.toString('base64').replace(/=+$/, '') !== contentBase64.replace(/=+$/, '') ||
      !hasExpectedSignature(buffer, mimeType)
    ) {
      throw new SupportUploadError('File content does not match the selected file type.');
    }
    totalBytes += buffer.length;
    if (totalBytes > MAX_FILE_BYTES) {
      throw new SupportUploadError('Attachments must total no more than 4 MB.');
    }
    files.push({ filename, mime_type: mimeType, size_bytes: buffer.length, buffer });
  }

  try {
    for (const file of files) await scanUploadedFile(file.buffer);
  } catch (error) {
    if (error instanceof MalwareDetectedError) {
      throw new SupportUploadError('An attachment failed malware scanning.', 422);
    }
    throw error;
  }
  return files;
}

export async function addSupportMessage({ ticketId, senderUserId, senderRole, body, attachments = [] }) {
  const stored = [];
  try {
    for (const file of attachments) {
      const storageKey = newSupportStorageKey();
      stored.push({
        storage_key: storageKey,
        filename: file.filename,
        mime_type: file.mime_type,
        size_bytes: file.size_bytes
      });
      await storePrivateObject(storageKey, file.buffer, file.mime_type);
    }
    return await db.addSupportMessage({
      ticket_id: ticketId,
      sender_user_id: senderUserId,
      sender_role: senderRole,
      ticket_status: senderRole === 'admin' ? 'awaiting_client' : 'open',
      body,
      attachments: stored
    });
  } catch (error) {
    await Promise.all(stored.map(async ({ storage_key: storageKey }) => {
      try {
        await deletePrivateObject(storageKey);
      } catch (cleanupError) {
        console.error('[support storage cleanup]', cleanupError);
      }
    }));
    throw error;
  }
}
