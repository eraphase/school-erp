import postgres from '../modelRegistry.js';

const academicCalendarSchema = new postgres.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    size: {
      type: Number,
      required: true,
    },
    type: {
      type: String,
      required: true,
      default: 'application/pdf',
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
    // Legacy inline bytes. Optional now that files
    // can be offloaded to Cloudinary.
    fileData: {
      type: Buffer,
    },
    uploadedBy: {
      type: String,
      required: true,
      default: 'Admin',
    },
  },
  {
    timestamps: true,
  }
);

const AcademicCalendar =
  postgres.models.AcademicCalendar ||
  postgres.model('AcademicCalendar', academicCalendarSchema);

export default AcademicCalendar;
