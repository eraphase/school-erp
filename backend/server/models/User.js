import postgres from '../modelRegistry.js';

const userSchema = new postgres.Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    role: {
      type: String,
      enum: ['admin', 'clerk', 'student', 'teacher', 'employee'],
      required: true,
    },
    displayName: {
      type: String,
      trim: true,
      default: '',
    },
    passwordHash: {
      type: String,
      required: true,
    },
    profile: {
      type: postgres.Schema.Types.Mixed,
      default: {},
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    pushTokens: {
      type: [String],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

const User = postgres.models.User || postgres.model('User', userSchema);

export default User;
