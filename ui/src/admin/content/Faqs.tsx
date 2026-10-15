import { useId, useState } from 'react';
import { LIMITS, req } from '@gl/shared';
import { Checkbox, FormField, Input } from '@/components/ui';
import type { Dto } from '@/lib/types';
import { CollectionPanel, type FormProps } from './CollectionPanel';
import { EntityDialog } from './EntityDialog';
import { MarkdownField } from './MarkdownField';
import { useEntityForm } from './useEntityForm';

type Faq = Dto<'FaqAdminDto'>;

function FaqForm({ item, onClose, onSaved }: FormProps<Faq>) {
  const formId = useId();
  const [question, setQuestion] = useState(item?.question ?? '');
  const [answer, setAnswer] = useState(item?.answer ?? '');
  const [published, setPublished] = useState(item?.published ?? true);
  const { errors, saving, submit } = useEntityForm<Faq>('faqs', 'Question', req.FaqBody, item?.id, { question: 'Question', answer: 'Answer' }, onSaved);
  return (
    <EntityDialog variant="modal" title={item ? 'Edit question' : 'New question'} formId={formId} saving={saving} onClose={onClose} submitLabel="Save question" formError={errors._form}
      onSubmit={() => void submit({ question: question.trim(), answer: answer.trim(), published })}>
      <FormField label="Question" required error={errors.question}>{({ required: _r, ...p }) => <Input {...p} value={question} maxLength={LIMITS.shortText} onChange={(e) => setQuestion(e.target.value)} />}</FormField>
      <MarkdownField label="Answer" value={answer} onChange={setAnswer} error={errors.answer} maxLength={LIMITS.markdown} />
      <Checkbox checked={published} onChange={(e) => setPublished(e.target.checked)} label="Published" description="Shown on the home page when checked." />
    </EntityDialog>
  );
}

export default function FaqsPanel() {
  return (
    <CollectionPanel<Faq> kind="faqs" noun="Question" nounPlural="Questions" Form={FaqForm} emptyHint="Answer the questions customers ask most." getName={(f) => f.question}
      renderContent={(f) => (
        <div className="min-w-0"><p className="truncate font-medium">{f.question}</p><p className="line-clamp-1 text-sm text-text-muted">{f.answer}</p></div>
      )} />
  );
}
