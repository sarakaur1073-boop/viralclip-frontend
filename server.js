require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const { Queue } = require('bullmq');
const { v4: uuidv4 } = require('uuid');
const IORedis = require('ioredis');
const cors = require('cors');

const PORT = process.env.PORT || 3000;
const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
const QUEUE_NAME = process.env.QUEUE_NAME || 'viralclip-jobs';

const app = express();
app.use(cors());
app.use(bodyParser.json());

const connection = new IORedis(REDIS_URL);
const queue = new Queue(QUEUE_NAME, { connection });

// mount payments (payments.js should be in same folder)
try {
  const payments = require('./payments');
  app.use('/api/payments', payments);
} catch (e) {
  console.warn('payments module not found. Add payments.js for Stripe integration.');
}

/**
 * POST /api/generate
 * body: { inputType, text, email, options }
 */
app.post('/api/generate', async (req, res) => {
  try {
    const { inputType, text, email, options } = req.body || {};
    if (!text || typeof text !== 'string' || text.trim().length < 5) {
      return res.status(400).json({ error: 'Invalid text / input' });
    }
    const jobId = uuidv4();
    const payload = { jobId, inputType, text, email, options: options || {}, createdAt: Date.now() };
    await queue.add('render', payload, { jobId, removeOnComplete: false, removeOnFail: false, attempts: 3 });
    return res.json({ jobId });
  } catch (err) {
    console.error('generate error', err);
    return res.status(500).json({ error: 'Internal error' });
  }
});

app.get('/api/job/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const job = await queue.getJob(id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    const state = await job.getState();
    const progress = job._progress || 0;
    const returnval = job.returnvalue || null;
    const attemptsMade = job.attemptsMade || 0;
    return res.json({ jobId: id, status: state, progress, result: returnval, attemptsMade, data: job.data });
  } catch (err) {
    console.error('job status err', err);
    return res.status(500).json({ error: 'Internal error' });
  }
});

app.post('/api/claim-job-and-start', async (req, res) => {
  try {
    const { jobId } = req.body || {};
    if (!jobId) return res.status(400).json({ error: 'jobId required' });
    const redis = new IORedis(REDIS_URL);
    const key = `viralclip:job:paid:${jobId}`;
    const v = await redis.get(key);
    if (!v) { redis.quit(); return res.status(402).json({ paid: false, message: 'Payment not confirmed yet' }); }
    await redis.del(key); redis.quit();
    return res.json({ ok: true, jobId });
  } catch (err) {
    console.error('claim-job err', err);
    return res.status(500).json({ error: 'Internal error' });
  }
});

app.get('/', (req, res) => res.json({ name: 'ViralClip backend', ok: true }));

app.listen(PORT, () => console.log(`ViralClip backend listening on ${PORT}`));
