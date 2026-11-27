import postgres from '../modelRegistry.js';

// Binary storage for a single student document (e.g. birth certificate, Aadhaar
// scan). Each (admissionNumber, docName) pair gets its own file so the shared
// admin-student-management-students ModuleState blob stays small (base64 dataUrls
// used to live inline and exceeded practical request sizes. A
// re-upload for the same (admissionNumber, docName) replaces the previous file.
const studentDocumentFileSchema = new postgres.Schema(
  {
    admissionNumber: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    docName: {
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
    // Legacy inline bytes. Optional now that files
    // can be offloaded to Cloudinary.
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
    // Verification workflow. A fresh upload lands as 'pending'; admin/clerk then
    // approve/reject/lock it. 'locked' and 'approved' are frozen against student
    // self-service re-uploads (admin/clerk may still replace).
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'locked'],
      default: 'pending',
    },
    reviewNote: {
      type: String,
      trim: true,
      default: '',
    },
    reviewedByName: {
      type: String,
      trim: true,
      default: '',
    },
    reviewedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

// One document per (admissionNumber, docName) — re-upload replaces via upsert.
studentDocumentFileSchema.index({ admissionNumber: 1, docName: 1 }, { unique: true });

const StudentDocumentFile =
  postgres.models.StudentDocumentFile ||
  postgres.model('StudentDocumentFile', studentDocumentFileSchema);

export default StudentDocumentFile;
