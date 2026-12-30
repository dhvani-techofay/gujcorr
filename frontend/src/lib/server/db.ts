import { neon } from '@neondatabase/serverless';
import { getStore, saveStore, StoreData } from './store';

export function getDb() {
  const connStr = process.env.DATABASE_URL;
  if (!connStr) return null;
  try {
    return neon(connStr);
  } catch (err) {
    console.warn('[DB] Failed initializing Neon client:', err);
    return null;
  }
}

export function getDirectDb() {
  const connStr = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!connStr) return null;
  try {
    return neon(connStr);
  } catch (err) {
    console.warn('[DB] Failed initializing direct Neon client:', err);
    return null;
  }
}

// 1. Users
export async function dbGetUsers(): Promise<any[]> {
  const sql = getDb();
  if (sql) {
    try {
      const rows = await sql`
        SELECT id, email, username, full_name as "fullName", role, password_hash as "passwordHash", status, last_login as "lastLogin", created_at as "createdAt"
        FROM users
        ORDER BY created_at ASC;
      `;
      if (rows && rows.length > 0) return rows;
    } catch (err) {
      console.warn('[DB] Error fetching users from DB, falling back to local store:', err);
    }
  }
  return getStore().users;
}

export async function dbGetUserByEmail(email: string): Promise<any | null> {
  const cleanEmail = email.trim().toLowerCase();
  const sql = getDb();
  if (sql) {
    try {
      const rows = await sql`
        SELECT id, email, username, full_name as "fullName", role, password_hash as "passwordHash", status, last_login as "lastLogin", created_at as "createdAt"
        FROM users
        WHERE LOWER(email) = ${cleanEmail}
        LIMIT 1;
      `;
      if (rows && rows.length > 0) return rows[0];
    } catch (err) {
      console.warn('[DB] Error querying user by email from DB:', err);
    }
  }
  const store = getStore();
  return store.users.find(u => u.email.toLowerCase() === cleanEmail) || null;
}

export async function dbUpdateUserLastLogin(userId: string): Promise<void> {
  const sql = getDb();
  const now = new Date().toISOString();
  if (sql) {
    try {
      await sql`
        UPDATE users SET last_login = ${now} WHERE id = ${userId};
      `;
    } catch (err) {
      console.warn('[DB] Error updating last_login in DB:', err);
    }
  }
  const store = getStore();
  const user = store.users.find(u => u.id === userId);
  if (user) {
    user.lastLogin = now;
    saveStore(store);
  }
}

// 2. Papers
export async function dbGetPapers(filters?: { symposiumId?: string | null; status?: string | null; search?: string | null }): Promise<any[]> {
  const sql = getDb();
  if (sql) {
    try {
      const rows = await sql`
        SELECT 
          id, 
          paper_code as "paperCode", 
          full_name as "fullName", 
          email, 
          mobile_number as "mobileNumber", 
          company_name as "companyName", 
          symposium_id as "symposiumId", 
          symposium_title as "symposiumTitle", 
          paper_title as "paperTitle", 
          presentation_type as "presentationType", 
          status, 
          abstract, 
          keywords, 
          co_authors as "coAuthors", 
          review_score as "reviewScore", 
          review_comments as "reviewComments", 
          reviewed_by as "reviewedBy", 
          file_name as "fileName",
          file_type as "fileType",
          file_size as "fileSize",
          file_data as "fileData",
          abstract_file_name as "abstractFileName",
          abstract_file_data as "abstractFileData",
          full_paper_file_name as "fullPaperFileName",
          full_paper_file_data as "fullPaperFileData",
          full_paper_status as "fullPaperStatus",
          full_paper_review_comments as "fullPaperReviewComments",
          full_paper_score as "fullPaperScore",
          full_paper_reviewed_by as "fullPaperReviewedBy",
          presentation_file_name as "presentationFileName",
          presentation_file_data as "presentationFileData",
          submission_date as "submissionDate",
          submission_date as "submittedAt"
        FROM papers
        ORDER BY submission_date DESC;
      `;
      // Deduplicate: If an author submitted the exact same paper title multiple times, keep only 1 entry (favoring scored or latest)
      const seen = new Map<string, any>();
      for (const p of rows || []) {
        // Fallback abstract file to legacy file_data if abstract_file_data not explicitly populated
        p.abstractFileName = p.abstractFileName || p.fileName;
        p.abstractFileData = p.abstractFileData || p.fileData;
        p.fullPaperStatus = p.fullPaperStatus || ((p.fullPaperFileName || p.fullPaperFileData) ? 'Submitted' : 'Pending Submission');

        const key = `${(p.email || '').trim().toLowerCase()}:::${(p.paperTitle || '').trim().toLowerCase()}`;
        if (!seen.has(key)) {
          seen.set(key, p);
        } else {
          const existing = seen.get(key);
          if ((!existing.reviewScore && p.reviewScore) || (!existing.fileData && p.fileData) || (!existing.abstractFileData && p.abstractFileData)) {
            seen.set(key, p);
          }
        }
      }
      let list = Array.from(seen.values());

      if (filters?.symposiumId && filters.symposiumId !== 'all') {
        list = list.filter((p: any) => String(p.symposiumId) === String(filters.symposiumId));
      }
      if (filters?.status && filters.status !== 'all') {
        list = list.filter((p: any) => (p.status || '').toLowerCase().includes(filters.status!.toLowerCase()));
      }
      if (filters?.search) {
        const s = filters.search.toLowerCase();
        list = list.filter((p: any) =>
          (p.paperTitle || '').toLowerCase().includes(s) ||
          (p.fullName || '').toLowerCase().includes(s) ||
          (p.email || '').toLowerCase().includes(s) ||
          (p.paperCode || '').toLowerCase().includes(s) ||
          (p.companyName || '').toLowerCase().includes(s)
        );
      }
      return list;
    } catch (err) {
      console.warn('[DB] Error fetching papers from DB, falling back:', err);
    }
  }

  const store = getStore();
  const seenStore = new Map<string, any>();
  for (const p of store.papers || []) {
    const key = `${(p.email || '').trim().toLowerCase()}:::${(p.paperTitle || '').trim().toLowerCase()}`;
    if (!seenStore.has(key)) {
      seenStore.set(key, p);
    } else {
      const existing = seenStore.get(key);
      if ((!existing.reviewScore && p.reviewScore) || (!existing.fileData && p.fileData)) {
        seenStore.set(key, p);
      }
    }
  }
  let list = Array.from(seenStore.values());

  if (filters?.symposiumId && filters.symposiumId !== 'all') {
    list = list.filter(p => String(p.symposiumId) === String(filters.symposiumId));
  }
  if (filters?.status && filters.status !== 'all') {
    list = list.filter(p => (p.status || '').toLowerCase().includes(filters.status!.toLowerCase()));
  }
  if (filters?.search) {
    const s = filters.search.toLowerCase();
    list = list.filter(p =>
      (p.paperTitle || '').toLowerCase().includes(s) ||
      (p.fullName || '').toLowerCase().includes(s) ||
      (p.email || '').toLowerCase().includes(s) ||
      (p.paperCode || p.id || '').toLowerCase().includes(s) ||
      (p.companyName || '').toLowerCase().includes(s)
    );
  }
  return list;
}

export async function dbInsertPaper(p: any): Promise<any> {
  const sql = getDb();
  const id = p.id || ('GUJ27-PAP-' + Math.random().toString(36).substring(2, 8).toUpperCase());
  const paperCode = p.paperCode || id;
  const now = new Date().toISOString();
  const sympId = parseInt(String(p.symposiumId || 1), 10) || 1;

  if (sql) {
    try {
      const cleanEmail = (p.email || '').trim().toLowerCase();
      const cleanTitle = (p.paperTitle || '').trim().toLowerCase();

      // Check if author already submitted a paper with this exact title
      const existing = await sql`
        SELECT id, paper_code as "paperCode"
        FROM papers
        WHERE LOWER(email) = ${cleanEmail} AND LOWER(paper_title) = ${cleanTitle}
        LIMIT 1;
      `;

      if (existing && existing.length > 0) {
        const existingId = existing[0].id;
        const existingCode = existing[0].paperCode;
        await sql`
          UPDATE papers
          SET
            full_name = COALESCE(${p.fullName || null}, full_name),
            mobile_number = COALESCE(${p.mobileNumber || null}, mobile_number),
            company_name = COALESCE(${p.companyName || p.organization || null}, company_name),
            presentation_type = COALESCE(${p.presentationType || null}, presentation_type),
            abstract = COALESCE(${p.abstract || null}, abstract),
            keywords = COALESCE(${p.keywords || null}, keywords),
            co_authors = COALESCE(${p.coAuthors || null}, co_authors),
            file_name = COALESCE(${p.fileName || null}, file_name),
            file_type = COALESCE(${p.fileType || null}, file_type),
            file_size = COALESCE(${p.fileSize || null}, file_size),
            file_data = COALESCE(${p.fileData || null}, file_data),
            abstract_file_name = COALESCE(${p.abstractFileName || p.fileName || null}, abstract_file_name),
            abstract_file_data = COALESCE(${p.abstractFileData || p.fileData || null}, abstract_file_data),
            full_paper_file_name = COALESCE(${p.fullPaperFileName || null}, full_paper_file_name),
            full_paper_file_data = COALESCE(${p.fullPaperFileData || null}, full_paper_file_data),
            presentation_file_name = COALESCE(${p.presentationFileName || null}, presentation_file_name),
            presentation_file_data = COALESCE(${p.presentationFileData || null}, presentation_file_data),
            updated_at = ${now}
          WHERE id = ${existingId};
        `;

        return {
          ...p,
          id: existingId,
          paperCode: existingCode,
          submissionDate: now,
          status: p.status || 'Submitted'
        };
      }

      await sql`
        INSERT INTO papers (
          id, paper_code, full_name, email, mobile_number, company_name,
          symposium_id, symposium_title, paper_title, presentation_type,
          status, abstract, keywords, co_authors, submission_date,
          file_name, file_type, file_size, file_data,
          abstract_file_name, abstract_file_data,
          full_paper_file_name, full_paper_file_data,
          presentation_file_name, presentation_file_data
        ) VALUES (
          ${id},
          ${paperCode},
          ${p.fullName || 'Anonymous Author'},
          ${p.email || ''},
          ${p.mobileNumber || ''},
          ${p.companyName || p.organization || ''},
          ${sympId},
          ${p.symposiumTitle || 'Corrosion Science'},
          ${p.paperTitle || 'Untitled Paper'},
          ${p.presentationType || 'Oral'},
          ${p.status || 'Submitted'},
          ${p.abstract || ''},
          ${p.keywords || ''},
          ${p.coAuthors || ''},
          ${p.submissionDate || now},
          ${p.fileName || null},
          ${p.fileType || null},
          ${p.fileSize || null},
          ${p.fileData || null},
          ${p.abstractFileName || p.fileName || null},
          ${p.abstractFileData || p.fileData || null},
          ${p.fullPaperFileName || null},
          ${p.fullPaperFileData || null},
          ${p.presentationFileName || null},
          ${p.presentationFileData || null}
        )
        ON CONFLICT (paper_code) DO NOTHING;
      `;
    } catch (err) {
      console.warn('[DB] Error inserting/updating paper in DB:', err);
    }
  }

  // Also update local store (safely without crashing)
  try {
    const store = getStore();
    const newPaper = {
      ...p,
      id,
      paperCode,
      submissionDate: p.submissionDate || now,
      status: p.status || 'Submitted',
      fileName: p.fileName,
      fileType: p.fileType,
      fileSize: p.fileSize,
      fileData: p.fileData,
      abstractFileName: p.abstractFileName || p.fileName,
      abstractFileData: p.abstractFileData || p.fileData,
      fullPaperFileName: p.fullPaperFileName,
      fullPaperFileData: p.fullPaperFileData,
      presentationFileName: p.presentationFileName,
      presentationFileData: p.presentationFileData
    };
    const filtered = store.papers.filter(item => item.id !== id && item.paperCode !== paperCode);
    filtered.unshift(newPaper);
    store.papers = filtered;
    saveStore(store);
  } catch (storeErr) {
    console.warn('[DB] Error updating local file store:', storeErr);
  }

  return {
    ...p,
    id,
    paperCode,
    submissionDate: p.submissionDate || now,
    status: p.status || 'Submitted'
  };
}

export async function dbAttachPaperFile(
  paperCode: string, 
  file: { fileName: string; fileType?: string; fileSize?: string; fileData: string },
  docType: 'abstract' | 'full_paper' | 'presentation' = 'full_paper',
  chunkIndex?: number
): Promise<boolean> {
  const sql = getDb();
  const now = new Date().toISOString();
  const isAppend = typeof chunkIndex === 'number' && chunkIndex > 0;

  if (sql) {
    try {
      if (docType === 'abstract') {
        if (isAppend) {
          await sql`
            UPDATE papers
            SET 
              abstract_file_data = COALESCE(abstract_file_data, '') || ${file.fileData},
              updated_at = ${now}
            WHERE paper_code = ${paperCode} OR id = ${paperCode};
          `;
        } else {
          await sql`
            UPDATE papers
            SET 
              abstract_file_name = ${file.fileName},
              abstract_file_data = ${file.fileData},
              updated_at = ${now}
            WHERE paper_code = ${paperCode} OR id = ${paperCode};
          `;
        }
      } else if (docType === 'presentation') {
        if (isAppend) {
          await sql`
            UPDATE papers
            SET 
              presentation_file_data = COALESCE(presentation_file_data, '') || ${file.fileData},
              updated_at = ${now}
            WHERE paper_code = ${paperCode} OR id = ${paperCode};
          `;
        } else {
          await sql`
            UPDATE papers
            SET 
              presentation_file_name = ${file.fileName},
              presentation_file_data = ${file.fileData},
              updated_at = ${now}
            WHERE paper_code = ${paperCode} OR id = ${paperCode};
          `;
        }
      } else {
        if (isAppend) {
          await sql`
            UPDATE papers
            SET 
              full_paper_file_data = COALESCE(full_paper_file_data, '') || ${file.fileData},
              file_data = COALESCE(file_data, '') || ${file.fileData},
              updated_at = ${now}
            WHERE paper_code = ${paperCode} OR id = ${paperCode};
          `;
        } else {
          await sql`
            UPDATE papers
            SET 
              full_paper_file_name = ${file.fileName},
              full_paper_file_data = ${file.fileData},
              full_paper_status = 'Submitted',
              file_name = ${file.fileName},
              file_type = ${file.fileType || 'application/pdf'},
              file_size = ${file.fileSize || 'Unknown'},
              file_data = ${file.fileData},
              updated_at = ${now}
            WHERE paper_code = ${paperCode} OR id = ${paperCode};
          `;
        }
      }
    } catch (err) {
      console.warn('[DB] Error attaching paper file to DB:', err);
    }
  }

  const store = getStore();
  const paper = store.papers.find(p => p.paperCode === paperCode || p.id === paperCode);
  if (paper) {
    if (docType === 'abstract') {
      if (isAppend) {
        paper.abstractFileData = (paper.abstractFileData || '') + file.fileData;
      } else {
        paper.abstractFileName = file.fileName;
        paper.abstractFileData = file.fileData;
      }
    } else if (docType === 'presentation') {
      if (isAppend) {
        paper.presentationFileData = (paper.presentationFileData || '') + file.fileData;
      } else {
        paper.presentationFileName = file.fileName;
        paper.presentationFileData = file.fileData;
      }
    } else {
      if (isAppend) {
        paper.fullPaperFileData = (paper.fullPaperFileData || '') + file.fileData;
        paper.fileData = (paper.fileData || '') + file.fileData;
      } else {
        paper.fullPaperFileName = file.fileName;
        paper.fullPaperFileData = file.fileData;
        paper.fullPaperStatus = 'Submitted';
        paper.fileName = file.fileName;
        paper.fileData = file.fileData;
      }
    }
    paper.updatedAt = now;
    saveStore(store);
  }
  return true;
}

export async function dbDeletePaper(paperCode: string): Promise<boolean> {
  const sql = getDb();
  if (sql) {
    try {
      await sql`
        DELETE FROM papers
        WHERE paper_code = ${paperCode} OR id = ${paperCode};
      `;
    } catch (err) {
      console.warn('[DB] Error deleting paper from DB:', err);
    }
  }

  const store = getStore();
  store.papers = store.papers.filter(p => p.paperCode !== paperCode && p.id !== paperCode);
  saveStore(store);
  return true;
}

export async function dbDeleteRegistration(ticketId: string): Promise<boolean> {
  const sql = getDb();
  if (sql) {
    try {
      await sql`
        DELETE FROM registrations
        WHERE ticket_id = ${ticketId} OR id = ${ticketId};
      `;
    } catch (err) {
      console.warn('[DB] Error deleting registration from DB:', err);
    }
  }

  const store = getStore();
  store.registrations = store.registrations.filter(r => r.ticketId !== ticketId && r.id !== ticketId);
  saveStore(store);
  return true;
}

export async function dbGetPaperByCode(paperCode: string): Promise<any | null> {
  const sql = getDb();
  if (sql) {
    try {
      const rows = await sql`
        SELECT 
          id, 
          paper_code as "paperCode", 
          full_name as "fullName", 
          email, 
          mobile_number as "mobileNumber", 
          company_name as "companyName", 
          symposium_id as "symposiumId", 
          symposium_title as "symposiumTitle", 
          paper_title as "paperTitle", 
          presentation_type as "presentationType", 
          status, 
          abstract, 
          keywords, 
          co_authors as "coAuthors", 
          review_score as "reviewScore", 
          review_comments as "reviewComments", 
          reviewed_by as "reviewedBy", 
          abstract_file_name as "abstractFileName",
          full_paper_file_name as "fullPaperFileName",
          full_paper_status as "fullPaperStatus",
          full_paper_review_comments as "fullPaperReviewComments",
          full_paper_score as "fullPaperScore",
          full_paper_reviewed_by as "fullPaperReviewedBy",
          presentation_file_name as "presentationFileName",
          submission_date as "submissionDate"
        FROM papers
        WHERE paper_code = ${paperCode} OR id = ${paperCode}
        LIMIT 1;
      `;
      if (rows && rows.length > 0) {
        return rows[0];
      }
    } catch (err) {
      console.warn('[DB] Error in dbGetPaperByCode:', err);
    }
  }

  const store = getStore();
  return (store.papers || []).find((p: any) => p.paperCode === paperCode || p.id === paperCode) || null;
}

export async function dbUpdatePaperDecision(
  paperCode: string, 
  score?: number, 
  comments?: string, 
  status?: string, 
  assignedReviewer?: string, 
  reviewerEmail?: string,
  reviewType: 'abstract' | 'full_paper' = 'abstract'
): Promise<boolean> {
  const sql = getDb();
  const now = new Date().toISOString();

  if (sql) {
    try {
      if (reviewType === 'full_paper') {
        await sql`
          UPDATE papers
          SET 
            full_paper_score = COALESCE(${score ?? null}, full_paper_score),
            full_paper_review_comments = COALESCE(${comments ?? null}, full_paper_review_comments),
            full_paper_status = COALESCE(${status ?? null}, full_paper_status),
            full_paper_reviewed_by = COALESCE(${reviewerEmail ?? null}, full_paper_reviewed_by),
            updated_at = ${now}
          WHERE paper_code = ${paperCode} OR id = ${paperCode};
        `;
      } else {
        await sql`
          UPDATE papers
          SET 
            review_score = COALESCE(${score ?? null}, review_score),
            review_comments = COALESCE(${comments ?? null}, review_comments),
            status = COALESCE(${status ?? null}, status),
            reviewed_by = COALESCE(${reviewerEmail ?? null}, reviewed_by),
            updated_at = ${now}
          WHERE paper_code = ${paperCode} OR id = ${paperCode};
        `;
      }
    } catch (err) {
      console.warn('[DB] Error updating paper decision in DB:', err);
    }
  }

  const store = getStore();
  const paper = store.papers.find(p => p.paperCode === paperCode || p.id === paperCode);
  if (paper) {
    if (reviewType === 'full_paper') {
      if (score !== undefined) paper.fullPaperScore = Number(score);
      if (comments !== undefined) paper.fullPaperReviewComments = comments;
      if (status !== undefined) paper.fullPaperStatus = status;
    } else {
      if (score !== undefined) paper.reviewScore = Number(score);
      if (comments !== undefined) paper.reviewComments = comments;
      if (status !== undefined) paper.status = status;
    }
    if (assignedReviewer !== undefined) paper.assignedReviewer = assignedReviewer;
    paper.updatedAt = now;
    if (reviewerEmail) paper.reviewedBy = reviewerEmail;
    saveStore(store);
    return true;
  }
  return true;
}

// 3. Registrations (Delegates)
export function isRegistrationPaid(status?: string | null): boolean {
  if (!status) return false;
  const s = status.toLowerCase();
  if (
    s.includes('unpaid') ||
    s.includes('not paid') ||
    s.includes('provisional') ||
    s.includes('pending') ||
    s.includes('hold') ||
    s.includes('reject')
  ) {
    return false;
  }
  return s.includes('confirmed') || s.includes('paid') || s.includes('approved');
}

let registrationsDiscountSchemaReady = false;

async function ensureRegistrationsDiscountSchema(sql: any) {
  if (registrationsDiscountSchemaReady) return;
  try {
    await sql`ALTER TABLE registrations ADD COLUMN IF NOT EXISTS student_id_file_name TEXT;`;
    await sql`ALTER TABLE registrations ADD COLUMN IF NOT EXISTS student_id_file_data TEXT;`;
    await sql`ALTER TABLE registrations ADD COLUMN IF NOT EXISTS discount_verification_status TEXT DEFAULT 'Not Required';`;
    await sql`ALTER TABLE registrations ADD COLUMN IF NOT EXISTS discount_verified_by TEXT;`;
    await sql`ALTER TABLE registrations ADD COLUMN IF NOT EXISTS discount_verified_at TEXT;`;
    await sql`ALTER TABLE registrations ADD COLUMN IF NOT EXISTS discount_remarks TEXT;`;
    registrationsDiscountSchemaReady = true;
  } catch (err) {
    console.warn('[DB] Error ensuring registrations discount schema:', err);
  }
}

export async function dbGetRegistrations(filters?: { status?: string | null; search?: string | null }): Promise<any[]> {
  const sql = getDb();
  if (sql) {
    try {
      await ensureRegistrationsDiscountSchema(sql);
      const rows = await sql`
        SELECT 
          id, 
          ticket_id as "ticketId", 
          full_name as "fullName", 
          gender, 
          designation, 
          organization, 
          department, 
          email, 
          mobile_number as "mobileNumber", 
          country, 
          state, 
          city, 
          address, 
          category, 
          tier_name as "tierName", 
          membership_number as "membershipNumber", 
          student_id_file_name as "studentIdFileName",
          student_id_file_data as "studentIdFileData",
          discount_verification_status as "discountVerificationStatus",
          discount_verified_by as "discountVerifiedBy",
          discount_verified_at as "discountVerifiedAt",
          discount_remarks as "discountRemarks",
          gst_number as "gstNumber", 
          base_amount as "baseAmount", 
          gst_amount as "gstAmount", 
          total_amount as "totalAmount", 
          payment_method as "paymentMethod", 
          status, 
          qr_code_url as "qrCodeUrl", 
          registration_date as "registrationDate"
        FROM registrations
        ORDER BY registration_date DESC;
      `;
      // Enforce One ID, One Pass rule: Deduplicate by email (Paid/Confirmed > Provisional > latest date)
      const seen = new Map<string, any>();
      for (const r of rows || []) {
        const key = (r.email || '').trim().toLowerCase();
        if (!key) {
          seen.set(r.ticketId || r.id, r);
          continue;
        }
        if (!seen.has(key)) {
          seen.set(key, r);
        } else {
          const existing = seen.get(key);
          const existingPaid = isRegistrationPaid(existing.status);
          const currentPaid = isRegistrationPaid(r.status);
          if (!existingPaid && currentPaid) {
            seen.set(key, r);
          }
        }
      }
      let list = Array.from(seen.values());

      if (filters?.status && filters.status !== 'all') {
        list = list.filter((r: any) => (r.status || '').toLowerCase().includes(filters.status!.toLowerCase()));
      }
      if (filters?.search) {
        const s = filters.search.toLowerCase();
        list = list.filter((r: any) =>
          (r.fullName || '').toLowerCase().includes(s) ||
          (r.email || '').toLowerCase().includes(s) ||
          (r.ticketId || '').toLowerCase().includes(s) ||
          (r.organization || '').toLowerCase().includes(s)
        );
      }
      return list;
    } catch (err) {
      console.warn('[DB] Error fetching registrations from DB:', err);
    }
  }

  const store = getStore();
  const seenStore = new Map<string, any>();
  for (const r of store.registrations || []) {
    const key = (r.email || '').trim().toLowerCase();
    if (!key) {
      seenStore.set(r.ticketId || r.id, r);
      continue;
    }
    if (!seenStore.has(key)) {
      seenStore.set(key, r);
    } else {
      const existing = seenStore.get(key);
      const existingPaid = isRegistrationPaid(existing.status);
      const currentPaid = isRegistrationPaid(r.status);
      if (!existingPaid && currentPaid) {
        seenStore.set(key, r);
      }
    }
  }
  let list = Array.from(seenStore.values());
  if (filters?.status && filters.status !== 'all') {
    list = list.filter(r => (r.status || '').toLowerCase().includes(filters.status!.toLowerCase()));
  }
  if (filters?.search) {
    const s = filters.search.toLowerCase();
    list = list.filter(r =>
      (r.fullName || '').toLowerCase().includes(s) ||
      (r.email || '').toLowerCase().includes(s) ||
      (r.ticketId || r.id || '').toLowerCase().includes(s) ||
      (r.organization || '').toLowerCase().includes(s)
    );
  }
  return list;
}

export async function dbInsertRegistration(reg: any): Promise<any> {
  const sql = getDb();
  const now = new Date().toISOString();
  const cleanEmail = (reg.email || '').trim().toLowerCase();

  if (sql) {
    try {
      await ensureRegistrationsDiscountSchema(sql);
      // Check if user with this email already has a registration pass (One ID, One Pass rule)
      if (cleanEmail) {
        const existing = await sql`
          SELECT 
            id, 
            ticket_id as "ticketId", 
            status, 
            qr_code_url as "qrCodeUrl",
            category,
            discount_verification_status as "discountVerificationStatus"
          FROM registrations
          WHERE LOWER(TRIM(email)) = ${cleanEmail}
          ORDER BY 
            CASE WHEN (LOWER(status) LIKE '%paid%' AND LOWER(status) NOT LIKE '%unpaid%') OR LOWER(status) LIKE '%confirmed%' THEN 1 ELSE 2 END,
            registration_date DESC
          LIMIT 1;
        `;

        if (existing && existing.length > 0) {
          const canonicalTicketId = existing[0].ticketId || existing[0].id;
          const canonicalId = existing[0].id || canonicalTicketId;
          const qrCodeUrl = existing[0].qrCodeUrl || `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=GUJCORR2027:${canonicalTicketId}`;
          
          const isNewPaid = isRegistrationPaid(reg.status);
          const isOldPaid = isRegistrationPaid(existing[0].status);
          const updatedStatus = isNewPaid ? (reg.status || 'Confirmed & Paid') : (isOldPaid ? existing[0].status : (reg.status || existing[0].status || 'Provisional / Unpaid (Pay Later)'));
          const sameCategory = (existing[0].category || '').toLowerCase() === (reg.category || '').toLowerCase();
          const updatedDiscountStatus =
            reg.discountVerificationStatus === 'Not Required'
              ? 'Not Required'
              : sameCategory && existing[0].discountVerificationStatus === 'Approved' && !reg.forceDiscountReverify
              ? 'Approved'
              : reg.discountVerificationStatus || existing[0].discountVerificationStatus || 'Pending Verification';

          await sql`
            UPDATE registrations
            SET
              full_name = COALESCE(${reg.fullName || null}, full_name),
              gender = COALESCE(${reg.gender || null}, gender),
              designation = COALESCE(${reg.designation || null}, designation),
              organization = COALESCE(${reg.organization || null}, organization),
              department = COALESCE(${reg.department || null}, department),
              mobile_number = COALESCE(${reg.mobileNumber || null}, mobile_number),
              country = COALESCE(${reg.country || null}, country),
              state = COALESCE(${reg.state || null}, state),
              city = COALESCE(${reg.city || null}, city),
              address = COALESCE(${reg.address || null}, address),
              category = COALESCE(${reg.category || null}, category),
              tier_name = COALESCE(${reg.tierName || null}, tier_name),
              membership_number = COALESCE(${reg.membershipNumber || null}, membership_number),
              student_id_file_name = COALESCE(${reg.studentIdFileName || null}, student_id_file_name),
              student_id_file_data = COALESCE(${reg.studentIdFileData || null}, student_id_file_data),
              discount_verification_status = ${updatedDiscountStatus},
              gst_number = COALESCE(${reg.gstNumber || null}, gst_number),
              base_amount = COALESCE(${reg.baseAmount ?? null}, base_amount),
              gst_amount = COALESCE(${reg.gstAmount ?? null}, gst_amount),
              total_amount = COALESCE(${reg.totalAmount ?? null}, total_amount),
              payment_method = COALESCE(${reg.paymentMethod || null}, payment_method),
              status = ${updatedStatus},
              updated_at = ${now}
            WHERE ticket_id = ${canonicalTicketId} OR id = ${canonicalId};
          `;

          const updatedReg = {
            ...reg,
            id: canonicalId,
            ticketId: canonicalTicketId,
            qrCodeUrl,
            status: updatedStatus,
            discountVerificationStatus: updatedDiscountStatus
          };

          try {
            const store = getStore();
            const filtered = (store.registrations || []).filter(
              item => (item.email || '').trim().toLowerCase() !== cleanEmail && item.ticketId !== canonicalTicketId && item.id !== canonicalId
            );
            filtered.unshift(updatedReg);
            store.registrations = filtered;
            saveStore(store);
          } catch (storeErr) {
            console.warn('[DB] Error updating local file store:', storeErr);
          }

          return updatedReg;
        }
      }

      const ticketId = reg.ticketId || ('GUJ27-DEL-' + Math.random().toString(36).substring(2, 8).toUpperCase());
      const id = reg.id || ticketId;
      const qrCodeUrl = reg.qrCodeUrl || `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=GUJCORR2027:${ticketId}`;

      await sql`
        INSERT INTO registrations (
          id, ticket_id, full_name, gender, designation, organization, department,
          email, mobile_number, country, state, city, address, category, tier_name,
          membership_number, student_id_file_name, student_id_file_data, discount_verification_status,
          gst_number, base_amount, gst_amount, total_amount,
          payment_method, status, qr_code_url, registration_date
        ) VALUES (
          ${id},
          ${ticketId},
          ${reg.fullName || ''},
          ${reg.gender || 'Male'},
          ${reg.designation || ''},
          ${reg.organization || ''},
          ${reg.department || ''},
          ${reg.email || ''},
          ${reg.mobileNumber || ''},
          ${reg.country || 'India'},
          ${reg.state || 'Gujarat'},
          ${reg.city || 'Vadodara'},
          ${reg.address || ''},
          ${reg.category || ''},
          ${reg.tierName || ''},
          ${reg.membershipNumber || ''},
          ${reg.studentIdFileName || ''},
          ${reg.studentIdFileData || ''},
          ${reg.discountVerificationStatus || 'Not Required'},
          ${reg.gstNumber || ''},
          ${reg.baseAmount || 0},
          ${reg.gstAmount || 0},
          ${reg.totalAmount || 0},
          ${reg.paymentMethod || 'Bank Transfer / NEFT'},
          ${reg.status || 'Provisional / Unpaid (Pay Later)'},
          ${qrCodeUrl},
          ${reg.registrationDate || now}
        )
        ON CONFLICT (ticket_id) DO NOTHING;
      `;

      const newReg = {
        ...reg,
        id,
        ticketId,
        qrCodeUrl,
        registrationDate: reg.registrationDate || now,
        status: reg.status || 'Provisional / Unpaid (Pay Later)'
      };

      try {
        const store = getStore();
        const filtered = (store.registrations || []).filter(item => item.id !== id && item.ticketId !== ticketId);
        filtered.unshift(newReg);
        store.registrations = filtered;
        saveStore(store);
      } catch (storeErr) {
        console.warn('[DB] Error updating local file store:', storeErr);
      }

      return newReg;
    } catch (err) {
      console.warn('[DB] Error inserting registration into DB:', err);
    }
  }

  // Fallback for store only
  const store = getStore();
  const existingStoreReg = cleanEmail ? (store.registrations || []).find(r => (r.email || '').trim().toLowerCase() === cleanEmail) : null;
  if (existingStoreReg) {
    const existingTicketId = existingStoreReg.ticketId || existingStoreReg.id;
    const updated = {
      ...existingStoreReg,
      ...reg,
      id: existingStoreReg.id,
      ticketId: existingTicketId
    };
    store.registrations = store.registrations.map(r => (r.ticketId === existingTicketId || r.id === existingStoreReg.id ? updated : r));
    saveStore(store);
    return updated;
  }

  const ticketId = reg.ticketId || ('GUJ27-DEL-' + Math.random().toString(36).substring(2, 8).toUpperCase());
  const id = reg.id || ticketId;
  const qrCodeUrl = reg.qrCodeUrl || `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=GUJCORR2027:${ticketId}`;
  const newReg = {
    ...reg,
    id,
    ticketId,
    qrCodeUrl,
    registrationDate: reg.registrationDate || now,
    status: reg.status || 'Provisional / Unpaid (Pay Later)'
  };
  const filtered = store.registrations.filter(item => item.id !== id && item.ticketId !== ticketId);
  filtered.unshift(newReg);
  store.registrations = filtered;
  saveStore(store);

  return newReg;
}

export async function dbUpdateRegistrationStatus(ticketId: string, status: string): Promise<boolean> {
  const sql = getDb();
  const now = new Date().toISOString();

  if (sql) {
    try {
      await sql`
        UPDATE registrations
        SET status = ${status}, updated_at = ${now}
        WHERE ticket_id = ${ticketId} OR id = ${ticketId};
      `;
    } catch (err) {
      console.warn('[DB] Error updating registration status in DB:', err);
    }
  }

  const store = getStore();
  const reg = store.registrations.find(r => r.ticketId === ticketId || r.id === ticketId);
  if (reg) {
    reg.status = status;
    saveStore(store);
  }
  return true;
}

export async function dbVerifyRegistrationDiscount(params: {
  ticketId: string;
  decision: 'Approved' | 'Rejected' | 'Pending Verification';
  verifiedBy: string;
  remarks?: string;
}): Promise<boolean> {
  const sql = getDb();
  const now = new Date().toISOString();

  if (sql) {
    try {
      await ensureRegistrationsDiscountSchema(sql);
      await sql`
        UPDATE registrations
        SET
          discount_verification_status = ${params.decision},
          discount_verified_by = ${params.verifiedBy},
          discount_verified_at = ${now},
          discount_remarks = ${params.remarks ?? null},
          updated_at = ${now}
        WHERE ticket_id = ${params.ticketId} OR id = ${params.ticketId};
      `;
    } catch (err) {
      console.warn('[DB] Error updating registration discount verification in DB:', err);
    }
  }

  const store = getStore();
  const reg = store.registrations.find(r => r.ticketId === params.ticketId || r.id === params.ticketId);
  if (reg) {
    reg.discountVerificationStatus = params.decision;
    reg.discountVerifiedBy = params.verifiedBy;
    reg.discountVerifiedAt = now;
    reg.discountRemarks = params.remarks ?? undefined;
    saveStore(store);
  }
  return true;
}

// 4. Booths
export async function dbGetBooths(): Promise<any[]> {
  const sql = getDb();
  if (sql) {
    try {
      const rows = await sql`
        SELECT 
          id, 
          booth_number as "boothNumber", 
          company_name as "companyName", 
          contact_person as "contactPerson", 
          email, 
          mobile_number as "mobileNumber", 
          booth_size as "boothSize", 
          base_price as "basePrice", 
          gst_amount as "gstAmount", 
          total_price as "totalPrice", 
          status, 
          booked_at as "bookedAt"
        FROM booths
        ORDER BY booth_number ASC;
      `;
      if (rows && rows.length > 0) return rows;
    } catch (err) {
      console.warn('[DB] Error fetching booths from DB:', err);
    }
  }
  return getStore().booths;
}

export async function dbUpdateBooth(boothNumber: string, data: any): Promise<boolean> {
  const sql = getDb();
  const now = new Date().toISOString();

  if (sql) {
    try {
      await sql`
        UPDATE booths
        SET 
          status = COALESCE(${data.status ?? null}, status),
          company_name = COALESCE(${data.companyName ?? null}, company_name),
          contact_person = COALESCE(${data.contactPerson ?? null}, contact_person),
          email = COALESCE(${data.email ?? null}, email),
          mobile_number = COALESCE(${data.mobileNumber ?? null}, mobile_number),
          booked_at = CASE WHEN ${data.status} = 'Booked' THEN NOW() ELSE booked_at END
        WHERE booth_number = ${boothNumber};
      `;
    } catch (err) {
      console.warn('[DB] Error updating booth in DB:', err);
    }
  }

  const store = getStore();
  const booth = store.booths.find(b => b.boothNumber === boothNumber);
  if (booth) {
    Object.assign(booth, data);
    saveStore(store);
  }
  return true;
}

// 5. CMS Content
export async function dbGetCmsContent(): Promise<Record<string, any>> {
  const sql = getDb();
  if (sql) {
    try {
      const rows = await sql`SELECT section_key, data FROM cms_content;`;
      if (rows && rows.length > 0) {
        const contentObj: Record<string, any> = {};
        for (const row of rows) {
          contentObj[row.section_key] = row.data;
        }
        return contentObj;
      }
    } catch (err) {
      console.warn('[DB] Error fetching CMS content from DB:', err);
    }
  }
  return getStore().content;
}

export async function dbSaveCmsContent(sectionKey: string, data: any, updatedBy: string = 'admin@gujcorr.org'): Promise<boolean> {
  const sql = getDb();
  if (sql) {
    try {
      await sql`
        INSERT INTO cms_content (section_key, data, updated_by, updated_at)
        VALUES (${sectionKey}, ${JSON.stringify(data)}, ${updatedBy}, NOW())
        ON CONFLICT (section_key) DO UPDATE SET data = EXCLUDED.data, updated_by = EXCLUDED.updated_by, updated_at = NOW();
      `;
    } catch (err) {
      console.warn('[DB] Error saving CMS content to DB:', err);
    }
  }

  const store = getStore();
  store.content[sectionKey] = data;
  saveStore(store);
  return true;
}

// 6. Audit Logs
export async function dbGetAuditLogs(limit: number = 50): Promise<any[]> {
  const sql = getDb();
  if (sql) {
    try {
      const rows = await sql`
        SELECT 
          id, 
          user_id as "userId", 
          user_email as "userEmail", 
          action, 
          resource_type as "resourceType", 
          resource_id as "resourceId", 
          details, 
          ip_address as "ipAddress", 
          status, 
          created_at as "createdAt"
        FROM audit_logs
        ORDER BY created_at DESC
        LIMIT ${limit};
      `;
      if (rows && rows.length > 0) return rows;
    } catch (err) {
      console.warn('[DB] Error fetching audit logs from DB:', err);
    }
  }
  return getStore().auditLogs.slice(0, limit);
}

export async function dbAppendAuditLog(entry: {
  userId: string;
  userEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  details: string;
  ipAddress?: string;
  status?: 'Success' | 'Failed';
}): Promise<void> {
  const sql = getDb();
  const id = 'aud-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6);
  const now = new Date().toISOString();

  if (sql) {
    try {
      await sql`
        INSERT INTO audit_logs (id, user_id, user_email, action, resource_type, resource_id, details, ip_address, status, created_at)
        VALUES (
          ${id},
          ${entry.userId},
          ${entry.userEmail},
          ${entry.action},
          ${entry.resourceType},
          ${entry.resourceId},
          ${entry.details},
          ${entry.ipAddress || '127.0.0.1'},
          ${entry.status || 'Success'},
          ${now}
        )
        ON CONFLICT (id) DO NOTHING;
      `;
    } catch (err) {
      console.warn('[DB] Error appending audit log to DB:', err);
    }
  }
}

// 7. Users management
export async function dbInsertUser(u: any): Promise<any> {
  const sql = getDb();
  const id = u.id || ('usr-' + Math.random().toString(36).substring(2, 9));
  const now = new Date().toISOString();

  if (sql) {
    try {
      await sql`
        INSERT INTO users (
          id, email, username, full_name, role, password_hash, status, created_at, updated_at
        ) VALUES (
          ${id},
          ${u.email},
          ${u.username || u.email.split('@')[0]},
          ${u.fullName},
          ${u.role},
          ${u.passwordHash},
          ${u.status || 'Active'},
          ${now},
          ${now}
        )
        ON CONFLICT (email) DO NOTHING;
      `;
    } catch (err) {
      console.warn('[DB] Error inserting user into DB:', err);
    }
  }

  const store = getStore();
  const newUser = {
    id,
    email: u.email,
    username: u.username || u.email.split('@')[0],
    fullName: u.fullName,
    role: u.role,
    passwordHash: u.passwordHash,
    status: (u.status || 'Active') as 'Active' | 'Disabled',
    createdAt: now,
    lastLogin: undefined
  };
  store.users.push(newUser);
  saveStore(store);
  return newUser;
}

export async function dbUpdateUserStatus(userId: string, status: string): Promise<boolean> {
  const sql = getDb();
  const now = new Date().toISOString();

  if (sql) {
    try {
      await sql`
        UPDATE users
        SET status = ${status}, updated_at = ${now}
        WHERE id = ${userId};
      `;
    } catch (err) {
      console.warn('[DB] Error updating user status in DB:', err);
    }
  }

  const store = getStore();
  const target = store.users.find(u => u.id === userId);
  if (target) {
    target.status = status as 'Active' | 'Disabled';
    saveStore(store);
  }
  return true;
}

// 8. Inquiries
export async function dbGetInquiries(filters?: { status?: string | null; search?: string | null }): Promise<any[]> {
  const sql = getDb();
  if (sql) {
    try {
      const rows = await sql`
        SELECT 
          id, 
          name, 
          email, 
          mobile_number as "mobileNumber", 
          organization, 
          subject, 
          message, 
          status, 
          internal_notes as "internalNotes", 
          assigned_to as "assignedTo", 
          created_at as "createdAt",
          updated_at as "updatedAt"
        FROM inquiries
        ORDER BY created_at DESC;
      `;
      let list = rows || [];
      if (filters?.status && filters.status !== 'all') {
        list = list.filter((i: any) => (i.status || '').toLowerCase() === filters.status!.toLowerCase());
      }
      if (filters?.search) {
        const s = filters.search.toLowerCase();
        list = list.filter((i: any) =>
          (i.name || '').toLowerCase().includes(s) ||
          (i.email || '').toLowerCase().includes(s) ||
          (i.subject || '').toLowerCase().includes(s) ||
          (i.organization || '').toLowerCase().includes(s) ||
          (i.message || '').toLowerCase().includes(s)
        );
      }
      return list;
    } catch (err) {
      console.warn('[DB] Error fetching inquiries from DB:', err);
    }
  }

  const store = getStore();
  let list = [...store.inquiries];
  if (filters?.status && filters.status !== 'all') {
    list = list.filter(i => (i.status || '').toLowerCase() === filters.status!.toLowerCase());
  }
  if (filters?.search) {
    const s = filters.search.toLowerCase();
    list = list.filter(i =>
      (i.name || '').toLowerCase().includes(s) ||
      (i.email || '').toLowerCase().includes(s) ||
      (i.subject || '').toLowerCase().includes(s) ||
      (i.organization || '').toLowerCase().includes(s) ||
      (i.message || '').toLowerCase().includes(s)
    );
  }
  return list;
}

export async function dbInsertInquiry(inq: any): Promise<any> {
  const sql = getDb();
  const id = inq.id || ('inq-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6));
  const now = new Date().toISOString();

  if (sql) {
    try {
      await sql`
        INSERT INTO inquiries (
          id, name, email, mobile_number, organization, subject, message, status, created_at, updated_at
        ) VALUES (
          ${id},
          ${inq.name || ''},
          ${inq.email || ''},
          ${inq.mobileNumber || ''},
          ${inq.organization || ''},
          ${inq.subject || ''},
          ${inq.message || ''},
          ${inq.status || 'Unread'},
          ${now},
          ${now}
        )
        ON CONFLICT (id) DO NOTHING;
      `;
    } catch (err) {
      console.warn('[DB] Error inserting inquiry into DB:', err);
    }
  }

  const store = getStore();
  const newInq = {
    ...inq,
    id,
    status: inq.status || 'Unread',
    createdAt: inq.createdAt || now
  };
  store.inquiries.unshift(newInq);
  saveStore(store);
  return newInq;
}

export async function dbUpdateInquiry(id: string, data: { status?: string; internalNotes?: string; assignedTo?: string }): Promise<boolean> {
  const sql = getDb();
  const now = new Date().toISOString();

  if (sql) {
    try {
      await sql`
        UPDATE inquiries
        SET 
          status = COALESCE(${data.status ?? null}, status),
          internal_notes = COALESCE(${data.internalNotes ?? null}, internal_notes),
          assigned_to = COALESCE(${data.assignedTo ?? null}, assigned_to),
          updated_at = ${now}
        WHERE id = ${id};
      `;
    } catch (err) {
      console.warn('[DB] Error updating inquiry in DB:', err);
    }
  }

  const store = getStore();
  const inq = store.inquiries.find(i => i.id === id);
  if (inq) {
    if (data.status !== undefined) inq.status = data.status;
    if (data.internalNotes !== undefined) inq.internalNotes = data.internalNotes;
    if (data.assignedTo !== undefined) inq.assignedTo = data.assignedTo;
    inq.updatedAt = now;
    saveStore(store);
  }
  return true;
}

// 9. Payments & Manual UPI / Google Form Verification
let paymentsSchemaReady = false;

async function ensurePaymentsSchema(sql: any): Promise<void> {
  if (!sql || paymentsSchemaReady) return;
  try {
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
    paymentsSchemaReady = true;
  } catch (err) {
    console.warn('[DB] Error ensuring payments schema:', err);
  }
}

export async function dbGetPayments(filters?: { email?: string | null; status?: string | null; search?: string | null }): Promise<any[]> {
  const sql = getDb();
  if (sql) {
    try {
      await ensurePaymentsSchema(sql);
      const rows = await sql`
        SELECT
          id,
          user_id as "userId",
          ticket_id as "ticketId",
          full_name as "fullName",
          email,
          mobile_number as "mobileNumber",
          organization,
          category_id as "categoryId",
          category_name as "categoryName",
          CAST(base_amount AS DOUBLE PRECISION) as "baseAmount",
          CAST(gst_amount AS DOUBLE PRECISION) as "gstAmount",
          CAST(amount_paid AS DOUBLE PRECISION) as "amountPaid",
          payment_method as "paymentMethod",
          transaction_id as "transactionId",
          payment_date as "paymentDate",
          screenshot_data as "screenshotData",
          screenshot_name as "screenshotName",
          google_form_submitted as "googleFormSubmitted",
          payment_status as "paymentStatus",
          registration_status as "registrationStatus",
          admin_remarks as "adminRemarks",
          verified_by as "verifiedBy",
          verified_at as "verifiedAt",
          submitted_at as "submittedAt",
          updated_at as "updatedAt"
        FROM payments
        ORDER BY updated_at DESC;
      `;
      let list = rows || [];
      if (filters?.email) {
        const cleanEmail = filters.email.trim().toLowerCase();
        list = list.filter((p: any) => (p.email || '').trim().toLowerCase() === cleanEmail);
      }
      if (filters?.status && filters.status !== 'all') {
        const st = filters.status.toLowerCase();
        list = list.filter((p: any) => (p.paymentStatus || '').toLowerCase() === st);
      }
      if (filters?.search) {
        const q = filters.search.toLowerCase();
        list = list.filter((p: any) =>
          (p.fullName || '').toLowerCase().includes(q) ||
          (p.email || '').toLowerCase().includes(q) ||
          (p.transactionId || '').toLowerCase().includes(q) ||
          (p.organization || '').toLowerCase().includes(q) ||
          (p.ticketId || '').toLowerCase().includes(q) ||
          (p.id || '').toLowerCase().includes(q)
        );
      }
      return list;
    } catch (err) {
      console.warn('[DB] Error fetching payments from DB, falling back to local store:', err);
    }
  }

  const store = getStore();
  let list = [...(store.payments || [])];
  if (filters?.email) {
    const cleanEmail = filters.email.trim().toLowerCase();
    list = list.filter((p: any) => (p.email || '').trim().toLowerCase() === cleanEmail);
  }
  if (filters?.status && filters.status !== 'all') {
    const st = filters.status.toLowerCase();
    list = list.filter((p: any) => (p.paymentStatus || '').toLowerCase() === st);
  }
  if (filters?.search) {
    const q = filters.search.toLowerCase();
    list = list.filter((p: any) =>
      (p.fullName || '').toLowerCase().includes(q) ||
      (p.email || '').toLowerCase().includes(q) ||
      (p.transactionId || '').toLowerCase().includes(q) ||
      (p.organization || '').toLowerCase().includes(q) ||
      (p.ticketId || '').toLowerCase().includes(q) ||
      (p.id || '').toLowerCase().includes(q)
    );
  }
  return list.sort((a, b) => new Date(b.updatedAt || b.submittedAt || 0).getTime() - new Date(a.updatedAt || a.submittedAt || 0).getTime());
}

export async function dbGetPaymentById(paymentId: string): Promise<any | null> {
  const all = await dbGetPayments();
  return all.find((p: any) => p.id === paymentId) || null;
}

export async function dbUpsertPaymentSubmission(input: any): Promise<any> {
  const sql = getDb();
  const now = new Date().toISOString();
  const cleanEmail = (input.email || '').trim().toLowerCase();

  // Ensure a linked registration exists or is updated cleanly to Pending Verification
  let linkedTicketId = input.ticketId || '';
  const existingRegs = await dbGetRegistrations();
  const matchedReg = existingRegs.find((r: any) => (r.email || '').trim().toLowerCase() === cleanEmail);

  if (matchedReg) {
    linkedTicketId = matchedReg.ticketId || matchedReg.id;
  }

  // Upsert payment record (one active payment record per email unless new submission replaces rejected/not paid)
  const existingPayments = await dbGetPayments({ email: cleanEmail });
  const existingPayment = existingPayments[0] || null;
  const paymentId = existingPayment?.id || ('PAY-' + Math.random().toString(36).substring(2, 8).toUpperCase());

  // Never overwrite an already Approved payment
  if (existingPayment && existingPayment.paymentStatus === 'Approved') {
    return existingPayment;
  }

  // Update or create linked registration in registrations table as Pending Verification
  const savedReg = await dbInsertRegistration({
    ticketId: linkedTicketId || undefined,
    fullName: input.fullName,
    email: cleanEmail,
    mobileNumber: input.mobileNumber,
    organization: input.organization,
    category: input.categoryName,
    tierName: input.categoryName,
    baseAmount: input.baseAmount,
    gstAmount: input.gstAmount,
    totalAmount: input.amountPaid,
    paymentMethod: input.paymentMethod,
    status: 'Pending Verification'
  });
  linkedTicketId = savedReg?.ticketId || savedReg?.id || linkedTicketId;

  const record = {
    id: paymentId,
    userId: input.userId || null,
    ticketId: linkedTicketId || null,
    fullName: input.fullName,
    email: cleanEmail,
    mobileNumber: input.mobileNumber,
    organization: input.organization,
    categoryId: input.categoryId,
    categoryName: input.categoryName,
    baseAmount: Number(input.baseAmount),
    gstAmount: Number(input.gstAmount),
    amountPaid: Number(input.amountPaid),
    paymentMethod: input.paymentMethod,
    transactionId: input.transactionId,
    paymentDate: input.paymentDate,
    screenshotData: input.screenshotData || existingPayment?.screenshotData || null,
    screenshotName: input.screenshotName || existingPayment?.screenshotName || null,
    googleFormSubmitted: Boolean(input.googleFormSubmitted),
    paymentStatus: 'Pending Verification',
    registrationStatus: 'Pending Verification',
    adminRemarks: null,
    verifiedBy: null,
    verifiedAt: null,
    submittedAt: existingPayment?.submittedAt || now,
    updatedAt: now
  };

  if (sql) {
    try {
      await ensurePaymentsSchema(sql);
      await sql`
        INSERT INTO payments (
          id, user_id, ticket_id, full_name, email, mobile_number, organization,
          category_id, category_name, base_amount, gst_amount, amount_paid,
          payment_method, transaction_id, payment_date, screenshot_data, screenshot_name,
          google_form_submitted, payment_status, registration_status,
          admin_remarks, verified_by, verified_at, submitted_at, updated_at
        ) VALUES (
          ${record.id}, ${record.userId}, ${record.ticketId}, ${record.fullName}, ${record.email},
          ${record.mobileNumber}, ${record.organization}, ${record.categoryId}, ${record.categoryName},
          ${record.baseAmount}, ${record.gstAmount}, ${record.amountPaid}, ${record.paymentMethod},
          ${record.transactionId}, ${record.paymentDate}, ${record.screenshotData}, ${record.screenshotName},
          ${record.googleFormSubmitted}, ${record.paymentStatus}, ${record.registrationStatus},
          ${record.adminRemarks}, ${record.verifiedBy}, ${record.verifiedAt}, ${record.submittedAt}, ${record.updatedAt}
        )
        ON CONFLICT (id) DO UPDATE SET
          user_id = EXCLUDED.user_id,
          ticket_id = EXCLUDED.ticket_id,
          full_name = EXCLUDED.full_name,
          mobile_number = EXCLUDED.mobile_number,
          organization = EXCLUDED.organization,
          category_id = EXCLUDED.category_id,
          category_name = EXCLUDED.category_name,
          base_amount = EXCLUDED.base_amount,
          gst_amount = EXCLUDED.gst_amount,
          amount_paid = EXCLUDED.amount_paid,
          payment_method = EXCLUDED.payment_method,
          transaction_id = EXCLUDED.transaction_id,
          payment_date = EXCLUDED.payment_date,
          screenshot_data = COALESCE(EXCLUDED.screenshot_data, payments.screenshot_data),
          screenshot_name = COALESCE(EXCLUDED.screenshot_name, payments.screenshot_name),
          google_form_submitted = EXCLUDED.google_form_submitted,
          payment_status = 'Pending Verification',
          registration_status = 'Pending Verification',
          admin_remarks = NULL,
          verified_by = NULL,
          verified_at = NULL,
          updated_at = EXCLUDED.updated_at;
      `;
    } catch (err) {
      console.warn('[DB] Error saving payment to DB:', err);
    }
  }

  try {
    const store = getStore();
    store.payments = (store.payments || []).filter((p: any) => p.id !== record.id && (p.email || '').trim().toLowerCase() !== cleanEmail);
    store.payments.unshift(record);
    saveStore(store);
  } catch (storeErr) {
    console.warn('[DB] Error updating local store payments:', storeErr);
  }

  return record;
}

export async function dbVerifyPaymentDecision(params: {
  paymentId: string;
  paymentStatus: 'Approved' | 'Rejected' | 'Pending Verification' | 'Not Paid';
  adminRemarks?: string;
  verifiedBy: string;
}): Promise<{ payment: any | null; registrationStatus: string }> {
  const sql = getDb();
  const now = new Date().toISOString();
  const registrationStatus =
    params.paymentStatus === 'Approved'
      ? 'Confirmed'
      : params.paymentStatus === 'Rejected'
      ? 'Rejected'
      : params.paymentStatus === 'Pending Verification'
      ? 'Pending Verification'
      : 'Not Paid';

  const existing = await dbGetPaymentById(params.paymentId);
  if (!existing) {
    return { payment: null, registrationStatus };
  }

  if (sql) {
    try {
      await ensurePaymentsSchema(sql);
      await sql`
        UPDATE payments
        SET
          payment_status = ${params.paymentStatus},
          registration_status = ${registrationStatus},
          admin_remarks = ${params.adminRemarks ?? null},
          verified_by = ${params.verifiedBy},
          verified_at = ${now},
          updated_at = ${now}
        WHERE id = ${params.paymentId};
      `;
    } catch (err) {
      console.warn('[DB] Error updating payment decision in DB:', err);
    }
  }

  // Update linked delegate registration status
  if (existing.ticketId) {
    await dbUpdateRegistrationStatus(existing.ticketId, registrationStatus);
  } else if (existing.email) {
    const regs = await dbGetRegistrations();
    const matched = regs.find((r: any) => (r.email || '').trim().toLowerCase() === existing.email.trim().toLowerCase());
    if (matched) {
      await dbUpdateRegistrationStatus(matched.ticketId || matched.id, registrationStatus);
    }
  }

  const updated = {
    ...existing,
    paymentStatus: params.paymentStatus,
    registrationStatus,
    adminRemarks: params.adminRemarks ?? existing.adminRemarks ?? null,
    verifiedBy: params.verifiedBy,
    verifiedAt: now,
    updatedAt: now
  };

  try {
    const store = getStore();
    store.payments = (store.payments || []).map((p: any) => (p.id === params.paymentId ? updated : p));
    saveStore(store);
  } catch (storeErr) {
    console.warn('[DB] Error updating payment decision in local store:', storeErr);
  }

  return { payment: updated, registrationStatus };
}

