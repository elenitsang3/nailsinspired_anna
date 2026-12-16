export type Profile = {
  id: string;
  full_name: string;
  phone: string;
  instagram_handle: string | null;
  age: number | null;
  is_approved: boolean;
  is_admin: boolean;
  created_at: string;
};

export type AvailableSlot = {
  id: string;
  slot_start: string;
  slot_end: string;
  is_booked: boolean;
  created_at: string;
};

export type Booking = {
  id: string;
  user_id: string;
  slot_id: string;
  tier: string;
  design_notes: string | null;
  reference_photo_path: string | null;
  created_at: string;
  slot?: AvailableSlot;
  profile?: Profile;
};

export const SERVICE_TIERS = [
  {
    id: 'soft-gel',
    name: 'Soft Gel',
    description: 'Natural nail overlay with flexible soft gel. Clean, glossy finish with optional subtle accents.',
    duration: '1–1.5 hrs (90 min)',
    durationMinutes: 90,
    price: '€15',
  },
  {
    id: 'hard-gel-overlay',
    name: 'Hard Gel Overlay',
    description: 'Added strength and structure over natural nails, finished with hand-painted nail art.',
    duration: '2–2.5 hrs (150 min)',
    durationMinutes: 150,
    price: '€20',
  },
  {
    id: 'infill',
    name: 'Infill',
    description: 'Rebalance and refresh of existing gel enhancements, shape refinement, and new design.',
    duration: '2–2.5 hrs (150 min)',
    durationMinutes: 150,
    price: '€20',
  },
  {
    id: 'nail-tips',
    name: 'Nail Tips',
    description: 'Full length extensions using nail tips, sculpted shape, and full custom artwork.',
    duration: '3 hrs (180 min)',
    durationMinutes: 180,
    price: '€25',
  },
] as const;

export const STUDIO_SCHEDULE = {
  openHour: 10,
  openMinute: 0,
  closeHour: 19,
  closeMinute: 0,
  breakStartHour: 13,
  breakStartMinute: 30,
  breakEndHour: 14,
  breakEndMinute: 0,
  cleanupMinutes: 15,
  stepMinutes: 15,
} as const;
