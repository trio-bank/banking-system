import { ENUM_LABELS } from '../../shared/pipes';

const CASH_TYPES = ['CASH_DEPOSIT', 'CASH_WITHDRAWAL'];

/** How one side of an operation is shown: a name and an optional line under it. */
export interface PartyLabel {
  name: string;
  detail: string | null;
}

/**
 * The other side when it's one of the bank's own accounts (no IBAN): for cash it's "Cash"
 * at the ATM or the branch, not "Trio Bank", which says nothing to the customer.
 * Interest and tax really come from / go to the bank, so they keep the bank's name.
 */
export function bankSide(name: string, type: string, channel: string): PartyLabel {
  return CASH_TYPES.includes(type)
    ? { name: 'Cash', detail: ENUM_LABELS[channel] ?? channel }
    : { name, detail: null };
}
