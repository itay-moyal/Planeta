import { existsSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import identifyRoutes from './routes/identify.routes.js';
import authRoutes from './routes/auth.routes.js';
import userRoutes from './routes/user.routes.js';
import plantRoutes from './routes/plant.routes.js';
import planterRoutes from './routes/planter.routes.js';
import pushRoutes from './routes/push.routes.js';
import { AppError, errorHandler } from './errors.js';

export const app = express();
if (config.trustProxy) app.set('trust proxy', config.trustProxy); // so req.ip is the visitor, not the host's proxy
app.use(cors({ origin: config.clientOrigin, credentials: true }));
app.use(express.json({ limit: '10kb' }));
app.use(cookieParser());
app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/auth', authRoutes);
app.use('/api/me', userRoutes);
app.use('/api/plants', plantRoutes);
app.use('/api/planters', planterRoutes);
app.use('/api/push', pushRoutes);
app.use('/api/identify', identifyRoutes);
app.use('/api', (req, res, next) => next(new AppError('NOT_FOUND'))); // an unknown API path never gets the web page

// Production: serve the built client. Paths such as /due are client routes, so they get index.html.
const indexHtml = path.join(config.clientDist, 'index.html');
if (existsSync(indexHtml)) {
  app.use(express.static(config.clientDist));
  app.get('/{*path}', (req, res, next) => {
    if (path.extname(req.path)) return next(); // a missing file is a 404, not the page
    return res.sendFile(indexHtml);
  });
}
app.use(errorHandler);
