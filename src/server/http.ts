import express, { type ErrorRequestHandler, type Express } from 'express';

import type { InstructionRepository } from './mission/instruction.ts';

/** The Express app with its JSON API. The caller adds whatever serves the browser app. */
export function createHttpApp(repository: InstructionRepository): Express {
  const app = express();
  app.disable('x-powered-by');

  const api = express.Router();

  api.get('/health', (_request, response) => {
    response.json({ status: 'ok' });
  });

  // Express 5 forwards a rejected promise to the error handler by itself.
  api.get('/programs/:program', async (request, response) => {
    const program = Number(request.params.program);
    if (!Number.isInteger(program) || program < 1) {
      response.status(400).json({ error: 'Program should be > 0' });
      return;
    }

    const instructions = await repository.list(program);
    if (instructions.length === 0) {
      response.status(404).json({ error: `Program ${program} not found` });
      return;
    }

    response.json(instructions);
  });

  api.use((_request, response) => {
    response.status(404).json({ error: 'Not found' });
  });

  const reportFailure: ErrorRequestHandler = (error, _request, response, _next) => {
    console.error('API request failed', error);
    response.status(500).json({ error: 'Internal server error' });
  };
  api.use(reportFailure);

  app.use('/api', api);
  return app;
}
