/**
 * The one-day plan (Good Deeds Day page). The owner has not set its price yet: while it is null the page offers a quote by
 * WhatsApp and shows no number. Setting it here only changes the page; charging it needs a matching plan in the server catalog.
 */
export const ONE_DAY: { price: number; participants: number } | null = null as { price: number; participants: number } | null
