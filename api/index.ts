import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleApiRequest } from '../server/apiCore';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    await handleApiRequest(req, res, {
      runtime: 'serverless',
      wsAvailable: false,
    });
  } catch (err) {
    const errId = `api-${Date.now().toString(36)}`;
    console.error(`[${errId}] Unhandled serverless API error:`, err instanceof Error ? err.message : 'unknown');
    if (!res.headersSent && !res.writableEnded) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.end(JSON.stringify({ error: 'Internal server error.', errorId: errId }));
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}
