import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import { buildOpenApi } from '@gl/shared';

/** Serves the generated OpenAPI document. Mounted by the app in Phase 3 (Helmet's CSP needs a relaxation for /api/docs only). */
export function docsRouter(): Router {
  const router = Router();
  const doc = buildOpenApi();
  router.get('/api/docs.json', (_req, res) => {
    res.json(doc);
  });
  router.use('/api/docs', swaggerUi.serve, swaggerUi.setup(doc as Record<string, unknown>, { customSiteTitle: 'Gathered Ladle API', swaggerOptions: { persistAuthorization: false } }));
  return router;
}
