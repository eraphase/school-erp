import postgres from '../modelRegistry.js';

const moduleStateSchema = new postgres.Schema(
  {
    namespace: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    value: {
      type: postgres.Schema.Types.Mixed,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

const ModuleState =
  postgres.models.ModuleState || postgres.model('ModuleState', moduleStateSchema);

export default ModuleState;
