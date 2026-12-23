import { createHmac, randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { checkTransport } from './transport.mjs';
import os from 'node:os';
import mysql from 'mysql2/promise';
import { seed } from './seed.mjs';
const db = await mysql.createConnection({
  host: 'mysql',
  user: 'bench',
  password: process.env.BENCH_DB,
  database: 'bench',
});
const { customers, listings } = await seed(db);
console.log('Seeded 20 shops, 300 listings, 5000 customers');
console.log(
  os.platform(),
  os.arch(),
  os.cpus()[0].model,
  os.totalmem(),
  process.version,
);
const query = async (sql) => (await db.query(sql))[0];
const base = 'http://api:3001/api/v1/';
const expected = new Map();
const listingsById = new Map(listings.map((l) => [l.listingId, l]));
let user = 0,
  stage = 'warm',
  misses = 0;
const input = createInterface({ input: process.stdin });
const replies = input[Symbol.asyncIterator]();
async function host(command) {
  console.log(command);
  const reply = await replies.next();
  if (reply.done) throw new Error('Benchmark host disconnected');
  return JSON.parse(reply.value);
}

async function wave(name, clients, make, rounds = 1) {
  if (!clients.length) {
    process.exitCode = 1;
    return [];
  }
  const times = [],
    codes = {},
    out = [];
  let errors = 0,
    sold = 0;
  const before = await host('@cpu'),
    start = performance.now();
  await Promise.all(
    clients.map(async (c, i) => {
      for (let r = 0; r < rounds; r++) {
        const { path, token, body, headers, check } = make(
          c,
          i + r * clients.length,
        );
        const t = performance.now();
        let code;
        try {
          const response = await fetch(base + path, {
            method: body ? 'POST' : 'GET',
            headers: {
              'x-forwarded-for': `10.${Math.floor(c.ip / 65536)}.${(c.ip >> 8) & 255}.${c.ip & 255}`,
              ...(token ? { authorization: 'Bearer ' + token } : {}),
              ...(body ? { 'content-type': 'application/json' } : {}),
              ...headers,
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(30000),
          });
          code = response.status;
          const data = await response.json();
          if (
            name === 'hot' &&
            code === 409 &&
            ['LISTING_UNAVAILABLE', 'INSUFFICIENT_INVENTORY'].includes(
              data.code,
            )
          )
            sold++;
          else if (!response.ok || !check(data)) {
            errors++;
            code += ':' + (data.code || 'invalid');
          } else out.push(c);
        } catch (e) {
          errors++;
          code = e.cause?.code || e.name;
        }
        codes[code] = (codes[code] || 0) + 1;
        times.push(performance.now() - t);
      }
    }),
  );
  const duration = performance.now() - start;
  const cores =
    duration < 500
      ? null
      : (await host('@cpu')).map((v, i) => +((v - before[i]) / duration / 1000).toFixed(2));
  times.sort((a, b) => a - b);
  const [p50, p95, p99] = [0.5, 0.95, 0.99].map(
    (p) => +times[Math.ceil(times.length * p) - 1]?.toFixed(1),
  );
  const n = times.length;
  console.log(
    JSON.stringify({
      stage,
      name,
      vu: clients.length,
      n,
      p50,
      p95,
      p99,
      rps: +((n * 1000) / duration).toFixed(1),
      errors,
      sold,
      codes,
      cores,
    }),
  );
  if (
    !n ||
    errors / n >= 0.01 ||
    (stage === 'peak' && name === 'stores' && p95 >= 300)
  ) {
    if (!stage.startsWith('stress')) process.exitCode = 1;
  }
  if (errors / n >= 0.01 || p95 >= 1000) misses++;
  return out;
}
async function audit() {
  const orders =
    await query(`SELECT o.id,o.status,o.settlement_outcome,o.reservation_fee_payment_status,o.total_paise,o.amount_charged_paise,
 o.food_subtotal_paise,o.refunded_paise,o.merchant_payout_paise,o.platform_fee_paise,
 i.listing_id,i.quantity,i.line_total_paise,p.status payment,p.amount_paise charge,p.gateway_payment_id,
 m.amount_paise payable,m.status payable_status,m.merchant_id=o.merchant_id same_shop
 FROM orders o LEFT JOIN order_items i ON o.id=i.order_id LEFT JOIN payment_attempts p ON o.id=p.order_id
 LEFT JOIN merchant_payables m ON o.id=m.order_id`);
  const seen = new Set(),
    counts = new Map();
  let ledger = 0,
    stock = 0;
  for (const o of orders) {
    const c = expected.get(o.id),
      price = listingsById.get(o.listing_id)?.price;
    const fee = Math.max(500, Math.round((price * 0.05) / 100) * 100);
    if (
      !c ||
      seen.has(o.id) ||
      c.listingId !== o.listing_id ||
      o.quantity !== 1 ||
      o.status !== 'COLLECTED' ||
      o.settlement_outcome !== 'COLLECTED' ||
      o.reservation_fee_payment_status !== 'PAID' ||
      o.payment !== 'CAPTURED' ||
      o.gateway_payment_id !== c.payId ||
      !o.same_shop ||
      o.payable_status !== 'PENDING_HOLD' ||
      o.refunded_paise !== 0 ||
      ![
        o.food_subtotal_paise,
        o.line_total_paise,
        o.merchant_payout_paise,
        o.payable,
      ].every((x) => x === price) ||
      o.platform_fee_paise !== fee ||
      ![o.total_paise, o.amount_charged_paise, o.charge].every(
        (x) => x === price + fee,
      )
    )
      ledger++;
    seen.add(o.id);
    counts.set(o.listing_id, (counts.get(o.listing_id) || 0) + o.quantity);
  }
  for (const id of expected.keys()) if (!seen.has(id)) ledger++;
  const receipts = await query(
    "SELECT provider_event_id FROM payment_webhook_events WHERE processing_status='PROCESSED'",
  );
  const events = new Set(receipts.map((r) => r.provider_event_id));
  for (const c of expected.values()) if (!events.has(c.event)) ledger++;
  const rows = await query('SELECT * FROM food_listings');
  for (const l of rows) {
    const qty = counts.get(l.id) || 0;
    if (
      qty > l.total_qty ||
      l.total_qty !== listingsById.get(l.id)?.stock ||
      l.available_qty !== l.total_qty - qty ||
      l.reserved_qty !== 0 ||
      l.collected_qty !== qty
    )
      stock++;
  }
  console.log(
    JSON.stringify({
      stage,
      orders: orders.length,
      receipts: receipts.length,
      ledger,
      stock,
    }),
  );
  if (
    ledger ||
    stock ||
    rows.length !== 300 ||
    orders.length !== expected.size ||
    receipts.length !== orders.length
  )
    process.exitCode = 1;
}
async function discover(n, rounds) {
  return wave(
    'stores',
    Array.from({ length: n }, (_, i) => ({ ip: i + 1 })),
    (_, i) => ({
      path:
        'discovery/stores?radiusKm=5&lat=' +
        (27.94 + (i % 10) / 1000) +
        '&lng=80.7787' +
        ['', '&sort=price_asc', '&category=BAKERY', '&maxTotalPaise=14000'][
          i % 4
        ],
      check: (d) => d.items?.length > 0,
    }),
    rounds,
  );
}
async function burst(n, idx) {
  const hot = listings[idx * 15];
  const pool = listings.filter((_, i) => i % 15);
  const reserve = (name, pick) =>
    wave(
      name,
      Array.from({ length: n }, (_, i) => ({
        ...pick(i),
        ip: 10000 + user,
        token: customers[user++],
      })),
      (c) => ({
        path: 'reservations',
        token: c.token,
        body: {
          locationId: c.locationId,
          items: [{ listingId: c.listingId, quantity: 1 }],
        },
        check: (d) => {
          if (!d.id || d.status !== 'FEE_PENDING') return false;
          c.id = d.id;
          expected.set(c.id, c);
          return true;
        },
      }),
    );
  const winners = await reserve('hot', () => hot);
  if (winners.length !== hot.stock) process.exitCode = 1;
  const spread = await reserve('spread', (i) => pool[(i * 17) % pool.length]);
  const attempts = await wave('checkout', [...winners, ...spread], (c) => ({
    path: 'orders/' + c.id + '/payment/initiate',
    token: c.token,
    body: { idempotencyKey: 'key-' + c.id },
    check: (d) => {
      c.gateway = d.gatewayOrderId;
      c.amount = d.amountPaise;
      return c.gateway && c.amount > 0;
    },
  }));
  const paid = await wave('webhook', attempts, (c) => {
    c.event = 'evt_' + randomUUID();
    c.payId = 'pay_' + randomUUID();
    const body = {
      id: c.event,
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: c.payId,
            order_id: c.gateway,
            amount: c.amount,
            currency: 'INR',
          },
        },
      },
    };
    return {
      path: 'payments/webhooks/razorpay',
      body,
      headers: {
        'x-razorpay-event-id': c.event,
        'x-razorpay-signature': createHmac('sha256', process.env.BENCH_HOOK)
          .update(JSON.stringify(body))
          .digest('hex'),
      },
      check: () => true,
    };
  });
  const ready = await wave('qr', paid, (c) => ({
    path: 'orders/' + c.id,
    token: c.token,
    check: (d) => {
      c.qr = d.qrToken;
      return c.qr?.startsWith('DZ1.');
    },
  }));
  await wave('collect', ready, (c) => ({
    path: 'merchant/qr/collect',
    token: c.owner,
    body: { qrToken: c.qr, foodHandedOverConfirmed: true },
    check: (d) => d.status === 'COLLECTED',
  }));
  await audit();
}
try {
  if (process.env.BENCH_PAGE === '1') await host('@page');
  await checkTransport(() => discover(5, 4), process.env.API_ADDRESS);
  for (const [idx, n] of [10, 200, 400, 800, 1000].entries()) {
    stage = ['normal', 'peak', 'stress400', 'stress800', 'stress1000'][idx];
    misses = 0;
    await discover(idx === 1 ? 50 : n, [30, 20, 2, 1, 1][idx]);
    await burst(n, idx);
    if (idx >= 2) console.log('waves over 1s p95 or error budget', misses);
    if (process.exitCode && idx === 0) break;
  }
  console.log(
    await query(
      "SHOW GLOBAL STATUS WHERE Variable_name IN ('Innodb_row_lock_waits','Innodb_row_lock_time','Threads_connected')",
    ),
  );
} finally {
  input.close();
  await db.end();
}
