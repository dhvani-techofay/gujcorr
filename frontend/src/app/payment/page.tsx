'use client';

import React, { useState, useEffect, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import AnnouncementBar from '@/components/AnnouncementBar';
import Navbar from '@/components/Navbar';
import PageHeader from '@/components/PageHeader';
import Footer from '@/components/Footer';
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  XCircle,
  QrCode,
  Building2,
  ExternalLink,
  Copy,
  Check,
  Lock,
  LogIn,
  UserPlus,
  Upload,
  ShieldCheck,
  CreditCard,
  FileText,
  ArrowRight,
  RefreshCw,
  Loader2,
  Info
} from 'lucide-react';
import { CONFERENCE_INFO, REGISTRATION_TIERS } from '@/data/conference';
import { useAuth, cleanFullName } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { PaymentRecord, PaymentVerificationStatus } from '@/types';

function PaymentPortalContent() {
  const searchParams = useSearchParams();
  const tierParam = searchParams.get('tier');
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();

  const [selectedTierId, setSelectedTierId] = useState<string>(
    tierParam && REGISTRATION_TIERS.some(t => t.id === tierParam)
      ? tierParam
      : 'tier-non-member'
  );

  const [serverAuthRequired, setServerAuthRequired] = useState(false);
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState<PaymentVerificationStatus>('Not Paid');
  const [registrationStatus, setRegistrationStatus] = useState<string>('Not Paid');
  const [existingPayment, setExistingPayment] = useState<PaymentRecord | null>(null);
  const [ticketId, setTicketId] = useState<string | null>(null);

  // Copy feedback state
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Google Form & Verification Submission Form state
  const [hasOpenedGoogleForm, setHasOpenedGoogleForm] = useState(false);
  const [googleFormConfirmed, setGoogleFormConfirmed] = useState(false);
  const [mobileNumber, setMobileNumber] = useState('');
  const [organization, setOrganization] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'UPI / QR Code' | 'Bank Transfer (NEFT / RTGS / IMPS)'>('UPI / QR Code');
  const [transactionId, setTransactionId] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [screenshotData, setScreenshotData] = useState<string | null>(null);
  const [screenshotName, setScreenshotName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);

  const selectedTier = REGISTRATION_TIERS.find(t => t.id === selectedTierId) || REGISTRATION_TIERS[1];

  const loadPaymentStatus = async (silent = false) => {
    if (!silent) setIsLoadingStatus(true);
    else setIsRefreshing(true);

    try {
      const res = await api.getMyPaymentStatus();
      if (res.status === 401) {
        setServerAuthRequired(true);
        return;
      }
      setServerAuthRequired(false);
      if (res.success && res.data) {
        setPaymentStatus(res.data.paymentStatus || 'Not Paid');
        setRegistrationStatus(res.data.registrationStatus || 'Not Paid');
        setExistingPayment(res.data.payment || null);

        if (res.data.registration) {
          setTicketId(res.data.registration.ticketId || null);
          if (res.data.registration.mobileNumber && !mobileNumber) {
            setMobileNumber(res.data.registration.mobileNumber);
          }
          if (res.data.registration.organization && !organization) {
            setOrganization(res.data.registration.organization);
          }
          if (res.data.registration.category && !tierParam) {
            const matched = REGISTRATION_TIERS.find(t => t.name === res.data.registration.category);
            if (matched) setSelectedTierId(matched.id);
          }
        }

        if (res.data.payment) {
          const p = res.data.payment;
          if (p.categoryId) setSelectedTierId(p.categoryId);
          if (p.mobileNumber) setMobileNumber(p.mobileNumber);
          if (p.organization) setOrganization(p.organization);
          if (p.paymentMethod) setPaymentMethod(p.paymentMethod);
          if (p.transactionId) setTransactionId(p.transactionId);
          if (p.paymentDate) setPaymentDate(p.paymentDate);
        }
      }
    } catch {
      // ignore
    } finally {
      setIsLoadingStatus(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (authLoading) return;

    let cancelled = false;
    const init = async () => {
      if (!isAuthenticated || !user) {
        if (!cancelled) setIsLoadingStatus(false);
        return;
      }

      if (!cancelled) {
        if (user.mobileNumber) setMobileNumber(prev => prev || user.mobileNumber || '');
        if (user.organization) setOrganization(prev => prev || user.organization || '');
        if (user.membershipType?.includes('Member') && !tierParam) {
          setSelectedTierId('tier-member');
        }
      }

      await loadPaymentStatus(false);
    };

    void init();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, isAuthenticated, user?.email, tierParam]);

  const handleCopy = (label: string, text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => {
        setCopiedField(label);
        setTimeout(() => setCopiedField(null), 2000);
      }).catch(() => {});
    }
  };

  const handleScreenshotChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setErrorMessage('Payment screenshot exceeds 5 MB limit. Please upload a smaller image or PDF.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setScreenshotData(reader.result as string);
      setScreenshotName(file.name);
      setErrorMessage(null);
    };
    reader.readAsDataURL(file);
  };

  const handleOpenGoogleForm = () => {
    setHasOpenedGoogleForm(true);
    window.open(CONFERENCE_INFO.paymentForm.googleFormUrl, '_blank', 'noopener,noreferrer');
  };

  const handleSubmitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSubmitMessage(null);

    if (!googleFormConfirmed) {
      setErrorMessage('Submitting the official Google Form is compulsory. Please submit the Google Form first and check the confirmation box.');
      return;
    }
    if (!mobileNumber.trim() || mobileNumber.replace(/\D/g, '').length < 7) {
      setErrorMessage('Please enter a valid mobile number.');
      return;
    }
    if (!organization.trim()) {
      setErrorMessage('Please enter your organization / institution name.');
      return;
    }
    if (!transactionId.trim() || transactionId.trim().length < 6) {
      setErrorMessage('Please enter a valid Transaction ID / UTR Number (at least 6 characters).');
      return;
    }
    if (!paymentDate) {
      setErrorMessage('Please select the payment date.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await api.submitPaymentVerification({
        categoryId: selectedTier.id,
        mobileNumber: mobileNumber.trim(),
        organization: organization.trim(),
        paymentMethod,
        transactionId: transactionId.trim().toUpperCase(),
        paymentDate,
        screenshotData,
        screenshotName,
        googleFormSubmitted: true
      });

      if (res.status === 401) {
        setServerAuthRequired(true);
        setErrorMessage('Your session has expired. Please sign in again.');
        return;
      }

      if (res.success && res.data) {
        setPaymentStatus('Pending Verification');
        setRegistrationStatus('Pending Verification');
        setExistingPayment(res.data);
        setTicketId(res.data.ticketId || ticketId);
        setSubmitMessage(
          'Your payment details have been recorded with status "Pending Verification". Our Secretariat will verify your Transaction ID / UTR and Google Form screenshot before confirming your registration.'
        );
      } else {
        setErrorMessage(res.message || 'Unable to submit payment details. Please try again.');
      }
    } catch {
      setErrorMessage('Network error while recording payment details. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isLocked = paymentStatus === 'Approved' || paymentStatus === 'Pending Verification';

  // Loading state
  if (authLoading || isLoadingStatus) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <Loader2 className="w-10 h-10 text-red-600 animate-spin mx-auto" />
        <p className="text-sm font-bold text-slate-600">Verifying your GUJCORR 2027 session...</p>
      </div>
    );
  }

  // Authentication Gate (Existing Login System Only)
  if (!isAuthenticated || !user || serverAuthRequired) {
    return (
      <div className="max-w-xl mx-auto px-4 py-12">
        <div className="bg-white rounded-3xl p-8 sm:p-10 border border-slate-200 shadow-xl text-center space-y-6">
          <div className="w-16 h-16 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center mx-auto border border-red-100">
            <Lock className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-red-700 bg-red-50 px-3 py-1 rounded-full">
              Authenticated Access Only
            </span>
            <h2 className="text-2xl font-extrabold text-slate-900">
              Sign In to Access Payment Portal
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {serverAuthRequired
                ? 'Please sign in with your existing GUJCORR account credentials to verify your session and access the official UPI QR code, bank details, and payment submission.'
                : 'You must log in with your existing GUJCORR account before viewing registration payment details or submitting your transaction reference.'}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <Link
              href="/login?redirect=/payment"
              className="flex-1 bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs sm:text-sm px-6 py-3.5 rounded-xl shadow-md transition-all flex items-center justify-center gap-2"
            >
              <LogIn className="w-4 h-4" />
              <span>Sign In with GUJCORR Account</span>
            </Link>
            <Link
              href="/register?redirect=/payment"
              className="flex-1 bg-red-600 hover:bg-red-700 text-white font-extrabold text-xs sm:text-sm px-6 py-3.5 rounded-xl shadow-md transition-all flex items-center justify-center gap-2"
            >
              <UserPlus className="w-4 h-4" />
              <span>Create Free Account</span>
            </Link>
          </div>

          <p className="text-[11px] text-slate-400">
            Your Name and Email Address will be automatically populated from your GUJCORR account after signing in.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Top Logged-in User & Live Payment Status Banner */}
      <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-black uppercase tracking-wider bg-slate-900 text-white px-2.5 py-0.5 rounded">
              Authenticated Account
            </span>
            {ticketId && (
              <span className="text-[11px] font-mono font-bold bg-slate-100 text-slate-800 px-2.5 py-0.5 rounded border border-slate-200">
                Pass ID: {ticketId}
              </span>
            )}
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            {cleanFullName(user.fullName)}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600">
            Email: <strong className="text-slate-900">{user.email}</strong>
            {organization ? <> &bull; Affiliation: <strong className="text-slate-800">{organization}</strong></> : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Payment Status Pill */}
          <div
            className={`px-4 py-2.5 rounded-2xl border flex items-center gap-2.5 ${
              paymentStatus === 'Approved'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : paymentStatus === 'Pending Verification'
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : paymentStatus === 'Rejected'
                ? 'bg-rose-50 border-rose-300 text-rose-900'
                : 'bg-slate-100 border-slate-300 text-slate-800'
            }`}
          >
            {paymentStatus === 'Approved' && <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />}
            {paymentStatus === 'Pending Verification' && <Clock className="w-5 h-5 text-amber-600 shrink-0" />}
            {paymentStatus === 'Rejected' && <XCircle className="w-5 h-5 text-rose-600 shrink-0" />}
            {paymentStatus === 'Not Paid' && <AlertCircle className="w-5 h-5 text-slate-500 shrink-0" />}
            <div>
              <div className="text-[10px] font-extrabold uppercase tracking-wider opacity-75">
                Payment Status
              </div>
              <div className="text-xs sm:text-sm font-black">{paymentStatus}</div>
            </div>
          </div>

          {/* Registration Status Pill */}
          <div
            className={`px-4 py-2.5 rounded-2xl border ${
              registrationStatus === 'Confirmed'
                ? 'bg-emerald-600 border-emerald-700 text-white'
                : 'bg-slate-50 border-slate-200 text-slate-800'
            }`}
          >
            <div className="text-[10px] font-extrabold uppercase tracking-wider opacity-80">
              Registration Status
            </div>
            <div className="text-xs sm:text-sm font-black">{registrationStatus}</div>
          </div>

          <button
            type="button"
            onClick={() => loadPaymentStatus(true)}
            disabled={isRefreshing}
            className="p-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl border border-slate-200 transition-colors cursor-pointer"
            title="Refresh verification status"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Status-Specific Alert Banner */}
      {paymentStatus === 'Approved' && (
        <div className="bg-emerald-50 border-2 border-emerald-300 rounded-3xl p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="font-extrabold text-emerald-950 text-base">
                Payment Verified &amp; Registration Confirmed!
              </h3>
              <p className="text-xs sm:text-sm text-emerald-800">
                Your transaction (UTR: <strong className="font-mono">{existingPayment?.transactionId || 'Verified'}</strong>) has been approved by the GUJCORR Secretariat. Your official delegate pass is now <strong>Confirmed</strong>.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Link
              href="/masterhome"
              className="bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-xs px-5 py-3 rounded-xl shadow-xs flex items-center gap-1.5"
            >
              <span>View QR Entry Badge</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Link
              href="/invoice"
              className="bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold text-xs px-4 py-3 rounded-xl flex items-center gap-1.5"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Tax Receipt</span>
            </Link>
          </div>
        </div>
      )}

      {paymentStatus === 'Pending Verification' && (
        <div className="bg-amber-50 border-2 border-amber-300 rounded-3xl p-6 space-y-3">
          <div className="flex items-start gap-3">
            <Clock className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="font-extrabold text-amber-950 text-base">
                Payment Pending Admin Verification
              </h3>
              <p className="text-xs sm:text-sm text-amber-900 leading-relaxed">
                Your payment details have been submitted for verification. <strong>Admin verification is compulsory</strong> — your registration status will remain <strong>Pending Verification</strong> and will become <strong>Confirmed</strong> only after the secretariat verifies your Transaction ID / UTR and payment screenshot.
              </p>
            </div>
          </div>

          {existingPayment && (
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-amber-200/80 text-xs">
              <div>
                <span className="text-amber-700 block text-[10px] font-bold uppercase">Transaction ID / UTR</span>
                <strong className="font-mono text-amber-950">{existingPayment.transactionId}</strong>
              </div>
              <div>
                <span className="text-amber-700 block text-[10px] font-bold uppercase">Category</span>
                <strong className="text-amber-950">{existingPayment.categoryName}</strong>
              </div>
              <div>
                <span className="text-amber-700 block text-[10px] font-bold uppercase">Amount Paid</span>
                <strong className="text-amber-950">₹{Number(existingPayment.amountPaid || 0).toLocaleString('en-IN')}</strong>
              </div>
              <div>
                <span className="text-amber-700 block text-[10px] font-bold uppercase">Payment Date</span>
                <strong className="text-amber-950">{existingPayment.paymentDate}</strong>
              </div>
            </div>
          )}
        </div>
      )}

      {paymentStatus === 'Rejected' && (
        <div className="bg-rose-50 border-2 border-rose-300 rounded-3xl p-6 space-y-2">
          <div className="flex items-start gap-3">
            <XCircle className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="font-extrabold text-rose-950 text-base">
                Payment Verification Rejected — Action Required
              </h3>
              <p className="text-xs sm:text-sm text-rose-900">
                Our secretariat could not verify your previous submission (UTR: <strong className="font-mono">{existingPayment?.transactionId}</strong>).
                {existingPayment?.adminRemarks ? (
                  <> Reason: <strong>{existingPayment.adminRemarks}</strong>.</>
                ) : null}{' '}
                Please verify your transaction details, resubmit the compulsory Google Form if needed, and update your submission below.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Main 2-Column Payment Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* LEFT COLUMN: Category Selection & Fee Breakdown */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-5">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
              <CreditCard className="w-5 h-5 text-red-600" />
              <h3 className="font-extrabold text-slate-900 text-base">
                1. Registration Category &amp; Fee
              </h3>
            </div>

            <div className="space-y-3">
              {REGISTRATION_TIERS.map((tier) => {
                const isSelected = selectedTierId === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    disabled={isLocked}
                    onClick={() => setSelectedTierId(tier.id)}
                    className={`w-full text-left p-4 rounded-2xl border-2 transition-all ${
                      isLocked ? 'opacity-80 cursor-not-allowed' : 'cursor-pointer'
                    } ${
                      isSelected
                        ? 'border-red-600 bg-red-50/50 shadow-xs'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-extrabold text-xs sm:text-sm text-slate-900">{tier.name}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{tier.description}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-black text-base text-red-600">
                          ₹{tier.totalPrice.toLocaleString('en-IN')}
                        </div>
                        <div className="text-[10px] text-slate-400">incl. 18% GST</div>
                      </div>
                    </div>
                    {isSelected && (
                      <div className="mt-2.5 pt-2 border-t border-red-200/80 text-[11px] font-bold text-red-700 flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> Selected Category
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Fee Breakdown Summary Box */}
            <div className="p-4 bg-slate-900 text-white rounded-2xl space-y-2.5">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-400">
                Payable Fee Breakdown
              </div>
              <div className="flex justify-between text-xs text-slate-300">
                <span>Category:</span>
                <strong className="text-white text-right">{selectedTier.name}</strong>
              </div>
              <div className="flex justify-between text-xs text-slate-300">
                <span>Base Registration Fee:</span>
                <span className="font-mono">₹{selectedTier.basePrice.toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between text-xs text-slate-300">
                <span>GST ({selectedTier.gstRate}%):</span>
                <span className="font-mono">₹{selectedTier.gstAmount.toLocaleString('en-IN')}</span>
              </div>
              <div className="pt-2 border-t border-slate-700 flex justify-between items-center">
                <span className="text-xs font-extrabold uppercase tracking-wider">Total Payable Amount:</span>
                <span className="text-2xl font-black text-amber-400 font-mono">
                  ₹{selectedTier.totalPrice.toLocaleString('en-IN')}
                </span>
              </div>
            </div>
          </div>

          {/* Payment Instructions Card */}
          <div className="bg-slate-50 rounded-3xl p-6 border border-slate-200 space-y-3">
            <h4 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
              <Info className="w-4 h-4 text-teal-700" />
              <span>Payment &amp; Verification Instructions</span>
            </h4>
            <ol className="text-xs text-slate-600 space-y-2 list-decimal pl-4 leading-relaxed">
              <li>Select your applicable registration category and note the exact payable amount (<strong>₹{selectedTier.totalPrice.toLocaleString('en-IN')}</strong>).</li>
              <li>Pay via any UPI app (Google Pay, PhonePe, Paytm, BHIM) by scanning the original QR code, OR transfer via NEFT / RTGS / IMPS to the official Union Bank of India account.</li>
              <li>Save a clear <strong>payment screenshot</strong> and note your <strong>Transaction ID / UTR Number</strong>.</li>
              <li>Click <strong>&ldquo;Submit Payment Details&rdquo;</strong> to fill out the compulsory Google Form and upload your payment screenshot.</li>
              <li>Return here and submit your Transaction ID / UTR in Step 3 so our Admin team can verify and mark your registration <strong>Confirmed</strong>.</li>
            </ol>
          </div>
        </div>

        {/* RIGHT COLUMN: Official QR Code, Bank Details, Compulsory Google Form & Verification Submission */}
        <div className="lg:col-span-7 space-y-6">
          
          {/* Card 2: Scan QR Code + Official Bank Details */}
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-sm space-y-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <QrCode className="w-5 h-5 text-red-600" />
                <h3 className="font-extrabold text-slate-900 text-base">
                  2. Make Manual UPI / Bank Payment
                </h3>
              </div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider bg-teal-50 text-teal-800 px-2.5 py-1 rounded-full border border-teal-200">
                Official IIM / GUJCORR Account
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
              
              {/* Original Unmodified UPI QR Code */}
              <div className="md:col-span-5 bg-slate-50 rounded-2xl p-5 border border-slate-200 text-center space-y-3">
                <h4 className="font-extrabold text-slate-900 text-sm">
                  Scan QR Code to Make Payment
                </h4>
                <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs inline-block w-full max-w-[260px]">
                  <img
                    src={CONFERENCE_INFO.bankDetails.qrCodeImage}
                    alt="Scan QR Code to Make Payment"
                    className="w-full h-auto object-contain mx-auto"
                  />
                </div>
                <p className="text-[11px] text-slate-600 font-medium leading-snug">
                  Scan using Google Pay, PhonePe, Paytm, BHIM, or any UPI app to pay{' '}
                  <strong className="text-red-600">₹{selectedTier.totalPrice.toLocaleString('en-IN')}</strong>.
                </p>
              </div>

              {/* Official Bank Account Details */}
              <div className="md:col-span-7 space-y-3">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  <Building2 className="w-4 h-4 text-red-600" />
                  <span>Official Bank Account Details</span>
                </div>

                <div className="bg-slate-50 rounded-2xl border border-slate-200 divide-y divide-slate-200 text-xs">
                  {[
                    { label: 'Bank Name', value: CONFERENCE_INFO.bankDetails.bankName, copyKey: 'bank' },
                    { label: 'Branch', value: CONFERENCE_INFO.bankDetails.branch, copyKey: 'branch' },
                    { label: 'Account Name', value: CONFERENCE_INFO.bankDetails.accountName, copyKey: 'acctName' },
                    { label: 'Account Number', value: CONFERENCE_INFO.bankDetails.accountNumber, mono: true, copyKey: 'acctNo' },
                    { label: 'IFSC Code', value: CONFERENCE_INFO.bankDetails.ifscCode, mono: true, copyKey: 'ifsc' },
                    { label: 'MICR Code', value: CONFERENCE_INFO.bankDetails.micrCode, mono: true, copyKey: 'micr' }
                  ].map((item) => (
                    <div key={item.copyKey} className="p-3 flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-400 block">
                          {item.label}
                        </span>
                        <span className={`font-extrabold text-slate-900 ${item.mono ? 'font-mono text-sm' : ''}`}>
                          {item.value}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(item.copyKey, item.value)}
                        className="px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-[10px] font-bold text-slate-600 flex items-center gap-1 cursor-pointer shrink-0"
                        title={`Copy ${item.label}`}
                      >
                        {copiedField === item.copyKey ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span className="text-emerald-700">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

            </div>

            {/* Compulsory Google Form CTA Box */}
            <div className="p-5 sm:p-6 bg-gradient-to-br from-red-50 via-white to-amber-50 rounded-2xl border-2 border-red-200 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider bg-red-600 text-white px-2.5 py-0.5 rounded">
                    Compulsory Step
                  </span>
                  <h4 className="font-extrabold text-slate-900 text-base mt-1.5">
                    Submit Your Payment Details &amp; Screenshot via Google Form
                  </h4>
                </div>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                After making your payment, you <strong>must</strong> submit the official Google Form with all mandatory details and upload your <strong>payment screenshot</strong>:
              </p>

              {/* Quick Copy Helpers for Google Form */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] bg-white p-3 rounded-xl border border-slate-200">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-slate-600">
                    Name: <strong className="text-slate-900">{cleanFullName(user.fullName)}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy('gfName', cleanFullName(user.fullName))}
                    className="text-[10px] font-bold text-red-600 hover:underline shrink-0 cursor-pointer"
                  >
                    {copiedField === 'gfName' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-slate-600">
                    Email: <strong className="text-slate-900">{user.email}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy('gfEmail', user.email)}
                    className="text-[10px] font-bold text-red-600 hover:underline shrink-0 cursor-pointer"
                  >
                    {copiedField === 'gfEmail' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-slate-600">
                    Category: <strong className="text-slate-900">{selectedTier.name}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy('gfCat', selectedTier.name)}
                    className="text-[10px] font-bold text-red-600 hover:underline shrink-0 cursor-pointer"
                  >
                    {copiedField === 'gfCat' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-slate-600">
                    Amount: <strong className="text-slate-900">₹{selectedTier.totalPrice}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy('gfAmt', String(selectedTier.totalPrice))}
                    className="text-[10px] font-bold text-red-600 hover:underline shrink-0 cursor-pointer"
                  >
                    {copiedField === 'gfAmt' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              <div className="text-[11px] text-slate-600">
                <strong>Required Google Form fields:</strong> Full Name, Email Address, Mobile Number, Organization, Registration Category, Amount Paid, Payment Method, Transaction ID / UTR Number, Payment Date, and <strong>Payment Screenshot (Mandatory)</strong>.
              </div>

              <button
                type="button"
                onClick={handleOpenGoogleForm}
                className="w-full bg-red-600 hover:bg-red-700 text-white font-extrabold text-sm py-4 px-6 rounded-xl shadow-lg hover:shadow-xl transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-99"
              >
                <span>Submit Payment Details</span>
                <ExternalLink className="w-4 h-4" />
              </button>

              {hasOpenedGoogleForm && (
                <div className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 p-3 rounded-xl flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    Google Form opened. Opening or submitting the form does not automatically approve your payment — complete Step 3 below so our Admin team can verify and confirm your registration.
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Card 3: Record Google Form Submission & UTR for Portal Verification */}
          {paymentStatus !== 'Approved' && paymentStatus !== 'Pending Verification' && (
            <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-sm space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-teal-700" />
                  <h3 className="font-extrabold text-slate-900 text-base">
                    3. Confirm Google Form Submission for Admin Verification
                  </h3>
                </div>
              </div>

              {errorMessage && (
                <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold rounded-xl flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {submitMessage && (
                <div className="p-3.5 bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold rounded-xl flex items-center gap-2">
                  <Clock className="w-4 h-4 shrink-0 text-amber-600" />
                  <span>{submitMessage}</span>
                </div>
              )}

              <form onSubmit={handleSubmitVerification} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Full Name (From Account)</label>
                    <input
                      type="text"
                      readOnly
                      value={cleanFullName(user.fullName)}
                      className="w-full py-2.5 px-3 bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Email Address (From Account)</label>
                    <input
                      type="email"
                      readOnly
                      value={user.email}
                      className="w-full py-2.5 px-3 bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Mobile Number *</label>
                    <input
                      type="tel"
                      required
                      placeholder="+91 98765 43210"
                      value={mobileNumber}
                      onChange={(e) => setMobileNumber(e.target.value)}
                      className="w-full py-2.5 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-red-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Organization / Institution *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. MSU Baroda / L&T / IOCL"
                      value={organization}
                      onChange={(e) => setOrganization(e.target.value)}
                      className="w-full py-2.5 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-red-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Payment Method *</label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as 'UPI / QR Code' | 'Bank Transfer (NEFT / RTGS / IMPS)')}
                      className="w-full py-2.5 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                    >
                      <option value="UPI / QR Code">UPI / QR Code</option>
                      <option value="Bank Transfer (NEFT / RTGS / IMPS)">Bank Transfer (NEFT / RTGS / IMPS)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Transaction ID / UTR Number *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. 432198765432"
                      value={transactionId}
                      onChange={(e) => setTransactionId(e.target.value)}
                      className="w-full py-2.5 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-mono uppercase text-slate-900 focus:bg-white focus:ring-2 focus:ring-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Payment Date *</label>
                    <input
                      type="date"
                      required
                      value={paymentDate}
                      onChange={(e) => setPaymentDate(e.target.value)}
                      className="w-full py-2.5 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-red-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Screenshot Upload for Admin Dashboard Review */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Attach Payment Screenshot Copy for Admin Dashboard Review (Recommended, Max 5 MB)
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,application/pdf"
                    onChange={handleScreenshotChange}
                    className="hidden"
                  />
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="p-4 bg-slate-50 hover:bg-slate-100 border-2 border-dashed border-slate-300 hover:border-red-400 rounded-xl text-center cursor-pointer transition-colors"
                  >
                    {screenshotName ? (
                      <div className="flex items-center justify-center gap-2 text-xs font-bold text-emerald-700">
                        <CheckCircle2 className="w-4 h-4" />
                        <span className="truncate max-w-xs">{screenshotName}</span>
                        <span className="text-[10px] text-red-600 underline">(Change)</span>
                      </div>
                    ) : (
                      <div className="flex items-center justify-center gap-2 text-xs text-slate-600 font-medium">
                        <Upload className="w-4 h-4 text-slate-400" />
                        <span>Click to attach payment screenshot (.png, .jpg, .pdf)</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Compulsory Google Form Confirmation Checkbox */}
                <label className="flex items-start gap-2.5 p-3.5 bg-amber-50/70 border border-amber-200 rounded-xl text-xs text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={googleFormConfirmed}
                    onChange={(e) => setGoogleFormConfirmed(e.target.checked)}
                    className="mt-0.5 rounded text-red-600 focus:ring-red-500"
                  />
                  <span>
                    <strong>Compulsory Confirmation:</strong> I confirm that I have completed and submitted the official{' '}
                    <a
                      href={CONFERENCE_INFO.paymentForm.googleFormUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-red-600 underline font-bold"
                    >
                      GUJCORR Payment Google Form
                    </a>{' '}
                    with all required details and uploaded my payment screenshot. I understand my status will remain <strong>Pending Verification</strong> until approved by an Admin.
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white font-extrabold text-sm py-3.5 rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Submitting for Verification...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                      <span>Submit for Admin Verification (₹{selectedTier.totalPrice.toLocaleString('en-IN')})</span>
                    </>
                  )}
                </button>
              </form>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}

export default function PaymentPage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans flex flex-col justify-between" suppressHydrationWarning>
      <AnnouncementBar />
      <Navbar />

      <PageHeader
        badge="Official Payment & Verification"
        title="Conference Registration"
        highlightedTitle="Payment Portal"
        description="Complete your delegate registration fee via official UPI QR code or Union Bank of India transfer and submit your payment details via the official Google Form for admin verification."
        breadcrumbs={[
          { label: 'Registration', href: '/registration' },
          { label: 'Payment Portal' }
        ]}
      />

      <main className="flex-1">
        <Suspense
          fallback={
            <div className="p-12 text-center text-slate-500 text-sm">Loading payment portal...</div>
          }
        >
          <PaymentPortalContent />
        </Suspense>
      </main>

      <Footer />
    </div>
  );
}
