export interface Symposium {
  id: number;
  code: string;
  title: string;
  description: string;
  category: 'Science' | 'Industry' | 'Technology' | 'Digital & AI';
  icon: string;
  topics: string[];
}

export interface Speaker {
  id: string;
  name: string;
  designation: string;
  organization: string;
  role: string;
  category: 'Keynote' | 'Plenary' | 'Invited' | 'Committee' | 'Technical';
  bio?: string;
  initials: string;
  color: string;
  symposium?: string;
  photo?: string;
}

export interface RegistrationTier {
  id: string;
  name: string;
  basePrice: number;
  gstRate: number;
  gstAmount: number;
  totalPrice: number;
  description: string;
  features: string[];
  popular?: boolean;
}

export interface SponsorshipPackage {
  id: string;
  tier: 'Diamond' | 'Gold' | 'Silver' | 'Bronze' | 'Tea/Coffee';
  priceINR: number;
  priceFormatted: string;
  color: string;
  bgGradient: string;
  delegates: number;
  features: string[];
  popular?: boolean;
}

export interface AdvertisementRate {
  type: string;
  category: string;
  rateINR: number;
  rateFormatted: string;
  dimensions: string;
}

export interface PaperSubmission {
  id: string;
  paperCode?: string;
  submissionDate: string;
  submittedAt?: string;
  status: 'Submitted' | 'Under Review' | 'Accepted' | 'Accepted for Oral Presentation' | 'Accepted for Poster Presentation' | 'Revision Required' | 'Rejected' | string;
  fullName: string;
  nationality?: string;
  gender?: string;
  designation?: string;
  companyName: string;
  organization?: string;
  education?: string;
  specialization?: string;
  achievements?: string;
  professionalMemberships?: string;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
  zipCode?: string;
  phoneNumber?: string;
  mobileNumber: string;
  email: string;
  presentationType: 'Oral' | 'Poster';
  symposiumId: number;
  symposiumTitle: string;
  paperTitle: string;
  abstract: string;
  keywords?: string;
  coAuthors?: string;
  resumeFileName?: string;
  fullPaperFileName?: string;
  fullPaperFileData?: string;
  abstractFileName?: string;
  abstractFileData?: string;
  presentationFileName?: string;
  presentationFileData?: string;
  fileName?: string;
  fileSize?: string;
  fileType?: string;
  fileData?: string;
  reviewScore?: number;
  reviewComments?: string;
  fullPaperStatus?: 'Pending Submission' | 'Submitted' | 'Under Review' | 'Accepted for Proceedings' | 'Revision Required' | 'Rejected' | string;
  fullPaperReviewComments?: string;
  fullPaperScore?: number;
  declarationAgreed?: boolean;
  isPresentingAuthor?: boolean;
}

export type PaymentVerificationStatus =
  | 'Not Paid'
  | 'Pending Verification'
  | 'Approved'
  | 'Rejected';

export interface PaymentRecord {
  id: string;
  userId?: string;
  ticketId?: string;
  fullName: string;
  email: string;
  mobileNumber: string;
  organization: string;
  categoryId: string;
  categoryName: string;
  baseAmount: number;
  gstAmount: number;
  amountPaid: number;
  paymentMethod: string;
  transactionId: string;
  paymentDate: string;
  screenshotData?: string;
  screenshotName?: string;
  googleFormSubmitted: boolean;
  paymentStatus: PaymentVerificationStatus;
  registrationStatus: 'Not Paid' | 'Pending Verification' | 'Confirmed' | 'Rejected' | string;
  adminRemarks?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  submittedAt: string;
  updatedAt: string;
}

export interface DelegateRegistration {
  id: string;
  registrationDate: string;
  status: 'Not Paid' | 'Pending Verification' | 'Confirmed' | 'Rejected' | 'Pending Payment' | 'Confirmed & Paid' | 'Provisional (Unpaid)' | 'Attended' | string;
  paymentStatus?: PaymentVerificationStatus;
  ticketId: string;
  fullName: string;
  gender: string;
  designation: string;
  organization: string;
  department?: string;
  email: string;
  mobileNumber: string;
  country: string;
  state: string;
  city: string;
  address: string;
  category: string;
  membershipNumber?: string;
  studentIdFileName?: string;
  studentIdFileData?: string;
  discountVerificationStatus?: 'Not Required' | 'Pending Verification' | 'Approved' | 'Rejected' | string;
  discountVerifiedBy?: string;
  discountVerifiedAt?: string;
  discountRemarks?: string;
  gstNumber?: string;
  baseAmount: number;
  gstAmount: number;
  totalAmount: number;
  paymentMethod: 'UPI / QR Code' | 'Bank Transfer (NEFT / RTGS / IMPS)' | 'Bank Transfer / NEFT' | 'UPI / QR' | 'Pay Later / Pending Verification' | string;
  transactionReference?: string;
  transactionRef?: string;
  paymentDate?: string;
  paymentProofFileName?: string;
  paymentProofUrl?: string;
  adminRemarks?: string;
  qrCodeUrl?: string;
}

export interface ExhibitorBooth {
  id: string;
  boothNumber: string;
  size: string;
  priceINR: number;
  status: 'Available' | 'Reserved' | 'Booked';
  dimensions: string;
  companyName?: string;
}

export interface ExhibitorPackage {
  id: string;
  name: string;
  size: string;
  dimensions: string;
  priceINR: number;
  priceFormatted: string;
  delegates: number;
  adSize: string;
  features: string[];
  memento: boolean;
  accommodationIncluded: boolean;
}

export interface CommitteeMember {
  name: string;
  role: string;
  designation?: string;
  org: string;
  photo?: string;
}

export interface AdvisoryMember {
  name: string;
  role: string;
  designation?: string;
  org: string;
  country?: string;
  photo?: string;
}

export interface ImportantDateItem {
  id: number;
  title: string;
  date: string;
  rawDate: string;
  category: string;
  description: string;
  notes?: string;
}

export interface AwardCategory {
  id: string;
  title: string;
  description: string;
  eligibility: string;
  deadline: string;
}

