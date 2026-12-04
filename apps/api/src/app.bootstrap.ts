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

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'https:'],
          connectSrc: ["'self'", 'https:'],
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
    }),
  );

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
