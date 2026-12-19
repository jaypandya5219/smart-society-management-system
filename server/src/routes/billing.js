import { Router } from 'express';
import { all, daysAgoIso, get, insert, run } from '../db.js';
import { authRequired, requireRole } from '../auth.js';
import { wrapRouter } from '../security/asyncRouter.js';
import { audit, csvResponse, notify, notifyRoles } from '../utils.js';
import {
  createPaymentOrder,
  getPaymentConfig,
  isDemoPaymentAllowed,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from '../services/payments.js';
import { sendBillReminderEmail } from '../services/mailer.js';

const router = wrapRouter(Router());

const monthLabel = (period) => {
  const [y, m] = period.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
};

function computeLateFeeAndTotal(bill) {
  let lateFee = Number(bill.late_fee || 0);
  if (new Date(bill.due_date) < new Date() && !lateFee) {
    lateFee = Math.round(Number(bill.amount || 0) * 0.02 + 100);
  }
  const total = Number(bill.amount || 0) + Number(bill.utilities || 0) + lateFee;
  return { lateFee, total };
}

async function settleBillPayment(
  bill,
  {
    method = 'UPI',
    txnId,
    provider = 'razorpay',
    orderId = null,
    paymentId = null,
    signature = null,
    manualRef = null,
    userId = null,
    req = null,
  }
) {
  const nowIso = new Date().toISOString();
  const { lateFee, total } = computeLateFeeAndTotal(bill);
  const resolvedTxnId = txnId || paymentId || `pay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const receiptNo = bill.receipt_no || `RCPT-${bill.period.replace('-', '')}-${String(bill.id).padStart(4, '0')}`;

  await run(
    `UPDATE maintenance_bills SET late_fee=?, total=?, status='paid', paid_at=?, payment_method=?, txn_id=?, receipt_no=? WHERE id=?`,
    [lateFee, total, nowIso, method, resolvedTxnId, receiptNo, bill.id]
  );

  if (orderId) {
    const existingTxn = await get('SELECT id FROM payment_transactions WHERE order_id = ?', [orderId]);
    if (existingTxn) {
      await run(
        `UPDATE payment_transactions SET status='captured', payment_id=?, signature=?, method=?, manual_ref=?, updated_at=? WHERE id=?`,
        [paymentId || resolvedTxnId, signature, method, manualRef, nowIso, existingTxn.id]
      );
    } else {
      await insert(
        `INSERT INTO payment_transactions (society_id, bill_id, user_id, provider, order_id, payment_id, signature, amount, status, method, manual_ref)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'captured', ?, ?)`,
        [bill.society_id, bill.id, userId, provider, orderId, paymentId || resolvedTxnId, signature, total, method, manualRef]
      );
    }
  } else {
    await insert(
      `INSERT INTO payment_transactions (society_id, bill_id, user_id, provider, order_id, payment_id, amount, status, method, manual_ref)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'captured', ?, ?)`,
      [bill.society_id, bill.id, userId, provider, `${provider}_bill_${bill.id}_${Date.now()}`, resolvedTxnId, total, method, manualRef]
    );
  }

  const ids = [...new Set([bill.owner_id, bill.tenant_id].filter(Boolean))];
  if (ids.length) {
    await notify(ids, {
      societyId: bill.society_id,
      title: 'Payment successful ✅',
      message: `₹${Math.round(total).toLocaleString('en-IN')} paid for ${monthLabel(bill.period)}. Receipt ${receiptNo}.`,
      type: 'bill',
      priority: 'normal',
      link: '/billing',
    });
  }
  await notifyRoles(bill.society_id, ['admin'], {
    societyId: bill.society_id,
    title: 'Maintenance payment received',
    message: `₹${Math.round(total).toLocaleString('en-IN')} received for flat ${bill.block}-${bill.flat_number} (${bill.period}).`,
    type: 'bill',
    priority: 'low',
    link: '/billing',
  });
  await audit(req || { user: { id: userId, society_id: bill.society_id } }, 'PAY_BILL', 'maintenance_bills', bill.id, `Paid ₹${total} for ${bill.period} via ${method}`);

  const updated = await get('SELECT * FROM maintenance_bills WHERE id = ?', [bill.id]);
  return {
    bill: updated,
    payment: { txnId: resolvedTxnId, method, paidAt: nowIso, receiptNo, amount: total, lateFee },
  };
}

/* POST /api/billing/webhook — unauthenticated Razorpay webhook verified via HMAC-SHA256 */
router.post('/webhook', async (req, res) => {
  const sig = req.headers['x-razorpay-signature'];
  const raw = req.rawBody || JSON.stringify(req.body || {});
  if (!verifyRazorpayWebhookSignature(raw, sig)) {
    return res.status(401).json({ error: 'Invalid webhook signature' });
  }

  const event = req.body?.event;
  if (event === 'payment.captured' || event === 'order.paid') {
    const paymentEntity = req.body?.payload?.payment?.entity || {};
    const orderEntity = req.body?.payload?.order?.entity || {};
    const orderId = paymentEntity.order_id || orderEntity.id;
    const paymentId = paymentEntity.id;

    if (orderId) {
      const txn = await get('SELECT * FROM payment_transactions WHERE order_id = ?', [orderId]);
      if (txn && txn.status !== 'captured' && txn.bill_id) {
        const bill = await get(
          `SELECT b.*, f.block, f.flat_number, f.owner_id, f.tenant_id
           FROM maintenance_bills b JOIN flats f ON f.id = b.flat_id WHERE b.id = ?`,
          [txn.bill_id]
        );
        if (bill && bill.status !== 'paid') {
          await settleBillPayment(bill, {
            method: paymentEntity.method || 'Razorpay',
            txnId: paymentId,
            provider: 'razorpay',
            orderId,
            paymentId,
            signature: String(sig),
            userId: txn.user_id,
          });
        }
      }
      if (txn && txn.status !== 'captured' && txn.booking_id) {
        await run(
          `UPDATE payment_transactions SET status='captured', payment_id=?, signature=?, method=?, updated_at=? WHERE id=?`,
          [paymentId, String(sig), paymentEntity.method || 'Razorpay', new Date().toISOString(), txn.id]
        );
        await run("UPDATE bookings SET payment_status='paid' WHERE id=?", [txn.booking_id]);
      }
    }
  }
  res.json({ ok: true });
});

router.use(authRequired);

async function billSelect(where, params) {
  return all(
    `SELECT b.*, f.block, f.flat_number, f.type AS flat_type, f.owner_name, f.tenant_name,
            s.name AS society_name
     FROM maintenance_bills b
     JOIN flats f ON f.id = b.flat_id
     JOIN societies s ON s.id = b.society_id
     ${where ? `WHERE ${where}` : ''}
     ORDER BY b.period DESC, f.block, f.floor, f.flat_number`,
    params
  );
}

async function monthlyFinancials(societyId) {
  const periods = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    periods.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  const trend = [];
  for (const period of periods) {
    const collected = (await get(
      `SELECT COALESCE(SUM(total),0) AS s FROM maintenance_bills WHERE society_id = ? AND status='paid' AND substr(paid_at,1,7) = ?`,
      [societyId, period]
    ))?.s || 0;
    const expected = (await get(
      'SELECT COALESCE(SUM(total),0) AS s FROM maintenance_bills WHERE society_id = ? AND period = ?',
      [societyId, period]
    ))?.s || 0;
    const expenses = (await get(
      'SELECT COALESCE(SUM(amount),0) AS s FROM expenses WHERE society_id = ? AND substr(expense_date,1,7) = ?',
      [societyId, period]
    ))?.s || 0;
    trend.push({ period, month: monthLabel(period), collected, expected, expenses });
  }
  const expenseBreakdown = await all(
    `SELECT category, COALESCE(SUM(amount),0) AS amount FROM expenses
     WHERE society_id = ? AND expense_date >= ?
     GROUP BY category ORDER BY amount DESC`,
    [societyId, daysAgoIso(180).slice(0, 10)]
  );
  return { trend, expenseBreakdown };
}

/* GET /api/billing */
router.get('/', async (req, res) => {
  const role = req.user.role;
  if (role === 'guard') return res.status(403).json({ error: 'Billing is not available to security guards' });
  const sid = req.user.society_id;
  let bills;

  if (['resident', 'tenant'].includes(role)) {
    if (!req.user.flat_id) return res.json({ bills: [], summary: {}, flat: null, trend: [], paymentConfig: getPaymentConfig() });
    bills = await billSelect('b.flat_id = ?', [req.user.flat_id]);
  } else if (role === 'superadmin') {
    bills = [];
  } else {
    bills = await billSelect('b.society_id = ?', [sid]);
  }

  if (req.query.status && req.query.status !== 'all') {
    bills = bills.filter((b) => b.status === req.query.status);
  }
  if (req.query.period) bills = bills.filter((b) => b.period === req.query.period);
  if (req.query.q) {
    const q = String(req.query.q).toLowerCase();
    bills = bills.filter((b) =>
      `${b.block}${b.flat_number} ${b.owner_name || ''} ${b.tenant_name || ''} ${b.receipt_no || ''}`.toLowerCase().includes(q)
    );
  }

  const baseBills = ['resident', 'tenant'].includes(role)
    ? await billSelect('b.flat_id = ?', [req.user.flat_id])
    : await billSelect('b.society_id = ?', [sid]);
  const outstanding = baseBills.filter((b) => b.status !== 'paid');
  const currentPeriod = new Date().toISOString().slice(0, 7);
  const summary = {
    total_bills: baseBills.length,
    paid: baseBills.filter((b) => b.status === 'paid').length,
    unpaid: baseBills.filter((b) => b.status === 'unpaid').length,
    overdue: baseBills.filter((b) => b.status === 'overdue').length,
    outstanding_amount: Math.round(outstanding.reduce((s, b) => s + Number(b.total || 0), 0)),
    collected_amount: Math.round(baseBills.filter((b) => b.status === 'paid').reduce((s, b) => s + Number(b.total || 0), 0)),
    current_month_total: Math.round(baseBills.filter((b) => b.period === currentPeriod).reduce((s, b) => s + Number(b.total || 0), 0)),
    current_month_paid: Math.round(baseBills.filter((b) => b.period === currentPeriod && b.status === 'paid').reduce((s, b) => s + Number(b.total || 0), 0)),
    defaulters: new Set(outstanding.map((b) => b.flat_id)).size,
  };
  summary.collection_rate = baseBills.length
    ? Math.round((summary.collected_amount / Math.max(1, summary.collected_amount + summary.outstanding_amount)) * 100)
    : 0;

  const flat = req.user.flat_id ? await get('SELECT * FROM flats WHERE id = ?', [req.user.flat_id]) : null;
  let trend = [];
  if (sid && !['resident', 'tenant'].includes(role)) {
    trend = (await monthlyFinancials(sid)).trend;
  } else if (req.user.flat_id) {
    trend = [...new Set(baseBills.map((b) => b.period))].slice(0, 6).reverse().map((period) => {
      const p = baseBills.filter((b) => b.period === period);
      return {
        period,
        month: monthLabel(period),
        collected: p.filter((b) => b.status === 'paid').reduce((s, b) => s + Number(b.total || 0), 0),
        expected: p.reduce((s, b) => s + Number(b.total || 0), 0),
        expenses: 0,
      };
    });
  }
  res.json({ bills, summary, flat, trend, canPay: role === 'resident' || role === 'admin', paymentConfig: getPaymentConfig() });
});

/* GET /api/billing/finance */
router.get('/finance', requireRole('admin', 'committee'), async (req, res) => {
  const sid = req.user.society_id;
  const { trend, expenseBreakdown } = await monthlyFinancials(sid);
  const currentPeriod = new Date().toISOString().slice(0, 7);
  const expenses = await all(
    `SELECT e.*, u.name AS created_by_name FROM expenses e LEFT JOIN users u ON u.id = e.created_by
     WHERE e.society_id = ? ORDER BY e.expense_date DESC LIMIT 100`,
    [sid]
  );
  const recentPayments = await all(
    `SELECT b.id, b.total, b.period, b.paid_at, b.payment_method, b.txn_id, b.receipt_no,
            f.block, f.flat_number, f.owner_name
     FROM maintenance_bills b JOIN flats f ON f.id = b.flat_id
     WHERE b.society_id = ? AND b.status='paid' ORDER BY b.paid_at DESC LIMIT 10`,
    [sid]
  );
  const totals = {
    incomeMonth: trend.find((t) => t.period === currentPeriod)?.collected || 0,
    expenseMonth: trend.find((t) => t.period === currentPeriod)?.expenses || 0,
    income6m: trend.reduce((s, t) => s + t.collected, 0),
    expense6m: trend.reduce((s, t) => s + t.expenses, 0),
    outstanding: (await get("SELECT COALESCE(SUM(total),0) AS s FROM maintenance_bills WHERE society_id = ? AND status != 'paid'", [sid]))?.s || 0,
    expensesThisMonth: (await get("SELECT COALESCE(SUM(amount),0) AS s FROM expenses WHERE society_id = ? AND substr(expense_date,1,7)=?", [sid, currentPeriod]))?.s || 0,
  };
  res.json({ trend, expenseBreakdown, expenses, recentPayments, totals });
});

/* POST /api/billing/expenses */
router.post('/expenses', requireRole('admin'), async (req, res) => {
  const { category, title, description, amount, expense_date, vendor } = req.body || {};
  if (!title || !amount) return res.status(400).json({ error: 'Title and amount are required' });
  const id = await insert(
    'INSERT INTO expenses (society_id, category, title, description, amount, expense_date, vendor, created_by) VALUES (?,?,?,?,?,?,?,?)',
    [req.user.society_id, category || 'General', title, description || '', Number(amount), expense_date || new Date().toISOString().slice(0, 10), vendor || null, req.user.id]
  );
  await audit(req, 'ADD_EXPENSE', 'expenses', id, `${title} — ₹${amount}`);
  res.status(201).json({ expense: await get('SELECT * FROM expenses WHERE id = ?', [id]), message: 'Expense recorded' });
});

router.delete('/expenses/:id', requireRole('admin'), async (req, res) => {
  const expense = await get('SELECT * FROM expenses WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!expense) return res.status(404).json({ error: 'Expense not found' });
  await run('DELETE FROM expenses WHERE id = ?', [expense.id]);
  await audit(req, 'DELETE_EXPENSE', 'expenses', expense.id, `Deleted ${expense.title}`);
  res.json({ message: 'Expense deleted' });
});

/* POST /api/billing/generate */
router.post('/generate', requireRole('admin'), async (req, res) => {
  const period = req.body?.period || new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(period)) return res.status(400).json({ error: 'Use a valid month in YYYY-MM format' });
  const flats = await all("SELECT * FROM flats WHERE society_id = ? AND status != 'vacant'", [req.user.society_id]);
  if (!flats.length) return res.status(400).json({ error: 'No occupied flats found' });
  const [year, month] = period.split('-').map(Number);
  const dueDate = new Date(year, month - 1, 10, 18, 0, 0).toISOString();
  let created = 0;
  for (const flat of flats) {
    if (await get('SELECT id FROM maintenance_bills WHERE flat_id = ? AND period = ?', [flat.id, period])) continue;
    const total = flat.maintenance_amount;
    await insert(
      `INSERT INTO maintenance_bills (society_id, flat_id, period, amount, utilities, late_fee, total, status, due_date, created_at)
       VALUES (?,?,?,?,0,0,?,?,?,?)`,
      [req.user.society_id, flat.id, period, flat.maintenance_amount, total, new Date(dueDate) < new Date() ? 'overdue' : 'unpaid', dueDate, new Date().toISOString()]
    );
    created++;
  }
  await notifyRoles(req.user.society_id, ['admin', 'committee'], {
    societyId: req.user.society_id,
    title: 'Maintenance bills generated',
    message: `${created} new bills created for ${period}. ${flats.length - created} already existed.`,
    type: 'bill',
    priority: 'normal',
    link: '/billing',
  });
  await audit(req, 'GENERATE_BILLS', 'maintenance_bills', null, `Generated ${created} bills for ${period}`);
  res.json({ message: `${created} bill${created === 1 ? '' : 's'} generated for ${period}`, created, skipped: flats.length - created, period });
});

/* POST /api/billing/remind */
router.post('/remind', requireRole('admin', 'committee'), async (req, res) => {
  const overdue = await all(
    `SELECT b.*, f.block, f.flat_number, f.owner_id, f.tenant_id FROM maintenance_bills b
     JOIN flats f ON f.id = b.flat_id WHERE b.society_id = ? AND b.status != 'paid'`,
    [req.user.society_id]
  );
  const byFlat = {};
  overdue.forEach((b) => {
    const ids = [...(byFlat[b.flat_id]?.ids || []), b.owner_id, b.tenant_id].filter(Boolean);
    byFlat[b.flat_id] = {
      ids,
      amount: (byFlat[b.flat_id]?.amount || 0) + Number(b.total || 0),
      flat: `${b.block}-${b.flat_number}`,
      period: b.period,
      dueDate: b.due_date,
    };
  });
  let sent = 0;
  for (const entry of Object.values(byFlat)) {
    const uniqueIds = [...new Set(entry.ids)];
    sent += await notify(uniqueIds, {
      societyId: req.user.society_id,
      title: 'Payment reminder',
      message: `₹${Math.round(entry.amount).toLocaleString('en-IN')} is pending for flat ${entry.flat}. Please pay from Bills & Payments to avoid late fees.`,
      type: 'bill',
      priority: 'high',
      link: '/billing',
    });
    if (uniqueIds.length) {
      const recipients = await all(
        `SELECT name, email FROM users WHERE id IN (${uniqueIds.map(() => '?').join(',')}) AND is_active = 1`,
        uniqueIds
      );
      for (const r of recipients) {
        if (r.email) {
          sendBillReminderEmail({
            to: r.email,
            name: r.name,
            month: entry.period,
            amount: Math.round(entry.amount),
            flatLabel: entry.flat,
            dueDate: entry.dueDate?.slice(0, 10),
          }).catch(() => {});
        }
      }
    }
  }
  await audit(req, 'SEND_PAYMENT_REMINDERS', 'maintenance_bills', null, `Reminded ${sent} residents`);
  res.json({ message: `Payment reminders sent to ${sent} resident${sent === 1 ? '' : 's'}` });
});

async function loadAuthorizedBill(req) {
  const bill = await get(
    `SELECT b.*, f.block, f.flat_number, f.owner_id, f.tenant_id, s.name AS society_name
     FROM maintenance_bills b JOIN flats f ON f.id = b.flat_id JOIN societies s ON s.id = b.society_id
     WHERE b.id = ?`,
    [req.params.id]
  );
  if (!bill) return { error: 'Bill not found', status: 404 };
  if (req.user.role === 'resident' && bill.flat_id !== req.user.flat_id) {
    return { error: 'This bill does not belong to your flat', status: 403 };
  }
  if (req.user.role === 'admin' && bill.society_id !== req.user.society_id) {
    return { error: 'Bill belongs to another society', status: 403 };
  }
  return { bill };
}

/* POST /api/billing/:id/order */
router.post('/:id/order', requireRole('resident', 'admin'), async (req, res) => {
  const { bill, error, status } = await loadAuthorizedBill(req);
  if (error) return res.status(status).json({ error });
  if (bill.status === 'paid') return res.status(400).json({ error: 'This bill is already paid' });

  const { total } = computeLateFeeAndTotal(bill);
  const order = await createPaymentOrder({
    amountInRupees: total,
    receipt: `bill_${bill.id}_${Date.now()}`,
    notes: { society_id: String(bill.society_id), bill_id: String(bill.id), period: bill.period },
  });

  await insert(
    `INSERT INTO payment_transactions (society_id, bill_id, user_id, provider, order_id, amount, currency, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'created')`,
    [bill.society_id, bill.id, req.user.id, order.provider, order.orderId, total, order.currency]
  );

  res.json({ order, billId: bill.id, paymentConfig: getPaymentConfig() });
});

/* POST /api/billing/:id/verify */
router.post('/:id/verify', requireRole('resident', 'admin'), async (req, res) => {
  const { bill, error, status } = await loadAuthorizedBill(req);
  if (error) return res.status(status).json({ error });
  if (bill.status === 'paid') return res.status(400).json({ error: 'This bill is already paid' });

  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, method = 'Razorpay' } = req.body || {};
  const txn = await get('SELECT * FROM payment_transactions WHERE order_id = ? AND bill_id = ?', [
    razorpay_order_id,
    bill.id,
  ]);
  if (!txn) return res.status(404).json({ error: 'Payment order not found' });

  if (txn.provider === 'razorpay') {
    const valid = verifyRazorpayPaymentSignature({
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
    });
    if (!valid) return res.status(400).json({ error: 'Payment signature verification failed' });
  } else if (!isDemoPaymentAllowed()) {
    return res.status(403).json({ error: 'Demo payment verification is disabled in production' });
  }

  const settled = await settleBillPayment(bill, {
    method,
    txnId: razorpay_payment_id || `demo_pay_${Date.now()}`,
    provider: txn.provider,
    orderId: razorpay_order_id,
    paymentId: razorpay_payment_id,
    signature: razorpay_signature || null,
    userId: req.user.id,
    req,
  });

  res.json({
    message: 'Payment verified and receipt issued',
    ...settled,
    receiptUrl: `/api/billing/${bill.id}/receipt`,
  });
});

/* POST /api/billing/:id/pay */
router.post('/:id/pay', requireRole('resident', 'admin'), async (req, res) => {
  const { bill, error, status } = await loadAuthorizedBill(req);
  if (error) return res.status(status).json({ error });
  if (bill.status === 'paid') return res.status(400).json({ error: 'This bill is already paid' });

  const method = req.body?.method || 'UPI';
  const manualRef = req.body?.manual_ref ? String(req.body.manual_ref).trim() : '';
  const isManualAdmin = req.user.role === 'admin' && Boolean(manualRef);

  if (!isManualAdmin && !isDemoPaymentAllowed()) {
    return res.status(400).json({
      error: 'Unverified instant payment is disabled in production. Complete Razorpay checkout or record an admin UTR/cash reference.',
      code: 'PAYMENT_VERIFICATION_REQUIRED',
    });
  }

  const settled = await settleBillPayment(bill, {
    method,
    txnId: manualRef || `pay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    provider: isManualAdmin ? 'manual' : 'demo',
    manualRef: manualRef || null,
    userId: req.user.id,
    req,
  });

  res.json({
    message: 'Payment successful',
    ...settled,
    receiptUrl: `/api/billing/${bill.id}/receipt`,
  });
});

/* GET /api/billing/:id/receipt */
router.get('/:id/receipt', async (req, res) => {
  const bill = await get(
    `SELECT b.*, f.block, f.flat_number, f.owner_name, f.tenant_name, f.type AS flat_type,
            s.name AS society_name, s.address, s.city, s.state, s.pincode
     FROM maintenance_bills b JOIN flats f ON f.id = b.flat_id JOIN societies s ON s.id = b.society_id
     WHERE b.id = ?`,
    [req.params.id]
  );
  if (!bill) return res.status(404).json({ error: 'Bill not found' });
  if (!['admin', 'committee'].includes(req.user.role) && bill.flat_id !== req.user.flat_id) {
    return res.status(403).json({ error: 'Receipt not available' });
  }
  if (bill.status !== 'paid') return res.status(400).json({ error: 'Receipt is available only after payment' });
  res.json({ receipt: { ...bill, month: monthLabel(bill.period), flat: `${bill.block}-${bill.flat_number}` } });
});

/* GET /api/billing/export */
router.get('/export', requireRole('admin', 'committee'), async (req, res) => {
  const rows = await all(
    `SELECT b.period AS Month, (f.block || '-' || f.flat_number) AS Flat, f.owner_name AS Owner,
            b.amount AS Base, b.utilities AS Utilities, b.late_fee AS LateFee, b.total AS Total,
            b.status AS Status, b.due_date AS DueDate, b.paid_at AS PaidAt, b.payment_method AS Method, b.receipt_no AS Receipt
     FROM maintenance_bills b JOIN flats f ON f.id = b.flat_id
     WHERE b.society_id = ? ORDER BY b.period DESC, f.block, f.flat_number`,
    [req.user.society_id]
  );
  csvResponse(res, `maintenance-bills-${new Date().toISOString().slice(0, 10)}.csv`, rows);
});

export default router;
