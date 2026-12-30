import { brand } from './brand'
/**
 * Who stands behind GiveMitz, in one place: the footer, the help page and the legal texts read it from here.
 * A detail the owner has not given stays null, and then the line about it is simply not written: no blanks and no invented details.
 */
export const business: { owner: string; kind: string; phone: string; phoneHref: string; email: string | null; address: string | null; taxId: string | null } = {
  owner: 'הלל רימון',
  kind: 'עוסק פטור',
  phone: '052-7926282',
  phoneHref: `tel:+${brand.waHref.replace(/\D/g, '')}`,
  /** there is no givemitz domain yet, so there is no mailbox to promise */
  email: null,
  address: null,
  taxId: null,
}
/** The day the texts last changed, and whether the owner approved them after a lawyer read them. */
export const LEGAL = { updated: '31.12.2026', approved: false } as const
