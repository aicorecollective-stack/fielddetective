// Viva Wallet (Smart Checkout) helpers. Set VIVA_ENV=demo while testing, then live.
const demo = () => (process.env.VIVA_ENV || 'live') === 'demo'
const H = {
  accounts: () => demo() ? 'https://demo-accounts.vivapayments.com' : 'https://accounts.vivapayments.com',
  api:      () => demo() ? 'https://demo-api.vivapayments.com'      : 'https://api.vivapayments.com',
  www:      () => demo() ? 'https://demo.vivapayments.com'          : 'https://www.vivapayments.com',
}

export const vivaConfigured = () => !!(process.env.VIVA_CLIENT_ID && process.env.VIVA_CLIENT_SECRET && process.env.VIVA_SOURCE_CODE && process.env.SUPABASE_SERVICE_ROLE_KEY)

async function token() {
  const basic = Buffer.from(`${process.env.VIVA_CLIENT_ID}:${process.env.VIVA_CLIENT_SECRET}`).toString('base64')
  const r = await fetch(`${H.accounts()}/connect/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  })
  const j = await r.json()
  if (!r.ok || !j.access_token) throw new Error('viva token failed')
  return j.access_token
}

export async function createOrder({ cents, email, lang, merchantTrns, description }) {
  const t = await token()
  const r = await fetch(`${H.api()}/checkout/v2/orders`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount: cents,                       // euro cents
      customerTrns: description,
      customer: { email, requestLang: lang === 'el' ? 'el-GR' : 'en-GB', countryCode: 'GR' },
      sourceCode: process.env.VIVA_SOURCE_CODE,
      merchantTrns,
      paymentTimeout: 1800,
      allowRecurring: false,
    }),
  })
  const j = await r.json()
  if (!r.ok || !j.orderCode) throw new Error('viva order failed')
  return { orderCode: String(j.orderCode), url: `${H.www()}/web/checkout?ref=${j.orderCode}` }
}

export async function getTransaction(transactionId) {
  const t = await token()
  const r = await fetch(`${H.api()}/checkout/v2/transactions/${encodeURIComponent(transactionId)}`, {
    headers: { Authorization: `Bearer ${t}` },
  })
  if (!r.ok) throw new Error('viva transaction lookup failed')
  return r.json()
}

// Value Viva expects the webhook URL to echo back when it verifies the endpoint
export async function webhookKey() {
  const basic = Buffer.from(`${process.env.VIVA_MERCHANT_ID}:${process.env.VIVA_API_KEY}`).toString('base64')
  const r = await fetch(`${H.www()}/api/messages/config/token`, { headers: { Authorization: `Basic ${basic}` } })
  if (!r.ok) throw new Error('viva webhook key failed')
  return r.json()   // { Key: "..." }
}
