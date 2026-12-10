import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { RateLimitMiddleware } from './common/rate-limit.middleware';
import { DatabaseModule } from './database/database.module';
import { AdminModule } from './modules/admin/admin.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { DiscoveryModule } from './modules/discovery/discovery.module';
import { DisputesModule } from './modules/disputes/disputes.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { MerchantsModule } from './modules/merchants/merchants.module';
import { NoShowModule } from './modules/no-show/no-show.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { GlobalExceptionFilter } from './modules/observability/http-exception.filter';
import { ObservabilityModule } from './modules/observability/observability.module';
import { RequestContextMiddleware } from './modules/observability/request-context.middleware';
import { PaymentsModule } from './modules/payments/payments.module';
import { PayoutsModule } from './modules/payouts/payouts.module';
import { PlatformModule } from './modules/platform/platform.module';
import { QrCollectionModule } from './modules/qr-collection/qr-collection.module';
import { ReservationsModule } from './modules/reservations/reservations.module';
import { ReviewsModule } from './modules/reviews/reviews.module';
import { SupportModule } from './modules/support/support.module';

@Module({
  imports: [
    DatabaseModule,
    ObservabilityModule,
    AuditModule,
    PlatformModule,
    NotificationsModule,
    AuthModule,
    MerchantsModule,
    CatalogModule,
    DiscoveryModule,
    ReservationsModule,
    PaymentsModule,
    QrCollectionModule,
    NoShowModule,
    PayoutsModule,
    DisputesModule,
    JobsModule,
    ReviewsModule,
    SupportModule,
    AdminModule,
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(RequestContextMiddleware, RateLimitMiddleware)
      .forRoutes('{*path}');
  }
}
