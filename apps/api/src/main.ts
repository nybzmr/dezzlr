import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { configureApp } from './app.bootstrap';
import { AppModule } from './app.module';
import { getAppConfig } from './config/env';
import { ObservabilityService } from './modules/observability/observability.service';

async function bootstrap() {
  const config = getAppConfig(true);
  const app = await NestFactory.create(AppModule, {
    rawBody: true,
    logger: ['error', 'warn'],
  });

  configureApp(app, config);
  app.enableShutdownHooks();

  await app.listen(config.API_PORT, config.API_HOST);
  const obs = app.get(ObservabilityService);
  obs.log('info', 'api_started', {
    env: config.NODE_ENV,
    host: config.API_HOST,
    port: config.API_PORT,
    prefix: config.API_PREFIX,
    paymentProvider: config.PAYMENT_PROVIDER,
    defaultCity: config.DEFAULT_CITY,
    docsUrl: `http://127.0.0.1:${config.API_PORT}/docs`,
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start Dezzlr API:', err);
  process.exit(1);
});
