import { z } from 'zod';

/** Every schema that should become a named OpenAPI component is added here (with an id). */
export const apiRegistry = z.registry<{ id: string }>();

/** Registers `schema` as a named component and returns it unchanged. */
export function named<T extends z.ZodType>(id: string, schema: T): T {
  apiRegistry.add(schema, { id });
  return schema;
}
