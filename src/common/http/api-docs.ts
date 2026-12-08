import { applyDecorators } from '@nestjs/common';
import { ApiBasicAuth, ApiBearerAuth, ApiBody, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { z } from 'zod';

/** An OpenAPI schema object (the swagger package does not export its type from the root). */
export type SchemaObject = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * OpenAPI helpers. Request bodies are described from the same zod schemas the services validate
 * with, so the docs cannot drift from the validation.
 */
export function openApiSchema(schema: z.ZodType, omit: readonly string[] = []): SchemaObject {
  const json = z.toJSONSchema(schema, { target: 'openapi-3.0', io: 'input', unrepresentable: 'any' }) as SchemaObject;
  delete (json as { $schema?: unknown }).$schema;
  if (omit.length && json.properties) {
    for (const k of omit) delete json.properties[k];
    if (json.required) json.required = json.required.filter((k: string) => !omit.includes(k));
  }
  return json;
}

/** Documents the JSON body. `omit` lists fields that come from the path instead. */
export const ApiZodBody = (schema: z.ZodType, omit: readonly string[] = []) => ApiBody({ schema: openApiSchema(schema, omit) });

/** Documents query parameters from a flat zod object schema. */
export function ApiZodQuery(schema: z.ZodType): MethodDecorator {
  const json = openApiSchema(schema) as { properties?: Record<string, SchemaObject> };
  return applyDecorators(
    ...Object.entries(json.properties ?? {}).map(([name, s]) => ApiQuery({ name, required: false, schema: s })),
  );
}

/** Summary, use case and actors, shown in the docs. */
export const Doc = (useCase: string, summary: string, actors: string) =>
  applyDecorators(ApiOperation({ summary, description: `${useCase}. Allowed: ${actors}.` }), ApiBearerAuth());

/** Same, for the participating-service endpoints (HTTP Basic client credentials). */
export const ServiceDoc = (useCase: string, summary: string) =>
  applyDecorators(ApiOperation({ summary, description: `${useCase}. Participating services (WAH4C, WAH4H, WAH4PCE) with client credentials.` }), ApiBasicAuth());

/** Public endpoints (no session). */
export const PublicDoc = (useCase: string, summary: string) => ApiOperation({ summary, description: `${useCase}. No session needed; rate limited.` });

/**
 * Query strings are text; turn the listed keys into numbers / booleans before the service
 * validates them (anything that is not a clean number or true/false is left for it to reject).
 */
export function queryInput(query: Record<string, unknown>, opts: { numbers?: string[]; booleans?: string[] } = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(query ?? {})) {
    if (typeof v === 'string' && opts.numbers?.includes(k) && /^-?\d{1,9}$/.test(v)) out[k] = Number(v);
    else if (typeof v === 'string' && opts.booleans?.includes(k) && (v === 'true' || v === 'false')) out[k] = v === 'true';
    else out[k] = v;
  }
  return out;
}

/** Merges path parameters into a JSON body (a body that is not an object is passed on, for the service to reject). */
export function withPath(body: unknown, path: Record<string, string>): unknown {
  if (body === undefined || body === null) return { ...path };
  if (typeof body !== 'object' || Array.isArray(body)) return body;
  return { ...(body as Record<string, unknown>), ...path };
}
