import { NextRequest, NextResponse } from 'next/server';
import { dbGetUserByEmail, dbInsertUser, dbAppendAuditLog } from '@/lib/server/db';
import { hashPassword, createSessionToken, PUBLIC_ROLES, StaffRole } from '@/lib/server/auth';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      email,
      password,
      fullName,
      role
    } = body;

    if (!email || typeof email !== 'string' || !email.includes('@')) {
      return NextResponse.json(
        { success: false, message: 'A valid email address is required.' },
        { status: 400 }
      );
    }

    if (!password || typeof password !== 'string' || password.length < 4) {
      return NextResponse.json(
        { success: false, message: 'Password must be at least 4 characters.' },
        { status: 400 }
      );
    }

    const cleanEmail = email.trim().toLowerCase();
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';

    // Check if account already exists in DB/store
    const existing = await dbGetUserByEmail(cleanEmail);
    if (existing) {
      return NextResponse.json(
        {
          success: false,
          code: 'ACCOUNT_EXISTS',
          message: 'An account with this email already exists. Please sign in.'
        },
        { status: 409 }
      );
    }

    // Strictly restrict public registration to non-staff roles
    const requestedRole = typeof role === 'string' ? role.trim() : 'Delegate';
    const sanitizedRole: StaffRole = PUBLIC_ROLES.includes(requestedRole as StaffRole)
      ? (requestedRole as StaffRole)
      : 'Delegate';

    const safeName = (typeof fullName === 'string' && fullName.trim())
      ? fullName.trim()
      : cleanEmail.split('@')[0];

    const uniqueSuffix = Math.random().toString(36).substring(2, 6);
    const createdUser = await dbInsertUser({
      id: 'usr-' + Date.now().toString(36) + '-' + uniqueSuffix,
      email: cleanEmail,
      username: `${cleanEmail.split('@')[0]}_${uniqueSuffix}`,
      fullName: safeName,
      role: sanitizedRole,
      passwordHash: hashPassword(password),
      status: 'Active'
    });

    const token = createSessionToken({
      id: createdUser.id,
      email: createdUser.email,
      fullName: createdUser.fullName,
      role: sanitizedRole
    });

    await dbAppendAuditLog({
      userId: createdUser.id,
      userEmail: createdUser.email,
      action: 'PARTICIPANT_REGISTER',
      resourceType: 'User',
      resourceId: createdUser.email,
      details: `Registered participant account with role: ${sanitizedRole}`,
      ipAddress: ip,
      status: 'Success'
    });

    const response = NextResponse.json({
      success: true,
      message: 'Account created and authenticated successfully.',
      user: {
        id: createdUser.id,
        email: createdUser.email,
        fullName: createdUser.fullName,
        role: sanitizedRole
      },
      token
    });

    response.cookies.set('gujcorr_session_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 24 * 60 * 60
    });

    return response;
  } catch (err: unknown) {
    console.error('[API/AUTH/REGISTER] Error:', err);
    return NextResponse.json(
      { success: false, message: 'Internal server error while creating account.' },
      { status: 500 }
    );
  }
}
