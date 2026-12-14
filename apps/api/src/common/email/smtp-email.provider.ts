import net from 'node:net';
import tls from 'node:tls';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { AppConfig } from '../../config/env';
import { APP_CONFIG } from '../../database/database.service';
import { ObservabilityService } from '../../modules/observability/observability.service';
import { maskEmailAddress } from './console-email.provider';
import {
  EmailOtpMeta,
  EmailProvider,
  EmailSecurityNotice,
  formatOtpEmailContent,
  formatSecurityNoticeContent,
} from './email-provider.interface';

type SocketLike = net.Socket | tls.TLSSocket;

function extractEmailAddress(fromHeader: string): string {
  const match = fromHeader.match(/<([^>]+)>/);
  return (match ? match[1]! : fromHeader).trim();
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function dotStuffSmtpBody(body: string): string {
  return body
    .replace(/\r?\n/g, '\r\n')
    .replace(/(^|\r\n)\./g, '$1..');
}

class SmtpLineReader {
  private buffer = '';
  private lines: string[] = [];
  private waiters: Array<{
    resolve: (line: string) => void;
    reject: (err: Error) => void;
  }> = [];
  private closedError: Error | null = null;

  constructor(private socket: SocketLike) {
    this.attach(socket);
  }

  attach(socket: SocketLike): void {
    this.socket = socket;
    socket.on('data', (chunk: Buffer | string) => {
      this.buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      let idx: number;
      while ((idx = this.buffer.indexOf('\n')) !== -1) {
        const line = this.buffer.slice(0, idx).replace(/\r$/, '');
        this.buffer = this.buffer.slice(idx + 1);
        const waiter = this.waiters.shift();
        if (waiter) {
          waiter.resolve(line);
        } else {
          this.lines.push(line);
        }
      }
    });
    socket.on('error', (err) => {
      this.failAll(err instanceof Error ? err : new Error(String(err)));
    });
    socket.on('close', () => {
      this.failAll(new Error('SMTP connection closed unexpectedly'));
    });
  }

  private failAll(err: Error): void {
    if (!this.closedError) {
      this.closedError = err;
    }
    while (this.waiters.length > 0) {
      this.waiters.shift()!.reject(this.closedError);
    }
  }

  private nextLine(timeoutMs = 10_000): Promise<string> {
    if (this.lines.length > 0) {
      return Promise.resolve(this.lines.shift()!);
    }
    if (this.closedError) {
      return Promise.reject(this.closedError);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.findIndex((w) => w.resolve === resolve);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(new Error('SMTP response timeout'));
      }, timeoutMs);
      this.waiters.push({
        resolve: (line) => {
          clearTimeout(timer);
          resolve(line);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
    });
  }

  async readResponse(): Promise<{ code: number; lines: string[] }> {
    const collected: string[] = [];
    while (true) {
      const line = await this.nextLine();
      collected.push(line);
      if (line.length >= 4 && /^\d{3} /.test(line)) {
        return { code: Number(line.slice(0, 3)), lines: collected };
      }
      if (line.length === 3 && /^\d{3}$/.test(line)) {
        return { code: Number(line), lines: collected };
      }
    }
  }
}

async function sendCommand(
  socket: SocketLike,
  reader: SmtpLineReader,
  cmd: string,
  expectedCodes: number[],
): Promise<{ code: number; lines: string[] }> {
  await new Promise<void>((resolve, reject) => {
    socket.write(`${cmd}\r\n`, 'utf8', (err) => (err ? reject(err) : resolve()));
  });
  const resp = await reader.readResponse();
  if (!expectedCodes.includes(resp.code)) {
    throw new Error(`SMTP error (${resp.code}): ${resp.lines.join(' | ').slice(0, 200)}`);
  }
  return resp;
}

@Injectable()
export class SmtpEmailProvider implements EmailProvider {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Optional() @Inject(ObservabilityService) private readonly obs?: ObservabilityService,
  ) {}

  async sendPasswordResetOtp(
    email: string,
    code: string,
    meta?: EmailOtpMeta,
  ): Promise<void> {
    const content = formatOtpEmailContent(code, meta);
    await this.sendRawEmail(email, content.subject, content.text);
    this.obs?.log('info', 'email_otp_smtp_sent', {
      email: maskEmailAddress(email),
      purpose: content.purpose,
    });
  }

  async sendSecurityNotice(
    email: string,
    notice: EmailSecurityNotice,
  ): Promise<void> {
    const content = formatSecurityNoticeContent(notice);
    await this.sendRawEmail(email, content.subject, content.text);
    this.obs?.log('info', 'email_security_notice_smtp_sent', {
      email: maskEmailAddress(email),
      title: notice.title,
    });
  }

  private async sendRawEmail(
    email: string,
    subject: string,
    bodyText: string,
  ): Promise<void> {
    const host = this.config.SMTP_HOST;
    const port = this.config.SMTP_PORT;
    const user = this.config.SMTP_USER;
    const pass = this.config.SMTP_PASS;
    if (!host || !user || !pass) {
      throw new Error('SMTP_HOST, SMTP_USER, and SMTP_PASS are required for SmtpEmailProvider');
    }

    let socket: SocketLike = this.config.SMTP_SECURE
      ? tls.connect({ host, port, servername: host })
      : net.connect({ host, port });

    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('SMTP connect timeout')), 10_000);
        const onConnect = () => {
          clearTimeout(timer);
          resolve();
        };
        socket.once(this.config.SMTP_SECURE ? 'secureConnect' : 'connect', onConnect);
        socket.once('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });

      const reader = new SmtpLineReader(socket);
      const greeting = await reader.readResponse();
      if (greeting.code !== 220) {
        throw new Error(`SMTP unexpected greeting ${greeting.code}`);
      }

      const ehloResp = await sendCommand(socket, reader, 'EHLO dezzlr.local', [250]);
      const supportsStartTls = ehloResp.lines.some((l) =>
        l.toUpperCase().includes('STARTTLS'),
      );

      if (!this.config.SMTP_SECURE && supportsStartTls) {
        await sendCommand(socket, reader, 'STARTTLS', [220]);
        socket.removeAllListeners();
        socket = tls.connect({ socket, servername: host });
        await new Promise<void>((resolve, reject) => {
          socket.once('secureConnect', () => resolve());
          socket.once('error', reject);
        });
        reader.attach(socket);
        await sendCommand(socket, reader, 'EHLO dezzlr.local', [250]);
      }

      const authPlain = Buffer.from(`\u0000${user}\u0000${pass}`, 'utf8').toString('base64');
      await sendCommand(socket, reader, `AUTH PLAIN ${authPlain}`, [235]);

      const fromEnvelope = extractEmailAddress(this.config.EMAIL_FROM);
      const cleanRecipient = sanitizeHeaderValue(email);
      await sendCommand(socket, reader, `MAIL FROM:<${fromEnvelope}>`, [250]);
      await sendCommand(socket, reader, `RCPT TO:<${cleanRecipient}>`, [250, 251]);
      await sendCommand(socket, reader, 'DATA', [354]);

      const rawMessage = [
        `From: ${sanitizeHeaderValue(this.config.EMAIL_FROM)}`,
        `To: ${cleanRecipient}`,
        `Subject: ${sanitizeHeaderValue(subject)}`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        '',
        bodyText,
      ].join('\r\n');

      await sendCommand(socket, reader, `${dotStuffSmtpBody(rawMessage)}\r\n.`, [250]);
      await sendCommand(socket, reader, 'QUIT', [221]).catch(() => undefined);
    } finally {
      socket.destroy();
    }
  }
}
