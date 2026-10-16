import { useMemo, useState } from 'react';
import { BANNER_TONES, LIMITS, minorUnitDigits } from '@gl/shared';
import { ImagePicker } from '@/admin/ImagePicker';
import { Button, Combobox, FormField, IconButton, Input, PlusIcon, Select, Switch, Textarea, TrashIcon, Checkbox } from '@/components/ui';
import { useSettingsState } from '@/context/SettingsContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { ApiHttpError, messageFor } from '@/lib/errors';
import { cx } from '@/lib/format';
import { focusFirstInvalid } from '@/lib/form';
import type { Dto } from '@/lib/types';
import { ClosuresEditor } from './ClosuresEditor';
import { IntField, MoneyField, PercentField, Section } from './fields';
import { HoursEditor } from './HoursEditor';
import { diffToPatch, toDoc, toForm, validateHours, validatePatch, type SettingsForm as Form } from './logic';
import { SaveBar } from './SaveBar';
import { useUnsavedGuard } from './useUnsavedGuard';
import { ZonesEditor } from './ZonesEditor';

const supported = (kind: 'currency' | 'timeZone'): string[] => { try { return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf(kind); } catch { return []; } };
const digitsFor = (currency: string, locale: string): number => { try { return minorUnitDigits(currency, locale); } catch { try { return minorUnitDigits(currency); } catch { return 2; } } };
const NAV = [
  ['ordering', 'Ordering'], ['business', 'Business'], ['region', 'Currency and time zone'], ['hours', 'Opening hours'], ['closures', 'Closures'],
  ['delivery', 'Delivery zones'], ['pickup', 'Pickup slots'], ['tax', 'Tax and minimums'], ['announcement', 'Announcement'], ['seo', 'SEO'],
] as const;
const TONE_LABEL: Record<string, string> = { info: 'Information', success: 'Good news', warning: 'Warning' };

export function SettingsFormView({ initial, refs }: { initial: Dto<'AdminSettingsDto'>; refs: Parameters<typeof toForm>[1] }) {
  const toast = useToast();
  const { reload } = useSettingsState();
  const [original, setOriginal] = useState<Form>(() => toForm(initial, refs));
  const [form, setForm] = useState<Form>(original);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const patch = useMemo(() => diffToPatch(toDoc(original), toDoc(form)), [original, form]);
  const dirty = Object.keys(patch).length > 0;
  const { dialog } = useUnsavedGuard(dirty);

  const digits = digitsFor(form.currency, form.locale);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const currencies = useMemo(() => { const l = supported('currency'); return (l.includes(original.currency) ? l : [original.currency, ...l]).map((c) => ({ value: c, label: c })); }, [original.currency]);
  const zones = useMemo(() => { const l = supported('timeZone'); return (l.includes(original.timezone) ? l : [original.timezone, ...l]).map((c) => ({ value: c, label: c })); }, [original.timezone]);

  const fieldIds = Object.keys(errors).filter((k) => k !== '_form');
  const save = async () => {
    const problems = { ...validatePatch(patch), ...(patch.weeklyHours ? validateHours(patch.weeklyHours) : {}) };
    if (Object.keys(problems).length > 0) {
      setErrors(problems);
      setTimeout(() => focusFirstInvalid(null), 0);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const saved = await api.patch<Dto<'AdminSettingsDto'>>('/api/admin/settings', patch);
      const next = toForm(saved, { ...(form.logo ? { [form.logo.id]: form.logo } : {}), ...(form.ogImage ? { [form.ogImage.id]: form.ogImage } : {}) });
      setOriginal(next);
      setForm((cur) => (JSON.stringify(toDoc(cur)) === JSON.stringify(toDoc(form)) ? next : cur));
      toast.success('Settings saved.');
      void reload();
    } catch (e) {
      if (e instanceof ApiHttpError && Object.keys(e.fieldErrors).length > 0) { setErrors(e.fieldErrors); setTimeout(() => focusFirstInvalid(null), 0); }
      toast.error(messageFor(e));
    } finally {
      setSaving(false);
    }
  };
  const discard = () => { setForm(original); setErrors({}); };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <nav aria-label="Settings sections" className="min-w-0 lg:sticky lg:top-20 lg:self-start">
        <ul className="relative flex gap-1 overflow-x-auto lg:flex-col">
          {NAV.map(([id, label]) => (
            <li key={id}><a href={`#${id}`} className="inline-flex min-h-touch w-full items-center whitespace-nowrap rounded px-3 text-text-muted hover:bg-surface hover:text-text">{label}</a></li>
          ))}
        </ul>
      </nav>

      <form className="min-w-0 space-y-6" noValidate onSubmit={(e) => { e.preventDefault(); if (dirty) void save(); }}>
        <section id="ordering" aria-labelledby="ordering-h" className={cx('scroll-mt-24 space-y-4 rounded-lg border-2 p-5', form.ordersOpen ? 'border-success bg-surface-raised' : 'border-warning bg-surface-raised')}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 id="ordering-h" className="text-xl">Accepting orders</h2>
              <p className="mt-1 text-sm text-text-muted">{form.ordersOpen ? 'Customers can place orders now.' : 'Ordering is switched off. Customers can browse but not check out.'}</p>
            </div>
            <Switch label="Accepting orders" checked={form.ordersOpen} onCheckedChange={(v) => set('ordersOpen', v)} />
          </div>
          <FormField label="Message shown while orders are off" error={errors.closedMessage} hint="Shown on the storefront when ordering is closed.">
            {({ required: _r, ...p }) => <Textarea {...p} rows={2} maxLength={LIMITS.description} value={form.closedMessage} onChange={(e) => set('closedMessage', e.target.value)} />}
          </FormField>
        </section>

        <Section id="business" title="Business" description="Shown in the header, footer, emails and the contact page.">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Business name" required error={errors.businessName}>{({ required: _r, ...p }) => <Input {...p} value={form.businessName} maxLength={LIMITS.name} onChange={(e) => set('businessName', e.target.value)} />}</FormField>
            <FormField label="Phone" error={errors.phone}>{({ required: _r, ...p }) => <Input {...p} type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} />}</FormField>
            <FormField label="Email" error={errors.email}>{({ required: _r, ...p }) => <Input {...p} type="email" value={form.email} onChange={(e) => set('email', e.target.value)} />}</FormField>
            <FormField label="Address" error={errors.address}>{({ required: _r, ...p }) => <Input {...p} value={form.address} maxLength={LIMITS.shortText} onChange={(e) => set('address', e.target.value)} />}</FormField>
          </div>
          <ImagePicker label="Logo" value={form.logo} aspect={1} onChange={(m) => setForm((f) => ({ ...f, logo: m, logoMediaId: m?.id ?? null }))} error={errors.logoMediaId} />
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">Social links</legend>
            {form.socialLinks.map((s, i) => (
              <div key={i} className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
                <FormField label="Platform" error={errors[`socialLinks.${i}.platform`]}>{({ required: _r, ...p }) => <Input {...p} value={s.platform} placeholder="Instagram" onChange={(e) => set('socialLinks', form.socialLinks.map((x, k) => (k === i ? { ...x, platform: e.target.value } : x)))} />}</FormField>
                <FormField label="Link" error={errors[`socialLinks.${i}.url`]}>{({ required: _r, ...p }) => <Input {...p} type="url" value={s.url} placeholder="https://" onChange={(e) => set('socialLinks', form.socialLinks.map((x, k) => (k === i ? { ...x, url: e.target.value } : x)))} />}</FormField>
                <IconButton label={`Remove ${s.platform || 'social'} link`} onClick={() => set('socialLinks', form.socialLinks.filter((_, k) => k !== i))}><TrashIcon size={18} /></IconButton>
              </div>
            ))}
            <Button variant="secondary" size="sm" leadingIcon={<PlusIcon size={16} />} disabled={form.socialLinks.length >= LIMITS.maxSocialLinks} onClick={() => set('socialLinks', [...form.socialLinks, { platform: '', url: '' }])}>Add social link</Button>
          </fieldset>
        </Section>

        <Section id="region" title="Currency and time zone" description="Prices are stored in the smallest unit of this currency. Changing the currency does not convert existing prices or orders.">
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label="Currency" error={errors.currency}>{({ id, 'aria-describedby': d, 'aria-invalid': inv }) => <Combobox id={id} aria-describedby={d} aria-invalid={inv} options={currencies} value={form.currency} onChange={(v) => set('currency', v)} />}</FormField>
            <FormField label="Time zone" hint="Opening hours, slots and reports use this zone." error={errors.timezone}>{({ id, 'aria-describedby': d, 'aria-invalid': inv }) => <Combobox id={id} aria-describedby={d} aria-invalid={inv} options={zones} value={form.timezone} onChange={(v) => set('timezone', v)} />}</FormField>
            <FormField label="Locale" hint="For example en-US or en-GB." error={errors.locale}>{({ required: _r, ...p }) => <Input {...p} value={form.locale} maxLength={20} onChange={(e) => set('locale', e.target.value)} />}</FormField>
          </div>
        </Section>

        <Section id="hours" title="Opening hours" description="Pickup slots are offered inside these hours, in the business time zone.">
          <HoursEditor hours={form.weeklyHours} onChange={(h) => set('weeklyHours', h)} locale={form.locale} errors={errors} />
        </Section>

        <Section id="closures" title="Closures" description="Days with no pickup or delivery slots, such as holidays.">
          <ClosuresEditor closures={form.closures} onChange={(c) => set('closures', c)} locale={form.locale} error={errors.closures ?? Object.entries(errors).find(([k]) => k.startsWith('closures.'))?.[1]} />
        </Section>

        <Section id="delivery" title="Delivery zones" description="Customers get delivery when their postal code is in a zone. Postal codes are never shown to customers.">
          <ZonesEditor zones={form.deliveryZones} onChange={(z) => set('deliveryZones', z)} digits={digits} currency={form.currency} errors={errors} />
        </Section>

        <Section id="pickup" title="Pickup slots">
          <div className="grid gap-4 sm:grid-cols-2">
            <IntField label="Slot length" suffix="min" value={form.pickupSlots.slotLengthMinutes} error={errors['pickupSlots.slotLengthMinutes']} hint="5 to 240 minutes." onChange={(n) => set('pickupSlots', { ...form.pickupSlots, slotLengthMinutes: n })} />
            <IntField label="Lead time" suffix="min" value={form.pickupSlots.leadTimeMinutes} error={errors['pickupSlots.leadTimeMinutes']} hint="How far ahead of a slot customers must order." onChange={(n) => set('pickupSlots', { ...form.pickupSlots, leadTimeMinutes: n })} />
            <IntField label="Days ahead" suffix="days" value={form.pickupSlots.daysAhead} error={errors['pickupSlots.daysAhead']} hint="How many days in advance customers can book (0 to 90)." onChange={(n) => set('pickupSlots', { ...form.pickupSlots, daysAhead: n })} />
            <IntField label="Capacity per slot" suffix="orders" value={form.pickupSlots.capacityPerSlot} error={errors['pickupSlots.capacityPerSlot']} hint="Orders accepted in each slot." onChange={(n) => set('pickupSlots', { ...form.pickupSlots, capacityPerSlot: n })} />
          </div>
        </Section>

        <Section id="tax" title="Tax and minimums" description="Tax is added on top of listed prices.">
          <div className="grid gap-4 sm:grid-cols-2">
            <PercentField label="Tax rate" bps={form.taxRateBps} error={errors.taxRateBps} hint="For example 8.25 for 8.25%." onChange={(b) => set('taxRateBps', b)} />
            <MoneyField label="Pickup minimum order" cents={form.pickupMinOrderCents} digits={digits} currency={form.currency} error={errors.pickupMinOrderCents} onChange={(c) => set('pickupMinOrderCents', c)} hint="Delivery minimums are set per zone." />
          </div>
          <Checkbox checked={form.taxDeliveryFee} onChange={(e) => set('taxDeliveryFee', e.target.checked)} label="Charge tax on the delivery fee" />
        </Section>

        <Section id="announcement" title="Announcement banner" description="A short notice across the top of the storefront.">
          <div className="flex items-center gap-3"><Switch label="Show announcement banner" checked={form.announcementBanner.active} onCheckedChange={(v) => set('announcementBanner', { ...form.announcementBanner, active: v })} /><span aria-hidden="true">Show banner</span></div>
          <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
            <FormField label="Banner text" error={errors['announcementBanner.text']}>{({ required: _r, ...p }) => <Input {...p} maxLength={LIMITS.shortText} value={form.announcementBanner.text} onChange={(e) => set('announcementBanner', { ...form.announcementBanner, text: e.target.value })} />}</FormField>
            <FormField label="Tone" error={errors['announcementBanner.tone']}>{({ required: _r, ...p }) => <Select {...p} value={form.announcementBanner.tone} options={BANNER_TONES.map((t) => ({ value: t, label: TONE_LABEL[t] ?? t }))} onChange={(e) => set('announcementBanner', { ...form.announcementBanner, tone: e.target.value as Form['announcementBanner']['tone'] })} />}</FormField>
          </div>
        </Section>

        <Section id="seo" title="SEO defaults" description="Used for pages that do not set their own title and description.">
          <FormField label="Default title" hint={`${form.seo.defaultTitle.length}/70 characters`} error={errors['seo.defaultTitle']}>{({ required: _r, ...p }) => <Input {...p} value={form.seo.defaultTitle} onChange={(e) => set('seo', { ...form.seo, defaultTitle: e.target.value })} />}</FormField>
          <FormField label="Default description" hint={`${form.seo.defaultDescription.length}/320 characters`} error={errors['seo.defaultDescription']}>{({ required: _r, ...p }) => <Textarea {...p} rows={3} value={form.seo.defaultDescription} onChange={(e) => set('seo', { ...form.seo, defaultDescription: e.target.value })} />}</FormField>
          <ImagePicker label="Social sharing image" aspect={1200 / 630} value={form.ogImage} error={errors['seo.ogImageMediaId']} onChange={(m) => setForm((f) => ({ ...f, ogImage: m, seo: { ...f.seo, ogImageMediaId: m?.id ?? null } }))} />
        </Section>

        {errors._form && <p role="alert" className="text-sm font-medium text-error">{errors._form}</p>}
        <SaveBar dirty={dirty} saving={saving} onSave={() => void save()} onDiscard={discard} errorCount={fieldIds.length} message={`${Object.keys(patch).length} ${Object.keys(patch).length === 1 ? 'setting' : 'settings'} changed.`} />
      </form>
      {dialog}
    </div>
  );
}
