import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Connect, type Plugin } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHARED_ICONS_DIR = path.resolve(__dirname, '..', 'assets', 'icons');
const DIST_ICONS_DIR = path.resolve(__dirname, 'dist', 'assets', 'icons');

const MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml'
};

function createIconsMiddleware(): Connect.NextHandleFunction {
  return (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
    const rawUrl = req.url?.split('?')[0] ?? '';
    const rel = decodeURIComponent(rawUrl).replace(/^\/+/, '');
    if (!rel) {
      next();
      return;
    }
    const target = path.resolve(SHARED_ICONS_DIR, rel);
    if (!target.startsWith(SHARED_ICONS_DIR + path.sep) && target !== SHARED_ICONS_DIR) {
      res.statusCode = 403;
      res.end('Forbidden');
      return;
    }
    if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
      next();
      return;
    }
    const ext = path.extname(target).toLowerCase();
    res.setHeader('Content-Type', MIME_TYPES[ext] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    fs.createReadStream(target).pipe(res);
  };
}

function sharedIconsPlugin(): Plugin {
  return {
    name: 'mayhem-shared-icons',
    configureServer(server) {
      server.middlewares.use('/assets/icons', createIconsMiddleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use('/assets/icons', createIconsMiddleware());
    },
    closeBundle() {
      if (fs.existsSync(SHARED_ICONS_DIR)) {
        fs.mkdirSync(path.dirname(DIST_ICONS_DIR), { recursive: true });
        fs.cpSync(SHARED_ICONS_DIR, DIST_ICONS_DIR, { recursive: true });
      } else if (process.env.CI) {
        throw new Error(
          'Missing assets/icons directory during CI build. Run `npm run sync:icons` before `npm run build:web`.'
        );
      }
    }
  };
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH || './',
  plugins: [sharedIconsPlugin()],
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
});
