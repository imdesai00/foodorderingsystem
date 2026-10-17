import { Button, Checkbox, Input } from '@/components/ui';
import { dayName } from '@/lib/format';
import { WEEK_ORDER, copyHoursToAll, type WeeklyHour } from './logic';

export function HoursEditor({ hours, onChange, locale, errors }: { hours: WeeklyHour[]; onChange: (h: WeeklyHour[]) => void; locale: string; errors: Record<string, string> }) {
  const set = (day: number, patch: Partial<WeeklyHour>) => onChange(hours.map((h) => (h.day === day ? { ...h, ...patch } : h)));
  const safeDay = (d: number) => { try { return dayName(d, locale); } catch { return dayName(d); } };
  return (
    <div>
      <ul className="divide-y divide-border">
        {WEEK_ORDER.map((day) => {
          const i = hours.findIndex((h) => h.day === day);
          const h = hours[i];
          if (!h) return null;
          const name = safeDay(day);
          const openErr = errors[`weeklyHours.${i}.open`];
          const closeErr = errors[`weeklyHours.${i}.close`];
          return (
            <li key={day} className="grid items-center gap-x-4 gap-y-1 py-2 sm:grid-cols-[8rem_auto_1fr_auto]">
              <span className="font-medium">{name}</span>
              <Checkbox checked={h.closed} onChange={(e) => set(day, { closed: e.target.checked })} label={<>Closed<span className="sr-only"> on {name}</span></>} className="py-0" />
              <div className="flex flex-wrap items-center gap-2">
                <Input type="time" aria-label={`${name} opening time`} value={h.open} disabled={h.closed} onChange={(e) => set(day, { open: e.target.value })}
                  aria-invalid={openErr ? true : undefined} className="w-36" />
                <span aria-hidden="true" className="text-text-muted">to</span>
                <Input type="time" aria-label={`${name} closing time`} value={h.close} disabled={h.closed} onChange={(e) => set(day, { close: e.target.value })}
                  aria-invalid={closeErr ? true : undefined} className="w-36" />
              </div>
              <Button variant="ghost" size="sm" onClick={() => onChange(copyHoursToAll(hours, day))} aria-label={`Copy to all days: ${name} hours`}>Copy to all</Button>
              {(openErr || closeErr) && <p role="alert" className="text-sm font-medium text-error sm:col-span-4">{openErr ?? closeErr}</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
