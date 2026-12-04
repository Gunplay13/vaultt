import rateLimit from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { createClient } from 'redis';

const redisUrl = process.env.REDIS_URL;
const redisClient = redisUrl ? createClient({ url: redisUrl }) : null;

if (redisClient) {
  redisClient.on('error', (error) => console.error('[rate-limit redis]', error.message));
}

export async function connectRateLimitStore() {
  if (!redisClient) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('REDIS_URL must be configured in production for shared rate limiting.');
    }
    return;
  }
  if (!redisClient.isOpen) await redisClient.connect();
}

export function createRateLimiter(options, prefix) {
  return rateLimit({
    ...options,
    ...(redisClient
      ? {
          store: new RedisStore({
            prefix,
            sendCommand: (...args) => redisClient.sendCommand(args)
          })
        }
      : {})
  });
}
