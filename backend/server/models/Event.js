import postgres from '../modelRegistry.js';

const participantSchema = new postgres.Schema(
  {
    admissionNumber: {
      type: String,
      required: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    fatherName: {
      type: String,
      trim: true,
      default: '',
    },
    className: {
      type: String,
      trim: true,
      default: '',
    },
    username: {
      type: String,
      trim: true,
      default: '',
    },
    joinedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const eventSchema = new postgres.Schema(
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
    durationType: {
      type: String,
      enum: ['single', 'multiple'],
      required: true,
      default: 'single',
    },
    date: {
      type: String,
      trim: true,
      default: '',
    },
    fromDate: {
      type: String,
      trim: true,
      default: '',
    },
    toDate: {
      type: String,
      trim: true,
      default: '',
    },
    participationEnabled: {
      type: Boolean,
      default: false,
    },
    // Optional auto-open / auto-close window. If left blank, only the manual
    // participationEnabled flag decides whether the participate button is live.
    participationOpensAt: {
      type: String, // ISO datetime or YYYY-MM-DD
      trim: true,
      default: '',
    },
    participationClosesAt: {
      type: String,
      trim: true,
      default: '',
    },
    imageName: {
      type: String,
      trim: true,
      default: '',
    },
    imageType: {
      type: String,
      trim: true,
      default: '',
    },
    imageSize: {
      type: Number,
      default: 0,
    },
    imageData: {
      type: Buffer,
      default: null,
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
    participants: {
      type: [participantSchema],
      default: [],
    },
    createdByRole: {
      type: String,
      enum: ['admin', 'clerk'],
      required: true,
    },
    createdByUsername: {
      type: String,
      required: true,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

const Event = postgres.models.Event || postgres.model('Event', eventSchema);

export default Event;
