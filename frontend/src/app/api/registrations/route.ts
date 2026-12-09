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

    // Never trust client-submitted Confirmed / Paid / Approved status
    const sanitizedPayload = {
      ...body,
      category: matchedTier ? matchedTier.name : body.category,
      tierName: matchedTier ? matchedTier.name : body.tierName,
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

