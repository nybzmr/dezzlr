import { insertId } from '../../database/identifiers';
import { Body, Controller, Inject, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { createReviewSchema } from '@dezzlr/shared';
import { Errors } from '../../common/errors';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { DatabaseService } from '../../database/database.service';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';

@ApiTags('reviews')
@ApiBearerAuth()
@Controller('reviews')
export class ReviewsController {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  @Roles('CUSTOMER')
  @Post()
  async createReview(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createReviewSchema))
    body: z.infer<typeof createReviewSchema>,
  ) {
    return this.db.withTransaction(async (conn) => {
      const [orderRows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM orders WHERE id = ? FOR UPDATE',
        [body.orderId],
      );
      const order = orderRows[0];
      if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
      if (String(order.customer_id) !== user.id) {
        throw Errors.forbidden('ORDER_ACCESS_DENIED', 'Can only review your own order');
      }
      if (order.status !== 'COLLECTED') {
        throw Errors.conflict(
          'ORDER_NOT_COLLECTED',
          'Reviews can only be submitted after food pickup is collected',
        );
      }

      const [existing] = await conn.query<RowDataPacket[]>(
        'SELECT id FROM reviews WHERE order_id = ? LIMIT 1',
        [body.orderId],
      );
      if (existing[0]) {
        throw Errors.conflict('REVIEW_EXISTS', 'You already reviewed this order');
      }

      const reviewId = await insertId('reviews', reviewId => conn.execute(
        `INSERT INTO reviews (id, order_id, customer_id, merchant_id, location_id, rating, comment)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          reviewId,
          body.orderId,
          user.id,
          order.merchant_id,
          order.location_id,
          body.rating,
          body.comment,
        ],
      ));

      const [aggRows] = await conn.query<RowDataPacket[]>(
        'SELECT COUNT(*) AS cnt, AVG(rating) AS avg_rating FROM reviews WHERE location_id = ?',
        [order.location_id],
      );
      const avgRating = Number(aggRows[0]?.avg_rating ?? body.rating).toFixed(2);
      const reviewCount = Number(aggRows[0]?.cnt ?? 1);

      await conn.execute(
        'UPDATE merchant_locations SET avg_rating = ?, review_count = ? WHERE id = ?',
        [avgRating, reviewCount, order.location_id],
      );

      return {
        id: reviewId,
        orderId: body.orderId,
        rating: body.rating,
        comment: body.comment,
        locationAvgRating: Number(avgRating),
      };
    });
  }
}
