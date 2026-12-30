import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest, hasCapability } from '@/lib/server/auth';
import { dbGetRegistrations, dbInsertRegistration, dbAppendAuditLog } from '@/lib/server/db';
import { REGISTRATION_TIERS } from '@/data/conference';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: NextRequest) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json(
        { success: false, message: 'Authentication required to view registrations.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const search = searchParams.get('search');

    const list = await dbGetRegistrations({ status, search });
    const isStaff = hasCapability(session.role, 'manage_registrations');
    const cleanEmail = session.email.trim().toLowerCase();

    // Non-staff users can ONLY access their own registration record
    const scopedList = isStaff
      ? list
      : list.filter((r: any) => (r.email || '').trim().toLowerCase() === cleanEmail);

    return NextResponse.json(
      { success: true, data: scopedList },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          'Pragma': 'no-cache',
          'Expires': '0'
        }
      }
    );
  } catch (err: any) {
    return NextResponse.json({ success: false, message: 'Failed fetching registrations.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    if (!body.fullName || !body.email) {
      return NextResponse.json(
        { success: false, message: 'Delegate full name and email are required.' },
        { status: 400 }
      );
    }

    // Enforce canonical registration fees from REGISTRATION_TIERS if category matches
    const matchedTier = REGISTRATION_TIERS.find(
      t => t.name.toLowerCase() === (body.category || '').toLowerCase() || t.id === body.categoryId
    );

    const tierId = matchedTier?.id || '';
    const cleanMembershipNumber = typeof body.membershipNumber === 'string' ? body.membershipNumber.trim() : '';
    const rawStudentIdData = typeof body.studentIdFileData === 'string' ? body.studentIdFileData.trim() : '';
    const rawStudentIdName = typeof body.studentIdFileName === 'string' ? body.studentIdFileName.trim() : '';

    if (tierId === 'tier-member' && cleanMembershipNumber.length < 3) {
      return NextResponse.json(
        { success: false, message: 'A valid IIM / AMPP Membership Number (minimum 3 characters) is required for the Member tier.' },
        { status: 400 }
      );
    }

    let safeStudentIdData = '';
    let safeStudentIdName = '';
    if (tierId === 'tier-student') {
      const validMime = /^data:(image\/(png|jpeg|jpg|webp)|application\/pdf);base64,/i.test(rawStudentIdData);
      if (!rawStudentIdData || !validMime) {
        return NextResponse.json(
          { success: false, message: 'Please upload a valid Student ID card (PNG, JPG, WEBP, or PDF) to register under the Student tier.' },
          { status: 400 }
        );
      }
      if (rawStudentIdData.length > 7_500_000) {
        return NextResponse.json(
          { success: false, message: 'Student ID document exceeds the 5 MB size limit.' },
          { status: 400 }
        );
      }
      safeStudentIdData = rawStudentIdData;
      safeStudentIdName = (rawStudentIdName || 'student-id-proof').slice(0, 140);
    }

    const isDiscountedTier = tierId === 'tier-member' || tierId === 'tier-student';

    // Never trust client-submitted Confirmed / Paid / Approved status or discountVerificationStatus
    const sanitizedPayload = {
      ...body,
      category: matchedTier ? matchedTier.name : body.category,
      tierName: matchedTier ? matchedTier.name : body.tierName,
      membershipNumber: cleanMembershipNumber,
      studentIdFileName: safeStudentIdName,
      studentIdFileData: safeStudentIdData,
      discountVerificationStatus: isDiscountedTier ? 'Pending Verification' : 'Not Required',
      baseAmount: matchedTier ? matchedTier.basePrice : Number(body.baseAmount) || 0,
      gstAmount: matchedTier ? matchedTier.gstAmount : Number(body.gstAmount) || 0,
      totalAmount: matchedTier ? matchedTier.totalPrice : Number(body.totalAmount) || 0,
      status: 'Not Paid'
    };

    const saved = await dbInsertRegistration(sanitizedPayload);
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';

    await dbAppendAuditLog({
      userId: 'public_delegate',
      userEmail: body.email,
      action: 'SUBMIT_DELEGATE_REGISTRATION',
      resourceType: 'Registration',
      resourceId: saved.ticketId || saved.id,
      details: `Delegate pass registration recorded (${saved.status}): ${saved.ticketId} (${saved.category || saved.tierName || 'Delegate'})`,
      ipAddress: ip,
      status: 'Success'
    });

    return NextResponse.json({
      success: true,
      data: saved,
      message: 'Registration saved with status "Not Paid". Please complete payment and submit payment details for verification.'
    });
  } catch (err: any) {
    console.error('[API/REGISTRATIONS] Submission error:', err);
    return NextResponse.json(
      { success: false, message: 'Internal server error while recording registration.' },
      { status: 500 }
    );
  }
}

