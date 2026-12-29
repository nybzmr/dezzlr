import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { INestApplication, RequestMethod } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { AppConfig } from './config/env';

export function configureApp(app: INestApplication, config: AppConfig): void {
  const expressApp = app.getHttpAdapter().getInstance();
  if (config.TRUST_PROXY && typeof expressApp.set === 'function') {
    expressApp.set('trust proxy', 1);
  }

  app.use(cookieParser());

  const prefix = config.API_PREFIX.replace(/^\/+|\/+$/g, '').replace(
    /[.*+?^${}()|[\]\\]/g,
    '\\$&',
  );
  const checkoutRoute = new RegExp(`^/${prefix}/checkout/[^/]+(?:/complete)?/?$`, 'i');
  const common = {
    crossOriginResourcePolicy: { policy: 'cross-origin' as const },
    hsts: config.NODE_ENV === 'production'
      ? { maxAge: 31536000, includeSubDomains: true }
      : false as const,
  };
  const apiHeaders = helmet({
    ...common,
    contentSecurityPolicy: {
      directives: {
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
      },
    },
  });
  const checkoutHeaders = helmet({
    ...common,
    contentSecurityPolicy: {
      directives: {
        scriptSrc: [
          (_req, res) => `'nonce-${(res as express.Response).locals.cspNonce}'`,
          'https://checkout.razorpay.com',
        ],
        // Checkout inserts its own styles into the parent document.
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'https:'],
        frameSrc: ['https://api.razorpay.com'],
        connectSrc: ["'self'", 'https://lumberjack.razorpay.com', 'https://api.razorpay.com'],
        fontSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'", 'dezzlr:'],
      },
    },
  });
  app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (checkoutRoute.test(req.path)) {
      res.locals.cspNonce = randomBytes(32).toString('hex');
      res.setHeader('Cache-Control', 'no-store');
      return checkoutHeaders(req, res, next);
    }
    return apiHeaders(req, res, next);
  });

  app.use(
    '/assets',
    express.static(path.resolve(__dirname, '../public/assets'), {
      maxAge: '1h',
    }),
  );

  const origins = config.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter((origin) => origin && origin !== 'null' && origin !== '*');

  app.enableCors({
    origin: origins.length > 0 ? origins : false,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Request-Id',
      'X-Client-Platform',
      'X-Client-Surface',
      'X-Razorpay-Signature',
      'X-Razorpay-Event-Id',
    ],
  });

  // CORS controls browser reads. Check the source before auth POSTs can set,
  // rotate or clear cookies. Native clients send JSON without browser headers.
  const authPath = '/' + config.API_PREFIX.replace(/^\/+|\/+$/g, '') + '/auth';
  app.use(authPath, (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.method !== 'POST') return next();
    const origin = req.get('Origin');
    const allowed = origin !== undefined
      ? origins.includes(origin)
      : !req.get('Sec-Fetch-Site') && req.is('application/json');
    if (allowed) return next();
    res.status(403).json({
      statusCode: 403,
      code: 'AUTH_ORIGIN_DENIED',
      message: 'Request origin not allowed',
    });
  });

  app.setGlobalPrefix(config.API_PREFIX, {
    exclude: [
      { path: 'health', method: RequestMethod.GET },
      { path: 'ready', method: RequestMethod.GET },
      { path: 'metrics', method: RequestMethod.GET },
    ],
  });

  if (config.NODE_ENV === 'development' || config.NODE_ENV === 'staging') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Dezzlr Surplus Food Reservation API')
      .setDescription(
        'Reservation-fee & direct merchant-pickup marketplace REST API (Customer Mobile, Customer Web, Merchant, Admin).',
      )
      .setVersion('2.0.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
  }
}
