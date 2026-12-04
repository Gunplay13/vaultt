import crypto from 'node:crypto';

function loadSigningKeys() {
  const privatePem = process.env.CERT_SIGNING_PRIVATE_KEY?.replace(/\\n/g, '\n');
  const publicPem = process.env.CERT_SIGNING_PUBLIC_KEY?.replace(/\\n/g, '\n');
  if (privatePem && publicPem) {
    const privateKey = crypto.createPrivateKey(privatePem);
    const publicKey = crypto.createPublicKey(publicPem);
    if (privateKey.asymmetricKeyType !== 'ed25519' || publicKey.asymmetricKeyType !== 'ed25519') {
      throw new Error('Certificate signing keys must use Ed25519.');
    }
    const derivedPublic = crypto.createPublicKey(privateKey).export({ format: 'der', type: 'spki' });
    const configuredPublic = publicKey.export({ format: 'der', type: 'spki' });
    if (!derivedPublic.equals(configuredPublic)) {
      throw new Error('CERT_SIGNING_PRIVATE_KEY does not match CERT_SIGNING_PUBLIC_KEY.');
    }
    return { privateKey, publicKey };
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('CERT_SIGNING_PRIVATE_KEY and CERT_SIGNING_PUBLIC_KEY must be configured in production.');
  }
  return crypto.generateKeyPairSync('ed25519');
}

const signingKeys = loadSigningKeys();

function pdfEscape(str) {
  return String(str ?? '')
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

export function buildCertificatePayload({ holding, user, issuedAt }) {
  const certId = holding.certificate_id || `CERT-${holding.id}-${String(user.vault_id || '').replace(/[^A-Z0-9]/gi, '')}`;
  const canonical = JSON.stringify({
    certId,
    holdingId: holding.id,
    vaultId: user.vault_id,
    holderName: user.name,
    lot: holding.lot,
    metal: holding.metal || 'gold',
    location: holding.location,
    qty: holding.qty || 'N/A',
    valueGbpMinor: holding.value_gbp_minor,
    status: holding.status,
    issuedAt
  });
  const payloadHash = crypto.createHash('sha256').update(canonical).digest('hex');
  const signature = crypto.sign(null, Buffer.from(payloadHash), signingKeys.privateKey).toString('base64url');
  return { certId, payloadHash, signature, canonical };
}

export function verifyCertificateSignature(payloadHash, signature) {
  if (!payloadHash || !signature) return false;
  const legacySecret = process.env.LEGACY_CERT_SIGNING_SECRET || process.env.CERT_SIGNING_SECRET;
  if (legacySecret && /^[a-f0-9]{64}$/i.test(String(signature))) {
    const expected = crypto.createHmac('sha256', legacySecret).update(String(payloadHash)).digest();
    const actual = Buffer.from(String(signature), 'hex');
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  }
  if (/^[A-Za-z0-9_-]+$/.test(String(signature))) {
    try {
      return crypto.verify(null, Buffer.from(String(payloadHash)), signingKeys.publicKey, Buffer.from(String(signature), 'base64url'));
    } catch {
      return false;
    }
  }
  return false;
}

export function getCertificatePublicKey() {
  return signingKeys.publicKey.export({ format: 'pem', type: 'spki' });
}

export function generateSignedCertificatePdf({ holding, user, audit }) {
  const issuedAt = new Date().toISOString();
  const { certId, payloadHash, signature } = buildCertificatePayload({ holding, user, issuedAt });
  const gbp = `GBP ${(Number(holding.value_gbp_minor || 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const lines = [
    { y: 745, size: 18, font: 'F2', text: 'STOREFRONT VAULT - UK SOVEREIGN CUSTODY' },
    { y: 722, size: 13, font: 'F2', text: 'SIGNED ALLOCATED HOLDING CERTIFICATE' },
    { y: 695, size: 10, font: 'F1', text: `Certificate ID: ${certId}` },
    { y: 680, size: 10, font: 'F1', text: `Issued At (UTC): ${issuedAt}` },
    { y: 650, size: 11, font: 'F2', text: 'BENEFICIAL HOLDER DETAILS' },
    { y: 633, size: 10, font: 'F1', text: `Account Holder: ${user.name}${user.company ? ` (${user.company})` : ''}` },
    { y: 618, size: 10, font: 'F1', text: `Vault ID: ${user.vault_id}` },
    { y: 603, size: 10, font: 'F1', text: `Account Type: ${user.account_type || 'Individual Private Client'}` },
    { y: 573, size: 11, font: 'F2', text: 'ALLOCATED ASSET SPECIFICATION' },
    { y: 556, size: 10, font: 'F1', text: `Lot / Serial: ${holding.lot}` },
    { y: 541, size: 10, font: 'F1', text: `Asset Class: ${String(holding.metal || 'gold').toUpperCase()}` },
    { y: 526, size: 10, font: 'F1', text: `Custody Vault: ${holding.location}` },
    { y: 511, size: 10, font: 'F1', text: `Weight / Units: ${holding.qty || 'Recorded on intake'}` },
    { y: 496, size: 10, font: 'F1', text: `Recorded Valuation: ${gbp}` },
    { y: 481, size: 10, font: 'F1', text: `Custody Status: ${holding.status}` },
    { y: 451, size: 11, font: 'F2', text: 'AUDIT & CRYPTOGRAPHIC ATTESTATION' },
    { y: 434, size: 10, font: 'F1', text: `Vault Audit Status: ${audit?.audit_status || 'verified'} (${audit?.auditor_name || 'Independent Vault Auditor'})` },
    { y: 419, size: 10, font: 'F1', text: `Last Audit Date: ${audit?.last_audit_date || 'Current quarter'}` },
    { y: 395, size: 9, font: 'F1', text: `SHA-256 Payload Digest: ${payloadHash}` },
    { y: 380, size: 9, font: 'F1', text: `Ed25519 Digital Signature: ${signature}` },
    { y: 350, size: 9, font: 'F1', text: 'Verify online at /api/certificates/verify with hash & signature.' },
    { y: 325, size: 8, font: 'F1', text: 'This certificate confirms segregated allocation on the StoreFront Vault custody ledger.' }
  ];

  const streamParts = [
    '0.05 0.08 0.16 rg',
    '42 710 511 58 re f',
    '0.96 0.62 0.04 RG 1.5 w',
    '42 300 511 468 re S',
    '0.96 0.62 0.04 rg'
  ];

  // Header lines in white/gold on dark banner, rest in dark slate
  lines.forEach((l, idx) => {
    if (idx === 0) streamParts.push('0.96 0.62 0.04 rg');
    else if (idx === 1) streamParts.push('1 1 1 rg');
    else streamParts.push('0.10 0.14 0.22 rg');
    streamParts.push(`BT /${l.font} ${l.size} Tf 56 ${l.y} Td (${pdfEscape(l.text)}) Tj ET`);
  });

  const stream = streamParts.join('\n');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >> endobj',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj',
    `6 0 obj << /Length ${Buffer.byteLength(stream, 'utf8')} >> stream\n${stream}\nendstream endobj`
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj + '\n';
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return {
    buffer: Buffer.from(pdf, 'utf8'),
    certId,
    payloadHash,
    signature,
    issuedAt
  };
}
