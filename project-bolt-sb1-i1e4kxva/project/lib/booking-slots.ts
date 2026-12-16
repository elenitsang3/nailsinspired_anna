import { STUDIO_SCHEDULE, type AvailableSlot } from '@/lib/types';

export type DynamicOption = {
  id: string;
  windowId: string;
  start: Date;
  end: Date;
};

export function overlapsBreak(start: Date, end: Date): boolean {
  const breakStart = new Date(
    start.getFullYear(), start.getMonth(), start.getDate(),
    STUDIO_SCHEDULE.breakStartHour, STUDIO_SCHEDULE.breakStartMinute, 0, 0
  );
  const breakEnd = new Date(
    start.getFullYear(), start.getMonth(), start.getDate(),
    STUDIO_SCHEDULE.breakEndHour, STUDIO_SCHEDULE.breakEndMinute, 0, 0
  );
  return start < breakEnd && end > breakStart;
}

export function buildDynamicOptions(
  openWindows: AvailableSlot[],
  bookedSlots: AvailableSlot[],
  durationMinutes: number
): DynamicOption[] {
  const durationMs = durationMinutes * 60 * 1000;
  const cleanupMs = STUDIO_SCHEDULE.cleanupMinutes * 60 * 1000;
  const stepMs = STUDIO_SCHEDULE.stepMinutes * 60 * 1000;
  const now = new Date();
  const options: DynamicOption[] = [];

  for (const win of openWindows) {
    const winStart = new Date(win.slot_start);
    const winEnd = new Date(win.slot_end);

    let cursor = new Date(Math.max(winStart.getTime(), now.getTime()));
    const rem = cursor.getMinutes() % STUDIO_SCHEDULE.stepMinutes;
    if (rem !== 0) {
      cursor.setMinutes(cursor.getMinutes() + (STUDIO_SCHEDULE.stepMinutes - rem), 0, 0);
    } else {
      cursor.setSeconds(0, 0);
    }

    while (cursor.getTime() + durationMs <= winEnd.getTime()) {
      const sessionStart = new Date(cursor);
      const sessionEnd = new Date(cursor.getTime() + durationMs);
      const blockedEnd = new Date(sessionEnd.getTime() + cleanupMs);

      const hitsBreak = overlapsBreak(sessionStart, sessionEnd);
      const hitsBooking = bookedSlots.some((b) => {
        const bStart = new Date(b.slot_start);
        const bEndWithCleanup = new Date(new Date(b.slot_end).getTime() + cleanupMs);
        return sessionStart < bEndWithCleanup && blockedEnd > bStart;
      });

      if (!hitsBreak && !hitsBooking) {
        options.push({
          id: `${win.id}_${sessionStart.toISOString()}`,
          windowId: win.id,
          start: sessionStart,
          end: sessionEnd,
        });
      }
      cursor = new Date(cursor.getTime() + stepMs);
    }
  }
  return options;
}
