import { Binary, ObjectId } from 'bson';

const modelRegistry = new Map();

const getPath = (value, path) =>
  path.split('.').reduce((current, part) => current?.[part], value);

const setPath = (target, path, value) => {
  const parts = path.split('.');
  const last = parts.pop();
  let current = target;
  for (const part of parts) {
    current[part] ||= {};
    current = current[part];
  }
  current[last] = value;
};

const getInstance = (type) => {
  if (type === String) return 'String';
  if (type === Number) return 'Number';
  if (type === Boolean) return 'Boolean';
  if (type === Date) return 'Date';
  if (type === Buffer) return 'Buffer';
  if (type === Schema.Types.ObjectId) return 'ObjectId';
  if (type === Schema.Types.Mixed || type === Object) return 'Mixed';
  return 'Array';
};

const normalizeDefinition = (definition, prefix = '', paths = {}) => {
  if (definition instanceof Schema) {
    for (const [path, schemaType] of Object.entries(definition.paths)) {
      paths[prefix ? `${prefix}.${path}` : path] = schemaType;
    }
    return paths;
  }

  for (const [name, value] of Object.entries(definition || {})) {
    const path = prefix ? `${prefix}.${name}` : name;
    const type = Array.isArray(value) ? Array : value?.type;
    const isFieldDefinition =
      Array.isArray(value) ||
      typeof value === 'function' ||
      value instanceof Schema ||
      (value && typeof value === 'object' && 'type' in value);

    if (!isFieldDefinition && value && typeof value === 'object') {
      normalizeDefinition(value, path, paths);
      continue;
    }

    const arrayType = Array.isArray(value) ? value[0] : Array.isArray(type) ? type[0] : null;
    paths[path] = {
      instance: arrayType ? 'Array' : getInstance(arrayType || type || value),
      options: Array.isArray(value) ? {} : value?.type ? value : {},
    };
  }
  return paths;
};

const pathIndexes = (paths) =>
  Object.entries(paths).flatMap(([path, schemaType]) => {
    const options = schemaType.options;
    if (options.unique) return [[{ [path]: 1 }, { unique: true }]];
    if (options.index) return [[{ [path]: 1 }, {}]];
    return [];
  });

export class Schema {
  static Types = {
    Mixed: Symbol('Mixed'),
    ObjectId: Symbol('ObjectId'),
  };

  constructor(definition, options = {}) {
    this.paths = normalizeDefinition(definition);
    this.options = options;
    if (options.timestamps) {
      const { createdAt, updatedAt } =
        typeof options.timestamps === 'object' ? options.timestamps : {};
      this.paths[createdAt || 'createdAt'] ||= { instance: 'Date', options: {} };
      this.paths[updatedAt || 'updatedAt'] ||= { instance: 'Date', options: {} };
    }
    this._indexes = pathIndexes(this.paths);
  }

  index(keys, options = {}) {
    this._indexes.push([keys, options]);
    return this;
  }

  indexes() {
    return this._indexes;
  }
}

const clone = (value) => {
  if (value instanceof ObjectId) return value;
  if (value instanceof Binary) return value;
  if (value instanceof Date) return new Date(value);
  if (Buffer.isBuffer(value)) return Buffer.from(value);
  if (Array.isArray(value)) return value.map(clone);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, clone(entry)]));
  }
  return value;
};

const defaultValue = (schemaType) => {
  const value = schemaType.options.default;
  if (value === undefined) return undefined;
  if (typeof value === 'function') return value();
  return clone(value);
};

const applyDefaults = (document, schema) => {
  for (const [path, schemaType] of Object.entries(schema.paths)) {
    if (getPath(document, path) !== undefined) continue;
    const value = defaultValue(schemaType);
    if (value !== undefined) setPath(document, path, value);
  }
};

const normalizeValues = (document, schema) => {
  for (const [path, schemaType] of Object.entries(schema.paths)) {
    let value = getPath(document, path);
    if (value instanceof Binary && schemaType.instance === 'Buffer') {
      value = value.buffer.subarray(0, value.position);
    }
    if (value != null && schemaType.instance === 'Date' && !(value instanceof Date)) {
      const date = new Date(value);
      if (!Number.isNaN(date.getTime())) value = date;
    }
    if (value != null && schemaType.instance === 'Number' && typeof value !== 'number') {
      const number = Number(value);
      if (Number.isFinite(number)) value = number;
    }
    if (typeof value === 'string' && schemaType.instance === 'Boolean') {
      if (['true', '1', 'yes'].includes(value.toLowerCase())) value = true;
      if (['false', '0', 'no'].includes(value.toLowerCase())) value = false;
    }
    if (typeof value !== 'string') continue;
    if (schemaType.options.trim) value = value.trim();
    if (schemaType.options.uppercase) value = value.toUpperCase();
    if (schemaType.options.lowercase) value = value.toLowerCase();
    setPath(document, path, value);
  }
};

const pluralize = (name) => {
  const lower = name.toLowerCase();
  if (/(s|x|z|ch|sh)$/.test(lower)) return `${lower}es`;
  if (/[^aeiou]y$/.test(lower)) return `${lower.slice(0, -1)}ies`;
  return `${lower}s`;
};

const createModel = (name, schema) => {
  class ModelDocument {
    constructor(values = {}) {
      Object.assign(this, clone(values));
      const isNew = !this._id;
      this._id ||= new ObjectId();
      this.$isNew = isNew;
      applyDefaults(this, schema);
      normalizeValues(this, schema);
    }

    toObject() {
      return Object.fromEntries(
        Object.entries(this).filter(([key]) => !key.startsWith('$'))
      );
    }

    async validate() {
      const errors = [];
      for (const [path, schemaType] of Object.entries(schema.paths)) {
        const value = getPath(this, path);
        const options = schemaType.options;
        if (options.required && (value === undefined || value === null || value === '')) {
          errors.push(`${path} is required.`);
        } else if (value != null && options.enum && !options.enum.includes(value)) {
          errors.push(`${path} must be one of: ${options.enum.join(', ')}.`);
        } else if (typeof value === 'string' && options.maxlength && value.length > options.maxlength) {
          errors.push(`${path} must be at most ${options.maxlength} characters.`);
        } else if (typeof value === 'number' && options.min != null && value < options.min) {
          errors.push(`${path} must be at least ${options.min}.`);
        } else if (typeof value === 'number' && options.max != null && value > options.max) {
          errors.push(`${path} must be at most ${options.max}.`);
        }
      }
      if (errors.length) throw new Error(`Validation failed: ${errors.join(' ')}`);
    }
  }

  ModelDocument.modelName = name;
  ModelDocument.schema = schema;
  ModelDocument.collection = {
    collectionName: schema.options.collection || pluralize(name),
  };
  ModelDocument.hydrate = (document) => new ModelDocument(document);
  return ModelDocument;
};

const postgres = {
  Schema,
  Types: {
    ObjectId,
  },
  models: Object.create(null),
  modelNames: () => [...modelRegistry.keys()],
  model(name, schema) {
    if (!modelRegistry.has(name)) {
      if (!schema) throw new Error(`PostgreSQL model "${name}" has not been registered.`);
      const model = createModel(name, schema);
      modelRegistry.set(name, model);
      this.models[name] = model;
    }
    return modelRegistry.get(name);
  },
};

export default postgres;
