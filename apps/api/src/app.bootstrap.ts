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

  app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    const prefix = config.API_PREFIX.replace(/^\/+|\/+$/g, '').replace(
      /[.*+?^${}()|[\]\\]/g,
      '\\$&',
    );
    const isHostedCheckoutRoute = new RegExp(
      `^/${prefix}/checkout/[^/]+(?:/complete)?$`,
    ).test(req.path);

    const middleware = isHostedCheckoutRoute
      ? helmet({
          contentSecurityPolicy: {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: [
                "'self'",
                "'unsafe-inline'",
                'https://checkout.razorpay.com',
              ],
              styleSrc: ["'self'", "'unsafe-inline'"],
              imgSrc: ["'self'", 'data:', 'https:'],
              frameSrc: ['https://api.razorpay.com'],
              connectSrc: [
                "'self'",
                'https://lumberjack.razorpay.com',
                'https://api.razorpay.com',
              ],
              fontSrc: ["'self'", 'data:'],
              objectSrc: ["'none'"],
              frameAncestors: ["'none'"],
              baseUri: ["'self'"],
              formAction: ["'self'", 'dezzlr:'],
            },
          },
          crossOriginResourcePolicy: { policy: 'cross-origin' },
          hsts:
            config.NODE_ENV === 'production'
              ? { maxAge: 31536000, includeSubDomains: true }
              : false,
        })
      : helmet({
          contentSecurityPolicy: {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: [
                "'self'",
                "'unsafe-inline'",
                'https://accounts.google.com/gsi/client',
              ],
              styleSrc: [
                "'self'",
                "'unsafe-inline'",
                'https://accounts.google.com/gsi/style',
              ],
              imgSrc: ["'self'", 'data:', 'https:'],
              frameSrc: ['https://accounts.google.com'],
              connectSrc: [
                "'self'",
                'https:',
                'https://accounts.google.com/gsi/',
              ],
              fontSrc: ["'self'", 'data:'],
              objectSrc: ["'none'"],
              frameAncestors: ["'none'"],
              baseUri: ["'self'"],
            },
          },
          crossOriginResourcePolicy: { policy: 'cross-origin' },
          hsts:
            config.NODE_ENV === 'production'
              ? { maxAge: 31536000, includeSubDomains: true }
              : false,
        });

    middleware(req, res, next);
  });

  app.use(
    '/assets',
    express.static(path.resolve(__dirname, '../public/assets'), {
      maxAge: '1h',
    }),
  );

  const origins = config.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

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
