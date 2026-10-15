import { Schema, model } from 'mongoose';
import { baseOptions, emailField, objectIdRef } from './_shared.js';
import { redactSecrets } from '../lib/redact.js';
import type { AuditAttrs } from './types.js';
export type { AuditAttrs };

const ro = { immutable: true } as const;

const auditSchema = new Schema<AuditAttrs>(
  {
    actorId: { ...objectIdRef('User', true), ...ro },
    actorEmail: { ...emailField(), ...ro },
    action: { type: String, required: true, maxlength: 80, ...ro },
    entityType: { type: String, required: true, maxlength: 60, ...ro },
    entityId: { type: String, required: true, maxlength: 80, ...ro },
    summary: { type: String, default: '', maxlength: 500, ...ro },
    changes: {
      before: { type: Schema.Types.Mixed, ...ro },
      after: { type: Schema.Types.Mixed, ...ro },
    },
    ip: { type: String, maxlength: 64, ...ro },
    requestId: { type: String, maxlength: 64, ...ro },
  },
  // Insert-only: there is no updatedAt because a row can never change.
  baseOptions({ timestamps: { createdAt: true, updatedAt: false } }),
);

auditSchema.index({ createdAt: -1 });
auditSchema.index({ actorId: 1, createdAt: -1 });
auditSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
auditSchema.index({ action: 1, createdAt: -1 });

auditSchema.pre('validate', function () {
  this.set('changes.before', redactSecrets(this.get('changes.before')));
  this.set('changes.after', redactSecrets(this.get('changes.after')));
});

const immutableError = (): never => {
  throw new Error('AuditLog is insert-only');
};
for (const op of ['updateOne', 'updateMany', 'replaceOne', 'findOneAndUpdate', 'findOneAndReplace', 'findOneAndDelete', 'deleteMany'] as const) {
  auditSchema.pre(op, immutableError);
}
auditSchema.pre('deleteOne', { document: true, query: true }, immutableError);
auditSchema.pre('save', function () {
  if (!this.isNew) immutableError();
});

export const AuditLog = model('AuditLog', auditSchema);
