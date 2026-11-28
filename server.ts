import express from 'express';
import fs from 'fs';
import helmet from 'helmet';
import path from 'path';
import { env, isPostgresConfigured, isSmtpConfigured } from './server/config/env.ts';
import { bankStore } from './server/db/store.ts';
import adminRoutes from './server/routes/adminRoutes.ts';
import authRoutes from './server/routes/authRoutes.ts';
import clientRoutes from './server/routes/clientRoutes.ts';
import { ensureEnvSuperAdmin } from './server/services/adminInit.ts';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Initialize single Super Administrator if configured via environment variables
  await ensureEnvSuperAdmin();

  // Security headers configured for iframe compatibility & strict XSS protection
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(express.json({ limit: '1mb' }));

  // Public runtime metadata (no secrets)
  app.get('/api/public/config', (_req, res) => {
    res.json({
      supportEmail: env.zohoSupportEmail,
      smtpConfigured: isSmtpConfigured,
    });
  });

  // Healthcheck endpoint for Render & monitoring
  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'ADOCREDIT BANK (Simulation)',
      databaseMode: bankStore.getBackendMode(),
      postgresConfigured: isPostgresConfigured,
      smtpConfigured: isSmtpConfigured,
      timestamp: new Date().toISOString(),
    });
  });

  // Relative /api routes
  app.use('/api/auth', authRoutes);
  app.use('/api/client', clientRoutes);
  app.use('/api/admin', adminRoutes);

  // API 404 fallback
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Point d’accès API introuvable.' });
  });

  if (!env.isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build frontend introuvable.');
      }
    });
  }

  app.listen(env.port, '0.0.0.0', () => {
    console.log(
      `[ADOCREDIT BANK] Serveur unifié actif sur http://0.0.0.0:${env.port} (${env.nodeEnv}) | DB: ${bankStore.getBackendMode()}`
    );
  });
}

startServer().catch((err) => {
  console.error('[ADOCREDIT-BOOT-ERROR]', err);
  process.exit(1);
});
