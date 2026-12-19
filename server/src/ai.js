import { all, dateOnlyStr, daysAgoIso, get, nowIso } from './db.js';
import { safeJson } from './auth.js';

/* ------------------------------------------------------------------ */
/* 1. VISITOR RISK ENGINE                                              */
/* ------------------------------------------------------------------ */
export async function assessRisk({ societyId, phone, name = '', category = 'guest', flatId, at = new Date() }) {
  const reasons = [];
  let score = 0;

  const blacklisted = await all(
    'SELECT * FROM blacklist WHERE society_id = ? AND (phone = ? OR lower(name) = lower(?))',
    [societyId, phone || '___', name || '___']
  );
  if (blacklisted.length) {
    score += 100;
    reasons.push({ label: 'Blacklisted visitor', points: 100, critical: true });
    return {
      score: 100,
      level: 'high',
      reasons,
      isReturning: false,
      historyCount: 0,
      knownVisitor: null,
      blacklisted: true,
      recommendation: 'Deny entry immediately and alert the society admin.',
    };
  }

  const history = phone
    ? await all(
        `SELECT v.*, f.block, f.flat_number FROM visitors v
         LEFT JOIN flats f ON f.id = v.flat_id
         WHERE v.society_id = ? AND v.phone = ?
           AND v.created_at >= ?
         ORDER BY v.created_at DESC`,
        [societyId, phone, daysAgoIso(90)]
      )
    : [];

  const last30 = history.filter((h) => new Date(h.created_at) >= new Date(Date.now() - 30 * 86400000));
  const rejected = history.filter((h) => h.approval_status === 'rejected' || h.status === 'denied');
  const approved = history.filter((h) => ['approved', 'auto_approved'].includes(h.approval_status));

  if (!history.length) {
    score += 8;
    reasons.push({ label: 'First-time visitor', points: 8 });
  } else {
    reasons.push({ label: `Known visitor · ${history.length} past visit${history.length > 1 ? 's' : ''}`, points: -8 });
    score -= 8;
  }

  if (last30.length >= 10) {
    score += 25;
    reasons.push({ label: `Very frequent · ${last30.length} visits in 30 days`, points: 25 });
  } else if (last30.length >= 5) {
    score += 15;
    reasons.push({ label: `Frequent visitor · ${last30.length} visits in 30 days`, points: 15 });
  }

  if (rejected.length >= 2) {
    score += 25;
    reasons.push({ label: `${rejected.length} previously rejected entries`, points: 25 });
  } else if (rejected.length === 1) {
    score += 10;
    reasons.push({ label: '1 previously rejected entry', points: 10 });
  }

  const hour = at instanceof Date ? at.getHours() : new Date(at).getHours();
  if (hour >= 22 || hour < 6) {
    score += 22;
    reasons.push({ label: 'Unusual entry hour (10 PM – 6 AM)', points: 22 });
  } else if (hour < 8) {
    score += 8;
    reasons.push({ label: 'Early morning entry', points: 8 });
  }

  if (!phone) {
    score += 8;
    reasons.push({ label: 'No phone number captured', points: 8 });
  }

  if (category === 'delivery') {
    score -= 4;
    reasons.push({ label: 'Expected delivery pattern', points: -4 });
  } else if (category === 'domestic') {
    score -= 8;
    reasons.push({ label: 'Registered domestic help', points: -8 });
  } else if (category === 'cab') {
    score += 4;
    reasons.push({ label: 'Third-party cab entry', points: 4 });
  }

  if (flatId && history.length && history[0].flat_id && Number(history[0].flat_id) !== Number(flatId)) {
    score += 12;
    reasons.push({ label: 'Visiting a different flat than usual', points: 12 });
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const level = score >= 60 ? 'high' : score >= 30 ? 'medium' : 'low';
  const recommendation =
    level === 'high'
      ? 'Manual resident approval required. Verify identity before allowing entry.'
      : level === 'medium'
        ? 'Allow after resident confirmation. Keep photo on record.'
        : approved.length
          ? 'Low-risk returning visitor. Standard verification is sufficient.'
          : 'Standard visitor verification is sufficient.';

  return {
    score,
    level,
    reasons,
    isReturning: history.length > 0,
    historyCount: history.length,
    recentVisits: last30.length,
    rejectedCount: rejected.length,
    knownVisitor: history[0] || null,
    blacklisted: false,
    recommendation,
  };
}

export async function frequencyAnalytics(societyId, days = 30) {
  return all(
    `SELECT v.phone, MAX(v.name) AS name, COUNT(*) AS visits,
            SUM(CASE WHEN v.approval_status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
            MAX(v.risk_score) AS max_risk,
            MAX(v.created_at) AS last_visit,
            MAX(f.block) AS block, MAX(f.flat_number) AS flat_number
     FROM visitors v
     LEFT JOIN flats f ON f.id = v.flat_id
     WHERE v.society_id = ? AND v.phone IS NOT NULL AND v.phone != ''
       AND v.created_at >= ?
     GROUP BY v.phone
     HAVING COUNT(*) >= 3
     ORDER BY visits DESC
     LIMIT 20`,
    [societyId, daysAgoIso(days)]
  );
}

/* ------------------------------------------------------------------ */
/* 2. ANOMALY DETECTION & ADMIN INSIGHTS                               */
/* ------------------------------------------------------------------ */
export async function adminInsights(societyId) {
  const insights = [];

  const highRisk = await all(
    `SELECT v.*, f.block, f.flat_number FROM visitors v LEFT JOIN flats f ON f.id = v.flat_id
     WHERE v.society_id = ? AND v.risk_level = 'high' AND v.created_at >= ?
     ORDER BY v.risk_score DESC, v.created_at DESC LIMIT 5`,
    [societyId, daysAgoIso(7)]
  );
  if (highRisk.length) {
    insights.push({
      id: 'high-risk-visitors',
      severity: 'high',
      type: 'security',
      title: `${highRisk.length} high-risk visitor${highRisk.length > 1 ? 's' : ''} this week`,
      detail: `AI risk engine flagged ${highRisk.map((v) => v.name).slice(0, 3).join(', ')}. Review gate photos and approval trails.`,
      actionLabel: 'Review security log',
      link: '/security',
    });
  }

  const weekEntries = await all(
    `SELECT entry_time, created_at FROM visitors WHERE society_id = ? AND created_at >= ?`,
    [societyId, daysAgoIso(7)]
  );
  const afterHours = {
    count: weekEntries.filter((row) => {
      const h = new Date(row.entry_time || row.created_at).getHours();
      return h >= 22 || h < 6;
    }).length,
  };
  if (afterHours?.count >= 2) {
    insights.push({
      id: 'after-hours',
      severity: 'medium',
      type: 'clock',
      title: `${afterHours.count} after-hours entries detected`,
      detail: 'AI detected gate activity between 10 PM and 6 AM. Confirm these were expected guests or deliveries.',
      actionLabel: 'Open visitor analytics',
      link: '/visitors',
    });
  }

  const frequent = (await frequencyAnalytics(societyId, 30)).slice(0, 3);
  if (frequent.length) {
    insights.push({
      id: 'frequent-visitors',
      severity: 'low',
      type: 'repeat',
      title: 'Frequent visitor pattern identified',
      detail: `${frequent[0].name} visited ${frequent[0].visits} times in 30 days${frequent[0].flat_number ? ` to ${frequent[0].block}-${frequent[0].flat_number}` : ''}. Consider a permanent domestic-help pass.`,
      actionLabel: 'View repeat visitors',
      link: '/visitors',
    });
  }

  const dues = await get(
    `SELECT COUNT(*) AS count, COALESCE(SUM(total),0) AS amount FROM maintenance_bills
     WHERE society_id = ? AND status != 'paid'`,
    [societyId]
  );
  if (dues?.count) {
    insights.push({
      id: 'dues',
      severity: dues.amount > 50000 ? 'high' : 'medium',
      type: 'wallet',
      title: `₹${Math.round(dues.amount).toLocaleString('en-IN')} pending across ${dues.count} bills`,
      detail: 'Predictive collection view suggests sending reminder notifications to the top 10 defaulters.',
      actionLabel: 'Send payment reminders',
      link: '/billing',
    });
  }

  const sla = await get(
    `SELECT COUNT(*) AS count FROM complaints
     WHERE society_id = ? AND status NOT IN ('resolved','closed') AND due_at < ?`,
    [societyId, nowIso()]
  );
  if (sla?.count) {
    insights.push({
      id: 'sla',
      severity: 'high',
      type: 'alert',
      title: `${sla.count} complaint${sla.count > 1 ? 's have' : ' has'} breached SLA`,
      detail: 'Auto-escalation is recommended. Assign an owner or close with resident feedback.',
      actionLabel: 'Open complaints',
      link: '/complaints',
    });
  }

  const monthEntries = await all(
    `SELECT entry_time, created_at FROM visitors WHERE society_id = ? AND created_at >= ?`,
    [societyId, daysAgoIso(30)]
  );
  const hourBuckets = new Map();
  for (const row of monthEntries) {
    const h = new Date(row.entry_time || row.created_at).getHours();
    hourBuckets.set(h, (hourBuckets.get(h) || 0) + 1);
  }
  const topHour = [...hourBuckets.entries()].sort((a, b) => b[1] - a[1])[0];
  const peak = topHour ? { hour: topHour[0], count: topHour[1] } : null;
  if (peak?.hour != null) {
    const h = Number(peak.hour);
    insights.push({
      id: 'peak-hour',
      severity: 'info',
      type: 'spark',
      title: `Gate traffic peaks around ${String(h).padStart(2, '0')}:00`,
      detail: `AI forecast recommends an additional guard or faster QR lane between ${String(h).padStart(2, '0')}:00 and ${String(h + 1).padStart(2, '0')}:00.`,
      actionLabel: 'See visitor trends',
      link: '/analytics',
    });
  }

  const complaintTrend = await get(
    `SELECT category, COUNT(*) AS count FROM complaints
     WHERE society_id = ? AND created_at >= ?
     GROUP BY category ORDER BY count DESC LIMIT 1`,
    [societyId, daysAgoIso(30)]
  );
  if (complaintTrend?.count >= 2) {
    insights.push({
      id: 'complaint-trend',
      severity: 'medium',
      type: 'tool',
      title: `${complaintTrend.category} complaints are trending`,
      detail: `${complaintTrend.count} cases in 30 days. Consider a preventive maintenance work order instead of one-off fixes.`,
      actionLabel: 'Analyse complaints',
      link: '/complaints',
    });
  }

  if (!insights.length) {
    insights.push({
      id: 'all-clear',
      severity: 'low',
      type: 'shield',
      title: 'All clear — no anomalies detected',
      detail: 'AI reviewed visitors, billing, complaints and gate activity. Everything looks healthy.',
      actionLabel: 'View analytics',
      link: '/analytics',
    });
  }
  return insights;
}

/* ------------------------------------------------------------------ */
/* 3. AMENITY DEMAND FORECAST                                          */
/* ------------------------------------------------------------------ */
export async function forecastAmenity(societyId, amenityId) {
  const amenity = await get('SELECT * FROM amenities WHERE id = ? AND society_id = ?', [amenityId, societyId]);
  if (!amenity) return null;

  const bookings = await all(
    `SELECT * FROM bookings WHERE amenity_id = ? AND status != 'cancelled'
       AND booking_date >= ?`,
    [amenityId, dateOnlyStr(-60)]
  );

  const openHour = parseInt((amenity.opening_time || '06:00').split(':')[0], 10);
  const closeHour = parseInt((amenity.closing_time || '22:00').split(':')[0], 10);
  const maxSlots = Math.max(1, Math.min(10, closeHour - openHour - 2));
  const today = new Date();
  const byHour = {};
  let totalSlots = 0;
  const days = [];

  for (let i = 0; i < 5; i++) {
    const date = new Date(today);
    date.setDate(today.getDate() + i + 1);
    const dateStr = date.toISOString().slice(0, 10);
    const weekday = date.getDay();
    const dayBookings = bookings.filter((b) => new Date(b.booking_date + 'T00:00:00').getDay() === weekday);

    const slots = [];
    for (let hour = Math.max(7, openHour); hour < Math.min(21, closeHour); hour++) {
      const overlap = dayBookings.filter((b) => {
        const start = parseInt(b.start_time.split(':')[0], 10);
        const end = parseInt(b.end_time.split(':')[0], 10);
        return hour >= start && hour < end;
      }).length;
      const capacity = Math.max(1, Math.floor((amenity.capacity || 20) / 4));
      const raw = Math.min(100, Math.round((overlap / Math.max(1, capacity / 3)) * 100 + (overlap ? 18 : 4)));
      slots.push({
        hour,
        label: `${String(hour).padStart(2, '0')}:00`,
        demand: raw,
        level: raw >= 65 ? 'high' : raw >= 35 ? 'medium' : 'low',
      });
      byHour[hour] = (byHour[hour] || 0) + overlap;
    }
    totalSlots += slots.length;
    if (i < 3) {
      // Only return the next 3 days to keep the UI focused.
      days.push({ date: dateStr, weekday: date.toLocaleDateString('en-IN', { weekday: 'short' }), slots });
    }
  }

  const flatSlots = days.flatMap((d) => d.slots.map((s) => ({ ...s, date: d.date, weekday: d.weekday })));
  const best = [...flatSlots].sort((a, b) => a.demand - b.demand).slice(0, 3);
  const peak = Object.entries(byHour).sort((a, b) => b[1] - a[1])[0];
  const totalBookings = bookings.length;

  return {
    amenity: { id: amenity.id, name: amenity.name, icon: amenity.icon },
    days,
    bestSlots: best,
    peakHour: peak ? Number(peak[0]) : null,
    avgBookings: Math.round((totalBookings / 4) * 10) / 10,
    utilization: Math.min(99, Math.round((totalBookings / Math.max(1, totalSlots / 2)) * 100)),
    note: 'Forecast generated locally from the last 60 days of booking patterns.',
  };
}

/* ------------------------------------------------------------------ */
/* 4. SOCIETY CHATBOT                                                  */
/* ------------------------------------------------------------------ */
const intents = [
  {
    id: 'greeting',
    keywords: ['hi', 'hello', 'hey', 'namaste', 'good morning', 'good evening'],
    suggest: ['How do I pre-approve a visitor?', 'What is my maintenance due?', 'Book an amenity'],
    reply: (ctx) =>
      `Hello ${ctx.firstName}! 👋 I'm **Niva**, your society AI assistant. I can help with visitors, bills, complaints, amenities, notices, parking, emergency contacts and society rules.\n\nWhat would you like help with?`,
  },
  {
    id: 'bill',
    keywords: ['bill', 'maintenance', 'payment', 'due', 'pay', 'outstanding', 'receipt', 'late fee'],
    suggest: ['Show my payment history', 'How is late fee calculated?', 'When is the next due date?'],
    reply: (ctx) => {
      if (!ctx.flat) return 'You do not have a flat linked to your account. Please contact the society admin.';
      if (!ctx.bills.due.length) {
        return `Great news — no pending dues for flat **${ctx.flatLabel}**. 🎉\n\nYour last payment was ₹${Math.round(ctx.bills.lastPaid?.total || 0).toLocaleString('en-IN')} for ${ctx.bills.lastPaid?.period || 'the previous cycle'}. You can download receipts from **Bills & Payments**.`;
      }
      const total = ctx.bills.due.reduce((s, b) => s + b.total, 0);
      const lines = ctx.bills.due
        .slice(0, 3)
        .map((b) => `• ${b.period}: ₹${Math.round(b.total).toLocaleString('en-IN')} (due ${b.due_date})`)
        .join('\n');
      return `You have **${ctx.bills.due.length} pending bill${ctx.bills.due.length > 1 ? 's' : ''}** totalling **₹${Math.round(total).toLocaleString('en-IN')}** for flat ${ctx.flatLabel}:\n\n${lines}\n\nYou can pay securely from **Bills & Payments → Pay Now**. A receipt is generated instantly after payment.`;
    },
  },
  {
    id: 'complaint',
    keywords: ['complaint', 'issue', 'problem', 'repair', 'plumber', 'electrical', 'leak', 'noise', 'ticket', 'status'],
    suggest: ['Raise a new complaint', 'What is the SLA for urgent issues?', 'Show my complaints'],
    reply: (ctx) => {
      if (ctx.complaints.open.length) {
        const lines = ctx.complaints.open
          .slice(0, 3)
          .map((c) => `• ${c.ticket_no} — ${c.title} (${c.status.replace('_', ' ')})`)
          .join('\n');
        return `You currently have **${ctx.complaints.open.length} open complaint${ctx.complaints.open.length > 1 ? 's' : ''}**:\n\n${lines}\n\nUrgent complaints have a 6-hour SLA, High 24h, Medium 48h and Low 72h. You can track or rate them in **Complaints**.`;
      }
      return 'You have no open complaints right now. ✅\n\nTo raise one, open **Complaints → Raise Complaint**, choose a category and priority, and optionally attach a photo. Urgent issues are auto-escalated after 6 hours.';
    },
  },
  {
    id: 'visitor',
    keywords: ['visitor', 'guest', 'qr', 'gate', 'delivery', 'pass', 'entry', 'approve', 'pre-approve', 'maid', 'help'],
    suggest: ['Pre-approve a visitor', 'How does QR entry work?', 'Add a domestic help pass'],
    reply: (ctx) => {
      const pending = ctx.visitors.pendingCount;
      return `${pending ? `You have **${pending} visitor waiting for approval** right now. Open **Visitors** to approve or reject with one tap.\n\n` : ''}**How entry works**\n1. Pre-approve a guest → they receive a 6-digit QR pass.\n2. Guard scans the QR (or enters the code) at the gate.\n3. You get a live notification when they check in/out.\n\nWalk-in guests trigger an instant approval request on your phone. Deliveries and domestic help are tracked separately, and AI automatically flags unusual or repeated entries.`;
    },
  },
  {
    id: 'amenity',
    keywords: ['amenity', 'amenities', 'clubhouse', 'gym', 'pool', 'swimming', 'party hall', 'booking', 'book', 'tennis', 'guest room'],
    suggest: ['Show amenity availability', 'What are the booking rules?', 'Forecast busy hours'],
    reply: () =>
      'You can book the **Clubhouse, Swimming Pool, Gym, Party Hall, Tennis Court and Guest Room** from **Amenities**.\n\n• Choose a date and time slot — conflicts are blocked automatically.\n• Paid amenities show the amount before confirmation.\n• There is a 2-hour cancellation window.\n• AI demand forecasting highlights the quietest slots so you avoid peak hours.',
  },
  {
    id: 'parking',
    keywords: ['parking', 'vehicle', 'car', 'bike', 'slot', 'violation', 'towed'],
    suggest: ['Register my vehicle', 'Book guest parking', 'Report wrong parking'],
    reply: (ctx) =>
      `Parking rules for **${ctx.society?.name}**:\n\n• Use only your allotted slot — visitor vehicles need a guest booking.\n• Two-wheelers must use designated bike bays.\n• Wrong parking can be reported from **Parking → Report Violation**.\n• Guest parking is first-come, first-served and expires automatically.\n\n${ctx.vehicles.length ? `You have ${ctx.vehicles.length} registered vehicle${ctx.vehicles.length > 1 ? 's' : ''}.` : 'You have no registered vehicles yet.'} Manage them under **Parking**.`,
  },
  {
    id: 'emergency',
    keywords: ['emergency', 'sos', 'fire', 'police', 'ambulance', 'hospital', 'help me', 'danger', 'security'],
    suggest: ['Show emergency contacts', 'How do I use SOS?', 'Who is on duty?'],
    reply: (ctx) => {
      const contacts = ctx.contacts
        .slice(0, 5)
        .map((c) => `• ${c.name} (${c.category}) — ${c.phone}`)
        .join('\n');
      return `🚨 **Emergency help**\n\nIf there is immediate danger, call **112**. Use the red **SOS** button in the app to alert your society guards, admins and committee instantly with your flat location.\n\n${contacts || 'Society emergency contacts are available in the Emergency section.'}`;
    },
  },
  {
    id: 'notice',
    keywords: ['notice', 'announcement', 'news', 'circular', 'update', 'board'],
    suggest: ['Show pinned notices', 'Mark all notices read', 'Post a notice'],
    reply: (ctx) => {
      if (!ctx.notices.length) return 'There are no new notices right now. The notice board is up to date. ✅';
      const lines = ctx.notices
        .slice(0, 3)
        .map((n) => `• ${n.is_pinned ? '📌 ' : ''}${n.title} (${n.category})`)
        .join('\n');
      return `Here are the latest notices for **${ctx.society?.name}**:\n\n${lines}\n\nOpen **Notice Board** to read the full posts and confirm read receipts.`;
    },
  },
  {
    id: 'rules',
    keywords: ['rule', 'rules', 'policy', 'timing', 'quiet hours', 'maintenance timing', 'society rules'],
    suggest: ['Visitor rules', 'Parking rules', 'Amenity rules'],
    reply: (ctx) =>
      `**${ctx.society?.name} — community rules**\n\n• Quiet hours: 10:00 PM – 7:00 AM.\n• Visitors must be approved by the host flat; domestic help needs a registered pass.\n• Maintenance is due by the 10th of every month; a late fee applies after that.\n• Amenities must be vacated at the booked end time.\n• Waste segregation is mandatory (wet/dry/hazardous).\n• Community disputes should be raised through Complaints, not the gate.\n\n${ctx.society?.rules || ''}`.trim(),
  },
  {
    id: 'stats',
    keywords: ['stats', 'statistics', 'analytics', 'today', 'how many', 'occupancy', 'collection', 'dashboard'],
    suggest: ['Show visitor analytics', 'Show pending dues', 'Open reports'],
    reply: (ctx) => {
      if (!['admin', 'committee', 'guard', 'superadmin'].includes(ctx.user.role)) {
        return 'Detailed society analytics are available to admins and committee members. As a resident, you can see your personal billing, complaints and visitor history under your dashboard.';
      }
      return `**Live society snapshot**\n\n• Residents: ${ctx.stats.residents}\n• Visitors inside now: ${ctx.stats.inside}\n• Pending approvals: ${ctx.stats.pending}\n• Open complaints: ${ctx.stats.complaints}\n• Occupancy: ${ctx.stats.occupancy}%\n• Outstanding dues: ₹${Math.round(ctx.stats.dues).toLocaleString('en-IN')}\n\nFull charts are available under **Analytics & Reports**.`;
    },
  },
  {
    id: 'contact',
    keywords: ['admin', 'contact', 'office', 'phone', 'email', 'manager', 'committee'],
    suggest: ['Emergency contacts', 'Society office hours', 'Raise a complaint'],
    reply: (ctx) =>
      `**Society office**\n\n• Admin: ${ctx.adminContact?.name || 'Society Admin'}\n• Phone: ${ctx.adminContact?.phone || 'Available in the directory'}\n• Email: ${ctx.adminContact?.email || '—'}\n• Office hours: Mon–Sat, 9:30 AM – 6:30 PM\n\nFor billing queries use **Bills & Payments**; for maintenance issues raise a tracked complaint so it gets an SLA and an audit trail.`,
  },
  {
    id: 'event',
    keywords: ['event', 'festival', 'diwali', 'meeting', 'agm', 'calendar', 'community'],
    suggest: ['Show upcoming events', 'Post to the community', 'View marketplace'],
    reply: (ctx) => {
      const events = ctx.events
        .slice(0, 3)
        .map((e) => `• ${e.title} — ${e.event_date} at ${e.venue || 'society clubhouse'}`)
        .join('\n');
      return `${events ? `**Upcoming in ${ctx.society?.name}**\n\n${events}\n\n` : ''}Head to **Community** for discussions, the buy/sell board, and event RSVPs. You can also suggest an event to the committee.`;
    },
  },
  {
    id: 'thanks',
    keywords: ['thanks', 'thank you', 'great', 'awesome', 'perfect'],
    suggest: ['Ask another question', 'Open my dashboard'],
    reply: () => "You're welcome! 😊 I'm here whenever you need help with society services.",
  },
];

export async function chatbotReply(user, message, extra = {}) {
  const text = String(message || '').trim();
  const lower = text.toLowerCase();
  const flat = user.flat_id
    ? await get('SELECT f.*, u.name AS owner_name FROM flats f LEFT JOIN users u ON u.id = f.owner_id WHERE f.id = ?', [user.flat_id])
    : null;
  const society = user.society_id ? await get('SELECT * FROM societies WHERE id = ?', [user.society_id]) : null;

  const billsDue = flat
    ? await all("SELECT * FROM maintenance_bills WHERE flat_id = ? AND status != 'paid' ORDER BY due_date ASC", [flat.id])
    : [];
  const billsLastPaid = flat
    ? await get("SELECT * FROM maintenance_bills WHERE flat_id = ? AND status = 'paid' ORDER BY paid_at DESC LIMIT 1", [flat.id])
    : null;
  const complaints = flat
    ? {
        open: await all("SELECT * FROM complaints WHERE flat_id = ? AND status NOT IN ('resolved','closed') ORDER BY created_at DESC", [flat.id]),
        all: await all('SELECT * FROM complaints WHERE flat_id = ? ORDER BY created_at DESC LIMIT 5', [flat.id]),
      }
    : { open: [], all: [] };
  const pendingCount = flat
    ? (await get("SELECT COUNT(*) AS c FROM visitors WHERE flat_id = ? AND approval_status = 'pending' AND status = 'expected'", [flat.id]))?.c || 0
    : 0;
  const notices = user.society_id
    ? await all('SELECT * FROM notices WHERE society_id = ? ORDER BY is_pinned DESC, created_at DESC LIMIT 4', [user.society_id])
    : [];
  const contacts = user.society_id
    ? await all('SELECT * FROM emergency_contacts WHERE society_id = ? ORDER BY category LIMIT 8', [user.society_id])
    : [];
  const vehicles = user.flat_id ? await all('SELECT * FROM vehicles WHERE flat_id = ?', [user.flat_id]) : [];
  const events = user.society_id
    ? await all('SELECT * FROM events WHERE society_id = ? AND event_date >= ? ORDER BY event_date LIMIT 3', [user.society_id, dateOnlyStr(0)])
    : [];
  const adminContact = user.society_id
    ? await get("SELECT name, phone, email FROM users WHERE society_id = ? AND role = 'admin' AND is_active = 1 LIMIT 1", [user.society_id])
    : null;

  const stats = user.society_id
    ? {
        residents: (await get("SELECT COUNT(*) AS c FROM users WHERE society_id = ? AND role IN ('resident','tenant') AND is_active = 1", [user.society_id]))?.c || 0,
        inside: (await get("SELECT COUNT(*) AS c FROM visitors WHERE society_id = ? AND status = 'inside'", [user.society_id]))?.c || 0,
        pending: (await get("SELECT COUNT(*) AS c FROM visitors WHERE society_id = ? AND approval_status = 'pending'", [user.society_id]))?.c || 0,
        complaints: (await get("SELECT COUNT(*) AS c FROM complaints WHERE society_id = ? AND status NOT IN ('resolved','closed')", [user.society_id]))?.c || 0,
        occupancy: Math.round(
          (((await get("SELECT COUNT(*) AS c FROM flats WHERE society_id = ? AND status != 'vacant'", [user.society_id]))?.c || 0) /
            Math.max(1, (await get('SELECT COUNT(*) AS c FROM flats WHERE society_id = ?', [user.society_id]))?.c || 1)) *
            100
        ),
        dues: (await get("SELECT COALESCE(SUM(total),0) AS s FROM maintenance_bills WHERE society_id = ? AND status != 'paid'", [user.society_id]))?.s || 0,
      }
    : { residents: 0, inside: 0, pending: 0, complaints: 0, occupancy: 0, dues: 0 };

  const ctx = {
    user,
    firstName: (user.name || 'there').split(' ')[0],
    flat,
    flatLabel: flat ? `${flat.block}-${flat.flat_number}` : null,
    bills: { due: billsDue, lastPaid: billsLastPaid },
    complaints,
    visitors: { pendingCount },
    notices,
    contacts,
    vehicles,
    events,
    society,
    adminContact,
    stats,
    ...extra,
  };

  // Score intents using keyword hits, with word-boundary preference.
  let best = null;
  let bestScore = 0;
  for (const intent of intents) {
    let score = 0;
    for (const keyword of intent.keywords) {
      if (lower === keyword) score += 6;
      else if (new RegExp(`\\b${keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lower)) {
        score += keyword.includes(' ') ? 3 : 2;
      }
    }
    if (score > bestScore) {
      best = intent;
      bestScore = score;
    }
  }

  if (!best) {
    best = {
      id: 'fallback',
      suggest: ['How do I pre-approve a visitor?', 'What is my maintenance due?', 'Book an amenity'],
      reply: (c) =>
        `I didn't quite catch that. I can help with:\n\n• Visitor passes & gate approvals\n• Maintenance bills and receipts\n• Complaints and SLA tracking\n• Amenity bookings\n• Notices, parking, emergency contacts and society rules\n\nTry asking **"What is my maintenance due?"** or tap a suggestion below.`,
    };
    bestScore = 1;
  }

  return {
    intent: best.id,
    confidence: Math.min(0.98, 0.52 + bestScore * 0.08),
    reply: best.reply(ctx),
    suggestions: best.suggest,
    poweredBy: 'Niva local AI engine',
  };
}

/* ------------------------------------------------------------------ */
/* 5. PERCEPTUAL FACE MATCH (DEMO)                                     */
/* ------------------------------------------------------------------ */
function hamming(a, b) {
  if (!a || !b || a.length !== b.length) return 64;
  let distance = 0;
  for (let i = 0; i < a.length; i++) {
    let xor = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (xor) {
      distance += xor & 1;
      xor >>= 1;
    }
  }
  return distance;
}

export async function faceMatch(societyId, hash) {
  if (!/^[0-9a-f]{16}$/i.test(String(hash || ''))) {
    return { matched: false, error: 'Invalid image fingerprint' };
  }
  const rawRows = await all(
    `SELECT v.id, v.name, v.phone, v.category, v.photo, v.image_hash,
            v.created_at, f.block, f.flat_number, f.id AS flat_id
     FROM visitors v LEFT JOIN flats f ON f.id = v.flat_id
     WHERE v.society_id = ? AND v.image_hash IS NOT NULL AND v.image_hash != ''
     ORDER BY v.created_at DESC LIMIT 600`,
    [societyId]
  );
  const grouped = new Map();
  for (const row of rawRows) {
    const key = `${row.phone || ''}|${row.name || ''}`;
    if (!grouped.has(key)) {
      grouped.set(key, { ...row, last_visit: row.created_at, visits: 1 });
    } else {
      grouped.get(key).visits += 1;
    }
  }
  const candidates = [...grouped.values()].slice(0, 300);
  let best = null;
  for (const candidate of candidates) {
    const distance = hamming(hash.toLowerCase(), candidate.image_hash.toLowerCase());
    const similarity = 1 - distance / 64;
    if (!best || similarity > best.confidence) best = { ...candidate, confidence: similarity };
  }
  if (!best || best.confidence < 0.72) {
    return { matched: false, confidence: best?.confidence || 0 };
  }
  const reasons = await all(
    "SELECT approval_status, COUNT(*) AS c FROM visitors WHERE society_id = ? AND phone = ? GROUP BY approval_status",
    [societyId, best.phone]
  );
  return {
    matched: true,
    visitor: {
      id: best.id,
      name: best.name,
      phone: best.phone,
      category: best.category,
      photo: best.photo,
      flat_id: best.flat_id,
      flat: best.block ? `${best.block}-${best.flat_number}` : null,
      visits: best.visits,
      lastVisit: best.last_visit,
      approvedCount: reasons.find((r) => r.approval_status === 'approved')?.c || 0,
      rejectedCount: reasons.find((r) => r.approval_status === 'rejected')?.c || 0,
    },
    confidence: Math.round(best.confidence * 100),
    method: 'perceptual-image-match (beta)',
    note: 'AI match uses a privacy-safe perceptual fingerprint, not a stored biometric template.',
  };
}
