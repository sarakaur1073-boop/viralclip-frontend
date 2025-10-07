require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const Stripe = require('stripe');
const IORedis = require('ioredis');
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
const router = express.Router();
router.use(express.json());

const DOMAIN = process.env.DOMAIN || 'http://localhost:3000';
const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';

router.post('/create-checkout-session', async (req, res) => {
  try {
    const { mode = 'payment', quantity = 1, priceId, priceData, metadata = {} } = req.body;
    const line_items = [];
    if (priceId) { line_items.push({ price: priceId, quantity }); }
    else if (priceData) {
      line_items.push({
        price_data: {
          currency: priceData.currency || 'usd',
          product_data: { name: priceData.product?.name || 'ViralClip video' },
          unit_amount: priceData.unit_amount,
        },
        quantity,
      });
    } else { return res.status(400).json({ error: 'Provide priceId or priceData' }); }

    const session = await stripe.checkout.sessions.create({
      mode: mode === 'subscription' ? 'subscription' : 'payment',
      payment_method_types: ['card'],
      line_items,
      customer_email: metadata.email,
      metadata,
      success_url: `${DOMAIN}/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${DOMAIN}/cancel`,
    });
    return res.json({ url: session.url, id: session.id });
  } catch (err) {
    console.error('create-checkout-session err', err);
    return res.status(500).json({ error: 'Internal' });
  }
});

router.post('/webhook', bodyParser.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  let event;
  try { event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret); }
  catch (err) { console.error('Webhook signature failed:', err.message); return res.status(400).send(`Webhook error: ${err.message}`); }
  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;
        if (session.payment_status !== 'paid') break;
        if (session.metadata && session.metadata.jobId) {
          const redis = new IORedis(REDIS_URL);
          const key = `viralclip:job:paid:${session.metadata.jobId}`;
          await redis.set(key, JSON.stringify({ paid: true, sessionId: session.id, email: session.customer_email, amount: session.amount_total || 200, ts: Date.now() }), 'EX', 60 * 60 * 24);
          redis.quit();
          console.log(`Marked job ${session.metadata.jobId} as paid.`);
        }
        break;
      }
      default: console.log('Unhandled event', event.type);
    }
    res.json({ received: true });
  } catch (err) { console.error('Webhook handler error', err); res.status(500).send('Webhook error'); }
});

module.exports = router;
