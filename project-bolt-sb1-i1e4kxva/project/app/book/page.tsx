'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabase/client';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { SERVICE_TIERS, STUDIO_SCHEDULE, type AvailableSlot, type Booking } from '@/lib/types';
import { buildDynamicOptions, type DynamicOption } from '@/lib/booking-slots';
import { SiteHeader } from '@/components/site-header';
import { SiteFooter } from '@/components/site-footer';
import { Clock, Upload, CheckCircle2, CalendarDays, Loader2, ArrowLeft, ImageIcon } from 'lucide-react';

function formatSlot(s: string | Date) {
  return new Date(s).toLocaleString(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export default function BookPage() {
  const router = useRouter();
  const { profile, loading } = useAuth();
  const [openWindows, setOpenWindows] = useState<AvailableSlot[]>([]);
  const [bookedSlots, setBookedSlots] = useState<AvailableSlot[]>([]);
  const [upcoming, setUpcoming] = useState<Booking[]>([]);
  const [selectedOption, setSelectedOption] = useState<DynamicOption | null>(null);
  const [tier, setTier] = useState<string>(SERVICE_TIERS[0].id);
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingData, setLoadingData] = useState(true);

  const selectedService = useMemo(
    () => SERVICE_TIERS.find((t) => t.id === tier) ?? SERVICE_TIERS[0],
    [tier]
  );

  const loadData = useCallback(async () => {
    setLoadingData(true);
    const nowIso = new Date().toISOString();
    const [openRes, bookedRes, bookingsRes] = await Promise.all([
      supabase.from('available_slots').select('*').eq('is_booked', false).gte('slot_end', nowIso).order('slot_start', { ascending: true }),
      supabase.from('available_slots').select('*').eq('is_booked', true).gte('slot_end', nowIso),
      supabase.from('bookings').select('*, slot:available_slots(*)').eq('user_id', profile!.id).order('created_at', { ascending: false }),
    ]);
    setOpenWindows((openRes.data as AvailableSlot[]) || []);
    setBookedSlots((bookedRes.data as AvailableSlot[]) || []);
    setUpcoming(((bookingsRes.data as Booking[]) || []).filter((b) => new Date(b.slot?.slot_start || b.created_at) >= new Date(Date.now() - 86400000)));
    setLoadingData(false);
  }, [profile]);

  useEffect(() => {
    if (!loading) {
      if (!profile) { router.replace('/login'); return; }
      if (profile.is_admin) { router.replace('/admin'); return; }
      if (!profile.is_approved) { router.replace('/login'); return; }
      loadData();
    }
  }, [profile, loading, router, loadData]);

  const dynamicOptions = useMemo(
    () => buildDynamicOptions(openWindows, bookedSlots, selectedService.durationMinutes),
    [openWindows, bookedSlots, selectedService]
  );

  const handleTierChange = (newTier: string) => {
    setTier(newTier);
    setSelectedOption(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selectedOption) { setError('Please pick a time slot.'); return; }
    if (!profile) return;
    setSubmitting(true);

    try {
      const targetWindow = openWindows.find((w) => w.id === selectedOption.windowId);
      if (!targetWindow) throw new Error('That time window is no longer available.');

      let photoPath: string | null = null;
      if (file) {
        const ext = file.name.split('.').pop();
        const path = `${profile.id}/${Date.now()}.${ext}`;
        const { error: upErr } = await supabase.storage.from('reference-pics').upload(path, file, { upsert: false });
        if (upErr) throw upErr;
        photoPath = path;
      }

      const cleanupMs = STUDIO_SCHEDULE.cleanupMinutes * 60 * 1000;
      const winStart = new Date(targetWindow.slot_start);
      const winEnd = new Date(targetWindow.slot_end);

      const { data: newBookedSlot, error: insertBookedErr } = await supabase
        .from('available_slots')
        .insert({ slot_start: selectedOption.start.toISOString(), slot_end: selectedOption.end.toISOString(), is_booked: true })
        .select()
        .single();
      if (insertBookedErr) throw insertBookedErr;

      const { error: bookErr } = await supabase.from('bookings').insert({
        user_id: profile.id,
        slot_id: newBookedSlot.id,
        tier,
        design_notes: notes || null,
        reference_photo_path: photoPath,
      });
      if (bookErr) throw bookErr;

      const remainingParts: { slot_start: string; slot_end: string; is_booked: boolean }[] = [];
      const beforeEnd = new Date(selectedOption.start.getTime() - cleanupMs);
      if (beforeEnd.getTime() - winStart.getTime() >= 90 * 60 * 1000) {
        remainingParts.push({ slot_start: winStart.toISOString(), slot_end: beforeEnd.toISOString(), is_booked: false });
      }
      const afterStart = new Date(selectedOption.end.getTime() + cleanupMs);
      if (winEnd.getTime() - afterStart.getTime() >= 90 * 60 * 1000) {
        remainingParts.push({ slot_start: afterStart.toISOString(), slot_end: winEnd.toISOString(), is_booked: false });
      }
      if (remainingParts.length > 0) {
        await supabase.from('available_slots').insert(remainingParts);
      }
      await supabase.from('available_slots').delete().eq('id', targetWindow.id);

      setSuccess(true);
      setSelectedOption(null);
      setNotes('');
      setFile(null);
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Booking failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const cancelBooking = async (booking: Booking) => {
    if (!confirm('Are you sure you want to cancel this appointment?')) return;
    setError(null);
    const { error: delErr } = await supabase.from('bookings').delete().eq('id', booking.id);
    if (delErr) { setError(delErr.message); return; }
    if (booking.slot_id) {
      await supabase.from('available_slots').update({ is_booked: false }).eq('id', booking.slot_id);
    }
    setSuccess(false);
    loadData();
  };

  if (loading) {
    return <div className="min-h-screen grid place-items-center"><Loader2 className="w-6 h-6 animate-spin text-stone-400" /></div>;
  }

    return (
    <div className="min-h-screen flex flex-col">
      <SiteHeader />
      <main className="flex-1 max-w-5xl mx-auto px-5 py-10 w-full">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="font-display text-3xl">Book an Appointment</h1>
            <p className="text-stone-500 text-sm mt-1">Welcome back, {profile?.full_name.split(' ')[0]}.</p>
          </div>
        </div>

        {success && (
          <div className="mb-6 flex items-start gap-3 rounded-2xl bg-green-50 border border-green-200 px-4 py-3 animate-fade-up">
            <CheckCircle2 className="w-5 h-5 text-green-600 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-green-800">Booking confirmed!</p>
              <p className="text-xs text-green-700">We can&apos;t wait to create your set. You can view it under Your Appointments.</p>
            </div>
          </div>
        )}

        <div className="grid gap-8 lg:grid-cols-[1.3fr_1fr]">
          <Card className="rounded-2xl border-border/70">
            <CardHeader>
              <CardTitle className="font-display text-xl">New Booking</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-6">
                <div>
                  <Label className="mb-2 block">1. Select service</Label>
                  <RadioGroup value={tier} onValueChange={handleTierChange} className="space-y-2">
                    {SERVICE_TIERS.map((t) => (
                      <label key={t.id} className={`flex items-start gap-3 rounded-lg border px-3 py-3 cursor-pointer transition-all ${tier === t.id ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40'}`}>
                        <RadioGroupItem value={t.id} className="mt-1" />
                        <div className="flex-1">
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-sm text-stone-800">{t.name}</span>
                            <span className="text-sm font-display">{t.price}</span>
                          </div>
                          <p className="text-xs text-stone-500 mt-0.5">{t.description}</p>
                          <span className="text-xs text-stone-400 inline-flex items-center gap-1 mt-1"><Clock className="w-3 h-3" /> {t.duration}</span>
                        </div>
                      </label>
                    ))}
                  </RadioGroup>
                </div>

                <div>
                  <Label className="mb-2 block">2. Choose an available time ({selectedService.duration})</Label>
                  {loadingData ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {[...Array(6)].map((_, i) => <div key={i} className="h-16 rounded-lg bg-stone-100 animate-pulse" />)}
                    </div>
                  ) : dynamicOptions.length === 0 ? (
                    <p className="text-sm text-stone-500 py-6 text-center rounded-xl bg-muted/50">
                      No open slots fit {selectedService.name} right now. Try another service or check back soon.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                      {dynamicOptions.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSelectedOption(opt)}
                          className={`text-left rounded-lg border px-3 py-2.5 text-sm transition-all ${selectedOption?.id === opt.id ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border hover:border-primary/40 bg-white'}`}
                        >
                          <span className="block font-medium text-stone-800">{formatSlot(opt.start).split(',')[0]}</span>
                          <span className="block text-xs text-stone-500">{formatSlot(opt.start).split(', ').slice(1).join(', ')}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <Label htmlFor="notes" className="mb-2 block">3. Design notes</Label>
                  <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className="rounded-lg resize-none" placeholder="Describe colors, shapes, inspiration, anything we should prepare..." />
                </div>

                <div>
                  <Label className="mb-2 block">4. Reference photo (optional)</Label>
                  <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border hover:border-primary/40 px-4 py-6 cursor-pointer transition-colors bg-muted/30">
                    {file ? (
                      <span className="text-sm text-stone-700 flex items-center gap-2"><ImageIcon className="w-4 h-4 text-accent" /> {file.name}</span>
                    ) : (
                      <>
                        <Upload className="w-5 h-5 text-stone-400" />
                        <span className="text-sm text-stone-500">Click to upload a reference image</span>
                      </>
                    )}
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                  </label>
                </div>
                
                <div className="rounded-xl bg-stone-50 border border-border/70 px-4 py-3 text-xs text-stone-600 space-y-1.5">
                  <p><strong className="text-stone-800">Payment:</strong> Cash, Revolut, or ContactPay (Eurobank) at the studio.</p>
                  <p><strong className="text-stone-800">Cancellation &amp; Late Policy:</strong> Free cancellation up to 24 hours before your appointment. Please arrive on time — arriving 15+ minutes late may require simplifying your design.</p>
                </div>

                {error && <p className="text-sm text-destructive bg-destructive/5 border border-destructive/20 rounded-lg px-3 py-2">{error}</p>}

                <Button type="submit" disabled={submitting || !selectedOption} className="w-full rounded-full bg-primary text-primary-foreground hover:bg-primary/90 py-2.5">
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Confirm Booking'}
                </Button>
              </form>
            </CardContent>
          </Card>

          <div>
            <h2 className="font-display text-xl mb-4 flex items-center gap-2"><CalendarDays className="w-5 h-5 text-accent" /> Your Appointments</h2>
            {loadingData ? (
              <div className="space-y-3">
                {[...Array(2)].map((_, i) => <div key={i} className="h-24 rounded-2xl bg-stone-100 animate-pulse" />)}
              </div>
            ) : upcoming.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border p-8 text-center">
                <p className="text-sm text-stone-500">No upcoming appointments yet.</p>
                <p className="text-xs text-stone-400 mt-1">Pick a slot to book your first set.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {upcoming.map((b) => {
                  const tierInfo = SERVICE_TIERS.find((t) => t.id === b.tier);
                  const canCancel = b.slot ? new Date(b.slot.slot_start).getTime() - Date.now() > 24 * 60 * 60 * 1000 : false;
                  return (
                    <Card key={b.id} className="rounded-2xl border-border/70 overflow-hidden">
                      <CardContent className="p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-medium text-sm text-stone-800">{tierInfo?.name ?? b.tier}</p>
                            <p className="text-xs text-stone-500 mt-1 flex items-center gap-1">
                              <Clock className="w-3 h-3" /> {b.slot ? formatSlot(b.slot.slot_start) : 'Time TBD'}
                            </p>
                            {b.design_notes && <p className="text-xs text-stone-400 mt-2 line-clamp-2">{b.design_notes}</p>}
                          </div>
                          <div className="flex flex-col items-end gap-2">
                            <span className="text-xs px-2 py-1 rounded-full bg-green-50 text-green-700 border border-green-200">Booked</span>
                            {canCancel ? (
                              <Button
                                size="sm"
                                variant="outline"
                                className="rounded-full border-destructive/40 text-destructive hover:bg-destructive/5 h-7 text-xs px-2.5"
                                onClick={() => cancelBooking(b)}
                              >
                                Cancel
                              </Button>
                            ) : (
                              <span className="text-[11px] text-stone-400 text-right">Within 24h - dm me to cancel</span>
                            )}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
            <Link href="/" className="inline-flex items-center gap-1 text-sm text-stone-500 hover:text-primary mt-6">
              <ArrowLeft className="w-4 h-4" /> Back to home
            </Link>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
