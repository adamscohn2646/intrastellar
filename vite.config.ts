import fs from 'node:fs';
import path from 'node:path';
import type { Plugin, ViteDevServer } from 'vite';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const SYSTEM_FILE = path.resolve(__dirname, 'system.json');

function systemJsonPlugin(): Plugin {
  return {
    name: 'intrastellar-system-json',
    configureServer(server: ViteDevServer) {
      server.watcher.add(SYSTEM_FILE);

      const broadcastUpdate = () => {
        try {
          const raw = fs.readFileSync(SYSTEM_FILE, 'utf-8');
          const parsed = JSON.parse(raw);
          server.ws.send({
            type: 'custom',
            event: 'intrastellar:system-updated',
            data: {
              system: parsed,
              updatedAt: Date.now(),
            },
          });
        } catch (err) {
          server.ws.send({
            type: 'custom',
            event: 'intrastellar:system-error',
            data: {
              message: err instanceof Error ? err.message : 'Invalid system.json',
            },
          });
        }
      };

      server.watcher.on('change', (file) => {
        if (path.resolve(file) === SYSTEM_FILE) {
          broadcastUpdate();
        }
      });

      server.middlewares.use('/api/system', (req, res, next) => {
        if (req.method === 'GET') {
          try {
            const raw = fs.readFileSync(SYSTEM_FILE, 'utf-8');
            res.setHeader('Content-Type', 'application/json');
            res.end(raw);
          } catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : 'Failed to read system.json',
              })
            );
          }
          return;
        }

        if (req.method === 'POST') {
          let body = '';
          req.on('data', (chunk) => {
            body += chunk.toString();
          });
          req.on('end', () => {
            try {
              const parsed = JSON.parse(body);
              const formatted = JSON.stringify(parsed, null, 2) + '\n';
              fs.writeFileSync(SYSTEM_FILE, formatted, 'utf-8');
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: true, updatedAt: Date.now() }));
              broadcastUpdate();
            } catch (err) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  error: err instanceof Error ? err.message : 'Invalid JSON payload',
                })
              );
            }
          });
          return;
        }

        next();
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), systemJsonPlugin()],
  server: {
    port: 5173,
    host: '127.0.0.1',
  },
});
