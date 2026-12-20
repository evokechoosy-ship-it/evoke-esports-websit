// Netlify Function: creates a Stripe Checkout session. Uses Stripe's REST API directly (no extra dependency).
// SETUP: in Netlify > Site settings > Environment variables, add STRIPE_SECRET_KEY (and optionally SITE_URL).
// Until STRIPE_SECRET_KEY exists this returns 501 and the site tells the shopper payments aren't connected.
// Prices are re-derived server-side from PRICES below — never trust prices sent by the browser.
// Keep PRICES in sync with src/data/products.ts.

const PRICES: Record<string, { name: string; cents: number }> = {
  'evoke-home-jersey': { name: 'Evoke Pro Jersey — Home', cents: 6499 }, // TODO: match your real price
}

interface Item { productSlug: string; variantLabel: string; size: string; quantity: number; customName?: string; customNumber?: string }

export default async (req: Request) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const key = process.env.STRIPE_SECRET_KEY
  if (!key) return Response.json({ error: 'Payments not configured' }, { status: 501 })

  const { items } = (await req.json()) as { items: Item[] }
  if (!Array.isArray(items) || !items.length) return Response.json({ error: 'Cart is empty' }, { status: 400 })

  const origin = process.env.SITE_URL || new URL(req.url).origin
  const body = new URLSearchParams({ mode: 'payment', success_url: `${origin}/shop?order=success`, cancel_url: `${origin}/checkout` })
  body.append('shipping_address_collection[allowed_countries][0]', 'US')
  body.append('shipping_address_collection[allowed_countries][1]', 'CA')

  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    const p = PRICES[it.productSlug]
    const qty = Math.max(1, Math.min(10, Math.floor(it.quantity)))
    const name = (it.customName ?? '').toUpperCase()
    const num = it.customNumber ?? ''
    if (!p) return Response.json({ error: 'Unknown product' }, { status: 400 })
    if (it.customName !== undefined && (!/^[A-Z][A-Z '\-]{0,11}$/.test(name) || !/^\d{1,2}$/.test(num))) return Response.json({ error: 'Invalid customization' }, { status: 400 })
    const pre = `line_items[${i}]`
    body.append(`${pre}[quantity]`, String(qty))
    body.append(`${pre}[price_data][currency]`, 'usd')
    body.append(`${pre}[price_data][unit_amount]`, String(p.cents))
    body.append(`${pre}[price_data][product_data][name]`, p.name)
    body.append(`${pre}[price_data][product_data][description]`, `${it.variantLabel} · Size ${it.size}${name ? ` · Back: ${name} #${num}` : ''}`)
    // Print instructions: visible on the Stripe payment + in your dashboard
    body.append(`metadata[item_${i + 1}]`, JSON.stringify({ product: it.productSlug, variant: it.variantLabel, size: it.size, qty, name, number: num }))
  }

  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body })
  const data = await res.json()
  if (!res.ok) return Response.json({ error: data?.error?.message ?? 'Stripe error' }, { status: 502 })
  return Response.json({ url: data.url })
}
