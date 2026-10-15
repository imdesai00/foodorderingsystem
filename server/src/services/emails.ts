import { formatMoney } from '@gl/shared';
import type { OrderAttrs, SettingsAttrs } from '../models/types.js';
import type { Mail } from './mail.js';

type S = Pick<SettingsAttrs, 'businessName' | 'currency' | 'locale' | 'phone'>;
const money = (s: S, cents: number) => formatMoney(cents, s.currency, s.locale);

const STATUS_COPY: Record<string, string> = {
  pending: 'We have received your order.',
  confirmed: 'Your order is confirmed and we are getting started.',
  ready: 'Your order is ready.',
  completed: 'Your order is complete. Thank you!',
  cancelled: 'Your order has been cancelled.',
};

function summary(o: OrderAttrs, s: S): string {
  const lines = o.items.map((l) => `  ${l.quantity} x ${l.name}  ${money(s, l.lineTotalCents)}`);
  const when = o.fulfillment === 'pickup' && o.pickupSlot ? `Pickup: ${o.pickupSlot.date} ${o.pickupSlot.start}-${o.pickupSlot.end}` : `Delivery to ${o.deliveryAddress?.line1}, ${o.deliveryAddress?.city} ${o.deliveryAddress?.postalCode}`;
  return [...lines, '', `Subtotal: ${money(s, o.subtotalCents)}`, ...(o.deliveryFeeCents ? [`Delivery: ${money(s, o.deliveryFeeCents)}`] : []), `Tax: ${money(s, o.taxCents)}`, `Total: ${money(s, o.totalCents)}`, '', when].join('\n');
}

export const orderConfirmationMail = (o: OrderAttrs, s: S, trackUrl: string): Mail => ({
  to: o.customerEmail,
  subject: `${s.businessName}: order ${o.orderNumber} received`,
  text: `Hi ${o.customerName},\n\nThanks for your order ${o.orderNumber}.\n\n${summary(o, s)}\n\nTrack your order: ${trackUrl}${s.phone ? `\n\nQuestions? Call ${s.phone}.` : ''}`,
});

export const orderStatusMail = (o: OrderAttrs, s: S, trackUrl: string, note?: string): Mail => ({
  to: o.customerEmail,
  subject: `${s.businessName}: order ${o.orderNumber} is ${o.status}`,
  text: `Hi ${o.customerName},\n\n${STATUS_COPY[o.status] ?? `Status: ${o.status}`}${o.status === 'cancelled' && o.cancelReason ? `\nReason: ${o.cancelReason}` : ''}${note ? `\n\n${note}` : ''}\n\nOrder ${o.orderNumber}\nTrack: ${trackUrl}`,
});

export const verifyEmailMail = (to: string, name: string, s: Pick<S, 'businessName'>, url: string): Mail => ({
  to, subject: `${s.businessName}: verify your email`, text: `Hi ${name},\n\nConfirm your email address to see your order history:\n${url}\n\nThis link expires in 30 minutes. If you did not create an account, ignore this email.`,
});
export const resetPasswordMail = (to: string, name: string, s: Pick<S, 'businessName'>, url: string, invite = false): Mail => ({
  to, subject: invite ? `${s.businessName}: set your password` : `${s.businessName}: reset your password`,
  text: `Hi ${name},\n\n${invite ? 'An account was created for you. Set your password here:' : 'Reset your password here:'}\n${url}\n\nThis link expires in 30 minutes and works once.${invite ? '' : ' If you did not ask for this, ignore this email.'}`,
});
export const replyMail = (to: string, s: Pick<S, 'businessName'>, subject: string, body: string): Mail => ({ to, subject: `${s.businessName}: ${subject}`, text: body });
export const inquiryNoticeMail = (to: string, s: Pick<S, 'businessName'>, kind: string, from: string, body: string): Mail => ({
  to, subject: `${s.businessName}: new ${kind} from ${from}`, text: `${body}\n\nOpen the admin panel to reply.`,
});
