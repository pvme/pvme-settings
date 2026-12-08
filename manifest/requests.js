// Validates operational intent and append-only recovery receipts; creation requests cannot invent Discord IDs or silently change previous intent.
import { validId, validate } from './manifest.js';

export const emptyRequests = () => ({ version: 1, operations: [], clears: [] });
const kinds = ['category', 'text', 'announcement', 'forum', 'public_thread', 'private_thread', 'announcement_thread'];
export function validateRequests(requests, manifest) {
  const errors = validate(manifest);
  if (requests?.version !== 1 || !Array.isArray(requests.operations) || !Array.isArray(requests.clears))
    throw new Error('Invalid manifest requests');
  const ids = new Set();
  if (Object.keys(requests).some((key) => !['version', 'operations', 'clears'].includes(key)))
    errors.push('Unknown requests property');
  for (const op of [...requests.operations, ...requests.clears]) {
    if (!op || typeof op.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(op.id) || ids.has(op.id))
      errors.push('Invalid/duplicate request ID');
    ids.add(op?.id);
  }
  for (const op of requests.operations) {
    const allowed =
      op.action === 'create'
        ? [
            'id',
            'action',
            'type',
            'name',
            'parentId',
            'parentRequest',
            'beforeId',
            'permissionSourceId',
            'file',
            'messageId',
            'appliedTags',
            'recoverId',
            'recoverName',
            'retryAfter',
            'abandonAfter'
          ]
        : op.action === 'mapping'
          ? ['id', 'action', 'channelId', 'previousFile', 'file']
          : ['id', 'action', 'channelId', 'expectedName', 'confirm'];
    if (Object.keys(op).some((key) => !allowed.includes(key))) errors.push(`Unknown request property: ${op.id}`);
    if (op.action === 'create') {
      if (!kinds.includes(op.type) || typeof op.name !== 'string' || !op.name.trim() || op.name.length > 100)
        errors.push(`Invalid creation: ${op.id}`);
      if (op.parentId && !validId(op.parentId)) errors.push(`Unknown parent: ${op.id}`);
      if (op.beforeId !== undefined && (!validId(op.beforeId) || op.type.endsWith('_thread')))
        errors.push(`Invalid creation placement: ${op.id}`);
      if (op.parentRequest && !requests.operations.some((p) => p.action === 'create' && p.id === op.parentRequest))
        errors.push(`Unknown creation parent: ${op.id}`);
      if (op.parentId && op.parentRequest) errors.push(`Ambiguous parent: ${op.id}`);
      if (op.type === 'category' && (op.parentId || op.parentRequest))
        errors.push(`Category cannot have a parent: ${op.id}`);
      if (op.type.endsWith('_thread')) {
        if (!op.parentId && !op.parentRequest) errors.push(`Maintained thread needs parent: ${op.id}`);
        if (op.permissionSourceId !== undefined)
          errors.push(`Threads inherit parent permissions; no permission source allowed: ${op.id}`);
      } else if (
        op.permissionSourceId !== undefined
          ? !validId(op.permissionSourceId)
          : op.type === 'category' || (!op.parentId && !op.parentRequest)
      )
        errors.push(`Existing permission source required without category inheritance: ${op.id}`);
      if (op.type === 'announcement_thread' && !validId(op.messageId))
        errors.push(`Announcement thread requires an existing starter message: ${op.id}`);
      if (
        op.file &&
        (typeof op.file !== 'string' ||
          /[\\\0]/.test(op.file) ||
          op.file.split('/').some((p) => !p || p === '.' || p === '..') ||
          /^(\/|[a-z]:)/i.test(op.file))
      )
        errors.push(`Invalid guide path: ${op.id}`);
      if (op.file && ['category', 'forum'].includes(op.type)) errors.push(`Container cannot publish a guide: ${op.id}`);
      if (
        op.appliedTags &&
        (!Array.isArray(op.appliedTags) || op.appliedTags.length > 5 || op.appliedTags.some((id) => !validId(id)))
      )
        errors.push(`Invalid existing forum tags: ${op.id}`);
      if ([op.recoverId, op.retryAfter, op.abandonAfter].filter(Boolean).length > 1)
        errors.push(`Choose one recovery action: ${op.id}`);
      if (
        op.recoverName !== undefined &&
        (!op.recoverId || typeof op.recoverName !== 'string' || !op.recoverName.trim() || op.recoverName.length > 100)
      )
        errors.push(`Invalid reviewed recovery name: ${op.id}`);
      if (op.recoverId && !validId(op.recoverId)) errors.push(`Invalid recovery ID: ${op.id}`);
    } else if (op.action === 'mapping') {
      if (
        !validId(op.channelId) ||
        typeof op.file !== 'string' ||
        (op.previousFile !== null && typeof op.previousFile !== 'string')
      )
        errors.push(`Invalid mapping hand-off: ${op.id}`);
    } else if (
      op.action !== 'delete' ||
      !validId(op.channelId) ||
      typeof op.expectedName !== 'string' ||
      op.confirm !== true
    )
      errors.push(`Explicit deletion confirmation required: ${op.id}`);
  }
  for (const clear of requests.clears) {
    if (
      Object.keys(clear).some((k) => !['id', 'channelId', 'path'].includes(k)) ||
      !validId(clear.channelId) ||
      typeof clear.path !== 'string' ||
      !clear.path
    )
      errors.push(`Invalid clear approval: ${clear.id}`);
  }
  if (errors.length) throw new Error(errors.join('; '));
  return requests;
}

// Append-only intent remains auditable; only explicit creation recovery fields may change.
export function assertRequestsPreserved(before, after) {
  const configuration = (op) => {
    const { recoverId, recoverName, retryAfter, abandonAfter, ...value } = op;
    return value;
  };
  if (
    JSON.stringify(before.operations.map(configuration)) !==
      JSON.stringify(after.operations.slice(0, before.operations.length).map(configuration)) ||
    JSON.stringify(before.clears) !== JSON.stringify(after.clears.slice(0, before.clears.length))
  )
    throw Error('Existing requests are immutable; append a new request or change only creation recovery fields.');
}
