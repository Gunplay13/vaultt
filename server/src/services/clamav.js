import net from 'node:net';

const CHUNK_SIZE = 64 * 1024;
const MAX_SCAN_BYTES = 4 * 1024 * 1024;

export class MalwareDetectedError extends Error {
  constructor() {
    super('KYC document was rejected by malware scanning.');
    this.name = 'MalwareDetectedError';
  }
}

export async function scanKycDocument(buffer) {
  const host = process.env.CLAMAV_HOST;
  const port = Number(process.env.CLAMAV_PORT || 3310);
  if (!host) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('CLAMAV_HOST must be configured in production.');
    }
    return;
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('CLAMAV_PORT must be a valid TCP port.');
  }
  if (!Buffer.isBuffer(buffer) || buffer.length > MAX_SCAN_BYTES) {
    throw new Error('Invalid KYC document buffer.');
  }

  await new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let response = '';
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      error ? reject(error) : resolve();
    };

    socket.setTimeout(30_000);
    socket.once('connect', () => {
      socket.write(Buffer.from('zINSTREAM\0'));
      for (let offset = 0; offset < buffer.length; offset += CHUNK_SIZE) {
        const chunk = buffer.subarray(offset, Math.min(offset + CHUNK_SIZE, buffer.length));
        const size = Buffer.allocUnsafe(4);
        size.writeUInt32BE(chunk.length);
        socket.write(size);
        socket.write(chunk);
      }
      socket.write(Buffer.alloc(4));
    });
    socket.on('data', (data) => {
      response += data.toString('utf8');
      if (!response.includes('\0')) return;
      const result = response.replace(/\0+$/, '').trim();
      if (result.endsWith('OK')) return finish();
      if (result.includes('FOUND')) return finish(new MalwareDetectedError());
      finish(new Error(`ClamAV scan failed: ${result || 'empty response'}`));
    });
    socket.once('error', (error) => finish(new Error('Could not reach the ClamAV scanner.', { cause: error })));
    socket.once('timeout', () => finish(new Error('ClamAV scan timed out.')));
  });
}

export const scanUploadedFile = scanKycDocument;
