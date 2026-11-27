import postgres from '../modelRegistry.js';

const aiAuditLogSchema = new postgres.Schema(
  {
    actionType: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ['requested', 'confirmed', 'completed', 'failed', 'blocked'],
      default: 'requested',
    },
    requestedBy: {
      username: { type: String, trim: true, default: '' },
      role: { type: String, trim: true, default: '' },
      displayName: { type: String, trim: true, default: '' },
    },
    target: {
      type: postgres.Schema.Types.Mixed,
      default: {},
    },
    payload: {
      type: postgres.Schema.Types.Mixed,
      default: {},
    },
    result: {
      type: postgres.Schema.Types.Mixed,
      default: {},
    },
    error: {
      type: String,
      trim: true,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

const AiAuditLog =
  postgres.models.AiAuditLog || postgres.model('AiAuditLog', aiAuditLogSchema);

export default AiAuditLog;
