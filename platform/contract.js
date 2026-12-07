// Routes and their OpenAPI operations are registered together to prevent phantom endpoints.
export const contract = {
  openapi: '3.0.3',
  info: { title: 'Walkin Android and Administration API', version: '1.0.0', description: 'Implemented single-installation APIs. Admin routes use the existing staff session cookie. Android routes use the consumer bearer token. Monetary bigint fields are decimal strings in responses; send safe integers in requests. Collection sharing returns a secret link token once. List endpoints use limit and offset. Private asset keys are metadata, not public download URLs. The separate multi-tenant SaaS design is not implemented here.' },
  servers: [{ url: '/' }], paths: {},
  components: { securitySchemes: {
    consumerBearer: { type: 'http', scheme: 'bearer', description: 'Use POST /api/mobile/login and paste accessToken here.' },
    staffCookie: { type: 'apiKey', in: 'cookie', name: 'walkin_sid', description: 'Execute POST /api/login in this browser first; the HttpOnly cookie is sent automatically.' },
  } },
};
export const pageParameters = [
  { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 } },
  { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0, maximum: 1000000, default: 0 } },
];
export const queryParameter = (name, schema = { type: 'string' }) => ({ name, in: 'query', schema });
export const dataResponse = schema => ({ type: 'object', required: ['data'], properties: { data: schema } });
export const listResponse = schema => ({ type: 'object', required: ['data','page'], properties: {
  data: { type: 'array', items: schema },
  page: { type: 'object', properties: { limit: {type:'integer'}, offset: {type:'integer'}, hasMore: {type:'boolean'}, nextOffset: {type:'integer',nullable:true} } },
} });
export function document(method, path, { tag, summary, body, security = 'consumerBearer', parameters = [], status = 200, response } = {}) {
  // The shared JSON middleware requires application/json even for bodyless commands.
  if (!body && ['post','put','patch'].includes(method)) body = { type: 'object', properties: {}, additionalProperties: false, example: {} };
  const normalized = path.replace(/:([a-zA-Z]+)/g, '{$1}');
  const pathParameters = [...normalized.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ name, in: 'path', required: true, schema: { type: 'string', ...(name === 'token' ? {} : { format: 'uuid' }) } }));
  contract.paths[normalized] ??= {};
  contract.paths[normalized][method] = {
    tags: [tag], summary, operationId: method + normalized.replace(/[^a-zA-Z0-9]/g, '_'),
    security: security ? [{ [security]: [] }] : [],
    parameters: [...pathParameters, ...parameters],
    ...(body ? { requestBody: { required: true, content: { 'application/json': { schema: body } } } } : {}),
    responses: {
      [status]: { description: status === 204 ? 'Completed' : 'Success', ...(status === 204 ? {} : { content: { 'application/json': { schema: response || { type: 'object', properties: { data: {} } } } } }) },
      400: { description: 'Malformed JSON, ID or query' }, 401: { description: 'Sign in required' }, 403: { description: 'Permission denied' }, 404: { description: 'Record unavailable' }, 409: { description: 'Conflict' }, 413: {description:'Request too large'}, 415: { description: 'Send application/json' }, 422: { description: 'Validation failed' }, 429: { description: 'Rate limited' }, 500: {description:'Unexpected storage failure'}, 503: { description: 'Service unavailable' },
    },
  };
}
export function endpoint(router, prefix, security, tag) {
  return (method, path, summary, handler, options = {}) => {
    document(method, prefix + path, { security, tag, summary, ...options });
    router[method](path, handler);
  };
}
