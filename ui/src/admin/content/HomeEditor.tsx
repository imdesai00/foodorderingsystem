import { LIMITS } from '@gl/shared';
import { ImagePicker } from '@/admin/ImagePicker';
import { SaveBar } from '@/admin/settings/SaveBar';
import { Button, Checkbox, ChevronDownIcon, ChevronUpIcon, FormField, ICON_BY_KEY, IconButton, Input, KeyIcon, PlusIcon, Select, Switch, Textarea, TrashIcon } from '@/components/ui';
import {
  LIST_MAX, addListItem, blankCta, moveListItem, removeListItem, updateListItem,
  type HomeDraft, type ListKey,
} from './homeLogic';
import { HomePreview } from './HomePreview';
import type { HomeEditorState } from './useHomeEditor';

const ICONS = Object.keys(ICON_BY_KEY);
const iconOptions = (current: string) => (ICONS.includes(current) ? ICONS : [current, ...ICONS]).map((k) => ({ value: k, label: k.replace(/-/g, ' ') }));

function ItemList({ draft, setDraft, listKey, title, noun, withBody, errors }: {
  draft: HomeDraft; setDraft: (d: HomeDraft) => void; listKey: ListKey; title: string; noun: string; withBody: boolean; errors: Record<string, string>;
}) {
  const items = draft[listKey] as { icon: string; label?: string; title?: string; body?: string }[];
  return (
    <fieldset className="space-y-3 rounded-lg border border-border bg-surface-raised p-4">
      <legend className="px-1 text-lg font-semibold">{title}</legend>
      {items.length === 0 && <p className="text-sm text-text-muted">Empty: this section is hidden on the home page.</p>}
      <ul className="space-y-3">
        {items.map((it, i) => {
          const name = (withBody ? it.title : it.label) || `${noun} ${i + 1}`;
          return (
            <li key={i} className="space-y-3 rounded border border-border bg-surface p-3" aria-label={name}>
              <div className="flex flex-wrap items-end gap-3">
                <FormField label="Icon" className="w-40">
                  {({ required: _r, ...p }) => (
                    <div className="flex items-center gap-2">
                      <KeyIcon name={it.icon} size={22} className="shrink-0 text-primary" />
                      <Select {...p} value={it.icon} options={iconOptions(it.icon)} onChange={(e) => setDraft(updateListItem(draft, listKey, i, { icon: e.target.value }))} />
                    </div>
                  )}
                </FormField>
                <FormField label={withBody ? 'Title' : 'Label'} className="min-w-48 flex-1" error={errors[`${listKey}.${i}.${withBody ? 'title' : 'label'}`]}>
                  {({ required: _r, ...p }) => <Input {...p} value={(withBody ? it.title : it.label) ?? ''} maxLength={withBody ? LIMITS.name : LIMITS.shortText}
                    onChange={(e) => setDraft(updateListItem(draft, listKey, i, { [withBody ? 'title' : 'label']: e.target.value }))} />}
                </FormField>
                <div className="flex gap-1">
                  <IconButton label={`Move ${name} up`} disabled={i === 0} onClick={() => setDraft(moveListItem(draft, listKey, i, i - 1))}><ChevronUpIcon size={18} /></IconButton>
                  <IconButton label={`Move ${name} down`} disabled={i === items.length - 1} onClick={() => setDraft(moveListItem(draft, listKey, i, i + 1))}><ChevronDownIcon size={18} /></IconButton>
                  <IconButton label={`Remove ${name}`} onClick={() => setDraft(removeListItem(draft, listKey, i))}><TrashIcon size={18} /></IconButton>
                </div>
              </div>
              {withBody && (
                <FormField label="Text" error={errors[`${listKey}.${i}.body`]}>
                  {({ required: _r, ...p }) => <Textarea {...p} rows={2} value={it.body ?? ''} maxLength={LIMITS.description} onChange={(e) => setDraft(updateListItem(draft, listKey, i, { body: e.target.value }))} />}
                </FormField>
              )}
            </li>
          );
        })}
      </ul>
      <Button variant="secondary" size="sm" leadingIcon={<PlusIcon size={16} />} disabled={items.length >= LIST_MAX[listKey]} onClick={() => setDraft(addListItem(draft, listKey, ICONS[0] ?? 'sparkle'))}>Add {noun.toLowerCase()}</Button>
    </fieldset>
  );
}

function CtaEditor({ label, cta, onChange, errors, prefix }: { label: string; cta: { label: string; href: string } | null; onChange: (c: { label: string; href: string } | null) => void; errors: Record<string, string>; prefix: string }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{label}</legend>
      <Checkbox checked={cta !== null} onChange={(e) => onChange(e.target.checked ? { ...blankCta } : null)} label={`Show ${label.toLowerCase()}`} />
      {cta && (
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Button text" error={errors[`${prefix}.label`]}>{({ required: _r, ...p }) => <Input {...p} value={cta.label} maxLength={LIMITS.label} onChange={(e) => onChange({ ...cta, label: e.target.value })} />}</FormField>
          <FormField label="Link" hint="A path such as /menu or a full https:// link." error={errors[`${prefix}.href`]}>{({ required: _r, ...p }) => <Input {...p} value={cta.href} onChange={(e) => onChange({ ...cta, href: e.target.value })} />}</FormField>
        </div>
      )}
    </fieldset>
  );
}

export function HomeEditor({ editor }: { editor: HomeEditorState & { draft: HomeDraft } }) {
  const { draft, setDraft, errors, dirty, saving } = editor;
  const hero = draft.hero;
  const setHero = (patch: Partial<HomeDraft['hero']>) => setDraft({ ...draft, hero: { ...hero, ...patch } });
  const banner = draft.cateringBanner;

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <form className="min-w-0 space-y-5" noValidate onSubmit={(e) => { e.preventDefault(); if (dirty) void editor.save(); }} aria-label="Home page content">
        <fieldset className="space-y-3 rounded-lg border border-border bg-surface-raised p-4">
          <legend className="px-1 text-lg font-semibold">Hero</legend>
          <FormField label="Eyebrow" hint="A short line above the headline." error={errors['hero.eyebrow']}>{({ required: _r, ...p }) => <Input {...p} value={hero.eyebrow} maxLength={LIMITS.shortText} onChange={(e) => setHero({ eyebrow: e.target.value })} />}</FormField>
          <FormField label="Headline" error={errors['hero.headline']}>{({ required: _r, ...p }) => <Input {...p} value={hero.headline} maxLength={LIMITS.shortText} onChange={(e) => setHero({ headline: e.target.value })} />}</FormField>
          <FormField label="Subheadline" error={errors['hero.subheadline']}>{({ required: _r, ...p }) => <Textarea {...p} rows={2} value={hero.subheadline} maxLength={LIMITS.description} onChange={(e) => setHero({ subheadline: e.target.value })} />}</FormField>
          <ImagePicker label="Hero image" aspect={4 / 3} value={draft.heroImage} error={errors['hero.imageMediaId']} onChange={(m) => setDraft({ ...draft, heroImage: m, hero: { ...hero, imageMediaId: m?.id ?? null } })} />
          <CtaEditor label="Primary button" cta={hero.primaryCta} onChange={(c) => setHero({ primaryCta: c })} errors={errors} prefix="hero.primaryCta" />
          <CtaEditor label="Secondary button" cta={hero.secondaryCta} onChange={(c) => setHero({ secondaryCta: c })} errors={errors} prefix="hero.secondaryCta" />
        </fieldset>

        <ItemList draft={draft} setDraft={setDraft} listKey="trustItems" title="Trust strip" noun="Item" withBody={false} errors={errors} />
        <ItemList draft={draft} setDraft={setDraft} listKey="howItWorks" title="How it works" noun="Step" withBody errors={errors} />
        <ItemList draft={draft} setDraft={setDraft} listKey="whyUs" title="Why choose us" noun="Reason" withBody errors={errors} />

        <fieldset className="space-y-3 rounded-lg border border-border bg-surface-raised p-4">
          <legend className="px-1 text-lg font-semibold">Catering banner</legend>
          <div className="flex items-center gap-3"><Switch label="Show catering banner" checked={banner.active} onCheckedChange={(v) => setDraft({ ...draft, cateringBanner: { ...banner, active: v } })} /><span aria-hidden="true">Show banner</span></div>
          <FormField label="Title" error={errors['cateringBanner.title']}>{({ required: _r, ...p }) => <Input {...p} value={banner.title} maxLength={LIMITS.shortText} onChange={(e) => setDraft({ ...draft, cateringBanner: { ...banner, title: e.target.value } })} />}</FormField>
          <FormField label="Text" error={errors['cateringBanner.body']}>{({ required: _r, ...p }) => <Textarea {...p} rows={2} value={banner.body} maxLength={LIMITS.description} onChange={(e) => setDraft({ ...draft, cateringBanner: { ...banner, body: e.target.value } })} />}</FormField>
          <ImagePicker label="Banner image" aspect={3 / 2} value={draft.bannerImage} error={errors['cateringBanner.imageMediaId']} onChange={(m) => setDraft({ ...draft, bannerImage: m, cateringBanner: { ...banner, imageMediaId: m?.id ?? null } })} />
        </fieldset>

        <fieldset className="space-y-3 rounded-lg border border-border bg-surface-raised p-4">
          <legend className="px-1 text-lg font-semibold">Closing call to action</legend>
          <FormField label="Title" hint="Leave empty to hide this section." error={errors['finalCta.title']}>{({ required: _r, ...p }) => <Input {...p} value={draft.finalCta.title} maxLength={LIMITS.shortText} onChange={(e) => setDraft({ ...draft, finalCta: { ...draft.finalCta, title: e.target.value } })} />}</FormField>
          <FormField label="Text" error={errors['finalCta.body']}>{({ required: _r, ...p }) => <Textarea {...p} rows={2} value={draft.finalCta.body} maxLength={LIMITS.description} onChange={(e) => setDraft({ ...draft, finalCta: { ...draft.finalCta, body: e.target.value } })} />}</FormField>
        </fieldset>

        <SaveBar dirty={dirty} saving={saving} onSave={() => void editor.save()} onDiscard={editor.discard} errorCount={Object.keys(errors).length} message="You have unsaved changes to the home page." />
      </form>

      <aside aria-label="Preview" className="min-w-0 space-y-2 xl:sticky xl:top-20 xl:self-start">
        <h2 className="text-lg">Live preview</h2>
        <p className="text-sm text-text-muted">Updates as you type. Featured dishes, testimonials and FAQs appear on the real page too.</p>
        <HomePreview draft={draft} />
      </aside>
    </div>
  );
}
