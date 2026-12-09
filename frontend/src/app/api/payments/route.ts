import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/server/auth';
import {
  dbGetPayments,
  dbGetRegistrations,
  dbUpsertPaymentSubmission,
  dbAppendAuditLog,
  isRegistrationPaid
} from '@/lib/server/db';
import { REGISTRATION_TIERS } from '@/data/conference';
import { sendMail, getPaymentPendingEmailHtml } from '@/lib/mailer';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: NextRequest) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json(
        { success: false, message: 'Authentication required to access payment records.' },
        { status: 401 }
      );
    }

    const cleanEmail = session.email.trim().toLowerCase();
    const [payments, allRegs] = await Promise.all([
      dbGetPayments({ email: cleanEmail }),
      dbGetRegistrations()
    ]);

    const userReg = allRegs.find((r: { email?: string; ticketId?: string; id?: string; category?: string; organization?: string; mobileNumber?: string; status?: string; totalAmount?: number }) => (r.email || '').trim().toLowerCase() === cleanEmail) || null;
    const latestPayment = payments[0] || null;

    let derivedPaymentStatus: 'Not Paid' | 'Pending Verification' | 'Approved' | 'Rejected' = 'Not Paid';
    let derivedRegStatus = 'Not Paid';

    if (latestPayment) {
      derivedPaymentStatus = latestPayment.paymentStatus || 'Pending Verification';
      derivedRegStatus =
        derivedPaymentStatus === 'Approved'
          ? 'Confirmed'
          : derivedPaymentStatus === 'Rejected'
          ? 'Rejected'
          : derivedPaymentStatus === 'Pending Verification'
          ? 'Pending Verification'
          : 'Not Paid';
    } else if (userReg) {
      if (isRegistrationPaid(userReg.status)) {
        derivedPaymentStatus = 'Approved';
        derivedRegStatus = 'Confirmed';
      } else if ((userReg.status || '').toLowerCase().includes('pending verification')) {
        derivedPaymentStatus = 'Pending Verification';
        derivedRegStatus = 'Pending Verification';
      } else if ((userReg.status || '').toLowerCase().includes('reject')) {
        derivedPaymentStatus = 'Rejected';
        derivedRegStatus = 'Rejected';
      }
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          user: {
            id: session.userId,
            fullName: session.fullName,
            email: session.email,
            role: session.role
          },
          registration: userReg
            ? {
                ticketId: userReg.ticketId || userReg.id,
                category: userReg.category,
                organization: userReg.organization,
                mobileNumber: userReg.mobileNumber,
                status: derivedRegStatus,
                totalAmount: userReg.totalAmount
              }
            : null,
          payment: latestPayment,
          paymentStatus: derivedPaymentStatus,
          registrationStatus: derivedRegStatus
        }
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          Pragma: 'no-cache',
          Expires: '0'
        }
      }
    );
  } catch (err: unknown) {
    console.error('[API/PAYMENTS GET] Error:', err);
    return NextResponse.json(
      { success: false, message: 'Failed retrieving payment details.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json(
        { success: false, message: 'Authentication required to submit payment details.' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const {
      categoryId,
      mobileNumber,
      organization,
      paymentMethod,
      transactionId,
      paymentDate,
      screenshotData,
      screenshotName,
      googleFormSubmitted
    } = body;

    // 1. Validate compulsory Google Form confirmation
    if (googleFormSubmitted !== true) {
      return NextResponse.json(
        {
          success: false,
          message: 'Please submit the official Google Form with your payment details and screenshot before confirming.'
        },
        { status: 400 }
      );
    }

    // 2. Validate registration category against canonical pricing table (never trust client fee)
    const tier = REGISTRATION_TIERS.find(t => t.id === categoryId || t.name === categoryId);
    if (!tier) {
      return NextResponse.json(
        { success: false, message: 'Invalid registration category selected.' },
        { status: 400 }
      );
    }

    // 3. Validate mandatory fields
    const cleanMobile = typeof mobileNumber === 'string' ? mobileNumber.trim() : '';
    const cleanOrg = typeof organization === 'string' ? organization.trim() : '';
    const cleanTxn = typeof transactionId === 'string' ? transactionId.trim() : '';
    const cleanDate = typeof paymentDate === 'string' ? paymentDate.trim() : '';
    const allowedMethods = ['UPI / QR Code', 'Bank Transfer (NEFT / RTGS / IMPS)'];
    const cleanMethod = allowedMethods.includes(paymentMethod) ? paymentMethod : '';

    if (!cleanMobile || cleanMobile.replace(/\D/g, '').length < 7) {
      return NextResponse.json(
        { success: false, message: 'Please enter a valid mobile number.' },
        { status: 400 }
      );
    }
    if (!cleanOrg || cleanOrg.length < 2) {
      return NextResponse.json(
        { success: false, message: 'Please enter your organization / institution name.' },
        { status: 400 }
      );
    }
    if (!cleanMethod) {
      return NextResponse.json(
        { success: false, message: 'Please select a valid payment method (UPI / QR Code or Bank Transfer).' },
        { status: 400 }
      );
    }
    if (!cleanTxn || cleanTxn.length < 6 || cleanTxn.length > 64 || !/^[A-Za-z0-9\-_/.]+$/.test(cleanTxn)) {
      return NextResponse.json(
        { success: false, message: 'Please enter a valid Transaction ID / UTR Number (6–64 characters).' },
        { status: 400 }
      );
    }
    if (!cleanDate || !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      return NextResponse.json(
        { success: false, message: 'Please select a valid payment date.' },
        { status: 400 }
      );
    }

    // 4. Validate screenshot data URL if provided (max ~6MB base64)
    let safeScreenshotData: string | null = null;
    let safeScreenshotName: string | null = null;
    if (screenshotData && typeof screenshotData === 'string') {
      const validMime = /^data:(image\/(png|jpeg|jpg|webp)|application\/pdf);base64,/i.test(screenshotData);
      if (!validMime) {
        return NextResponse.json(
          { success: false, message: 'Payment screenshot must be PNG, JPG, WEBP, or PDF.' },
          { status: 400 }
        );
      }
      if (screenshotData.length > 7_500_000) {
        return NextResponse.json(
          { success: false, message: 'Payment screenshot exceeds the 5 MB limit.' },
          { status: 400 }
        );
      }
      safeScreenshotData = screenshotData;
      safeScreenshotName = typeof screenshotName === 'string' ? screenshotName.slice(0, 120) : 'payment-proof';
    }

    // 5. Prevent duplicate overwrite if already approved
    const cleanEmail = session.email.trim().toLowerCase();
    const existing = await dbGetPayments({ email: cleanEmail });
    if (existing[0]?.paymentStatus === 'Approved') {
      return NextResponse.json(
        {
          success: false,
          message: 'Your payment has already been verified and approved. Registration is Confirmed.'
        },
        { status: 409 }
      );
    }

    // 6. Save strictly as Pending Verification (never trust client status)
    const saved = await dbUpsertPaymentSubmission({
      userId: session.userId,
      fullName: session.fullName,
      email: cleanEmail,
      mobileNumber: cleanMobile,
      organization: cleanOrg,
      categoryId: tier.id,
      categoryName: tier.name,
      baseAmount: tier.basePrice,
      gstAmount: tier.gstAmount,
      amountPaid: tier.totalPrice,
      paymentMethod: cleanMethod,
      transactionId: cleanTxn.toUpperCase(),
      paymentDate: cleanDate,
      screenshotData: safeScreenshotData,
      screenshotName: safeScreenshotName,
      googleFormSubmitted: true
    });

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    await dbAppendAuditLog({
      userId: session.userId,
      userEmail: cleanEmail,
      action: 'SUBMIT_PAYMENT_VERIFICATION',
      resourceType: 'Payment',
      resourceId: saved.id,
      details: `Payment details submitted for verification: UTR=${saved.transactionId}, Category=${tier.name}, Amount=₹${tier.totalPrice}, GoogleFormConfirmed=true`,
      ipAddress: ip,
      status: 'Success'
    });

    // Non-blocking notification email informing user payment is Pending Verification
    sendMail({
      to: cleanEmail,
      subject: `[GUJCORR 2027] Payment Received for Verification (Pending Admin Approval) - ${saved.id}`,
      html: getPaymentPendingEmailHtml({
        ticketId: saved.ticketId || saved.id,
        fullName: session.fullName,
        email: cleanEmail,
        category: tier.name,
        totalAmount: tier.totalPrice,
        transactionId: saved.transactionId
      })
    }).catch(err => console.warn('[API/PAYMENTS] Email warning:', err));

    return NextResponse.json({
      success: true,
      data: saved,
      message: 'Payment details recorded with status "Pending Verification". Admin verification is required before registration is Confirmed.'
    });
  } catch (err: unknown) {
    console.error('[API/PAYMENTS POST] Error:', err);
    return NextResponse.json(
      { success: false, message: 'Internal server error while recording payment submission.' },
      { status: 500 }
    );
  }
}
