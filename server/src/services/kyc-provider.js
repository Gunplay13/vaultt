export class KycProviderError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

export function validateKycProviderConfig() {
  if (process.env.NODE_ENV !== 'production') return;
  if (!process.env.KYC_PROVIDER_API_URL) {
    throw new Error('KYC_PROVIDER_API_URL is required for production automated KYC and sanctions screening.');
  }
  if (!process.env.KYC_PROVIDER_API_KEY) {
    throw new Error('KYC_PROVIDER_API_KEY is required for production automated KYC and sanctions screening.');
  }
}

export async function submitKycForScreening({ user, document, sha256 }) {
  const apiUrl = process.env.KYC_PROVIDER_API_URL;
  if (!apiUrl) {
    return { providerStatus: 'manual_pending', providerRef: null, providerResult: 'Automated provider not configured; manual review required.' };
  }

  const payload = {
    externalUserId: String(user.id),
    vaultId: user.vault_id,
    name: user.name,
    email: user.email,
    phone: user.phone || null,
    company: user.company || null,
    accountType: user.account_type || null,
    documentType: document.doc_type,
    storageReference: document.storage_key,
    sha256
  };

  let response;
  try {
    response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${process.env.KYC_PROVIDER_API_KEY || ''}`
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(Number(process.env.KYC_PROVIDER_TIMEOUT_MS || 15000))
    });
  } catch (error) {
    throw new KycProviderError(`Automated KYC provider could not be reached: ${error.message}`);
  }

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new KycProviderError(body.error || body.message || 'Automated KYC provider rejected the screening request.', 502);
  }

  const providerStatus = String(body.status || body.result || 'pending').toLowerCase();
  if (!['approved', 'rejected', 'pending', 'review', 'clear', 'declined'].includes(providerStatus)) {
    throw new KycProviderError('Automated KYC provider returned an unsupported result.', 502);
  }
  const normalizedStatus = ['approved', 'clear'].includes(providerStatus) ? 'approved'
    : ['rejected', 'declined'].includes(providerStatus) ? 'rejected'
      : 'pending';

  return {
    providerStatus: normalizedStatus,
    providerRef: String(body.id || body.reference || body.applicantId || ''),
    providerResult: JSON.stringify(body).slice(0, 1000)
  };
}
