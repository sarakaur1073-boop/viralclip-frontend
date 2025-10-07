require('dotenv').config();
const { Worker, QueueScheduler } = require('bullmq');
const IORedis = require('ioredis');
const fs = require('fs');
const path = require('path');
const https = require('https');

const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
const QUEUE_NAME = process.env.QUEUE_NAME || 'viralclip-jobs';
const BASE_RESULT_URL = process.env.BASE_RESULT_URL || 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4';

const connection = new IORedis(REDIS_URL);
new QueueScheduler(QUEUE_NAME, { connection });
const redis = new IORedis(REDIS_URL);

function sleep(ms) { return new Promise(res => setTimeout(res, ms)); }

async function waitForPaidFlag(jobId, maxWaitMs = 1000 * 60 * 10, pollMs = 2500) {
  const key = `viralclip:job:paid:${jobId}`;
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    const v = await redis.get(key);
    if (v) {
      await redis.del(key);
      return true;
    }
    await sleep(pollMs);
  }
  return false;
}

async function downloadPlaceholder(localPath) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(localPath);
    https.get(BASE_RESULT_URL, (response) => {
      response.pipe(file);
      file.on('finish', () => { file.close(resolve); });
    }).on('error', (err) => { try { fs.unlinkSync(localPath); } catch(e){}; reject(err); });
  });
}

const worker = new Worker(QUEUE_NAME, async job => {
  console.log('Worker started job', job.id);
  const jobId = job.data?.jobId || job.id;
  const paid = await waitForPaidFlag(jobId, 1000 * 60 * 10, 2500);
  if (!paid) throw new Error(`Payment not received for job ${jobId} within timeout`);

  await job.updateProgress(5); await sleep(700);
  await job.updateProgress(20); await sleep(800);
  await job.updateProgress(40); await sleep(1200);
  await job.updateProgress(65); await sleep(1800);
  await job.updateProgress(90); await sleep(400);

  const tmpDir = process.env.TMP_DIR || '/tmp';
  const localPath = path.join(tmpDir, `viralclip_${jobId}.mp4`);

  if (!fs.existsSync(localPath)) {
    console.log('Downloading placeholder to', localPath);
    await downloadPlaceholder(localPath);
  }

  const stats = fs.statSync(localPath);
  const result = { resultUrl: BASE_RESULT_URL, duration: 15, size: stats.size, createdAt: Date.now() };

  await job.updateProgress(100);
  try { fs.unlinkSync(localPath); } catch(e){}
  return result;
}, { connection });

worker.on('completed', job => console.log(`Job ${job.id} completed`));
worker.on('failed', (job, err) => console.error(`Job ${job?.id} failed:`, err));

process.on('SIGINT', async () => { console.log('Shutting down worker'); await worker.close(); redis.quit(); process.exit(0); });
