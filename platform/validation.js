import { randomUUID } from 'node:crypto';

export class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
export const reject = (status, code, message) => { throw new ApiError(status, code, message); };
export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function uuid(value) {
  if (typeof value !== 'string' || !uuidPattern.test(value)) reject(400, 'invalid_id', 'Expected a UUID.');
  return value.toLowerCase();
}
export const str = (maxLength = 255, extra = {}) => ({ type: 'string', minLength: 1, maxLength, ...extra });
export const id = (extra = {}) => str(36, { format: 'uuid', ...extra });
export const num = (minimum, maximum, extra = {}) => ({ type: 'number', minimum, maximum, ...extra });
export const integer = (minimum = 0, maximum = Number.MAX_SAFE_INTEGER, extra = {}) => num(minimum, maximum, { type: 'integer', ...extra });
export const bool = { type: 'boolean' };
export const obj = { type: 'object', additionalProperties: true };
export const choice = (...values) => ({ type: 'string', enum: values });
export const nullable = schema => ({ ...schema, nullable: true });
export const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

export function validate(value, schema, path = 'body') {
  const invalid = message => reject(422, 'invalid_input', `${path}: ${message}`);
  if (value === null && schema.nullable) return null;
  if (schema.enum && !schema.enum.includes(value)) invalid(`must be one of ${schema.enum.join(', ')}`);
  if (schema.type === 'object') {
    if (!value || Array.isArray(value) || typeof value !== 'object') invalid('must be an object');
    if (!schema.properties) return value;
    for (const field of schema.required || []) if (value[field] === undefined) invalid(`${field} is required`);
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      if (!Object.hasOwn(schema.properties, key)) invalid(`unknown field ${key}`);
      result[key] = validate(item, schema.properties[key], `${path}.${key}`);
    }
    return result;
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value) || value.length > (schema.maxItems ?? 100)) invalid('must be a bounded array');
    return value.map((item, i) => validate(item, schema.items, `${path}[${i}]`));
  }
  if (schema.type === 'string') {
    if (typeof value !== 'string') invalid('must be a string');
    value = value.trim();
    if (value.length < (schema.minLength ?? 0) || value.length > (schema.maxLength ?? 10000)) invalid('invalid length');
    if (schema.format === 'uuid' && !uuidPattern.test(value)) invalid('must be a UUID');
    if (schema.format === 'date-time' && (!/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(value) || !Number.isFinite(Date.parse(value)))) invalid('must be an ISO timestamp with timezone');
    if (schema.format === 'date' && (!/^\d{4}-\d\d-\d\d$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10) !== value)) invalid('must be a calendar date');
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) invalid('invalid format');
    return value;
  }
  if (schema.type === 'boolean' && typeof value !== 'boolean') invalid('must be a boolean');
  if (['number', 'integer'].includes(schema.type)) {
    if (typeof value !== 'number' || !Number.isFinite(value) || (schema.type === 'integer' && !Number.isSafeInteger(value))) invalid(`must be a finite ${schema.type}`);
    if (value < schema.minimum || value > schema.maximum) invalid('out of range');
  }
  return value;
}
export const snake = key => key.replace(/[A-Z]/g, letter => '_' + letter.toLowerCase());
const camel = key => key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
export function serialize(row) {
  if (!row) return null;
  const decimalFields = new Set(['price_minor','sale_price_minor','discount_minor','quantity_available','quantity','unit_price_minor','line_total_minor']);
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [camel(key.replace(/_json$/, '')), value !== null && decimalFields.has(key) ? String(value) : value]));
}
export function pagination(query) {
  const parse = (value, fallback, max) => {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > max) reject(400, 'invalid_query', 'Invalid pagination.');
    return Number(value);
  };
  const limit = parse(query.limit, 25, 100);
  if (!limit) reject(400, 'invalid_query', 'limit must be between 1 and 100.');
  return { limit, offset: parse(query.offset, 0, 1000000) };
}
export function queryText(value, max = 120) {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > max) reject(400, 'invalid_query', 'Invalid search text.');
  return value.trim();
}
export function pageResponse(res, rows, { limit, offset }) {
  const hasMore = rows.length > limit;
  return res.json({ data: rows.slice(0, limit).map(serialize), page: { limit, offset, hasMore, nextOffset: hasMore ? offset + limit : null } });
}
export function platformErrors(error, req, res, _next) {
  const codes = {
    '23505': [409, 'conflict', 'A record with these unique values already exists.'],
    '23503': [422, 'invalid_reference', 'A referenced record is missing or still in use.'],
    '23514': [422, 'invalid_input', 'The submitted values violate a data constraint.'],
    '23502': [422, 'invalid_input', 'A required value is missing.'],
    '22P02': [422, 'invalid_input', 'A value has an invalid format.'],
    '22003': [422, 'invalid_input', 'A numeric value is out of range.'],
    '40001': [409, 'retry_required', 'Concurrent update. Please retry.'],
  };
  let [status, code, message] = codes[error.code] || [500, 'storage_unavailable', 'Storage is unavailable. Please try again.'];
  if (error instanceof ApiError) [status, code, message] = [error.status, error.code, error.message];
  else if (error.type === 'entity.parse.failed') [status, code, message] = [400, 'invalid_json', 'Invalid JSON body.'];
  else if (error.status === 413) [status, code, message] = [413, 'body_too_large', 'Request body is too large.'];
  if (status === 500) console.error(error.message);
  res.status(status).json({ error: { code, message }, requestId: req.requestId || randomUUID() });
}
