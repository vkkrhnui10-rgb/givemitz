/**
 * Refund / service policy shown before an organiser sends a refund request.
 * PLACEHOLDER: this text is a draft written for the owner's review. It is NOT approved and is marked as such in the UI.
 * The owner decided on 29.12.2026: no refunds after a purchase. The exceptions (the law, our own fault) wait for his and a lawyer's yes.
 * When the owner approves a text: replace `text`, set `approved: true`, and bump `version` (the server stores the version
 * the organiser saw with every request, gm_r60_service_requests.policy_version).
 */
export const REFUND_POLICY = {
  version: 'draft-2026-12-31b',
  approved: false,
  title: 'מדיניות ביטולים והחזרים',
  text: [
    'אחרי הרכישה אין החזר כספי, מלבד ביטול שחוק הגנת הצרכן מאפשר (הפירוט בתנאי השימוש).',
    'תשלום כפול, או תשלום שלא היה אפשר להפעיל בגללנו, יוחזר במלואו.',
    'ביטול שהחוק מאפשר לא תלוי באישור שלנו. בקשות אחרות נבדקות ידנית, והתשובה מופיעה כאן בעמוד הרכישות.',
    'ההחזר מתבצע דרך חברת הסליקה לאמצעי התשלום שבו שילמתם.',
  ],
} as const
