import postgres from '../modelRegistry.js';

// Binary storage for a single board-class student's final result. Each student
// gets their own file (PDF, JPG, or PNG). One result per (admissionNumber,
// examId) — a re-upload replaces the previous one.
const boardStudentResultFileSchema = new postgres.Schema(
  {
    admissionNumber: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    studentName: {
      type: String,
      trim: true,
      default: '',
    },
    className: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    examId: {
      type: String,
      required: true,
      trim: true,
    },
    fileName: {
      type: String,
      required: true,
      trim: true,
    },
    mimeType: {
      type: String,
      required: true,
      enum: ['application/pdf', 'image/jpeg', 'image/png'],
    },
    storage: {
      type: String,
      enum: ['cloudinary', 'postgres'],
      default: 'postgres',
    },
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
    data: {
      type: Buffer,
    },
    uploadedByName: {
      type: String,
      trim: true,
      default: 'Admin',
    },
    uploadedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

const BoardStudentResultFile =
  postgres.models.BoardStudentResultFile ||
  postgres.model('BoardStudentResultFile', boardStudentResultFileSchema);

export default BoardStudentResultFile;
