import postgres from '../modelRegistry.js';

const aiReceiptSchema = new postgres.Schema(
  {
    receiptNo: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    admissionNumber: {
      type: String,
      trim: true,
      default: '',
    },
    studentName: {
      type: String,
      trim: true,
      default: '',
    },
    className: {
      type: String,
      trim: true,
      default: '',
    },
    amountPaid: {
      type: Number,
      required: true,
      min: 0,
    },
    mode: {
      type: String,
      trim: true,
      default: 'AI Assistant',
    },
    familyDetails: {
      type: postgres.Schema.Types.Mixed,
      default: {},
    },
    breakdown: {
      type: [postgres.Schema.Types.Mixed],
      default: [],
    },
    generatedBy: {
      username: { type: String, trim: true, default: '' },
      role: { type: String, trim: true, default: '' },
      displayName: { type: String, trim: true, default: '' },
    },
    sent: {
      gmail: { type: Boolean, default: false },
      whatsapp: { type: Boolean, default: false },
      gmailMessageId: { type: String, trim: true, default: '' },
      whatsappMessage: { type: String, trim: true, default: '' },
    },
  },
  {
    timestamps: true,
  }
);

const AiReceipt =
  postgres.models.AiReceipt || postgres.model('AiReceipt', aiReceiptSchema);

export default AiReceipt;
