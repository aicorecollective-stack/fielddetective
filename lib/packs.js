// Paid AI packs. PRICES ARE PLACEHOLDERS — change them here (amounts in euro cents, VAT included).
export const FREE_PER_DAY = parseInt(process.env.AI_FREE_PER_DAY || '3', 10)
export const PACKS = [
  { id: 'ai30',  credits: 30,  cents: 299,  label: { el: '30 αναγνωρίσεις',  en: '30 identifications' } },
  { id: 'ai100', credits: 100, cents: 799,  label: { el: '100 αναγνωρίσεις', en: '100 identifications' } },
]
