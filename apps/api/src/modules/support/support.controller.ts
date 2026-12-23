import { insertId } from '../../database/identifiers';
import { Body, Controller, Get, Inject, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import {
  createIncidentSchema,
  createSupportTicketSchema,
} from '@dezzlr/shared';
import { Errors } from '../../common/errors';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { DatabaseService } from '../../database/database.service';
import { CurrentUser } from '../auth/auth.decorators';
import { MerchantsService } from '../merchants/merchants.service';
import { AuthUser } from '../auth/auth.types';

@ApiTags('support')
@ApiBearerAuth()
@Controller()
export class SupportController {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(MerchantsService) private readonly merchants: MerchantsService) {}

  private async orderScope(user: AuthUser, id: string) {
    const [order] = await this.db.query<RowDataPacket[]>(
      'SELECT customer_id, merchant_id, location_id FROM orders WHERE id=?',[id]);
    if (!order) throw Errors.notFound('ORDER_NOT_FOUND','Order not found');
    if (user.role === 'CUSTOMER') {
      if (order.customer_id !== user.id) throw Errors.forbidden('ORDER_ACCESS_DENIED','Order belongs to another user');
    } else if (user.role !== 'ADMIN') {
      await this.merchants.assertStaffCanOperateLocation(user,order.merchant_id,order.location_id);
    }
    return order;
  }

  @Post('support/tickets')
  async createTicket(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createSupportTicketSchema))
    body: z.infer<typeof createSupportTicketSchema>,
  ) {
    const merchantId = body.orderId ? (await this.orderScope(user,body.orderId)).merchant_id : null;
    const ticketId = await insertId('support_tickets', ticketId => this.db.execute(
      `INSERT INTO support_tickets (id, user_id, order_id, merchant_id, category, subject, description, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN')`,
      [
        ticketId,
        user.id,
        body.orderId ?? null,
        merchantId,
        body.category,
        body.subject,
        body.description,
      ],
    ));

    return {
      id: ticketId,
      status: 'OPEN',
      category: body.category,
      subject: body.subject,
    };
  }

  @Get('support/tickets/my')
  async listMyTickets(@CurrentUser() user: AuthUser) {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT t.*, o.order_number
       FROM support_tickets t
       LEFT JOIN orders o ON o.id = t.order_id
       WHERE t.user_id = ?
       ORDER BY t.created_at DESC
       LIMIT 50`,
      [user.id],
    );
    return rows.map((r) => ({
      id: String(r.id),
      orderId: r.order_id,
      orderNumber: r.order_number,
      category: String(r.category),
      subject: String(r.subject),
      description: String(r.description),
      status: String(r.status),
      resolutionNotes: r.resolution_notes,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  @Post('incidents')
  async reportFoodSafetyIncident(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createIncidentSchema))
    body: z.infer<typeof createIncidentSchema>,
  ) {
    const deny = () => Errors.forbidden('INCIDENT_SCOPE','Check the shop, order and listing for this report.');
    if (user.role.startsWith('MERCHANT_') && user.merchantId !== body.merchantId) throw deny();
    const order = body.orderId ? await this.orderScope(user,body.orderId) : null;
    if (order && order.merchant_id !== body.merchantId) throw deny();
    if (body.listingId) {
      const [listing] = await this.db.query<RowDataPacket[]>(`SELECT location_id FROM food_listings
        WHERE id=? AND merchant_id=? AND (? IS NULL OR EXISTS
        (SELECT 1 FROM order_items WHERE order_id=? AND listing_id=?))`,
        [body.listingId,body.merchantId,body.orderId??null,body.orderId??null,body.listingId]);
      if (!listing || (order && listing.location_id !== order.location_id)) throw deny();
      if (user.role.startsWith('MERCHANT_')) {
        await this.merchants.assertStaffCanOperateLocation(user,body.merchantId,listing.location_id);
      }
    }
    const id = await insertId('food_safety_incidents', id => this.db.execute(
      `INSERT INTO food_safety_incidents (id, order_id, listing_id, merchant_id, reported_by_user_id, severity, summary, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN')`,
      [
        id,
        body.orderId ?? null,
        body.listingId ?? null,
        body.merchantId,
        user.id,
        body.severity,
        body.summary,
      ],
    ));
    return { id, status: 'OPEN', severity: body.severity };
  }
}
