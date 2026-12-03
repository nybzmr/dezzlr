import crypto from 'node:crypto';
import { Body, Controller, Get, Inject, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { createSupportTicketSchema } from '@dezzlr/shared';
import { Errors } from '../../common/errors';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { DatabaseService } from '../../database/database.service';
import { CurrentUser } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';

@ApiTags('support')
@ApiBearerAuth()
@Controller('support/tickets')
export class SupportController {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  @Post()
  async createTicket(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createSupportTicketSchema))
    body: z.infer<typeof createSupportTicketSchema>,
  ) {
    let merchantId: string | null = null;
    if (body.orderId) {
      const rows = await this.db.query<RowDataPacket[]>(
        'SELECT customer_id, merchant_id FROM orders WHERE id = ? LIMIT 1',
        [body.orderId],
      );
      const order = rows[0];
      if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
      if (user.role === 'CUSTOMER' && String(order.customer_id) !== user.id) {
        throw Errors.forbidden('ORDER_ACCESS_DENIED', 'Order belongs to another user');
      }
      merchantId = String(order.merchant_id);
    }

    const ticketId = crypto.randomUUID();
    await this.db.execute(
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
    );

    return {
      id: ticketId,
      status: 'OPEN',
      category: body.category,
      subject: body.subject,
    };
  }

  @Get('my')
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
}
