import postgres from '../modelRegistry.js';

const attachmentSchema = new postgres.Schema(
  {
    name: {
      type: String,
      trim: true,
      default: '',
    },
    mimeType: {
      type: String,
      trim: true,
      default: '',
    },
    size: {
      type: Number,
      default: 0,
    },
    storage: {
      type: String,
      enum: ['cloudinary', 'postgres'],
      default: 'postgres',
    },
    // External-file reference used by PostgreSQL storage and legacy Cloudinary assets.
    publicId: {
      type: String,
      trim: true,
      default: '',
    },
    resourceType: {
      type: String,
      trim: true,
      default: '',
    },
    // Legacy inline bytes.
    data: {
      type: Buffer,
      default: null,
    },
  },
  { _id: false }
);

const extensionLogSchema = new postgres.Schema(
  {
    fromDate: {
      type: String,
      required: true,
    },
    toDate: {
      type: String,
      required: true,
    },
    extendedByName: {
      type: String,
      required: true,
    },
    extendedByRole: {
      type: String,
      required: true,
    },
    extendedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const assignmentSchema = new postgres.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    subject: {
      type: String,
      trim: true,
      default: 'General',
    },
    targetClasses: {
      type: [String],
      required: true,
      default: [],
    },
    checkingDate: {
      type: String,
      required: true,
    },
    attachment: {
      type: attachmentSchema,
      default: null,
    },
    createdByRole: {
      type: String,
      enum: ['admin', 'clerk', 'teacher'],
      required: true,
    },
    createdByUsername: {
      type: String,
      required: true,
      trim: true,
    },
    createdByName: {
      type: String,
      required: true,
      trim: true,
    },
    updatedByName: {
      type: String,
      trim: true,
      default: '',
    },
    extensionLogs: {
      type: [extensionLogSchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

const Assignment =
  postgres.models.Assignment || postgres.model('Assignment', assignmentSchema);

export default Assignment;
