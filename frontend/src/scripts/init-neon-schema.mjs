import fs from 'fs';
import path from 'path';
import { neon } from '@neondatabase/serverless';

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(process.cwd(), '.env'));

const directUrl = process.env.DIRECT_URL || process.env.DATABASE_URL;
const pooledUrl = process.env.DATABASE_URL;

if (!directUrl) {
  console.error('Missing DIRECT_URL or DATABASE_URL in .env');
  process.exit(1);
}

const sql = neon(directUrl);

async function pushSchemaAndSeed() {
  console.log('1. Creating GUJCORR 2027 PostgreSQL tables in Neon...');

  await sql`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      username TEXT UNIQUE,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active',
      last_login TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT
    );
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS papers (
      id TEXT PRIMARY KEY,
      paper_code TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      mobile_number TEXT,
      company_name TEXT,
      symposium_id INTEGER NOT NULL DEFAULT 1,
      symposium_title TEXT NOT NULL,
      paper_title TEXT NOT NULL,
      presentation_type TEXT DEFAULT 'Oral',
      status TEXT NOT NULL DEFAULT 'Submitted',
      abstract TEXT,
      keywords TEXT,
      co_authors TEXT,
      review_score DOUBLE PRECISION,
      review_comments TEXT,
      reviewed_by TEXT,
      file_name TEXT,
      file_type TEXT,
      file_size TEXT,
      file_data TEXT,
      abstract_file_name TEXT,
      abstract_file_data TEXT,
      full_paper_file_name TEXT,
      full_paper_file_data TEXT,
      full_paper_status TEXT,
      full_paper_review_comments TEXT,
      full_paper_score DOUBLE PRECISION,
      full_paper_reviewed_by TEXT,
      presentation_file_name TEXT,
      presentation_file_data TEXT,
      submission_date TEXT NOT NULL,
      updated_at TEXT
    );
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS registrations (
      id TEXT PRIMARY KEY,
      ticket_id TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      gender TEXT DEFAULT 'Male',
      designation TEXT,
      organization TEXT,
      department TEXT,
      email TEXT NOT NULL,
      mobile_number TEXT,
      country TEXT DEFAULT 'India',
      state TEXT DEFAULT 'Gujarat',
      city TEXT DEFAULT 'Vadodara',
      address TEXT,
      category TEXT,
      tier_name TEXT,
      membership_number TEXT,
      student_id_file_name TEXT,
      student_id_file_data TEXT,
      discount_verification_status TEXT DEFAULT 'Not Required',
      discount_verified_by TEXT,
      discount_verified_at TEXT,
      discount_remarks TEXT,
      gst_number TEXT,
      base_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      gst_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      total_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      payment_method TEXT,
      status TEXT NOT NULL DEFAULT 'Not Paid',
      qr_code_url TEXT,
      registration_date TEXT NOT NULL,
      updated_at TEXT
    );
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS booths (
      id TEXT PRIMARY KEY,
      booth_number TEXT UNIQUE NOT NULL,
      company_name TEXT,
      contact_person TEXT,
      email TEXT,
      mobile_number TEXT,
      booth_size TEXT NOT NULL,
      base_price DOUBLE PRECISION NOT NULL DEFAULT 0,
      gst_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      total_price DOUBLE PRECISION NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Available',
      booked_at TIMESTAMPTZ
    );
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS cms_content (
      section_key TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      updated_by TEXT,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      user_email TEXT,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT,
      details TEXT,
      ip_address TEXT,
      status TEXT NOT NULL DEFAULT 'Success',
      created_at TEXT NOT NULL
    );
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS inquiries (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      mobile_number TEXT,
      organization TEXT,
      subject TEXT,
      message TEXT,
      status TEXT NOT NULL DEFAULT 'Unread',
      internal_notes TEXT,
      assigned_to TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT
    );
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      ticket_id TEXT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      mobile_number TEXT,
      organization TEXT,
      category_id TEXT NOT NULL,
      category_name TEXT NOT NULL,
      base_amount NUMERIC NOT NULL DEFAULT 0,
      gst_amount NUMERIC NOT NULL DEFAULT 0,
      amount_paid NUMERIC NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL,
      transaction_id TEXT NOT NULL,
      payment_date TEXT NOT NULL,
      screenshot_data TEXT,
      screenshot_name TEXT,
      google_form_submitted BOOLEAN NOT NULL DEFAULT TRUE,
      payment_status TEXT NOT NULL DEFAULT 'Pending Verification',
      registration_status TEXT NOT NULL DEFAULT 'Pending Verification',
      admin_remarks TEXT,
      verified_by TEXT,
      verified_at TEXT,
      submitted_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `;

  console.log('2. Seeding baseline staff accounts, booths, CMS content, and genesis audit log...');
  const storePath = path.join(process.cwd(), 'src', 'data', 'persisted_admin_data.json');
  if (fs.existsSync(storePath)) {
    const store = JSON.parse(fs.readFileSync(storePath, 'utf-8'));

    for (const u of store.users || []) {
      await sql`
        INSERT INTO users (id, email, username, full_name, role, password_hash, status, last_login, created_at)
        VALUES (${u.id}, ${u.email}, ${u.username}, ${u.fullName}, ${u.role}, ${u.passwordHash}, ${u.status || 'Active'}, ${u.lastLogin || null}, ${u.createdAt || new Date().toISOString()})
        ON CONFLICT (email) DO NOTHING;
      `;
    }

    for (const b of store.booths || []) {
      await sql`
        INSERT INTO booths (id, booth_number, company_name, contact_person, email, mobile_number, booth_size, base_price, gst_amount, total_price, status, booked_at)
        VALUES (${b.id}, ${b.boothNumber}, ${b.companyName || ''}, ${b.contactPerson || ''}, ${b.email || ''}, ${b.mobileNumber || ''}, ${b.boothSize}, ${b.basePrice || 0}, ${b.gstAmount || 0}, ${b.totalPrice || 0}, ${b.status || 'Available'}, ${b.bookedAt || null})
        ON CONFLICT (booth_number) DO NOTHING;
      `;
    }

    for (const [sectionKey, sectionData] of Object.entries(store.content || {})) {
      await sql`
        INSERT INTO cms_content (section_key, data, updated_by, updated_at)
        VALUES (${sectionKey}, ${JSON.stringify(sectionData)}, 'system@gujcorr.org', NOW())
        ON CONFLICT (section_key) DO NOTHING;
      `;
    }

    for (const log of (store.auditLogs || []).slice(0, 5)) {
      await sql`
        INSERT INTO audit_logs (id, user_id, user_email, action, resource_type, resource_id, details, ip_address, status, created_at)
        VALUES (${log.id}, ${log.userId}, ${log.userEmail}, ${log.action}, ${log.resourceType}, ${log.resourceId}, ${log.details}, ${log.ipAddress || '127.0.0.1'}, ${log.status || 'Success'}, ${log.createdAt || new Date().toISOString()})
        ON CONFLICT (id) DO NOTHING;
      `;
    }
  }

  console.log('3. Running verification queries against both DIRECT_URL and pooled DATABASE_URL...');
  const tables = await sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
    ORDER BY table_name;
  `;
  const userCount = await sql`SELECT COUNT(*)::int AS count FROM users;`;
  const boothCount = await sql`SELECT COUNT(*)::int AS count FROM booths;`;

  let pooledOk = false;
  if (pooledUrl) {
    const pooledSql = neon(pooledUrl);
    const ping = await pooledSql`SELECT current_database() AS db, current_user AS usr, version() AS pg_version;`;
    pooledOk = ping.length === 1;
    console.log('Pooled connection verified:', ping[0]);
  }

  console.log('Tables created:', tables.map(t => t.table_name).join(', '));
  console.log(`Seeded counts -> users: ${userCount[0].count}, booths: ${boothCount[0].count}, pooledOk: ${pooledOk}`);
}

pushSchemaAndSeed().catch(err => {
  console.error('Neon schema push failed:', err);
  process.exit(1);
});
