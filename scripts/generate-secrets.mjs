import { randomBytes } from 'node:crypto';

console.log(`TOKEN_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}`);
console.log(`OAUTH_STATE_SECRET=${randomBytes(32).toString('hex')}`);
console.log(`CRON_SECRET=${randomBytes(32).toString('hex')}`);
