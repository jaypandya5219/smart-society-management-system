import './env.js';
import bcrypt from 'bcryptjs';
import { closeDb, dbEngine, ensureMembershipsSeeded, execRaw, get, initSchema, insert, run, transaction } from './db.js';

/* Deterministic random so the demo looks the same on every seed */
let seedState = 20261026;
const rand = () => {
  seedState = (seedState * 1664525 + 1013904223) % 4294967296;
  return seedState / 4294967296;
};
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const randInt = (min, max) => Math.floor(rand() * (max - min + 1)) + min;
const round = (n, d = 0) => Math.round(n * 10 ** d) / 10 ** d;

const iso = (d) => d.toISOString();
const daysAgoAt = (days, hour = 10, minute = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, minute, 0, 0);
  return iso(d);
};
const daysAheadAt = (days, hour = 10, minute = 0) => daysAgoAt(-days, hour, minute);
const dateOnly = (offsetDays) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
};
const monthPeriod = (offset) => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const monthDueDate = (offset) => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + offset);
  d.setDate(10);
  d.setHours(18, 0, 0, 0);
  return iso(d);
};

const tables = [
  'media_files', 'payment_transactions', 'refresh_tokens', 'user_memberships',
  'otps', 'audit_logs', 'blacklist', 'patrol_logs', 'sos_alerts', 'emergency_contacts',
  'notifications', 'event_rsvps', 'events', 'comments', 'community_posts',
  'violations', 'parking_bookings', 'parking_slots', 'vehicles', 'poll_votes', 'polls',
  'bookings', 'amenities', 'notice_reads', 'notices', 'complaints', 'expenses',
  'maintenance_bills', 'visitors', 'flats', 'users', 'societies',
];

export async function seedDatabase({ force = true } = {}) {
  await initSchema();
  if (!force) {
    const existing = await get('SELECT COUNT(*) AS c FROM users');
    if ((existing?.c || 0) > 0) {
      await ensureMembershipsSeeded();
      return false;
    }
  }

  console.log('\n🌱 Seeding Smart Society demo data...\n');

  let counts = null;
  await transaction(async () => {
    if (dbEngine === 'postgres') {
      await execRaw(`TRUNCATE TABLE ${tables.join(', ')} RESTART IDENTITY CASCADE`);
    } else {
      for (const table of tables) await run(`DELETE FROM ${table}`);
      await run('DELETE FROM sqlite_sequence');
    }

  const residentHash = bcrypt.hashSync('Resident@123', 10);
  const adminHash = bcrypt.hashSync('Admin@123', 10);
  const guardHash = bcrypt.hashSync('Guard@123', 10);
  const tenantHash = bcrypt.hashSync('Tenant@123', 10);
  const committeeHash = bcrypt.hashSync('Committee@123', 10);
  const superHash = bcrypt.hashSync('Super@123', 10);

  /* ---------------------------------------------------------------- */
  /* Societies                                                        */
  /* ---------------------------------------------------------------- */
  const gvr = await insert(
    `INSERT INTO societies (name, code, address, city, state, pincode, total_flats, blocks, tagline, rules)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [
      'Green Valley Residency',
      'GVR-2024',
      'Survey No. 42, Baner-Pashan Link Road, Baner',
      'Pune',
      'Maharashtra',
      '411045',
      48,
      'A,B,C',
      'A greener, safer, smarter community.',
      'Quiet hours 10 PM – 7 AM · Segregate waste · Visitors must be approved by host flat · Maintenance due by the 10th.',
    ]
  );
  const shr = await insert(
    `INSERT INTO societies (name, code, address, city, state, pincode, total_flats, blocks, tagline, rules)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [
      'Sunrise Heights',
      'SRH-2024',
      '18, Sarjapur Main Road, Bellandur',
      'Bengaluru',
      'Karnataka',
      '560103',
      24,
      'A,B',
      'Rise together. Live better.',
      'No loud music after 10 PM · Guests must be registered · Use designated parking only · Maintenance due by the 5th.',
    ]
  );

  const superAdmin = await insert(
    'INSERT INTO users (name, email, phone, password, role, occupation, is_active) VALUES (?,?,?,?,?,?,1)',
    ['Ishaan Malhotra', 'superadmin@smartsociety.in', '+919000000001', superHash, 'superadmin', 'Platform Administrator']
  );

  /* ---------------------------------------------------------------- */
  /* Flats                                                             */
  /* ---------------------------------------------------------------- */
  async function makeFlats(societyId, blocks) {
    const rows = [];
    for (const block of blocks) {
      for (let floor = 1; floor <= 8; floor++) {
        for (let unit = 1; unit <= 2; unit++) {
          const flatNumber = `${floor}0${unit}`;
          const type = block === 'A' ? '3 BHK' : block === 'B' ? '2 BHK' : '1 BHK';
          const area = block === 'A' ? 1450 : block === 'B' ? 1050 : 720;
          const amount = block === 'A' ? 4500 : block === 'B' ? 3200 : 2400;
          const id = await insert(
            `INSERT INTO flats (society_id, block, flat_number, floor, type, area, status, maintenance_amount)
             VALUES (?,?,?,?,?,?, 'vacant', ?)`,
            [societyId, block, flatNumber, floor, type, area, amount]
          );
          rows.push({ id, block, flat_number: flatNumber, floor, unit, type, amount, societyId });
        }
      }
    }
    return rows;
  }

  const gvrFlats = await makeFlats(gvr, ['A', 'B', 'C']);
  const shrFlats = await makeFlats(shr, ['A', 'B']);

  /* ---------------------------------------------------------------- */
  /* Staff                                                             */
  /* ---------------------------------------------------------------- */
  const gvrAdmin = await insert(
    `INSERT INTO users (society_id, name, email, phone, password, role, occupation, is_active)
     VALUES (?,?,?,?,?,?,?,1)`,
    [gvr, 'Ananya Deshmukh', 'admin@greenvalley.com', '+919820011001', adminHash, 'admin', 'Society Manager']
  );
  const shrAdmin = await insert(
    `INSERT INTO users (society_id, name, email, phone, password, role, occupation, is_active)
     VALUES (?,?,?,?,?,?,?,1)`,
    [shr, 'Sanjay Kulkarni', 'admin@sunriseheights.com', '+919820022002', adminHash, 'admin', 'Society Manager']
  );
  const gvrGuard = await insert(
    `INSERT INTO users (society_id, name, email, phone, password, role, occupation, is_active)
     VALUES (?,?,?,?,?,?,?,1)`,
    [gvr, 'Vikram Singh', 'guard@greenvalley.com', '+919820033003', guardHash, 'guard', 'Security Supervisor']
  );
  await insert(
    `INSERT INTO users (society_id, name, email, phone, password, role, occupation, is_active)
     VALUES (?,?,?,?,?,?,?,1)`,
    [gvr, 'Deepak Yadav', 'guard2@greenvalley.com', '+919820033004', guardHash, 'guard', 'Security Guard']
  );
  await insert(
    `INSERT INTO users (society_id, name, email, phone, password, role, occupation, is_active)
     VALUES (?,?,?,?,?,?,?,1)`,
    [shr, 'Mohan Das', 'guard@sunriseheights.com', '+919820044004', guardHash, 'guard', 'Security Guard']
  );

  /* ---------------------------------------------------------------- */
  /* Owners, tenants and flat occupancy                                */
  /* ---------------------------------------------------------------- */
  const gvrNames = [
    'Aarav Sharma', 'Neha Kapoor', 'Kabir Singh', 'Meera Joshi', 'Arjun Patel', 'Sneha Reddy', 'Vikram Rao', 'Aditi Deshpande',
    'Rohan Mehta', 'Isha Kulkarni', 'Dev Malhotra', 'Tara Bhat', 'Nikhil Verma', 'Pooja Shah', 'Sameer Khan', 'Anjali Nair',
    'Rahul Desai', 'Kavya Menon', 'Amit Sinha', 'Ritu Agarwal', 'Suresh Pillai', 'Ramesh Iyer', 'Manish Tiwari', 'Lata Shetty',
    'Farhan Ali', 'Diya Chatterjee', 'Yash Thakur', 'Naina Gupta', 'Karan Bedi', 'Riya Saxena', 'Mohit Jain', 'Ayesha Siddiqui',
    'Varun Khanna', 'Simran Kaur', 'Abhishek Roy', 'Divya Menon',
  ];
  const shrNames = [
    'Harsh Vardhan', 'Tanvi Kulkarni', 'Siddharth Rao', 'Ananya Bose', 'Kunal Shetty', 'Rhea Kapoor', 'Aditya Nair', 'Sanya Malhotra',
    'Pranav Joshi', 'Nandini Rao', 'Rakesh Sharma', 'Preeti Desai', 'Ayush Gupta', 'Shalini Verma', 'Vivek Menon', 'Akriti Singh',
    'Om Prakash', 'Bhavna Shah', 'Chirag Patel', 'Esha Roy',
  ];

  const gvrOccupied = gvrFlats.filter((f) => f.block === 'A' || (f.block === 'B' && f.floor <= 6) || (f.block === 'C' && f.floor <= 4));
  const shrOccupied = shrFlats.filter((f) => (f.block === 'A' && f.floor <= 6) || (f.block === 'B' && f.floor <= 4));

  const slug = (name) => name.toLowerCase().replace(/[^a-z]+/g, '.');
  const gvrResidents = [];
  const flatOwnerMap = {};

  for (const [index, flat] of gvrOccupied.entries()) {
    const name = gvrNames[index] || `Resident ${index + 1}`;
    let email = `${slug(name)}@greenvalley.com`;
    if (index === 0) email = 'resident@greenvalley.com';
    if (name === 'Rohan Mehta') email = 'committee@greenvalley.com';
    if (name === 'Ramesh Iyer') email = 'ramesh.iyer@greenvalley.com';
    const role = name === 'Rohan Mehta' ? 'committee' : 'resident';
    const pwd = name === 'Rohan Mehta' ? committeeHash : residentHash;
    const userId = await insert(
      `INSERT INTO users (society_id, name, email, phone, password, role, flat_id, occupation, emergency_contact, last_login, avatar)
       VALUES (?,?,?,?,?,?,?,?,?,?,NULL)`,
      [
        gvr, name, email, `+9198${String(10000000 + index * 137).slice(0, 8)}`, pwd, role, flat.id,
        pick(['Software Engineer', 'Doctor', 'Business Owner', 'Teacher', 'Architect', 'CA', 'Retired', 'Product Manager']),
        '+919800000000',
        daysAgoAt(randInt(0, 3), randInt(9, 20)),
      ]
    );
    flatOwnerMap[flat.id] = userId;
    gvrResidents.push({ id: userId, name, flat, role });
  }

  // Demo tenant: Priya Nair rents B-302 from Ramesh Iyer.
  const tenantFlat = gvrFlats.find((f) => f.block === 'B' && f.flat_number === '302');
  const priya = await insert(
    `INSERT INTO users (society_id, name, email, phone, password, role, flat_id, occupation, emergency_contact, last_login)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [gvr, 'Priya Nair', 'tenant@greenvalley.com', '+919820055005', tenantHash, 'tenant', tenantFlat.id, 'UX Designer', '+919820011001', daysAgoAt(1, 12)]
  );

  for (const flat of gvrOccupied) {
    const ownerId = flatOwnerMap[flat.id];
    const owner = gvrResidents.find((r) => r.flat.id === flat.id);
    if (flat.id === tenantFlat.id) {
      await run(
        "UPDATE flats SET status='rented', owner_id=?, owner_name=?, tenant_id=?, tenant_name='Priya Nair' WHERE id=?",
        [ownerId, owner.name, priya, flat.id]
      );
    } else {
      await run("UPDATE flats SET status='occupied', owner_id=?, owner_name=? WHERE id=?", [ownerId, owner.name, flat.id]);
    }
  }

  const shrResidents = [];
  for (const [index, flat] of shrOccupied.entries()) {
    const name = shrNames[index];
    const userId = await insert(
      `INSERT INTO users (society_id, name, email, phone, password, role, flat_id, occupation, emergency_contact, last_login)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        shr, name, `${slug(name)}@sunriseheights.com`, `+9197${String(20000000 + index * 173).slice(0, 8)}`, residentHash,
        'resident', flat.id, pick(['Software Engineer', 'Designer', 'Doctor', 'Entrepreneur', 'Teacher', 'Analyst']),
        '+919700000000', daysAgoAt(randInt(1, 5), randInt(9, 20)),
      ]
    );
    await run("UPDATE flats SET status='occupied', owner_id=?, owner_name=? WHERE id=?", [userId, name, flat.id]);
    shrResidents.push({ id: userId, name, flat, role: 'resident' });
  }

  const gvrUserIds = [...gvrResidents.map((r) => r.id), priya, gvrAdmin, gvrGuard];
  const shrUserIds = [...shrResidents.map((r) => r.id), shrAdmin];

  /* ---------------------------------------------------------------- */
  /* Maintenance bills                                                 */
  /* ---------------------------------------------------------------- */
  const methods = ['UPI', 'Card', 'Net Banking', 'Razorpay'];
  async function createBills(societyId, occupiedFlats, residents, superAdminLogin) {
    let counter = 0;
    for (const flat of occupiedFlats) {
      const owner = residents.find((r) => r.flat.id === flat.id);
      for (let offset = 5; offset >= 0; offset--) {
        const period = monthPeriod(-offset);
        const dueDate = monthDueDate(-offset);
        let paid = rand() < (offset === 0 ? 0.46 : 0.8);
        if (flat.id === gvrOccupied[0].id) paid = offset !== 0; // demo resident has current dues
        if (flat.id === tenantFlat?.id) paid = ![0, 2].includes(offset); // tenant has overdue dues
        const utilities = rand() < 0.7 ? randInt(60, 340) : 0;
        const overdue = !paid && new Date(dueDate) < new Date();
        const lateFee = overdue ? Math.round((400 + randInt(0, 1200)) / 10) * 10 : 0;
        const total = flat.amount + utilities + lateFee;
        const paidAt = paid ? new Date(new Date(dueDate).getTime() - randInt(1, 8) * 86400000).toISOString() : null;
        await insert(
          `INSERT INTO maintenance_bills
           (society_id, flat_id, period, amount, utilities, late_fee, total, status, due_date, paid_at, payment_method, txn_id, receipt_no, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            societyId, flat.id, period, flat.amount, utilities, lateFee, total,
            paid ? 'paid' : overdue ? 'overdue' : 'unpaid',
            dueDate, paidAt, paid ? pick(methods) : null,
            paid ? `pay_${period.replace('-', '')}_${flat.id}_${randInt(10000, 99999)}` : null,
            paid ? `RCPT-${period.replace('-', '')}-${String(flat.id).padStart(3, '0')}` : null,
            daysAgoAt(offset * 30 + 2, 10, 0),
          ]
        );
        counter++;
      }
    }
    return counter;
  }
  await createBills(gvr, gvrOccupied, gvrResidents);
  await createBills(shr, shrOccupied, shrResidents);

  /* ---------------------------------------------------------------- */
  /* Visitors                                                          */
  /* ---------------------------------------------------------------- */
  const visitorNames = [
    'Aman Verma', 'Ritika Shah', 'Suresh Kumar', 'Fatima Sheikh', 'Naveen Rao', 'Pallavi Joshi', 'Imran Qureshi', 'Karan Bhatia',
    'Ananya Kapoor', 'Rohit Pawar', 'Sonam Gupta', 'Dinesh Yadav', 'Megha Jain', 'Sahil Khan', 'Pooja Rane', 'Arvind Swamy',
    'Zoya Khan', 'Nitin More', 'Rupali Desai', 'Ajay Kulkarni', 'Shweta Pillai', 'Manoj Tiwari', 'Gauri Patil', 'Harish Nair',
    'Nisha Verma', 'Faizan Ali', 'Ravi Shankar', 'Aarti Singh', 'Sandeep Reddy', 'Kritika Bose',
  ];
  const deliveryCompanies = ['Zomato', 'Swiggy', 'Amazon', 'Flipkart', 'BigBasket', 'Blinkit', 'Blue Dart'];
  const purposeByCategory = {
    guest: ['Family friend visiting', 'Personal guest', 'Birthday party guest', 'Relative visiting'],
    delivery: ['Food delivery', 'Package delivery', 'Grocery delivery', 'Courier drop-off'],
    domestic: ['Daily housekeeping', 'Cooking', 'Child care', 'Driver duty'],
    cab: ['Cab drop-off', 'Airport pick-up', 'Ride drop'],
    service: ['AC servicing', 'Plumbing work', 'Internet installation', 'Electrician visit'],
    other: ['Official visit', 'Society meeting guest', 'Interview'],
  };
  const categoryPool = ['guest', 'guest', 'guest', 'delivery', 'delivery', 'domestic', 'delivery', 'service', 'cab', 'guest', 'domestic', 'other'];
  const phonePool = ['9876543210', '9823456781', '9911223344', '9765432109', '9898989898', '9555123456', '9812345670', '9700112233', '9845671230', '9966778899'];

  async function seedVisitors(societyId, prefix, occupiedFlats, residents, count, guardId) {
    const made = [];
    for (let i = 0; i < count; i++) {
      const flat = pick(occupiedFlats);
      const resident = residents.find((r) => r.flat.id === flat.id) || residents[0];
      const category = pick(categoryPool);
      const daysBack = randInt(0, 29);
      const lateNight = rand() < 0.06;
      const hour = lateNight ? pick([22, 23, 0, 1, 5]) : randInt(7, 21);
      let created = daysAgoAt(daysBack, hour, randInt(0, 59));
      const name = pick(visitorNames);
      const company = category === 'delivery' ? pick(deliveryCompanies) : category === 'cab' ? pick(['Uber', 'Ola', 'Rapido']) : category === 'domestic' ? 'Registered help' : null;
      const phone = pick(phonePool);
      let approval = 'approved';
      const roll = rand();
      if (roll < 0.075) approval = 'rejected';
      else if (roll < 0.16) approval = 'auto_approved';
      let status = approval === 'rejected' ? 'denied' : 'exited';
      let entryTime = approval === 'rejected' ? null : created;
      let exitTime = null;
      if (status === 'exited') {
        exitTime = iso(new Date(new Date(created).getTime() + randInt(25, 150) * 60000));
      }
      if (daysBack === 0 && approval !== 'rejected') {
        const liveRoll = rand();
        if (liveRoll < 0.22) {
          status = 'inside';
          entryTime = daysAgoAt(0, Math.max(6, hour), randInt(0, 59));
          exitTime = null;
        } else if (liveRoll < 0.36) {
          status = 'expected';
          approval = 'pending';
          entryTime = null;
          exitTime = null;
          created = daysAgoAt(0, Math.min(21, hour), randInt(0, 59));
        }
      }
      let riskLevel = 'low';
      let riskScore = randInt(4, 26);
      if (lateNight || roll < 0.055) {
        riskLevel = 'high';
        riskScore = randInt(62, 92);
      } else if (rand() < 0.22) {
        riskLevel = 'medium';
        riskScore = randInt(31, 57);
      }
      const reasons =
        riskLevel === 'high'
          ? [
              { label: lateNight ? 'Unusual entry hour (10 PM – 6 AM)' : 'Repeated rejection pattern', points: 22 },
              { label: 'Requires manual verification', points: 18 },
            ]
          : riskLevel === 'medium'
            ? [{ label: 'Occasional visitor', points: 12 }, { label: 'Resident confirmation advised', points: 8 }]
            : [{ label: 'Low-risk visitor pattern', points: 0 }];
      const isPreApproved = approval === 'auto_approved' ? 1 : 0;
      const id = await insert(
        `INSERT INTO visitors
         (society_id, flat_id, name, phone, purpose, category, company, scheduled_from, scheduled_to, entry_time, exit_time,
          approval_status, status, pass_code, is_pre_approved, risk_score, risk_level, risk_reasons, approved_by, created_by, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          societyId, flat.id, name, phone, pick(purposeByCategory[category] || purposeByCategory.guest), category, company,
          created, iso(new Date(new Date(created).getTime() + 3 * 3600000)),
          entryTime, exitTime, approval, status,
          `${prefix}-${String(100000 + i * 37 + randInt(0, 30)).slice(0, 6)}`, isPreApproved,
          riskScore, riskLevel, JSON.stringify(reasons),
          approval !== 'pending' && approval !== 'rejected' ? guardId : null,
          guardId, created,
        ]
      );
      made.push({ id, flat, resident, name, category, status, approval, riskLevel });
    }
    return made;
  }

  const gvrVisitors = await seedVisitors(gvr, 'GVR', gvrOccupied, gvrResidents, 92, gvrGuard);
  await seedVisitors(shr, 'SRH', shrOccupied, shrResidents, 26, 0);

  const demoFlat = gvrFlats.find((f) => f.block === 'A' && f.flat_number === '101');
  const demoResident = gvrResidents[0];
  const secondFlat = gvrFlats.find((f) => f.block === 'A' && f.flat_number === '102');

  const manualVisitors = [
    {
      flat: demoFlat, name: 'Kabir Malhotra', phone: '9811122233', purpose: 'Family friend visiting', category: 'guest',
      created: daysAgoAt(0, 15, 2), approval: 'pending', status: 'expected', risk: 28, level: 'medium',
      reasons: [{ label: 'Resident confirmation required', points: 12 }],
    },
    {
      flat: demoFlat, name: 'Imran Qureshi', phone: '9822334455', purpose: 'Food delivery — Zomato', category: 'delivery',
      company: 'Zomato', created: daysAgoAt(0, 15, 16), approval: 'pending', status: 'expected', risk: 18, level: 'low',
      reasons: [{ label: 'Expected delivery pattern', points: 0 }],
    },
    {
      flat: demoFlat, name: 'Rahul Verma', phone: '9833445566', purpose: 'Personal guest', category: 'guest',
      created: daysAgoAt(0, 14, 25), entry: daysAgoAt(0, 14, 35), approval: 'approved', status: 'inside', risk: 12, level: 'low',
      reasons: [{ label: 'Known low-risk visitor', points: 0 }],
    },
    {
      flat: demoFlat, name: 'Sunita Devi', phone: '9844556677', purpose: 'Daily housekeeping', category: 'domestic',
      created: daysAgoAt(0, 9, 0), approval: 'auto_approved', status: 'expected', risk: 8, level: 'low',
      reasons: [{ label: 'Registered domestic help', points: -8 }], preApproved: true,
      scheduled: daysAheadAt(0, 9, 0), scheduledTo: daysAheadAt(0, 13, 0),
    },
    {
      flat: demoFlat, name: 'Ananya Kapoor', phone: '9855667788', purpose: 'Dinner with family', category: 'guest',
      created: daysAgoAt(0, 11, 0), approval: 'auto_approved', status: 'expected', risk: 11, level: 'low',
      reasons: [{ label: 'Pre-approved by resident', points: 0 }], preApproved: true,
      scheduled: daysAheadAt(1, 19, 0), scheduledTo: daysAheadAt(1, 22, 0),
    },
    {
      flat: secondFlat, name: 'Ritika Sharma', phone: '9866778899', purpose: 'Relative visiting', category: 'guest',
      created: daysAgoAt(0, 14, 42), approval: 'pending', status: 'expected', risk: 34, level: 'medium',
      reasons: [{ label: 'First visit to this flat', points: 12 }],
    },
    {
      flat: gvrFlats.find((f) => f.block === 'C' && f.flat_number === '101'),
      name: 'Unknown Vendor', phone: '', purpose: 'Unscheduled vendor visit', category: 'service',
      created: daysAgoAt(1, 23, 20), approval: 'rejected', status: 'denied', risk: 84, level: 'high',
      reasons: [{ label: 'Unusual entry hour (10 PM – 6 AM)', points: 22 }, { label: 'No phone number captured', points: 8 }, { label: 'Repeated rejection pattern', points: 25 }],
    },
  ];

  for (const [index, v] of manualVisitors.entries()) {
    const targetFlat = v.flat || demoFlat;
    const resident = gvrResidents.find((r) => r.flat.id === targetFlat.id) || demoResident;
    const visitorId = await insert(
      `INSERT INTO visitors
       (society_id, flat_id, name, phone, purpose, category, company, scheduled_from, scheduled_to, entry_time, exit_time,
        approval_status, status, pass_code, is_pre_approved, risk_score, risk_level, risk_reasons, approved_by, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        gvr, targetFlat.id, v.name, v.phone, v.purpose, v.category, v.company || null,
        v.scheduled || v.created, v.scheduledTo || null, v.entry || null, null,
        v.approval, v.status, `GVR-${700100 + index}`, v.preApproved ? 1 : 0,
        v.risk, v.level, JSON.stringify(v.reasons),
        ['approved', 'auto_approved'].includes(v.approval) ? gvrGuard : null, gvrGuard, v.created,
      ]
    );
    gvrVisitors.push({ id: visitorId, flat: targetFlat, resident, name: v.name, status: v.status, approval: v.approval, riskLevel: v.level });
  }

  /* ---------------------------------------------------------------- */
  /* Complaints                                                       */
  /* ---------------------------------------------------------------- */
  const complaintTemplates = [
    { title: 'Water leakage under kitchen sink', category: 'Plumbing', priority: 'high', desc: 'Continuous leakage from the inlet pipe under the kitchen sink. Cabinet is getting damaged.' },
    { title: 'Lift making unusual noise', category: 'Lift', priority: 'urgent', desc: 'The B-wing lift is making a grinding sound between floors 3 and 4. Please inspect urgently.' },
    { title: 'Corridor light not working', category: 'Electrical', priority: 'medium', desc: 'Two tube lights on the 5th floor corridor are flickering since yesterday evening.' },
    { title: 'Garbage not collected from floor', category: 'Housekeeping', priority: 'medium', desc: 'Wet waste has not been collected for the last two days from the floor collection point.' },
    { title: 'Loud music from neighbouring flat', category: 'Noise', priority: 'high', desc: 'Loud music after 11 PM in the adjacent flat. This has happened multiple times this week.' },
    { title: 'Wi-Fi down in clubhouse', category: 'Internet', priority: 'low', desc: 'Clubhouse Wi-Fi disconnects every few minutes. Work calls are getting interrupted.' },
    { title: 'Parking slot occupied by unknown car', category: 'Parking', priority: 'high', desc: 'A silver hatchback is parked in my allotted slot C-14 since morning.' },
    { title: 'Low water pressure on top floor', category: 'Water Supply', priority: 'medium', desc: 'Water pressure is very low in the master bathroom since the morning supply.' },
    { title: 'Broken tile near swimming pool', category: 'Maintenance', priority: 'medium', desc: 'A sharp broken tile near the pool steps is a safety hazard for children.' },
    { title: 'AC not cooling in society office', category: 'Electrical', priority: 'low', desc: 'The AC in the society office is running but not cooling. Possibly needs gas refill.' },
    { title: 'Stray dogs near C-wing gate', category: 'Security', priority: 'high', desc: 'A pack of stray dogs near the C-wing gate is scaring children in the evening.' },
    { title: 'Fire extinguisher expired', category: 'Security', priority: 'urgent', desc: 'The fire extinguisher on the 2nd floor of A-wing shows an expired inspection tag.' },
    { title: 'Common area ceiling seepage', category: 'Plumbing', priority: 'medium', desc: 'Seepage marks are spreading on the lobby ceiling below the terrace tank.' },
    { title: 'Gym treadmill belt slipping', category: 'Maintenance', priority: 'low', desc: 'The treadmill belt slips at higher speeds. Needs servicing.' },
  ];
  const assignees = ['Ramesh (Plumber)', 'Suresh (Electrician)', 'Housekeeping Team', 'Otis Lift Service', 'Security Supervisor', 'Pool Maintenance Co.'];

  let complaintCounter = 1;
  async function seedComplaints(societyId, occupiedFlats, residents, count) {
    const made = [];
    for (let i = 0; i < count; i++) {
      const flat = pick(occupiedFlats);
      const resident = residents.find((r) => r.flat.id === flat.id) || residents[0];
      const template = complaintTemplates[i % complaintTemplates.length];
      const daysBack = randInt(0, 26);
      const created = daysAgoAt(daysBack, randInt(8, 20), randInt(0, 59));
      const slaMap = { urgent: 6, high: 24, medium: 48, low: 72 };
      const dueAt = iso(new Date(new Date(created).getTime() + slaMap[template.priority] * 3600000));
      const statusRoll = rand();
      let status = 'open';
      if (statusRoll < 0.25) status = 'in_progress';
      else if (statusRoll < 0.38) status = 'assigned';
      else if (statusRoll < 0.78) status = 'resolved';
      else if (statusRoll < 0.86) status = 'escalated';
      if (daysBack > 8 && status === 'assigned') status = 'in_progress';
      if (daysBack > 12 && status === 'open') status = 'escalated';
      const resolvedAt = status === 'resolved' ? iso(new Date(new Date(created).getTime() + randInt(4, 60) * 3600000)) : null;
      const assigned = ['assigned', 'in_progress', 'resolved'].includes(status) ? pick(assignees) : null;
      const ticketNo = `CMP-${String(2600 + complaintCounter++).padStart(4, '0')}`;
      const id = await insert(
        `INSERT INTO complaints
         (society_id, flat_id, user_id, ticket_no, category, title, description, priority, status, assigned_to,
          rating, feedback, sla_hours, due_at, resolved_at, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          societyId, flat.id, resident.id, ticketNo, template.category, template.title, template.desc,
          template.priority, status, assigned, status === 'resolved' ? randInt(3, 5) : null,
          status === 'resolved' ? pick(['Resolved quickly, thank you!', 'Good follow-up by the team.', 'Issue fixed properly.', 'Took a little long but resolved.']) : null,
          slaMap[template.priority], dueAt, resolvedAt, created,
        ]
      );
      made.push({ id, flat, resident, status, category: template.category, ticketNo });
    }
    return made;
  }

  // Guarantee a few on the demo flat so the resident dashboard is meaningful.
  const gvrComplaints = await seedComplaints(gvr, gvrOccupied, gvrResidents, 16);
  await seedComplaints(shr, shrOccupied, shrResidents, 7);

  await run(
    `UPDATE complaints SET flat_id=?, user_id=?, status='in_progress', assigned_to='Ramesh (Plumber)'
     WHERE id=(SELECT id FROM complaints WHERE society_id=? ORDER BY id LIMIT 1)`,
    [demoFlat.id, demoResident.id, gvr]
  );
  await run(
    `UPDATE complaints SET flat_id=?, user_id=?, status='resolved', rating=4, feedback='Lift technician fixed it the same day.'
     WHERE id=(SELECT id FROM complaints WHERE society_id=? ORDER BY id LIMIT 1 OFFSET 1)`,
    [demoFlat.id, demoResident.id, gvr]
  );
  await run(
    `UPDATE complaints SET flat_id=?, user_id=?, status='open'
     WHERE id=(SELECT id FROM complaints WHERE society_id=? ORDER BY id LIMIT 1 OFFSET 2)`,
    [demoFlat.id, demoResident.id, gvr]
  );
  await run(
    `UPDATE complaints SET flat_id=?, user_id=?, status='assigned', assigned_to='Suresh (Electrician)'
     WHERE id=(SELECT id FROM complaints WHERE society_id=? ORDER BY id LIMIT 1 OFFSET 3)`,
    [tenantFlat.id, priya, gvr]
  );

  /* ---------------------------------------------------------------- */
  /* Notices                                                          */
  /* ---------------------------------------------------------------- */
  const noticesData = [
    {
      title: 'Water tank cleaning — A & B wings', category: 'maintenance', pinned: 1,
      content: 'Annual overhead and underground tank cleaning is scheduled for Saturday, 7:00 AM – 2:00 PM. Water supply in A and B wings will be temporarily suspended. Please store drinking water in advance. The cleaning agency is certified by the municipal health department.',
    },
    {
      title: 'Diwali Mela 2026 — registrations open', category: 'event', pinned: 1,
      content: 'Green Valley Cultural Committee invites all residents to the annual Diwali Mela on 8 November at the central lawn. Food stalls, rangoli competition, kids’ talent show and a live acoustic performance. Register your stall or act at the society office by 1 November. Let’s celebrate together!',
    },
    {
      title: 'Visitor gate rules updated', category: 'urgent', pinned: 0,
      content: 'From 1 November, all visitors must be pre-approved through the resident app or verified by a gate pass. Delivery partners will be allowed only up to the main lobby after OTP verification. Domestic help must carry their digital pass. Please cooperate with the security team.',
    },
    {
      title: 'Maintenance bills for October are live', category: 'maintenance', pinned: 0,
      content: 'October maintenance bills are now available under Bills & Payments. The due date is the 10th. Payments made after the due date attract a late fee. Owners are requested to clear outstanding dues to help us maintain services seamlessly.',
    },
    {
      title: 'Fire safety audit on 28 October', category: 'urgent', pinned: 0,
      content: 'A fire safety audit team will inspect all floors on 28 October between 10 AM and 4 PM. Please ensure common area corridors are free of personal storage and fire extinguisher access is unobstructed.',
    },
    {
      title: 'New EV charging points — resident feedback', category: 'general', pinned: 0,
      content: 'The committee is evaluating installation of four EV charging points in the basement. Please participate in the poll in the app. Feedback will be discussed at the next committee meeting.',
    },
  ];

  async function seedNotices(societyId, adminId) {
    const made = [];
    for (const [i, n] of noticesData.entries()) {
      const id = await insert(
        `INSERT INTO notices (society_id, title, content, category, is_pinned, posted_by, created_at)
         VALUES (?,?,?,?,?,?,?)`,
        [societyId, n.title, n.content, n.category, n.pinned, adminId, daysAgoAt(i + 1, 9 + i, 15)]
      );
      made.push({ id, ...n });
    }
    return made;
  }
  const gvrNotices = await seedNotices(gvr, gvrAdmin);

  // Read receipts (older notices read by many, newest by a few)
  for (const [ni, notice] of gvrNotices.entries()) {
    const readers = gvrUserIds
      .filter(() => rand() < (ni === 0 ? 0.75 : ni === 1 ? 0.6 : ni < 4 ? 0.45 : 0.25))
      .slice(0, 22);
    for (const [index, userId] of readers.entries()) {
      await run(
        'INSERT INTO notice_reads (notice_id, user_id, read_at) VALUES (?,?,?) ON CONFLICT (notice_id, user_id) DO NOTHING',
        [notice.id, userId, daysAgoAt(Math.max(0, ni - 1), 11 + (index % 8), 0)]
      );
    }
  }

  /* ---------------------------------------------------------------- */
  /* Amenities & bookings                                             */
  /* ---------------------------------------------------------------- */
  const amenitiesData = [
    { name: 'Clubhouse', icon: 'Building2', description: 'Air-conditioned community hall with projector, sound system and seating for 80.', capacity: 80, opening_time: '08:00', closing_time: '23:00', price: 2500, rules: 'Book 24h in advance · Refundable deposit ₹5,000 · No smoking' },
    { name: 'Swimming Pool', icon: 'Waves', description: 'Olympic-length pool with separate kids’ section and certified lifeguard on duty.', capacity: 30, opening_time: '06:00', closing_time: '21:00', price: 0, rules: 'Swimming costume compulsory · Children under 10 must be accompanied' },
    { name: 'Gymnasium', icon: 'Dumbbell', description: 'Fully equipped gym with cardio machines, free weights and personal trainer slots.', capacity: 20, opening_time: '05:30', closing_time: '22:30', price: 0, rules: 'Carry shoes · Wipe equipment after use · Trainer by appointment' },
    { name: 'Party Hall', icon: 'PartyPopper', description: 'Elegant banquet hall for 120 guests with stage, catering area and dance floor.', capacity: 120, opening_time: '10:00', closing_time: '23:00', price: 6000, rules: 'Book 7 days ahead · Music off by 10 PM · Cleaning fee included' },
    { name: 'Tennis Court', icon: 'Trophy', description: 'Synthetic tennis court with floodlights for evening play.', capacity: 8, opening_time: '06:00', closing_time: '22:00', price: 300, rules: 'Non-marking shoes only · 1-hour slots · Book up to 7 days in advance' },
    { name: 'Guest Room', icon: 'BedDouble', description: 'Furnished AC guest suite for visiting relatives with attached bathroom.', capacity: 3, opening_time: '12:00', closing_time: '23:00', price: 1500, rules: 'Valid ID required · Max 3 guests · Checkout by 11 AM' },
  ];

  async function seedAmenities(societyId) {
    const rows = [];
    for (const a of amenitiesData) {
      const id = await insert(
        `INSERT INTO amenities (society_id, name, icon, description, capacity, opening_time, closing_time, price, rules)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [societyId, a.name, a.icon, a.description, a.capacity, a.opening_time, a.closing_time, a.price, a.rules]
      );
      rows.push({ id, ...a });
    }
    return rows;
  }
  const gvrAmenities = await seedAmenities(gvr);
  const shrAmenities = await seedAmenities(shr);

  async function seedBookings(societyId, amenities, residents, count) {
    const made = [];
    for (let i = 0; i < count; i++) {
      const amenity = pick(amenities);
      const resident = pick(residents);
      const offset = randInt(-34, 6);
      const date = dateOnly(offset);
      const openHour = parseInt(amenity.opening_time.split(':')[0], 10);
      const closeHour = parseInt(amenity.closing_time.split(':')[0], 10);
      const start = randInt(openHour + 1, Math.max(openHour + 2, closeHour - 2));
      const duration = amenity.name === 'Party Hall' ? 4 : randInt(1, 2);
      const end = Math.min(closeHour, start + duration);
      const amount = amenity.price * (duration || 1);
      const past = offset < 0;
      const id = await insert(
        `INSERT INTO bookings (society_id, amenity_id, user_id, booking_date, start_time, end_time, guests, purpose, amount, status, payment_status, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          societyId, amenity.id, resident.id, date, `${String(start).padStart(2, '0')}:00`, `${String(end).padStart(2, '0')}:00`,
          randInt(2, Math.min(30, amenity.capacity)), pick(['Family gathering', 'Birthday celebration', 'Morning workout', 'Practice session', 'Guest stay', 'Committee meeting']),
          amount, past ? 'completed' : 'confirmed', past || rand() < 0.6 ? 'paid' : 'unpaid', daysAgoAt(Math.max(0, -offset + 2), 9, 0),
        ]
      );
      made.push({ id, amenity, resident, date, start, end, amount, past });
    }
    return made;
  }

  const gvrBookings = await seedBookings(gvr, gvrAmenities, gvrResidents, 42);
  await seedBookings(shr, shrAmenities, shrResidents, 16);

  // Guarantee future bookings for the demo resident.
  const clubhouse = gvrAmenities.find((a) => a.name === 'Clubhouse');
  const gym = gvrAmenities.find((a) => a.name === 'Gymnasium');
  gvrBookings.push({
    id: await insert(
      `INSERT INTO bookings (society_id, amenity_id, user_id, booking_date, start_time, end_time, guests, purpose, amount, status, payment_status, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [gvr, clubhouse.id, demoResident.id, dateOnly(1), '18:00', '20:00', 25, 'Family get-together', 5000, 'confirmed', 'paid', daysAgoAt(2, 10, 0)]
    ),
    amenity: clubhouse, resident: demoResident, date: dateOnly(1),
  });
  gvrBookings.push({
    id: await insert(
      `INSERT INTO bookings (society_id, amenity_id, user_id, booking_date, start_time, end_time, guests, purpose, amount, status, payment_status, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [gvr, gym.id, demoResident.id, dateOnly(2), '07:00', '08:00', 1, 'Morning workout', 0, 'confirmed', 'paid', daysAgoAt(1, 18, 0)]
    ),
    amenity: gym, resident: demoResident, date: dateOnly(2),
  });

  /* ---------------------------------------------------------------- */
  /* Polls                                                            */
  /* ---------------------------------------------------------------- */
  const pollsData = [
    {
      question: 'Should we install EV charging points in the basement?',
      description: 'Four Level-2 chargers are proposed near the C-wing parking area. Installation cost will be shared from the sinking fund.',
      options: ['Yes, install 4 chargers', 'Yes, but only 2 chargers now', 'No, not required yet', 'Need more cost details'],
      days: 7, anonymous: 0,
    },
    {
      question: 'Which community event should we host this Diwali?',
      description: 'The cultural committee needs your vote to finalise the flagship Diwali celebration.',
      options: ['Diwali Mela with food stalls', 'Kids costume night', 'Dinner + live music', 'Keep it simple this year'],
      days: 12, anonymous: 0,
    },
    {
      question: 'Should we increase housekeeping staff from 4 to 6?',
      description: 'This would add approximately ₹220 per flat per month to the maintenance bill.',
      options: ['Yes, increase to 6', 'No, keep 4', 'Hire only for weekends'],
      days: -4, anonymous: 1,
    },
  ];

  async function seedPolls(societyId, creatorId, residents, includeDemoVotes = false) {
    const made = [];
    for (const [pi, p] of pollsData.entries()) {
      const id = await insert(
        `INSERT INTO polls (society_id, question, description, options, is_anonymous, starts_at, ends_at, created_by, status, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [
          societyId, p.question, p.description, JSON.stringify(p.options), p.anonymous,
          daysAgoAt(pi === 2 ? 18 : 5, 10, 0),
          pi === 2 ? daysAgoAt(-p.days, 18, 0) : daysAheadAt(p.days, 18, 0),
          creatorId, p.days < 0 ? 'closed' : 'active', daysAgoAt(pi === 2 ? 18 : 5, 10, 0),
        ]
      );
      const voterCount = Math.floor(residents.length * (p.days < 0 ? 0.7 : 0.45));
      const shuffled = [...residents].sort(() => rand() - 0.5).slice(0, voterCount);
      for (const r of shuffled) {
        if (!includeDemoVotes && societyId === gvr && r.id === demoResident.id && p.days >= 0) continue;
        await run(
          'INSERT INTO poll_votes (poll_id, user_id, option_index, created_at) VALUES (?,?,?,?) ON CONFLICT (poll_id, user_id) DO NOTHING',
          [id, r.id, randInt(0, p.options.length - 1), daysAgoAt(randInt(0, 3), randInt(10, 20), 0)]
        );
      }
      made.push({ id, ...p });
    }
    return made;
  }
  await seedPolls(gvr, gvrAdmin, gvrResidents);
  await seedPolls(shr, shrAdmin, shrResidents);

  /* ---------------------------------------------------------------- */
  /* Vehicles + parking                                               */
  /* ---------------------------------------------------------------- */
  const carModels = [
    ['Maruti Suzuki Swift', 'White'], ['Hyundai Creta', 'Silver'], ['Tata Nexon', 'Blue'], ['Honda City', 'Black'],
    ['Toyota Innova', 'Grey'], ['Kia Seltos', 'Red'], ['Mahindra XUV700', 'White'], ['Honda Activa', 'Grey'],
    ['Royal Enfield Classic', 'Black'], ['TVS Jupiter', 'Blue'],
  ];
  const stateCodes = ['MH 12', 'MH 14', 'KA 01', 'KA 05'];

  async function seedParking(societyId, occupiedFlats, prefix) {
    const slots = [];
    for (let i = 1; i <= 40; i++) slots.push({ id: await insert('INSERT INTO parking_slots (society_id, slot_number, type) VALUES (?,?,?)', [societyId, `${prefix}C${String(i).padStart(2, '0')}`, 'car']), number: `${prefix}C${String(i).padStart(2, '0')}`, type: 'car' });
    for (let i = 1; i <= 12; i++) slots.push({ id: await insert('INSERT INTO parking_slots (society_id, slot_number, type) VALUES (?,?,?)', [societyId, `${prefix}B${String(i).padStart(2, '0')}`, 'bike']), number: `${prefix}B${String(i).padStart(2, '0')}`, type: 'bike' });
    for (let i = 1; i <= 8; i++) slots.push({ id: await insert('INSERT INTO parking_slots (society_id, slot_number, type) VALUES (?,?,?)', [societyId, `${prefix}G${String(i).padStart(2, '0')}`, 'guest']), number: `${prefix}G${String(i).padStart(2, '0')}`, type: 'guest' });

    for (const [index, flat] of occupiedFlats.entries()) {
      const slot = slots.find((s) => s.type === 'car' && s.number === `${prefix}C${String(index + 1).padStart(2, '0')}`);
      const model = carModels[index % 8];
      const number = `${pick(stateCodes)} ${String.fromCharCode(65 + (index % 26))}${String.fromCharCode(66 + (index % 22))} ${String(1000 + index * 37).slice(0, 4)}`;
      await insert(
        `INSERT INTO vehicles (society_id, flat_id, user_id, vehicle_number, type, model, color, parking_slot)
         VALUES (?,?,?,?,?,?,?,?)`,
        [societyId, flat.id, flatOwnerMap[flat.id] || null, number, 'car', model[0], model[1], slot?.number]
      );
      if (slot) {
        await run("UPDATE parking_slots SET status='occupied', flat_id=? WHERE id=?", [flat.id, slot.id]);
      }
    }
    return slots;
  }

  const gvrSlots = await seedParking(gvr, gvrOccupied, 'GV');
  await seedParking(shr, shrOccupied, 'SH');

  await insert(
    `INSERT INTO vehicles (society_id, flat_id, user_id, vehicle_number, type, model, color, parking_slot)
     VALUES (?,?,?,?,?,?,?,?)`,
    [gvr, demoFlat.id, demoResident.id, 'MH 12 XY 7788', 'bike', 'Royal Enfield Hunter', 'Black', 'GVB01']
  );
  await run("UPDATE parking_slots SET status='occupied', flat_id=? WHERE society_id=? AND slot_number='GVB01'", [demoFlat.id, gvr]);

  await insert(
    `INSERT INTO parking_bookings (society_id, slot_id, user_id, guest_name, vehicle_number, from_time, to_time, status)
     VALUES (?,?,?,?,?,?,?, 'active')`,
    [gvr, gvrSlots.find((s) => s.number === 'GVG01').id, demoResident.id, 'Kabir Malhotra', 'MH 12 KQ 4455', daysAheadAt(1, 10, 0), daysAheadAt(1, 14, 0)]
  );
  await run("UPDATE parking_slots SET status='reserved' WHERE society_id=? AND slot_number='GVG01'", [gvr]);

  await insert(
    `INSERT INTO violations (society_id, reported_by, vehicle_number, description, location, status, created_at)
     VALUES (?,?,?,?,?,?,?)`,
    [gvr, demoResident.id, 'MH 12 ZZ 9090', 'Vehicle parked across two bays near the lift lobby.', 'Basement 1, C-wing', 'open', daysAgoAt(1, 19, 30)]
  );
  await insert(
    `INSERT INTO violations (society_id, reported_by, vehicle_number, description, location, status, created_at)
     VALUES (?,?,?,?,?,?,?)`,
    [gvr, gvrGuard, 'MH 14 AB 1122', 'Visitor car parked in a resident slot without a pass.', 'Visitor parking', 'resolved', daysAgoAt(5, 12, 0)]
  );
  await insert(
    `INSERT INTO violations (society_id, reported_by, vehicle_number, description, location, status, created_at)
     VALUES (?,?,?,?,?,?,?)`,
    [gvr, gvrUserIds[5], 'MH 12 RC 7788', 'Two-wheeler blocking the fire exit ramp.', 'A-wing ground floor', 'open', daysAgoAt(3, 8, 45)]
  );

  /* ---------------------------------------------------------------- */
  /* Community                                                         */
  /* ---------------------------------------------------------------- */
  const postsData = [
    {
      title: 'Can anyone recommend a reliable plumber?', category: 'discussion',
      content: 'We need to fix a leaking bathroom tap and install a new shower. Looking for someone who has worked in the society before and charges reasonably.',
      authorIndex: 3, comments: ['Ramesh (Plumber) is reliable — the society office has his number.', 'I used FixIt Pro last week; decent work but a bit pricey.'],
    },
    {
      title: 'Selling: Solid wood study table (2 years old)', category: 'marketplace', price: 3500, item_type: 'sell',
      content: 'Teak finish study table with two drawers and a bookshelf. Bought for ₹8,500, selling for ₹3,500. Pickup from A-103. Excellent condition, no scratches.',
      authorIndex: 2, comments: ['Interested! Sending you a DM.', 'Is the chair included?'],
    },
    {
      title: 'Lost: black cat near B-wing garden', category: 'lost_found',
      content: 'Our black cat “Momo” slipped out yesterday evening near the B-wing garden. She has a red collar with a bell. Please call if you see her — she is very friendly but scared.',
      authorIndex: 17, comments: ['Saw a black cat near the clubhouse around 8 PM. Will check again.', 'Hope she comes home soon ❤️'],
    },
    {
      title: 'Diwali decorations — volunteers needed', category: 'discussion',
      content: 'The cultural committee is planning the central lawn decorations on 6 November. We need 8–10 volunteers for rangoli, lights and stage setup. Reply here if you can help!',
      authorIndex: 8, comments: ['Count me in for lights and ladder work.', 'I can help with rangoli designs.', 'Happy to sponsor the fairy lights this year.'],
    },
    {
      title: 'Gym equipment servicing this weekend', category: 'discussion',
      content: 'The treadmill and cross-trainer will be serviced on Saturday between 2–5 PM. The gym will remain closed during that window. Apologies for the inconvenience.',
      authorIndex: 8, pinned: true, comments: ['Thanks for the heads-up.', 'Please also check the rowing machine resistance.'],
    },
    {
      title: 'Rent: fully furnished 2BHK in B-wing', category: 'marketplace', price: 32000, item_type: 'rent',
      content: '2BHK on the 6th floor, fully furnished with ACs, modular kitchen, two parking spots. Available from next month. Family preferred. Brokerage-free, direct owner.',
      authorIndex: 22, comments: ['What is the deposit?', 'Is the flat pet-friendly?'],
    },
    {
      title: 'Weekend football group at the central lawn', category: 'discussion',
      content: 'We play 7-a-side football every Sunday at 7 AM. Looking for 3 more regular players. All skill levels welcome — we play for fun and fitness.',
      authorIndex: 12, comments: ['I am in! Can bring a friend?', 'Finally a football group in the society.'],
    },
    {
      title: 'Giving away: children’s books (age 5–9)', category: 'marketplace', price: 0, item_type: 'giveaway',
      content: 'Clearing our bookshelf. Around 30 storybooks and activity books in good condition. Free for any family in the society — pickup from C-102.',
      authorIndex: 29, comments: ['Would love these for my daughter!', 'So kind of you.'],
    },
    {
      title: 'Thank you, security team 🙏', category: 'discussion',
      content: 'A big thank you to Vikram and the gate team for helping my elderly father when he felt unwell last night. They acted quickly and informed us immediately. We are grateful.',
      authorIndex: 10, pinned: true, comments: ['They are always helpful.', 'Great work by the security team!'],
    },
    {
      title: 'Looking for a yoga instructor', category: 'discussion',
      content: 'A few residents want to start a weekend yoga batch at the clubhouse. Does anyone know a certified instructor in the Baner area? We are thinking 6:30 AM on Saturdays.',
      authorIndex: 24, comments: ['I know someone from Pashan — will share the number.', 'Interested in joining!'],
    },
  ];

  async function seedCommunity(societyId, residents, adminId) {
    const made = [];
    for (const p of postsData) {
      const author = residents[p.authorIndex % residents.length];
      const likedBy = residents.filter(() => rand() < 0.35).slice(0, 12).map((r) => r.id);
      const id = await insert(
        `INSERT INTO community_posts (society_id, user_id, title, content, category, price, item_type, is_pinned, likes, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [societyId, author.id, p.title, p.content, p.category, p.price || null, p.item_type || null, p.pinned ? 1 : 0, JSON.stringify(likedBy), daysAgoAt(randInt(1, 12), randInt(9, 20), randInt(0, 59))]
      );
      for (const [ci, comment] of p.comments.entries()) {
        const commenter = residents[(p.authorIndex + ci + 2) % residents.length];
        await insert('INSERT INTO comments (post_id, user_id, content, created_at) VALUES (?,?,?,?)', [id, commenter.id, comment, daysAgoAt(randInt(0, 5), 10 + ci, 30)]);
      }
      made.push({ id, ...p });
    }
    return made;
  }
  await seedCommunity(gvr, gvrResidents, gvrAdmin);
  await seedCommunity(shr, shrResidents, shrAdmin);

  const eventsData = [
    ['Diwali Mela 2026', 'Food stalls, rangoli competition, kids’ talent show and live acoustic music at the central lawn.', 13, '17:00', '22:00', 'Central Lawn'],
    ['Society General Body Meeting', 'Annual budget review, committee elections and open Q&A with the managing committee.', 5, '10:00', '12:00', 'Clubhouse'],
    ['Weekend Yoga Camp', 'A free beginner-friendly yoga session for residents. Mats provided for the first 20 participants.', 3, '06:30', '07:30', 'Clubhouse Terrace'],
    ['Fire Safety Workshop', 'Hands-on fire extinguisher training with the local fire department.', 9, '11:00', '13:00', 'Stilt Parking Area'],
  ];

  async function seedEvents(societyId, creatorId, residents) {
    for (const e of eventsData) {
      const id = await insert(
        'INSERT INTO events (society_id, title, description, event_date, start_time, end_time, venue, created_by) VALUES (?,?,?,?,?,?,?,?)',
        [societyId, e[0], e[1], dateOnly(e[2]), e[3], e[4], e[5], creatorId]
      );
      for (const r of residents) {
        if (rand() < 0.45) {
          await run('INSERT INTO event_rsvps (event_id, user_id) VALUES (?,?) ON CONFLICT (event_id, user_id) DO NOTHING', [id, r.id]);
        }
      }
    }
  }
  await seedEvents(gvr, gvrAdmin, gvrResidents);
  await seedEvents(shr, shrAdmin, shrResidents);

  /* ---------------------------------------------------------------- */
  /* Emergency                                                        */
  /* ---------------------------------------------------------------- */
  const emergencyContacts = [
    ['Society Security Gate', '24×7 Gate Desk', '+919820099001', 'security'],
    ['Fire Station — Baner', 'Fire & Rescue', '101', 'fire'],
    ['Baner Police Station', 'Police', '100', 'police'],
    ['Ambulance', 'Emergency Medical', '108', 'ambulance'],
    ['Ruby Hall Clinic', 'Hospital', '+912066455100', 'hospital'],
    ['Society Office', 'Admin Helpdesk', '+919820011001', 'society'],
  ];
  for (const c of emergencyContacts) await insert('INSERT INTO emergency_contacts (society_id, name, role, phone, category) VALUES (?,?,?,?,?)', [gvr, ...c]);
  for (const c of emergencyContacts) await insert('INSERT INTO emergency_contacts (society_id, name, role, phone, category) VALUES (?,?,?,?,?)', [shr, ...c]);

  await insert(
    `INSERT INTO sos_alerts (society_id, user_id, flat_id, message, location, status, acknowledged_by, created_at, resolved_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [gvr, gvrUserIds[4], gvrOccupied[4].id, 'Medical assistance needed for elderly resident.', 'A-501', 'resolved', gvrAdmin, daysAgoAt(2, 18, 20), daysAgoAt(2, 18, 48)]
  );

  const checkpoints = ['Main Gate', 'A-Wing Lobby', 'B-Wing Parking', 'Clubhouse', 'Play Area', 'Rear Gate'];
  for (let day = 1; day >= 0; day--) {
    for (const [i, cp] of checkpoints.entries()) {
      await insert(
        'INSERT INTO patrol_logs (society_id, guard_id, checkpoint, status, notes, created_at) VALUES (?,?,?,?,?,?)',
        [gvr, gvrGuard, cp, i === 4 ? 'issue' : 'ok', i === 4 ? 'One corridor light is flickering.' : 'Patrol completed, no issues.', daysAgoAt(day, 22 + (i % 2), 10 + i * 4)]
      );
    }
  }

  /* ---------------------------------------------------------------- */
  /* Blacklist                                                        */
  /* ---------------------------------------------------------------- */
  for (const b of [
    ['Rakesh Thakur', '9890011122', 'Repeated unauthorised entry attempts in August. Resident complaints on record.'],
    ['Unknown Vendor (AC repair)', '9790022233', 'Entered without approval and misbehaved with security staff.'],
  ]) {
    await insert('INSERT INTO blacklist (society_id, name, phone, reason, added_by, created_at) VALUES (?,?,?,?,?,?)', [gvr, ...b, gvrAdmin, daysAgoAt(randInt(10, 40), 12, 0)]);
  }
  await insert('INSERT INTO blacklist (society_id, name, phone, reason, added_by, created_at) VALUES (?,?,?,?,?,?)', [shr, 'Vendor X', '9600011122', 'Unauthorised commercial activity in common areas.', shrAdmin, daysAgoAt(20, 12, 0)]);

  /* ---------------------------------------------------------------- */
  /* Expenses                                                         */
  /* ---------------------------------------------------------------- */
  const expenseItems = [
    ['Security', 'Security agency contract', 'Monthly contract for 6 guards and supervisor', 96000, 'SecureShield Services'],
    ['Housekeeping', 'Housekeeping contract', 'Daily cleaning of common areas and waste management', 48000, 'CleanScape Facility'],
    ['Electricity', 'Common area electricity', 'Common area lighting, pumps and lifts', 32400, 'MSEDCL'],
    ['Lift Maintenance', 'Elevator AMC', 'Monthly maintenance of 4 lifts', 18500, 'Otis India'],
    ['Water', 'Water tanker supply', 'Additional tanker supply during shortage', 12600, 'Baner Water Supply'],
    ['Repairs', 'Plumbing and civil repairs', 'Minor repairs across wings', 18300, 'FixIt Pro'],
    ['Landscaping', 'Garden maintenance', 'Gardener salary and seasonal plants', 14200, 'GreenScape'],
  ];
  for (let offset = 5; offset >= 0; offset--) {
    for (const [i, e] of expenseItems.entries()) {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - offset);
      d.setDate(4 + i * 3);
      await insert(
        `INSERT INTO expenses (society_id, category, title, description, amount, expense_date, vendor, created_by)
         VALUES (?,?,?,?,?,?,?,?)`,
        [gvr, e[0], e[1], e[2], e[3] + randInt(-1200, 1400), iso(d), e[4], gvrAdmin]
      );
    }
    for (const e of expenseItems.slice(0, 5)) {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - offset);
      d.setDate(8 + randInt(0, 15));
      await insert(
        `INSERT INTO expenses (society_id, category, title, description, amount, expense_date, vendor, created_by)
         VALUES (?,?,?,?,?,?,?,?)`,
        [shr, e[0], e[1], e[2], Math.round(e[3] * 0.55), iso(d), e[4], shrAdmin]
      );
    }
  }

  /* ---------------------------------------------------------------- */
  /* Notifications                                                    */
  /* ---------------------------------------------------------------- */
  async function seedNotification(userId, title, message, type, priority, link, hoursAgo, isRead = 0, societyId = gvr) {
    await insert(
      `INSERT INTO notifications (user_id, society_id, title, message, type, priority, link, is_read, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [userId, societyId, title, message, type, priority, link, isRead, iso(new Date(Date.now() - hoursAgo * 3600000))]
    );
  }

  await seedNotification(demoResident.id, 'Visitor waiting at the gate', 'Kabir Malhotra is waiting for your approval at the main gate.', 'visitor', 'high', '/visitors', 1.2);
  await seedNotification(demoResident.id, 'Delivery partner at gate', 'Imran from Zomato is at the gate with your food order.', 'visitor', 'high', '/visitors', 0.2);
  await seedNotification(demoResident.id, 'October maintenance bill is due', '₹4,850 is due for flat A-101. Pay before the 10th to avoid a late fee.', 'bill', 'normal', '/billing', 8, 1);
  await seedNotification(demoResident.id, 'Complaint CMP-2601 updated', 'Your plumbing complaint has been assigned to Ramesh (Plumber).', 'complaint', 'normal', '/complaints', 20, 1);
  await seedNotification(demoResident.id, '📌 Notice: Water tank cleaning', 'Water supply in A & B wings will be suspended on Saturday, 7 AM – 2 PM.', 'notice', 'normal', '/notices', 26, 1);
  await seedNotification(demoResident.id, 'Amenity booking confirmed', 'Clubhouse booked for tomorrow, 6–8 PM. Show the booking at the gate.', 'amenity', 'low', '/amenities', 30);
  await seedNotification(demoResident.id, 'Diwali Mela registrations open', 'Register your stall or act for the Diwali Mela by 1 November.', 'notice', 'low', '/community', 50, 1);

  await seedNotification(gvrAdmin, 'High-risk visitor flagged', 'AI flagged "Unknown Vendor" with an 84% risk score at the C-wing gate.', 'security', 'critical', '/security', 2);
  await seedNotification(gvrAdmin, '₹4.2L collected this month', 'Maintenance collection is at 72% for October. 14 bills are still pending.', 'bill', 'normal', '/billing', 5);
  await seedNotification(gvrAdmin, 'Complaint SLA breach risk', 'Two urgent complaints are nearing their SLA deadline.', 'complaint', 'high', '/complaints', 7);
  await seedNotification(gvrAdmin, 'New poll created', 'EV charging poll is now live for residents.', 'poll', 'low', '/polls', 12, 1);
  await seedNotification(gvrAdmin, 'Fire audit scheduled', 'Fire safety audit on 28 October, 10 AM – 4 PM.', 'notice', 'normal', '/notices', 22, 1);
  await seedNotification(gvrAdmin, 'New resident registered', 'A new resident joined flat B-305.', 'general', 'low', '/residents', 40, 1);

  await seedNotification(gvrGuard, 'Expected visitor today', 'Ananya Kapoor is pre-approved for A-101 tomorrow at 7 PM.', 'visitor', 'normal', '/gate', 3);
  await seedNotification(gvrGuard, 'SOS resolved', 'The medical SOS at A-501 has been resolved by the admin.', 'security', 'high', '/emergency', 40, 1);
  await seedNotification(gvrGuard, 'Night patrol due', 'Complete the 10 PM checkpoint round and log it in the app.', 'security', 'normal', '/gate', 6);

  await seedNotification(priya, 'Your bill is overdue', '₹3,640 is overdue for B-302. Please clear it at the earliest.', 'bill', 'high', '/billing', 4);
  await seedNotification(priya, 'Complaint assigned', 'Your electrical complaint has been assigned to Suresh.', 'complaint', 'normal', '/complaints', 15, 1);
  await seedNotification(priya, 'Tenant access reminder', 'As a tenant, you can book amenities and raise complaints. Bill payments must be made by the owner.', 'system', 'low', '/profile', 35, 1);

  await seedNotification(superAdmin, 'Platform growth update', 'Green Valley Residency crossed 92 visitor entries this month.', 'system', 'low', '/societies', 15, 1);
  await seedNotification(superAdmin, 'New society onboarded', 'Sunrise Heights is active with 20 residents.', 'system', 'normal', '/societies', 48, 1);

  /* ---------------------------------------------------------------- */
  /* Audit log                                                        */
  /* ---------------------------------------------------------------- */
  const audits = [
    [gvr, gvrAdmin, 'GENERATE_BILLS', 'maintenance_bills', null, 'Generated October maintenance bills for all occupied flats', 6],
    [gvr, gvrAdmin, 'CREATE_NOTICE', 'notices', gvrNotices[0].id, 'Published pinned notice: Water tank cleaning', 3],
    [gvr, gvrGuard, 'CHECK_IN_VISITOR', 'visitors', gvrVisitors[0]?.id, 'Visitor checked in at main gate', 1],
    [gvr, demoResident.id, 'PRE_APPROVE_VISITOR', 'visitors', gvrVisitors[1]?.id, 'Pre-approved guest for tomorrow evening', 2],
    [gvr, gvrAdmin, 'RESOLVE_COMPLAINT', 'complaints', gvrComplaints[0]?.id, 'Marked complaint resolved and requested feedback', 5],
    [gvr, gvrGuard, 'PATROL_LOG', 'patrol_logs', null, 'Night patrol round completed — all checkpoints except one light issue', 8],
    [gvr, gvrAdmin, 'UPDATE_SECURITY', 'blacklist', null, 'Updated visitor blacklist', 20],
    [shr, shrAdmin, 'GENERATE_BILLS', 'maintenance_bills', null, 'Generated maintenance bills', 7],
  ];
  for (const [sid, userId, action, entity, entityId, details, hours] of audits) {
    await insert(
      `INSERT INTO audit_logs (society_id, user_id, action, entity, entity_id, details, created_at)
       VALUES (?,?,?,?,?,?,?)`,
      [sid, userId, action, entity, entityId, details, iso(new Date(Date.now() - hours * 3600000))]
    );
  }

  /* ---------------------------------------------------------------- */
  /* Reset demo last logins                                           */
  /* ---------------------------------------------------------------- */
  await run('UPDATE users SET last_login = ? WHERE email IN (?,?,?,?,?,?)', [
    new Date().toISOString(),
    'admin@greenvalley.com',
    'resident@greenvalley.com',
    'tenant@greenvalley.com',
    'guard@greenvalley.com',
    'committee@greenvalley.com',
    'superadmin@smartsociety.in',
  ]);

  counts = {
    flats: gvrFlats.length + shrFlats.length,
    users: (await get('SELECT COUNT(*) AS c FROM users')).c,
    visitors: (await get('SELECT COUNT(*) AS c FROM visitors')).c,
    bills: (await get('SELECT COUNT(*) AS c FROM maintenance_bills')).c,
    complaints: (await get('SELECT COUNT(*) AS c FROM complaints')).c,
  };
  });

  await ensureMembershipsSeeded();

  console.log('✅ Seed complete');
  console.log('   Societies: Green Valley Residency, Sunrise Heights');
  console.log('   Flats seeded:', counts.flats);
  console.log('   Users:', counts.users);
  console.log('   Visitors:', counts.visitors);
  console.log('   Bills:', counts.bills);
  console.log('   Complaints:', counts.complaints);
  console.log('\n🔑 Demo logins (password in brackets)');
  console.log('   superadmin@smartsociety.in  [Super@123]');
  console.log('   admin@greenvalley.com       [Admin@123]');
  console.log('   committee@greenvalley.com   [Committee@123]');
  console.log('   resident@greenvalley.com    [Resident@123]');
  console.log('   tenant@greenvalley.com      [Tenant@123]');
  console.log('   guard@greenvalley.com       [Guard@123]');
  console.log('   admin@sunriseheights.com    [Admin@123]');
  console.log('');
  return true;
}

if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  seedDatabase({ force: true })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exitCode = 1;
    })
    .finally(() => closeDb());
}
