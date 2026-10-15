import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildOpenApi } from '@gl/shared';
import { generateApiMarkdown } from '../src/docs/markdown.js';

const docs = resolve(dirname(fileURLToPath(import.meta.url)), '../../docs');
mkdirSync(docs, { recursive: true });
writeFileSync(resolve(docs, 'API.md'), generateApiMarkdown());
writeFileSync(resolve(docs, 'openapi.json'), `${JSON.stringify(buildOpenApi(), null, 2)}\n`);
console.log('wrote docs/API.md and docs/openapi.json');
