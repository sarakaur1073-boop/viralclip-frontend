# ViralClip Backend (simple ZIP)

This archive contains a minimal backend for the ViralClip MVP:
- server.js (Express API)
- payments.js (Stripe checkout + webhook handler)
- worker.js (BullMQ worker — simple placeholder flow)
- package.json
- .env.example

How to run (local):
1. Install Redis (or run `docker run -p 6379:6379 -d --name viralclip-redis redis`)
2. Copy `.env.example` to `.env` and fill keys (Stripe test keys)
3. npm install
4. Start server: `npm run start`
5. Start worker: `npm run worker`

Frontend should call `/api/generate` and `/api/job/:id` on the backend.
