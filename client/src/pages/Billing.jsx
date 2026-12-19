import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle, ArrowDownRight, ArrowUpRight, Banknote, CalendarDays, CheckCircle2,
  CreditCard, Download, FileText, IndianRupee, Landmark, Loader2, Plus, Printer,
  ReceiptText, RefreshCw, Send, Smartphone, Sparkles, Trash2, TrendingUp, Wallet,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, dateFmt, dateTimeFmt, inr, statusVariant, titleCase } from '../lib/utils';
import {
  Badge, Button, Card, DetailRow, EmptyState, Field, InfoBanner, Input, Modal,
  PageHeader, PageLoader, ProgressBar, SearchInput, SectionHeader, Select, StatCard,
  Tabs, Textarea,
} from '../components/ui';
import { BarsChart, DonutChart, TrendArea } from '../components/Charts';

const expenseCategories = ['Housekeeping', 'Security', 'Electricity', 'Water', 'Repairs', 'Landscaping', 'Lift AMC', 'Events', 'Salary', 'General'];
const paymentMethods = [
  { id: 'UPI', label: 'UPI', hint: 'Google Pay, PhonePe, Paytm', icon: Smartphone, accent: 'bg-emerald-50 text-emerald-700' },
  { id: 'Card', label: 'Card', hint: 'Debit or credit card', icon: CreditCard, accent: 'bg-sky-50 text-sky-700' },
  { id: 'NetBanking', label: 'Net banking', hint: 'All major banks', icon: Landmark, accent: 'bg-violet-50 text-violet-700' },
];

function monthValue() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function printReceipt(bill, payment) {
  if (!bill) return;
  const society = bill.society_name || 'Smart Society';
  const total = bill.total || payment?.amount || 0;
  const paidAt = bill.paid_at || payment?.paidAt;
  const method = bill.payment_method || payment?.method || 'UPI';
  const receiptNo = bill.receipt_no || payment?.receiptNo || '—';
  const txn = bill.txn_id || payment?.txnId || '—';
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Receipt ${escapeHtml(receiptNo)}</title>
  <style>
    body{font-family:Inter,Segoe UI,Arial,sans-serif;color:#0f172a;padding:40px;max-width:720px;margin:auto}
    .head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #059669;padding-bottom:18px}
    h1{font-size:22px;margin:0}.muted{color:#64748b;font-size:12px;line-height:1.6}
    .badge{display:inline-block;background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;border-radius:999px;padding:4px 10px;font-size:11px;font-weight:700}
    .grid{display:grid;grid-template-columns:1fr 1fr;gap:10px 30px;margin:24px 0}
    .row{display:flex;justify-content:space-between;font-size:12px;padding:9px 0;border-bottom:1px solid #f1f5f9}
    .row span:first-child{color:#64748b}.row span:last-child{font-weight:600}
    .total{display:flex;justify-content:space-between;align-items:center;background:#f8fafc;border-radius:12px;padding:16px;margin-top:16px;font-weight:800}
    .total strong{font-size:24px;color:#047857}
    .foot{margin-top:36px;font-size:10px;color:#94a3b8;text-align:center;border-top:1px solid #e2e8f0;padding-top:14px}
  </style></head><body>
    <div class="head">
      <div><h1>${escapeHtml(society)}</h1><p class="muted">Maintenance payment receipt<br>${escapeHtml(bill.address || bill.city || '')}</p></div>
      <div style="text-align:right"><span class="badge">PAID</span><p class="muted">${escapeHtml(receiptNo)}</p></div>
    </div>
    <div class="grid">
      <div><p class="muted">Billed to</p><p style="font-weight:700;margin:2px 0">Flat ${escapeHtml(bill.block)}-${escapeHtml(bill.flat_number)}</p><p class="muted">${escapeHtml(bill.owner_name || bill.tenant_name || 'Resident')}</p></div>
      <div><p class="muted">Payment date</p><p style="font-weight:700;margin:2px 0">${escapeHtml(paidAt ? new Date(paidAt).toLocaleString('en-IN') : '—')}</p><p class="muted">${escapeHtml(method)} · ${escapeHtml(txn)}</p></div>
    </div>
    <div class="row"><span>Billing period</span><span>${escapeHtml(bill.period)}</span></div>
    <div class="row"><span>Base maintenance</span><span>${escapeHtml(inr(bill.amount))}</span></div>
    <div class="row"><span>Utilities</span><span>${escapeHtml(inr(bill.utilities))}</span></div>
    <div class="row"><span>Late fee</span><span>${escapeHtml(inr(bill.late_fee))}</span></div>
    <div class="total"><span>Total paid</span><strong>${escapeHtml(inr(total))}</strong></div>
    <p class="foot">This is a computer-generated receipt from SmartSociety for ${escapeHtml(society)}. No signature is required.</p>
    <script>window.onload=()=>setTimeout(()=>window.print(),250)</script>
  </body></html>`;
  const w = window.open('', '_blank', 'width=760,height=860');
  if (!w) return;
  w.document.open();
  w.document.write(html);
  w.document.close();
}

export default function Billing() {
  const { user, toast, systemPulse } = useApp();
  const role = user?.role;
  const isManager = ['admin', 'committee'].includes(role);
  const isAdmin = role === 'admin';
  const isTenant = role === 'tenant';

  const [data, setData] = useState({ bills: [], summary: {}, flat: null, trend: [], canPay: false });
  const [finance, setFinance] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('bills');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [tick, setTick] = useState(0);

  const [payBill, setPayBill] = useState(null);
  const [payMethod, setPayMethod] = useState('UPI');
  const [manualRef, setManualRef] = useState('');
  const [payStep, setPayStep] = useState('form');
  const [paying, setPaying] = useState(false);
  const [paymentResult, setPaymentResult] = useState(null);
  const [upiId, setUpiId] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');
  const [bank, setBank] = useState('HDFC Bank');

  const [receipt, setReceipt] = useState(null);
  const [receiptLoading, setReceiptLoading] = useState(false);

  const [generateOpen, setGenerateOpen] = useState(false);
  const [generateMonth, setGenerateMonth] = useState(monthValue());
  const [generating, setGenerating] = useState(false);
  const [reminding, setReminding] = useState(false);

  const [expenseOpen, setExpenseOpen] = useState(false);
  const [expenseForm, setExpenseForm] = useState({ title: '', category: 'General', amount: '', expense_date: new Date().toISOString().slice(0, 10), vendor: '', description: '' });
  const [savingExpense, setSavingExpense] = useState(false);
  const [deleteExpense, setDeleteExpense] = useState(null);
  const [deletingExpense, setDeletingExpense] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (debounced) params.set('q', debounced);
    try {
      const requests = [api.get(`/billing?${params.toString()}`)];
      if (isManager) requests.push(api.get('/billing/finance'));
      const [billing, financeData] = await Promise.all(requests);
      setData(billing);
      if (financeData) setFinance(financeData);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, debounced, isManager, tick]);

  useEffect(() => {
    load();
  }, [load, systemPulse]);

  const summary = data.summary || {};
  const bills = data.bills || [];
  const outstanding = summary.outstanding_amount || 0;

  const resetPay = () => {
    setPayBill(null);
    setPayStep('form');
    setPaymentResult(null);
    setManualRef('');
    setUpiId('');
    setCardNumber('');
    setCardExpiry('');
    setCardCvv('');
    setPayMethod('UPI');
  };

  const startPay = (bill) => {
    setPayBill(bill);
    setPayStep('form');
    setPaymentResult(null);
    setManualRef('');
    setUpiId(`${(user?.name || 'resident').split(' ')[0].toLowerCase()}@okhdfcbank`);
  };

  const loadRazorpay = () =>
    new Promise((resolve) => {
      if (window.Razorpay) return resolve(true);
      const s = document.createElement('script');
      s.src = 'https://checkout.razorpay.com/v1/checkout.js';
      s.onload = () => resolve(true);
      s.onerror = () => resolve(false);
      document.body.appendChild(s);
    });

  const submitPayment = async () => {
    if (!payBill) return;
    const isAdminManual = user?.role === 'admin' && manualRef.trim().length > 0;
    const provider = data.paymentConfig?.provider;

    if (provider === 'manual_only' && !isAdminManual) {
      toast(user?.role === 'admin' ? 'Enter a UTR, cheque, or cash reference to settle this bill.' : 'Online payment gateway is disabled; contact your society office.', 'error');
      return;
    }

    if (!isAdminManual && provider === 'demo') {
      if (payMethod === 'UPI' && !upiId.trim()) {
        toast('Enter your UPI ID to continue', 'error');
        return;
      }
      if (payMethod === 'Card' && (cardNumber.replace(/\s/g, '').length < 12 || !cardExpiry || cardCvv.length < 3)) {
        toast('Enter valid card details to continue', 'error');
        return;
      }
    }

    setPaying(true);
    setPayStep('processing');
    try {
      if (!isAdminManual && provider === 'razorpay') {
        const orderRes = await api.post(`/billing/${payBill.id}/order`);
        const loaded = await loadRazorpay();
        if (!loaded || !window.Razorpay) {
          throw new Error('Unable to load Razorpay Checkout');
        }
        await new Promise((resolve, reject) => {
          const rzp = new window.Razorpay({
            key: orderRes.order.keyId,
            amount: orderRes.order.amountPaise,
            currency: orderRes.order.currency || 'INR',
            name: payBill.society_name || 'SmartSociety',
            description: `Maintenance ${payBill.period} (${payBill.block}-${payBill.flat_number})`,
            order_id: orderRes.order.orderId,
            prefill: { name: user?.name, email: user?.email, contact: user?.phone },
            handler: async (resp) => {
              try {
                const verified = await api.post(`/billing/${payBill.id}/verify`, {
                  razorpay_order_id: resp.razorpay_order_id,
                  razorpay_payment_id: resp.razorpay_payment_id,
                  razorpay_signature: resp.razorpay_signature,
                  method: payMethod,
                });
                setPaymentResult({ ...verified, bill: { ...payBill, ...verified.bill } });
                setPayStep('success');
                setTick((t) => t + 1);
                toast('Payment verified. Receipt issued.', 'success');
                resolve();
              } catch (err) {
                reject(err);
              }
            },
            modal: {
              ondismiss: () => reject(new Error('Payment window cancelled')),
            },
          });
          rzp.open();
        });
      } else {
        if (provider === 'demo' && !isAdminManual) {
          await new Promise((resolve) => setTimeout(resolve, 700));
        }
        const result = await api.post(`/billing/${payBill.id}/pay`, {
          method: payMethod,
          ...(isAdminManual ? { manual_ref: manualRef.trim() } : {}),
        });
        setPaymentResult({ ...result, bill: { ...payBill, ...result.bill } });
        setPayStep('success');
        setTick((t) => t + 1);
        toast('Payment successful. Receipt generated.', 'success');
      }
    } catch (err) {
      toast(err.message, 'error');
      setPayStep('form');
    } finally {
      setPaying(false);
    }
  };

  const openReceipt = async (bill) => {
    setReceiptLoading(true);
    try {
      const result = await api.get(`/billing/${bill.id}/receipt`);
      setReceipt(result.receipt);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setReceiptLoading(false);
    }
  };

  const generateBills = async () => {
    setGenerating(true);
    try {
      const result = await api.post('/billing/generate', { period: generateMonth });
      toast(result.message, 'success');
      setGenerateOpen(false);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const sendReminders = async () => {
    setReminding(true);
    try {
      const result = await api.post('/billing/remind');
      toast(result.message, 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setReminding(false);
    }
  };

  const exportBills = async () => {
    try {
      await api.download('/billing/export', `maintenance-bills-${new Date().toISOString().slice(0, 10)}.csv`);
      toast('Billing CSV exported', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const addExpense = async () => {
    if (!expenseForm.title.trim() || !expenseForm.amount) {
      toast('Add an expense title and amount', 'error');
      return;
    }
    setSavingExpense(true);
    try {
      const result = await api.post('/billing/expenses', expenseForm);
      toast(result.message || 'Expense recorded', 'success');
      setExpenseOpen(false);
      setExpenseForm({ title: '', category: 'General', amount: '', expense_date: new Date().toISOString().slice(0, 10), vendor: '', description: '' });
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSavingExpense(false);
    }
  };

  const removeExpense = async () => {
    if (!deleteExpense) return;
    setDeletingExpense(true);
    try {
      const result = await api.delete(`/billing/expenses/${deleteExpense.id}`);
      toast(result.message || 'Expense deleted', 'info');
      setDeleteExpense(null);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setDeletingExpense(false);
    }
  };

  const statusTabs = useMemo(() => [
    { id: 'all', label: 'All bills' },
    { id: 'unpaid', label: 'Unpaid', count: summary.unpaid },
    { id: 'overdue', label: 'Overdue', count: summary.overdue },
    { id: 'paid', label: 'Paid', count: summary.paid },
  ], [summary]);

  if (loading) return <PageLoader rows={3} />;

  const financeTrend = finance?.trend || data.trend || [];
  const expenseData = (finance?.expenseBreakdown || []).map((e) => ({ name: e.category, value: e.amount }));

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={isManager ? 'Society finance' : 'Bills & payments'}
        title={isManager ? 'Billing & Finance' : 'Bills & Payments'}
        description={
          isManager
            ? 'Track maintenance collections, operating expenses and defaulters — then act with one click.'
            : `View your maintenance history, pay securely and download receipts${data.flat ? ` for ${data.flat.block}-${data.flat.flat_number}` : ''}.`
        }
        actions={
          <>
            {isAdmin ? <Button variant="secondary" icon={Plus} onClick={() => setExpenseOpen(true)}>Add expense</Button> : null}
            {isAdmin ? <Button variant="secondary" icon={Sparkles} onClick={() => setGenerateOpen(true)}>Generate bills</Button> : null}
            {isManager ? <Button variant="secondary" icon={Send} loading={reminding} onClick={sendReminders}>Send reminders</Button> : null}
            {isManager ? <Button icon={Download} onClick={exportBills}>Export CSV</Button> : null}
          </>
        }
      />

      {isTenant ? (
        <InfoBanner tone="info" title="Owner-paid account" icon={Wallet}>
          As a tenant you can view bills and receipts for your flat. Payments must be completed by the flat owner. Contact the society office if you need a copy of a receipt.
        </InfoBanner>
      ) : null}

      {outstanding > 0 && !isManager && !isTenant ? (
        <InfoBanner
          tone="warning"
          icon={AlertCircle}
          title={`${inr(outstanding)} pending across ${summary.unpaid + summary.overdue} bill${summary.unpaid + summary.overdue === 1 ? '' : 's'}`}
          action={<Button size="sm" variant="secondary" onClick={() => { setStatusFilter('unpaid'); setTab('bills'); }}>View dues</Button>}
        >
          Pay before the due date to avoid an automatic late fee. UPI, card and net banking are supported in this demo.
        </InfoBanner>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {isManager ? (
          <>
            <StatCard label="Collected this month" value={inr(finance?.totals?.incomeMonth ?? summary.current_month_paid)} icon={IndianRupee} accent="brand" sub={`${summary.collection_rate || 0}% collection rate`} />
            <StatCard label="Outstanding dues" value={inr(summary.outstanding_amount || 0)} icon={Wallet} accent="amber" sub={`${summary.defaulters || 0} flats with pending bills`} />
            <StatCard label="Operating expenses" value={inr(finance?.totals?.expenseMonth || 0)} icon={Banknote} accent="rose" sub={`${finance?.expenses?.length || 0} expense entries recorded`} />
            <StatCard label="Total bills" value={summary.total_bills || 0} icon={ReceiptText} accent="sky" sub={`${summary.paid || 0} paid · ${summary.unpaid || 0} unpaid · ${summary.overdue || 0} overdue`} />
          </>
        ) : (
          <>
            <StatCard label="Outstanding dues" value={inr(summary.outstanding_amount || 0)} icon={Wallet} accent={outstanding ? 'amber' : 'brand'} sub={outstanding ? 'Pay now to avoid late fees' : 'All dues cleared 🎉'} />
            <StatCard label="Paid lifetime" value={inr(summary.collected_amount || 0)} icon={CheckCircle2} accent="brand" sub={`${summary.paid || 0} receipts available`} />
            <StatCard label="Current month" value={inr(summary.current_month_total || 0)} icon={CalendarDays} accent="sky" sub={`${inr(summary.current_month_paid || 0)} already paid`} />
            <StatCard label="Overdue bills" value={summary.overdue || 0} icon={AlertCircle} accent={summary.overdue ? 'rose' : 'brand'} sub={summary.overdue ? 'Late fee may apply' : 'No overdue bills'} />
          </>
        )}
      </div>

      {isManager ? (
        <Tabs
          tabs={[
            { id: 'bills', label: 'All bills', count: bills.length },
            { id: 'finance', label: 'Finance overview' },
            { id: 'expenses', label: 'Expenses', count: finance?.expenses?.length },
          ]}
          active={tab}
          onChange={setTab}
          className="w-fit"
        />
      ) : null}

      {tab === 'bills' || !isManager ? (
        <>
          <Card className="card-pad">
            <SectionHeader
              title={isManager ? 'Collection performance' : 'Your payment trend'}
              subtitle="Billed vs collected over the last 6 cycles"
              action={<Badge variant="brand"><TrendingUp className="h-3 w-3" /> Live</Badge>}
            />
            <TrendArea
              data={data.trend || []}
              xKey="month"
              series={[
                { key: 'expected', name: 'Billed', color: '#94a3b8' },
                { key: 'collected', name: 'Collected', color: '#059669' },
              ]}
              height={210}
              formatter={(value) => inr(value, true)}
            />
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <Tabs tabs={statusTabs} active={statusFilter} onChange={setStatusFilter} />
                <div className="flex items-center gap-2">
                  <SearchInput value={search} onChange={setSearch} placeholder={isManager ? 'Search flat, owner, receipt...' : 'Search bills...'} className="w-full sm:w-64" />
                  <button onClick={() => setTick((t) => t + 1)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50" title="Refresh">
                    <RefreshCw className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {bills.length === 0 ? (
              <EmptyState
                icon={ReceiptText}
                title="No bills match this view"
                message={statusFilter !== 'all' ? 'Try a different status filter or clear the search.' : 'Maintenance bills will appear here once generated.'}
                action={isAdmin ? <Button size="sm" variant="soft" icon={Sparkles} onClick={() => setGenerateOpen(true)}>Generate bills</Button> : null}
              />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      {isManager ? <th>Flat</th> : <th>Billing period</th>}
                      {isManager ? <th>Resident</th> : <th>Breakdown</th>}
                      <th>Amount</th>
                      <th>Due date</th>
                      <th>Status</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bills.map((bill) => {
                      const overdue = bill.status !== 'paid' && bill.due_date && new Date(bill.due_date) < new Date();
                      return (
                        <tr key={bill.id}>
                          <td>
                            {isManager ? (
                              <div>
                                <p className="whitespace-nowrap text-[12px] font-bold text-slate-800">{bill.block}-{bill.flat_number}</p>
                                <p className="text-[9.5px] text-slate-400">{bill.flat_type} · {bill.period}</p>
                              </div>
                            ) : (
                              <div>
                                <p className="whitespace-nowrap text-[12px] font-bold text-slate-800">{bill.period}</p>
                                <p className="text-[9.5px] text-slate-400">{dateFmt(bill.created_at, 'short')}</p>
                              </div>
                            )}
                          </td>
                          <td>
                            {isManager ? (
                              <div>
                                <p className="text-[11px] font-semibold text-slate-700">{bill.tenant_name || bill.owner_name || '—'}</p>
                                <p className="text-[9px] text-slate-400">{bill.receipt_no || 'Not paid yet'}</p>
                              </div>
                            ) : (
                              <p className="text-[10px] leading-relaxed text-slate-500">
                                Base {inr(bill.amount)} · Utilities {inr(bill.utilities)} · Late fee {inr(bill.late_fee)}
                              </p>
                            )}
                          </td>
                          <td>
                            <p className="text-[12px] font-extrabold text-slate-900">{inr(bill.total)}</p>
                            {bill.late_fee ? <p className="text-[9px] font-semibold text-rose-500">incl. {inr(bill.late_fee)} late fee</p> : null}
                          </td>
                          <td className="whitespace-nowrap text-[10.5px]">
                            <span className={overdue ? 'font-bold text-rose-600' : 'text-slate-600'}>{dateFmt(bill.due_date, 'short')}</span>
                            <p className="text-[9px] text-slate-400">{bill.status === 'paid' ? `Paid ${dateFmt(bill.paid_at, 'short')}` : overdue ? 'Past due' : 'On time'}</p>
                          </td>
                          <td><Badge variant={statusVariant(bill.status)} dot>{titleCase(bill.status)}</Badge></td>
                          <td>
                            <div className="flex items-center justify-end gap-1.5">
                              {bill.status === 'paid' ? (
                                <Button size="sm" variant="secondary" icon={FileText} onClick={() => openReceipt(bill)}>Receipt</Button>
                              ) : (data.canPay && !isTenant) ? (
                                <Button size="sm" icon={IndianRupee} onClick={() => startPay(bill)}>Pay</Button>
                              ) : (
                                <span className="text-[9.5px] font-medium text-slate-400">{isTenant ? 'Owner pays' : 'Awaiting payment'}</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/50 px-4 py-3">
              <p className="text-[10px] font-medium text-slate-500">
                Showing {bills.length} bill{bills.length === 1 ? '' : 's'}
                {data.paymentConfig?.provider === 'demo' ? ' · Demo payment mode active' : data.paymentConfig?.provider === 'razorpay' ? ' · Secured by Razorpay' : ' · Admin UTR / cash ledger'}
              </p>
              <span className="text-[9.5px] font-semibold text-slate-400">Late fee: 2% of base + ₹100</span>
            </div>
          </Card>
        </>
      ) : tab === 'finance' ? (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Income · 6 months" value={inr(finance?.totals?.income6m || 0)} icon={ArrowUpRight} accent="brand" sub="Maintenance collections" />
            <StatCard label="Expenses · 6 months" value={inr(finance?.totals?.expense6m || 0)} icon={ArrowDownRight} accent="rose" sub="Society operating costs" />
            <StatCard label="Net surplus" value={inr((finance?.totals?.income6m || 0) - (finance?.totals?.expense6m || 0))} icon={TrendingUp} accent="sky" sub="Collections minus expenses" />
            <StatCard label="Outstanding" value={inr(finance?.totals?.outstanding || 0)} icon={Wallet} accent="amber" sub="Pending resident dues" />
          </div>

          <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
            <Card className="card-pad">
              <SectionHeader title="Income vs expenses" subtitle="Last 6 financial cycles" />
              <BarsChart
                data={financeTrend}
                xKey="month"
                series={[
                  { key: 'collected', name: 'Collected', color: '#059669' },
                  { key: 'expenses', name: 'Expenses', color: '#f43f5e' },
                ]}
                height={280}
                formatter={(value) => inr(value, true)}
              />
            </Card>
            <Card className="card-pad">
              <SectionHeader title="Expense mix" subtitle="Where the money goes" />
              {expenseData.length ? <DonutChart data={expenseData} height={280} formatter={(value) => inr(value, true)} /> : (
                <EmptyState icon={Banknote} title="No expenses recorded" message="Add an expense to see the breakdown." />
              )}
            </Card>
          </div>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="section-title">Recent payments</h2>
                <p className="text-[10px] text-slate-500">Latest collections across the society</p>
              </div>
              <Badge variant="success">{finance?.recentPayments?.length || 0} payments</Badge>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Flat</th><th>Resident</th><th>Period</th><th>Method</th><th>Receipt</th><th>Amount</th><th>Paid at</th></tr></thead>
                <tbody>
                  {(finance?.recentPayments || []).map((p) => (
                    <tr key={p.id}>
                      <td className="font-semibold text-slate-800">{p.block}-{p.flat_number}</td>
                      <td>{p.owner_name || '—'}</td>
                      <td>{p.period}</td>
                      <td><Badge variant="info">{p.payment_method || '—'}</Badge></td>
                      <td className="font-mono text-[9.5px] text-slate-500">{p.receipt_no || '—'}</td>
                      <td className="font-extrabold text-brand-700">{inr(p.total)}</td>
                      <td className="whitespace-nowrap text-[10px]">{dateTimeFmt(p.paid_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard label="Expenses this month" value={inr(finance?.totals?.expensesThisMonth || 0)} icon={Banknote} accent="rose" sub="Cash outflow this cycle" />
            <StatCard label="Expense entries" value={finance?.expenses?.length || 0} icon={ReceiptText} accent="sky" sub="Tracked vendor payments" />
            <StatCard label="Top category" value={expenseData[0]?.name || '—'} icon={TrendingUp} accent="violet" sub={expenseData[0] ? inr(expenseData[0].value) : 'No expenses yet'} />
          </div>

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="section-title">Expense register</h2>
                <p className="text-[10px] text-slate-500">Every operating expense is auditable</p>
              </div>
              {isAdmin ? <Button size="sm" icon={Plus} onClick={() => setExpenseOpen(true)}>Add expense</Button> : null}
            </div>
            {(finance?.expenses || []).length === 0 ? (
              <EmptyState icon={Banknote} title="No expenses yet" message="Record society operating costs to see a complete financial picture." />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Expense</th><th>Category</th><th>Vendor</th><th>Date</th><th>Amount</th><th>Recorded by</th>{isAdmin ? <th /> : null}</tr></thead>
                  <tbody>
                    {(finance?.expenses || []).map((e) => (
                      <tr key={e.id}>
                        <td>
                          <p className="text-[11.5px] font-bold text-slate-800">{e.title}</p>
                          {e.description ? <p className="max-w-[260px] truncate text-[9.5px] text-slate-400">{e.description}</p> : null}
                        </td>
                        <td><Badge variant="neutral">{e.category}</Badge></td>
                        <td className="text-[10.5px]">{e.vendor || '—'}</td>
                        <td className="whitespace-nowrap text-[10.5px]">{dateFmt(e.expense_date, 'short')}</td>
                        <td className="font-extrabold text-rose-600">{inr(e.amount)}</td>
                        <td className="text-[10px] text-slate-500">{e.created_by_name || 'Admin'}</td>
                        {isAdmin ? (
                          <td className="text-right">
                            <button onClick={() => setDeleteExpense(e)} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Delete expense">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Payment modal */}
      <Modal
        open={Boolean(payBill)}
        onClose={() => { if (!paying) resetPay(); }}
        title={payStep === 'success' ? 'Payment successful' : 'Secure payment'}
        description={payStep === 'success' ? 'Your receipt is ready to print or save.' : payBill ? `${payBill.period} maintenance · Flat ${payBill.block}-${payBill.flat_number}` : undefined}
        icon={payStep === 'success' ? CheckCircle2 : Wallet}
        size="md"
        footer={
          payStep === 'success' ? (
            <>
              <Button variant="secondary" onClick={resetPay}>Done</Button>
              <Button icon={Printer} onClick={() => printReceipt(paymentResult?.bill || payBill, paymentResult?.payment)}>Print receipt</Button>
            </>
          ) : (
            <>
              <Button variant="secondary" disabled={paying} onClick={resetPay}>Cancel</Button>
              <Button loading={paying} onClick={submitPayment} icon={Landmark}>{paying ? 'Processing...' : `Pay ${inr(payBill?.total)}`}</Button>
            </>
          )
        }
      >
        {payStep === 'success' && paymentResult ? (
          <div className="space-y-4 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <div>
              <p className="text-2xl font-extrabold tracking-tight text-slate-900">{inr(paymentResult.payment?.amount)}</p>
              <p className="mt-1 text-[11px] text-slate-500">Paid via {paymentResult.payment?.method} for {paymentResult.bill?.period}</p>
            </div>
            <div className="mx-auto max-w-sm rounded-xl border border-slate-200 p-3 text-left">
              <DetailRow label="Receipt number" value={<span className="font-mono text-[10px]">{paymentResult.payment?.receiptNo}</span>} />
              <DetailRow label="Transaction ID" value={<span className="font-mono text-[9.5px]">{paymentResult.payment?.txnId}</span>} />
              <DetailRow label="Paid at" value={dateTimeFmt(paymentResult.payment?.paidAt)} />
              <DetailRow label="Late fee" value={inr(paymentResult.payment?.lateFee || 0)} />
            </div>
            <p className="text-[10px] leading-relaxed text-slate-400">A copy has been added to your billing history and sent as an in-app notification.</p>
          </div>
        ) : payStep === 'processing' ? (
          <div className="flex flex-col items-center justify-center gap-4 py-12">
            <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-brand-50">
              <Loader2 className="h-9 w-9 animate-spin text-brand-600" />
            </div>
            <div className="text-center">
              <p className="text-sm font-bold text-slate-800">Contacting payment gateway…</p>
              <p className="mt-1 text-[11px] text-slate-500">Processing your {payMethod} transaction. Please do not close this window.</p>
            </div>
          </div>
        ) : payBill ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-slate-50 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Amount payable</p>
                  <p className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">{inr(payBill.total)}</p>
                </div>
                <Badge variant={statusVariant(payBill.status)}>{titleCase(payBill.status)}</Badge>
              </div>
              <div className="mt-3 border-t border-slate-200 pt-2.5">
                <DetailRow label="Base maintenance" value={inr(payBill.amount)} />
                <DetailRow label="Utilities" value={inr(payBill.utilities)} />
                <DetailRow label="Late fee" value={inr(payBill.late_fee)} />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {paymentMethods.map((method) => (
                <button
                  key={method.id}
                  type="button"
                  onClick={() => setPayMethod(method.id)}
                  className={cn(
                    'rounded-xl border p-3 text-left transition',
                    payMethod === method.id ? 'border-brand-400 bg-brand-50/60 ring-2 ring-brand-500/10' : 'border-slate-200 hover:border-slate-300'
                  )}
                >
                  <span className={cn('flex h-8 w-8 items-center justify-center rounded-lg', method.accent)}><method.icon className="h-4 w-4" /></span>
                  <p className="mt-2 text-[11.5px] font-bold text-slate-800">{method.label}</p>
                  <p className="text-[8.5px] leading-tight text-slate-400">{method.hint}</p>
                </button>
              ))}
            </div>

            {payMethod === 'UPI' ? (
              <Field label="UPI ID" hint="A collect request will be simulated instantly. No real money moves.">
                <Input value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="yourname@okhdfcbank" icon={Smartphone} />
              </Field>
            ) : payMethod === 'Card' ? (
              <div className="space-y-3">
                <Input label="Card number" placeholder="4111 1111 1111 1111" value={cardNumber} onChange={(e) => setCardNumber(e.target.value.replace(/[^\d ]/g, '').slice(0, 19))} icon={CreditCard} />
                <div className="grid grid-cols-2 gap-3">
                  <Input label="Expiry" placeholder="MM/YY" value={cardExpiry} onChange={(e) => setCardExpiry(e.target.value)} />
                  <Input label="CVV" placeholder="•••" type="password" maxLength={4} value={cardCvv} onChange={(e) => setCardCvv(e.target.value.replace(/\D/g, ''))} />
                </div>
              </div>
            ) : (
              <Select label="Select bank" value={bank} onChange={(e) => setBank(e.target.value)}>
                {['HDFC Bank', 'ICICI Bank', 'State Bank of India', 'Axis Bank', 'Kotak Mahindra Bank'].map((b) => <option key={b} value={b}>{b}</option>)}
              </Select>
            )}

            {user?.role === 'admin' ? (
              <Input
                label="Admin manual settlement reference (UTR / Cheque / Cash receipt)"
                placeholder="e.g. UTR4120987654 or CASH-104 (required in manual-only mode)"
                value={manualRef}
                onChange={(e) => setManualRef(e.target.value)}
              />
            ) : null}

            <div className="flex items-start gap-2 rounded-xl border border-emerald-100 bg-emerald-50/60 px-3 py-2.5">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <p className="text-[10px] leading-relaxed text-emerald-800">
                {data.paymentConfig?.provider === 'razorpay'
                  ? 'Secured by Razorpay · Payments are cryptographically verified before receipt issuance.'
                  : user?.role === 'admin'
                    ? 'Admin settlement · Record a UTR, cheque number, or cash receipt reference.'
                    : 'Sandbox payment gateway active for development.'}
              </p>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Receipt modal */}
      <Modal
        open={Boolean(receipt)}
        onClose={() => setReceipt(null)}
        title="Payment receipt"
        description={receipt ? `${receipt.month} · Flat ${receipt.flat}` : undefined}
        icon={ReceiptText}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setReceipt(null)}>Close</Button>
            <Button icon={Printer} onClick={() => printReceipt(receipt)}>Print / save PDF</Button>
          </>
        }
      >
        {receiptLoading ? (
          <PageLoader rows={1} />
        ) : receipt ? (
          <div id="receipt-print" className="space-y-4">
            <div className="flex items-start justify-between border-b-2 border-brand-600 pb-4">
              <div>
                <p className="text-lg font-extrabold text-slate-900">{receipt.society_name}</p>
                <p className="mt-0.5 text-[10px] text-slate-500">{receipt.address}{receipt.city ? `, ${receipt.city}` : ''}</p>
              </div>
              <Badge variant="success" dot>Paid</Badge>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Billed to</p>
                <p className="mt-1 text-[12px] font-bold text-slate-800">Flat {receipt.flat}</p>
                <p className="text-[10px] text-slate-500">{receipt.owner_name || receipt.tenant_name || 'Resident'}</p>
              </div>
              <div className="text-right">
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Receipt</p>
                <p className="mt-1 font-mono text-[10px] font-bold text-slate-800">{receipt.receipt_no}</p>
                <p className="text-[10px] text-slate-500">{dateTimeFmt(receipt.paid_at)}</p>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <DetailRow label="Billing period" value={receipt.month} />
              <DetailRow label="Base maintenance" value={inr(receipt.amount)} />
              <DetailRow label="Utilities" value={inr(receipt.utilities)} />
              <DetailRow label="Late fee" value={inr(receipt.late_fee)} />
              <div className="mt-1 flex items-center justify-between border-t border-slate-200 pt-2">
                <span className="text-[11px] font-bold text-slate-600">Total paid</span>
                <span className="text-lg font-extrabold text-brand-700">{inr(receipt.total)}</span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 text-[10px]">
              <div className="rounded-lg bg-slate-50 px-3 py-2">
                <p className="font-bold uppercase tracking-wider text-slate-400">Payment method</p>
                <p className="mt-0.5 font-semibold text-slate-700">{receipt.payment_method || '—'}</p>
              </div>
              <div className="rounded-lg bg-slate-50 px-3 py-2">
                <p className="font-bold uppercase tracking-wider text-slate-400">Transaction ID</p>
                <p className="mt-0.5 truncate font-mono text-[9px] font-semibold text-slate-700">{receipt.txn_id || '—'}</p>
              </div>
            </div>
            <p className="text-center text-[9px] text-slate-400">Computer-generated receipt · SmartSociety · {receipt.society_name}</p>
          </div>
        ) : null}
      </Modal>

      {/* Generate bills */}
      <Modal
        open={generateOpen}
        onClose={() => setGenerateOpen(false)}
        title="Generate maintenance bills"
        description="Creates one bill per occupied or rented flat for the selected month. Existing bills are skipped."
        icon={Sparkles}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setGenerateOpen(false)}>Cancel</Button>
            <Button loading={generating} onClick={generateBills}>Generate bills</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Billing month" type="month" value={generateMonth} onChange={(e) => setGenerateMonth(e.target.value)} />
          <InfoBanner tone="info" title="How it works">
            Bills use each flat&apos;s configured maintenance amount. A notification is sent to every resident. Due date is the 10th of the month.
          </InfoBanner>
        </div>
      </Modal>

      {/* Expense modal */}
      <Modal
        open={expenseOpen}
        onClose={() => setExpenseOpen(false)}
        title="Record an expense"
        description="Add a society operating cost to keep the finance dashboard accurate."
        icon={Banknote}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setExpenseOpen(false)}>Cancel</Button>
            <Button loading={savingExpense} onClick={addExpense}>Save expense</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Expense title" required placeholder="e.g. Lift AMC — October" value={expenseForm.title} onChange={(e) => setExpenseForm((f) => ({ ...f, title: e.target.value }))} />
            <Select label="Category" value={expenseForm.category} onChange={(e) => setExpenseForm((f) => ({ ...f, category: e.target.value }))}>
              {expenseCategories.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Amount (₹)" required type="number" min="0" placeholder="0" value={expenseForm.amount} onChange={(e) => setExpenseForm((f) => ({ ...f, amount: e.target.value }))} icon={IndianRupee} />
            <Field label="Expense date">
              <input type="date" max={new Date().toISOString().slice(0, 10)} className="input" value={expenseForm.expense_date} onChange={(e) => setExpenseForm((f) => ({ ...f, expense_date: e.target.value }))} />
            </Field>
          </div>
          <Input label="Vendor (optional)" placeholder="Vendor or service provider" value={expenseForm.vendor} onChange={(e) => setExpenseForm((f) => ({ ...f, vendor: e.target.value }))} />
          <Textarea label="Description (optional)" rows={3} placeholder="Invoice details, scope of work..." value={expenseForm.description} onChange={(e) => setExpenseForm((f) => ({ ...f, description: e.target.value }))} />
        </div>
      </Modal>

      {/* Delete expense */}
      <Modal
        open={Boolean(deleteExpense)}
        onClose={() => setDeleteExpense(null)}
        title="Delete expense?"
        description={deleteExpense?.title}
        icon={Trash2}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteExpense(null)}>Cancel</Button>
            <Button variant="danger" loading={deletingExpense} onClick={removeExpense}>Delete expense</Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-slate-600">
          This removes {inr(deleteExpense?.amount || 0)} from the society expense register. The action is written to the audit trail.
        </p>
      </Modal>
    </div>
  );
}
