import postgres from '../modelRegistry.js';

const fraudAlertSchema = new postgres.Schema(
  {
    username: {
      type: String,
      uppercase: true,
      trim: true,
      default: '',
    },
    role: {
      type: String,
      trim: true,
      default: '',
    },
    reason: {
      type: String,
      required: true,
      trim: true,
    },
    severity: {
      type: String,
      enum: ['low', 'medium', 'high', 'critical'],
      default: 'high',
    },
    sessionId: {
      type: String,
      trim: true,
      default: '',
    },
    deviceId: {
      type: String,
      trim: true,
      default: '',
    },
    payload: {
      type: postgres.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  }
);

fraudAlertSchema.index({ username: 1, createdAt: -1 });
fraudAlertSchema.index({ reason: 1, createdAt: -1 });

const FraudAlert = postgres.models.FraudAlert || postgres.model('FraudAlert', fraudAlertSchema);

export default FraudAlert;
