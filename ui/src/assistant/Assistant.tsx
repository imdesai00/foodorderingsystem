import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useNavigate } from 'react-router';
import { useCart } from '@/cart/CartContext';
import { Button, ChatIcon, CloseIcon, IconButton, Input, Sheet, SendIcon, Spinner } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { useToast } from '@/context/ToastContext';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { api } from '@/lib/api';
import { isCode, messageFor } from '@/lib/errors';
import { cx, money } from '@/lib/format';
import type { CartDraft, ChatReply } from '@/lib/types';
import { toWire, type ChatMessage } from './chatLogic';

const SUGGESTIONS = ['What is popular?', 'Anything vegetarian?', 'Do you deliver to me?', 'What time can I pick up tomorrow?'];
const KEY = 'gl.chat';

const loadHistory = (): ChatMessage[] => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as ChatMessage[]; } catch { return []; } };
const saveHistory = (m: ChatMessage[]) => { try { sessionStorage.setItem(KEY, JSON.stringify(m.slice(-30))); } catch { /* storage blocked: chat still works */ } };
const uid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Math.random()));

function DraftCard({ draft, onAdd, onCheckout }: { draft: CartDraft; onAdd: () => void; onCheckout: () => void }) {
  const s = useSettings();
  const q = draft.quote;
  const ok = q.lines.filter((l) => l.status === 'ok');
  return (
    <div className="mt-2 rounded-lg border border-border bg-surface p-3" data-testid="cart-draft">
      <p className="mb-2 text-sm font-semibold">Suggested cart</p>
      <ul className="space-y-1 text-sm">
        {ok.map((l) => <li key={l.dishId} className="flex justify-between gap-3"><span>{l.quantity} × {l.name}</span><span className="tabular-nums">{money(l.lineTotalCents ?? 0, q.currency, s.locale)}</span></li>)}
      </ul>
      {q.lines.some((l) => l.status !== 'ok') && <p className="mt-2 text-sm text-error">Some items could not be priced and were left out.</p>}
      <p className="mt-2 flex justify-between border-t border-border pt-2 text-sm font-semibold"><span>Total</span><span>{money(q.totalCents, q.currency, s.locale)}</span></p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={onAdd} disabled={ok.length === 0}>Add to cart</Button>
        <Button size="sm" onClick={onCheckout} disabled={ok.length === 0}>Checkout with this</Button>
      </div>
    </div>
  );
}

function Panel({ onClose, onDisabled }: { onClose: () => void; onDisabled: () => void }) {
  const s = useSettings();
  const cart = useCart();
  const toast = useToast();
  const navigate = useNavigate();
  const [messages, setMessages] = useState<ChatMessage[]>(loadHistory);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { saveHistory(messages); endRef.current?.scrollIntoView?.({ block: 'end' }); }, [messages, busy]);
  useEffect(() => { inputRef.current?.focus(); }, []);

  const send = useCallback(async (content: string, base?: ChatMessage[]) => {
    const history = base ?? messages;
    const userMsg: ChatMessage = { id: uid(), role: 'user', content, at: new Date().toISOString() };
    const next = [...history, userMsg];
    setMessages(next);
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<ChatReply>('/api/agent/chat', { messages: toWire(next) });
      setMessages((m) => [...m, { id: uid(), role: 'assistant', content: r.reply, at: new Date().toISOString(), cartDraft: r.cartDraft }]);
    } catch (e) {
      if (isCode(e, 'AI_DISABLED')) { onDisabled(); onClose(); return; }
      setMessages((m) => m.map((x) => (x.id === userMsg.id ? { ...x, failed: true } : x)));
      setError(isCode(e, 'RATE_LIMITED') ? 'You are sending messages quickly. Wait a moment, then retry.' : messageFor(e));
    } finally {
      setBusy(false);
    }
  }, [messages, onClose, onDisabled]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const content = text.trim();
    if (!content || busy) return;
    setText('');
    void send(content);
  };
  const retry = () => {
    const last = [...messages].reverse().find((m) => m.role === 'user' && m.failed);
    if (!last) return;
    const base = messages.filter((m) => m.id !== last.id);
    setMessages(base);
    void send(last.content, base);
  };
  const addDraft = (d: CartDraft) => { cart.addLines(d.lines); toast.success('Added the suggested items to your cart', { action: { label: 'View cart', onClick: () => cart.setOpen(true) } }); };
  const checkoutDraft = (d: CartDraft) => { cart.replace(d.lines, { undoable: true }); onClose(); navigate('/order'); };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b border-border px-4 py-3 max-md:hidden">
        <div className="flex items-center gap-2"><ChatIcon className="text-primary" /><h2 className="font-sans text-base font-semibold">Ask {s.businessName}</h2></div>
        <IconButton label="Close assistant" size="sm" onClick={onClose}><CloseIcon size={18} /></IconButton>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3" role="log" aria-live="polite" aria-label="Conversation">
        {messages.length === 0 && (
          <div className="space-y-3">
            <p className="text-text-muted">Hi! I can help you find dishes, check delivery and pickup times, and put a cart together.</p>
            <div className="flex flex-wrap gap-2" aria-label="Suggested questions">{SUGGESTIONS.map((q) => <button key={q} type="button" onClick={() => void send(q)} className="min-h-touch rounded-full border border-border-strong px-4 text-sm hover:bg-surface">{q}</button>)}</div>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={cx('flex flex-col', m.role === 'user' ? 'items-end' : 'items-start')}>
            <div className={cx('max-w-[90%] rounded-lg px-3 py-2', m.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-surface text-text', m.failed && 'ring-2 ring-error')}>
              {m.role === 'assistant'
                ? <div className="prose prose-sm max-w-none text-inherit prose-p:my-1 prose-ul:my-1 prose-a:text-primary"><Markdown remarkPlugins={[remarkGfm]} components={{ a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> }}>{m.content}</Markdown></div>
                : <p className="whitespace-pre-wrap break-words">{m.content}</p>}
              {m.cartDraft && m.cartDraft.lines.length > 0 && <DraftCard draft={m.cartDraft} onAdd={() => addDraft(m.cartDraft!)} onCheckout={() => checkoutDraft(m.cartDraft!)} />}
            </div>
            <time dateTime={m.at} className="mt-0.5 px-1 text-xs text-text-muted">{new Intl.DateTimeFormat(s.locale, { hour: 'numeric', minute: '2-digit' }).format(new Date(m.at))}</time>
          </div>
        ))}
        {busy && <div role="status" className="flex items-center gap-2 text-sm text-text-muted"><Spinner size={16} label="The assistant is typing" /><span aria-hidden="true">Typing…</span></div>}
        {error && <div role="alert" className="rounded-lg border border-error/40 bg-error/5 p-3 text-sm"><p className="text-error">{error}</p><Button size="sm" variant="secondary" className="mt-2" onClick={retry}>Retry</Button></div>}
        <div ref={endRef} />
      </div>
      <form onSubmit={submit} className="border-t border-border p-3">
        <div className="flex gap-2">
          <Input ref={inputRef} aria-label="Message" placeholder="Ask about the menu…" value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} />
          <IconButton label="Send message" variant="primary" type="submit" disabled={busy || !text.trim()}><SendIcon /></IconButton>
        </div>
        <p className="mt-2 text-xs text-text-muted">The assistant can make mistakes. Check dishes, prices and times before you order.</p>
      </form>
    </div>
  );
}

/** Hidden entirely unless the API reports the assistant as enabled (settings.features.aiAssistant). */
export function Assistant() {
  const s = useSettings();
  const [open, setOpen] = useState(false);
  const [serverOff, setServerOff] = useState(false);
  const desktop = useMediaQuery('(min-width: 768px)');
  const launcher = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => { setOpen(false); launcher.current?.focus(); }, []);

  useEffect(() => {
    if (!open || !desktop) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) close(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open, desktop, close]);

  // Hidden unless settings enable it; if the server ever answers AI_DISABLED, drop it for the rest of the visit.
  const disabled = !s.features.aiAssistant || serverOff;
  const hide = useCallback(() => setServerOff(true), []);
  const panel = useMemo(() => <Panel onClose={close} onDisabled={hide} />, [close, hide]);
  if (disabled) return null;

  return (
    <>
      <button ref={launcher} type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={open ? 'Close assistant' : 'Open ordering assistant'}
        className={cx('fixed bottom-4 right-4 z-40 inline-flex h-14 items-center gap-2 rounded-full bg-primary px-5 font-medium text-primary-foreground shadow-3 hover:bg-primary-hover motion-safe:transition-transform motion-safe:hover:-translate-y-0.5', open && 'max-md:hidden')}>
        <ChatIcon /><span className="max-sm:sr-only">Ask us</span>
      </button>
      {open && desktop && createPortal(
        <div role="dialog" aria-label="Ordering assistant" className="fixed bottom-24 right-4 z-40 flex h-[34rem] max-h-[calc(100dvh-8rem)] w-96 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-lg border border-border bg-surface-raised shadow-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">{panel}</div>,
        document.body,
      )}
      {!desktop && <Sheet open={open} onClose={close} title={`Ask ${s.businessName}`} className="h-[100dvh] max-h-[100dvh] rounded-none">{panel}</Sheet>}
    </>
  );
}
