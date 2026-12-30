import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest, hasCapability } from '@/lib/server/auth';
import {
  dbGetPayments,
  dbGetRegistrations,
  dbVerifyPaymentDecision,
  dbUpsertPaymentSubmission,
  dbAppendAuditLog
} from '@/lib/server/db';
import { REGISTRATION_TIERS } from '@/data/conference';
import {
  sendMail,
  getPaymentSuccessEmailHtml,
  getPaymentRejectedEmailHtml
} from '@/lib/mailer';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function isAuthorizedForPayments(request: NextRequest) {
  const session = getSessionFromRequest(request);
  if (!session) return null;
  if (!hasCapability(session.role, 'manage_registrations') && !hasCapability(session.role, 'manage_finance')) {
    return null;
  }
  return session;
}

export async function GET(request: NextRequest) {
  try {
    const session = isAuthorizedForPayments(request);
    if (!session) {
      return NextResponse.json(
        { success: false, message: 'Access denied: Authorized admin or finance session required.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const search = searchParams.get('search');

    const [payments, allRegs] = await Promise.all([
      dbGetPayments({ status, search }),
      dbGetRegistrations()
    ]);
    const allPayments = status || search ? await dbGetPayments() : payments;

    const regByEmail = new Map<string, any>();
    for (const r of allRegs) {
      const k = (r.email || '').trim().toLowerCase();
      if (k && !regByEmail.has(k)) regByEmail.set(k, r);
    }

    const enrichedPayments = payments.map((p: any) => {
      const reg = regByEmail.get((p.email || '').trim().toLowerCase());
      return {
        ...p,
        linkedTicketId: reg?.ticketId || reg?.id || p.ticketId || '',
        membershipNumber: reg?.membershipNumber || '',
        studentIdFileName: reg?.studentIdFileName || '',
        studentIdFileData: reg?.studentIdFileData || '',
        discountVerificationStatus: reg?.discountVerificationStatus || 'Not Required'
      };
    });

    const summary = {
      total: allPayments.length,
      pendingVerification: allPayments.filter(p => p.paymentStatus === 'Pending Verification').length,
      approved: allPayments.filter(p => p.paymentStatus === 'Approved').length,
      rejected: allPayments.filter(p => p.paymentStatus === 'Rejected').length,
      verifiedRevenue: allPayments
        .filter(p => p.paymentStatus === 'Approved')
        .reduce((sum, p) => sum + (Number(p.amountPaid) || 0), 0),
      pendingRevenue: allPayments
        .filter(p => p.paymentStatus === 'Pending Verification')
        .reduce((sum, p) => sum + (Number(p.amountPaid) || 0), 0)
    };

    return NextResponse.json(
      { success: true, data: enrichedPayments, summary },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          Pragma: 'no-cache',
          Expires: '0'
        }
      }
    );
  } catch (err: unknown) {
    console.error('[API/ADMIN/PAYMENTS GET] Error:', err);
    return NextResponse.json(
      { success: false, message: 'Failed fetching payment submissions.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = isAuthorizedForPayments(request);
    if (!session) {
      return NextResponse.json(
        { success: false, message: 'Access denied: Authorized admin or finance session required.' },
        { status: 403 }
      );
    }

    const body = await request.json();
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';

    // Optional CSV import of exported Google Form responses
    if (body.action === 'import_csv_rows' && Array.isArray(body.rows)) {
      let imported = 0;
      let skipped = 0;

      for (const row of body.rows) {
        const email = (row.email || '').trim().toLowerCase();
        const fullName = (row.fullName || '').trim();
        const txnId = (row.transactionId || '').trim();
        if (!email || !email.includes('@') || !txnId) {
          skipped++;
          continue;
        }

        const existing = await dbGetPayments({ email });
        if (existing[0]?.paymentStatus === 'Approved') {
          skipped++;
          continue;
        }

        const catText = (row.category || '').toLowerCase();
        const matchedTier =
          REGISTRATION_TIERS.find(t => t.name.toLowerCase() === catText || t.id === row.category) ||
          (catText.includes('student')
            ? REGISTRATION_TIERS[2]
            : catText.includes('non')
            ? REGISTRATION_TIERS[1]
            : REGISTRATION_TIERS[0]);

        await dbUpsertPaymentSubmission({
          fullName: fullName || email.split('@')[0],
          email,
          mobileNumber: (row.mobileNumber || '').trim() || 'Provided in Google Form',
          organization: (row.organization || '').trim() || 'Provided in Google Form',
          categoryId: matchedTier.id,
          categoryName: matchedTier.name,
          baseAmount: matchedTier.basePrice,
          gstAmount: matchedTier.gstAmount,
          amountPaid: matchedTier.totalPrice,
          paymentMethod: (row.paymentMethod || '').trim() || 'UPI / QR Code',
          transactionId: txnId.toUpperCase(),
          paymentDate: (row.paymentDate || '').trim() || new Date().toISOString().split('T')[0],
          screenshotData: null,
          screenshotName: row.screenshotUrl ? `Google Form Link: ${row.screenshotUrl}` : 'Uploaded in Google Form',
          googleFormSubmitted: true
        });
        imported++;
      }

      await dbAppendAuditLog({
        userId: session.userId,
        userEmail: session.email,
        action: 'IMPORT_GOOGLE_SHEET_PAYMENTS',
        resourceType: 'Payment',
        resourceId: 'CSV_BATCH',
        details: `Imported ${imported} Google Form payment rows for verification (${skipped} skipped).`,
        ipAddress: ip,
        status: 'Success'
      });

      return NextResponse.json({
        success: true,
        message: `Imported ${imported} payment entries as Pending Verification (${skipped} skipped).`
      });
    }

    const { paymentId, decision, adminRemarks } = body;
    const validDecisions = ['Approved', 'Rejected', 'Pending Verification', 'Not Paid'];

    if (!paymentId || !validDecisions.includes(decision)) {
      return NextResponse.json(
        { success: false, message: 'paymentId and valid decision (Approved, Rejected, Pending Verification, Not Paid) are required.' },
        { status: 400 }
      );
    }

    if (decision === 'Approved') {
      const allPaymentsList = await dbGetPayments();
      const targetPay = allPaymentsList.find((p: any) => p.id === paymentId);
      if (targetPay) {
        const regs = await dbGetRegistrations();
        const linkedReg = regs.find((r: any) =>
          (targetPay.ticketId && r.ticketId === targetPay.ticketId) ||
          (r.email || '').trim().toLowerCase() === (targetPay.email || '').trim().toLowerCase()
        );
        const catLower = (targetPay.categoryName || linkedReg?.category || '').toLowerCase();
        const isDiscounted = (catLower.includes('member') && !catLower.includes('non-')) || catLower.includes('student');
        if (isDiscounted && linkedReg && linkedReg.discountVerificationStatus !== 'Approved') {
          return NextResponse.json(
            {
              success: false,
              message: `Cannot approve discounted payment yet: Membership Number / Student ID is currently "${linkedReg.discountVerificationStatus || 'Pending Verification'}". Please verify and approve the discount proof in the Delegates or Payments tab first.`
            },
            { status: 400 }
          );
        }
      }
    }

    const result = await dbVerifyPaymentDecision({
      paymentId,
      paymentStatus: decision,
      adminRemarks: typeof adminRemarks === 'string' ? adminRemarks.trim() : undefined,
      verifiedBy: session.email
    });

    if (!result.payment) {
      return NextResponse.json(
        { success: false, message: 'Payment record not found.' },
        { status: 404 }
      );
    }

    const actionName =
      decision === 'Approved'
        ? 'APPROVE_PAYMENT'
        : decision === 'Rejected'
        ? 'REJECT_PAYMENT'
        : 'UPDATE_PAYMENT_STATUS';

    await dbAppendAuditLog({
      userId: session.userId,
      userEmail: session.email,
      action: actionName,
      resourceType: 'Payment',
      resourceId: paymentId,
      details: `Payment ${paymentId} (${result.payment.email}, UTR: ${result.payment.transactionId}) set to "${decision}". Registration status: "${result.registrationStatus}".${adminRemarks ? ` Remarks: ${adminRemarks}` : ''}`,
      ipAddress: ip,
      status: 'Success'
    });

    // Notify delegate on Approved or Rejected decision
    if (result.payment.email && result.payment.email.includes('@')) {
      if (decision === 'Approved') {
        sendMail({
          to: result.payment.email,
          subject: `[CONFIRMED] GUJCORR 2027 Payment Verified & Registration Confirmed - ${result.payment.ticketId || result.payment.id}`,
          html: getPaymentSuccessEmailHtml({
            ticketId: result.payment.ticketId || result.payment.id,
            fullName: result.payment.fullName,
            email: result.payment.email,
            category: result.payment.categoryName,
            amount: result.payment.amountPaid,
            transactionRef: result.payment.transactionId,
            paymentMethod: result.payment.paymentMethod
          })
        }).catch(err => console.warn('[API/ADMIN/PAYMENTS] Approval email warning:', err));
      } else if (decision === 'Rejected') {
        sendMail({
          to: result.payment.email,
          subject: `[ACTION REQUIRED] GUJCORR 2027 Payment Verification Update - ${result.payment.id}`,
          html: getPaymentRejectedEmailHtml({
            ticketId: result.payment.ticketId || result.payment.id,
            fullName: result.payment.fullName,
            email: result.payment.email,
            category: result.payment.categoryName,
            amount: result.payment.amountPaid,
            transactionRef: result.payment.transactionId,
            reason: adminRemarks
          })
        }).catch(err => console.warn('[API/ADMIN/PAYMENTS] Rejection email warning:', err));
      }
    }

    return NextResponse.json({
      success: true,
      data: result.payment,
      message: `Payment #${paymentId} marked as "${decision}". Registration status is now "${result.registrationStatus}".`
    });
  } catch (err: unknown) {
    console.error('[API/ADMIN/PAYMENTS POST] Error:', err);
    return NextResponse.json(
      { success: false, message: 'Failed updating payment verification decision.' },
      { status: 500 }
    );
  }
}
