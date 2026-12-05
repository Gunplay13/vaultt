import { db } from '../db.js';
import { verifyTotp } from '../totp.js';

export class ApprovalError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export async function requestApproval({ type, entityRef, user, payload = {} }) {
  if (!type || !entityRef) throw new ApprovalError('type and entityRef are required');
  if (!user?.id || !user?.email) throw new ApprovalError('authenticated user required');
  return db.createApprovalRequest({
    request_type: type,
    entity_ref: entityRef,
    requested_by_user_id: user.id,
    requested_by_email: user.email,
    payload,
    status: 'pending'
  });
}

export async function approveApproval({ id, approver, totpCode, notes = '' }) {
  const req = await db.findApprovalById(id);
  if (!req) throw new ApprovalError('Approval request not found.', 404);
  if (req.status !== 'pending') throw new ApprovalError(`Cannot approve a ${req.status} request.`);
  if (req.requested_by_user_id === approver.id) {
    throw new ApprovalError('Maker and checker must be different people.');
  }
  if (approver.totp_enabled && approver.totp_secret) {
    if (!verifyTotp(approver.totp_secret, totpCode)) {
      throw new ApprovalError('Valid 2FA code required to approve.');
    }
  }
  return db.decideApproval({
    id,
    approved_by_user_id: approver.id,
    approved_by_email: approver.email,
    status: 'approved',
    decision_notes: notes,
    totp_verified: Boolean(approver.totp_enabled && approver.totp_secret)
  });
}

export async function rejectApproval({ id, approver, notes = '' }) {
  const req = await db.findApprovalById(id);
  if (!req) throw new ApprovalError('Approval request not found.', 404);
  if (req.status !== 'pending') throw new ApprovalError(`Cannot reject a ${req.status} request.`);
  if (req.requested_by_user_id === approver.id) {
    throw new ApprovalError('Maker and checker must be different people.');
  }
  return db.decideApproval({
    id,
    approved_by_user_id: approver.id,
    approved_by_email: approver.email,
    status: 'rejected',
    decision_notes: notes,
    totp_verified: false
  });
}

export async function listPending() {
  return db.listApprovals({ status: 'pending' });
}
