import type { DriverAccount } from '../contracts/taxi';
import type { Route } from '../navigation/routeField';
import type { Complaint } from './fare';
import { complaintsOf } from './fare';
import type { Phase } from './shift';
import { STOP_RADIUS } from './shift';

/** What the taxi panel says, kept apart from how it is drawn. */

export type Action = 'start' | 'end' | 'accept' | 'cancel';

export interface PanelButton {
  readonly action: Action;
  readonly label: string;
}

export interface PanelText {
  readonly title: string;
  readonly detail: string;
  /** An extra line that needs attention. */
  readonly alert: string;
  /** Money of the current order. */
  readonly price: string;
  /** Filled stars of a receipt, or 0. */
  readonly stars: number;
  readonly turn: 'left' | 'right' | 'back' | null;
  readonly primary: PanelButton | null;
  readonly secondary: PanelButton | null;
}

export const NOTHING: PanelText = { title: '', detail: '', alert: '', price: '', stars: 0, turn: null, primary: null, secondary: null };
const END: PanelButton = { action: 'end', label: 'Ishni tugatish' };
/** Seconds of patience left when the panel starts to count. */
const PATIENCE_SHOWN = 60;

const COMPLAINTS: Readonly<Record<Complaint, string>> = {
  hits: 'urilish',
  harsh: 'keskin haydash',
  speeding: 'tezlikni oshirish',
  late: 'kechikish',
};

export interface PanelInput {
  readonly phase: Phase;
  readonly route: Route | null;
  readonly distanceToStop: number;
  readonly account: DriverAccount;
  /** The player pressed the button that abandons a ride once and has to confirm. */
  readonly confirming: boolean;
}

export function panelText({ phase, route, distanceToStop, account, confirming }: PanelInput): PanelText {
  switch (phase.kind) {
    case 'off':
      return { ...NOTHING, primary: { action: 'start', label: 'Taksi' } };
    case 'searching':
      return {
        ...NOTHING,
        title: 'Buyurtma qidirilmoqda…',
        detail: accountLine(account),
        alert: phase.notice === 'left' ? "Yo'lovchi kutmay ketib qoldi" : phase.notice === 'nobody' ? "Yaqinda buyurtma yo'q, boshqa ko'chaga o'ting" : '',
        secondary: END,
      };
    case 'offer': {
      const { order } = phase.planned;
      return {
        ...NOTHING,
        title: order.passenger,
        price: som(order.fare),
        detail: `${meters(phase.pickup.distance)} narida · safar ${meters(order.distance)}`,
        primary: { action: 'accept', label: `Olish (${Math.ceil(phase.left)})` },
        secondary: { action: 'cancel', label: 'Rad etish' },
      };
    }
    case 'pickup':
    case 'boarding': {
      const { order } = phase.planned;
      const waiting = phase.patience < PATIENCE_SHOWN ? `Yo'lovchi yana ${Math.max(0, Math.ceil(phase.patience))} s kutadi` : '';
      return {
        ...NOTHING,
        ...guide(route, order.pickup.street, distanceToStop),
        title: phase.kind === 'boarding' ? `${order.passenger} o'tirmoqda…` : `${order.passenger} kutmoqda`,
        price: som(order.fare),
        alert: phase.kind === 'boarding' ? '' : (stopHint(distanceToStop) ?? waiting),
        secondary: { action: 'cancel', label: 'Bekor qilish' },
      };
    }
    case 'ride': {
      const { order } = phase.planned;
      const left = Math.ceil(order.expectedSeconds - phase.meter.seconds);
      return {
        ...NOTHING,
        ...guide(route, order.dropoff.street, distanceToStop),
        title: left >= 0 ? `${order.passenger} · ${clock(left)}` : `${order.passenger} · kechikyapsiz`,
        price: som(order.fare),
        alert: confirming ? "Yo'lovchi tushib qoladi, haq to'lanmaydi" : (stopHint(distanceToStop) ?? ''),
        secondary: { action: 'cancel', label: confirming ? "Ha, to'xtatish" : "Safarni to'xtatish" },
      };
    }
    case 'receipt':
      return receiptText(phase, account);
  }
}

function receiptText({ report, receipt }: Extract<Phase, { kind: 'receipt' }>, account: DriverAccount): PanelText {
  if (receipt === undefined) return { ...NOTHING, title: 'Hisoblanmoqda…' };
  const buttons = { primary: { action: 'accept', label: 'Keyingisi' }, secondary: END } as const;
  if (receipt === null) return { ...NOTHING, ...buttons, title: 'Safar saqlanmadi' };
  const losses = complaintsOf(report);
  const worst = (Object.keys(losses) as Complaint[]).filter((c) => losses[c] > 0).sort((a, b) => losses[b] - losses[a]);
  const abandoned = report.outcome === 'abandoned';
  return {
    ...NOTHING,
    ...buttons,
    title: abandoned ? "Safar to'xtatildi" : receipt.tip > 0 ? `Choychaqa ${som(receipt.tip)}` : 'Safar tugadi',
    price: abandoned ? '' : `+${som(receipt.fare + receipt.tip)}`,
    stars: receipt.stars,
    detail: accountLine(account),
    alert: !abandoned && receipt.stars < 5 && worst.length > 0 ? `Sabab: ${worst.slice(0, 2).map((c) => COMPLAINTS[c]).join(', ')}` : '',
  };
}

function guide(route: Route | null, street: string, distanceToStop: number): Pick<PanelText, 'detail' | 'turn'> {
  const turn = route?.turn ?? null;
  const total = meters(route?.distance ?? distanceToStop);
  if (turn) return { turn: turn.kind, detail: `${meters(turn.distance)} · jami ${total}` };
  return { turn: null, detail: street ? `${total} · ${street}` : total };
}

function stopHint(distance: number): string | null {
  return distance <= STOP_RADIUS ? "To'xtang" : null;
}

function accountLine({ money, rating }: DriverAccount): string {
  return rating === null ? som(money) : `${som(money)} · reyting ${rating.toFixed(2).replace('.', ',')}`;
}

/** Groups of three digits, with spaces that do not break. */
export function som(amount: number): string {
  return `${String(amount).replace(/\B(?=(\d{3})+$)/g, '\u00a0')}\u00a0so'm`;
}

export function meters(distance: number): string {
  if (distance < 995) return `${Math.round(distance / 10) * 10} m`;
  return `${(distance / 1000).toFixed(1).replace('.', ',')} km`;
}

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
