/** NEW: separate mail worker and loopback API behind the exchange HTTPS origin. */
import path from 'node:path';
import { createHostedMail, createMailHttpServer } from '../src/main/trellis-hosted-mail.js';
import { smtpDelivery } from '../src/main/trellis-mail-smtp.js';

const env = process.env, root = env.TRELLIS_MAIL_DATA;
if (!root || !path.isAbsolute(root)) throw Error('Set a private absolute mail data directory.');
const service = await createHostedMail({
    root, origin: env.TRELLIS_BROKER_URL, key: Buffer.from(env.TRELLIS_MAIL_KEY || '', 'base64'),
    from: env.TRELLIS_MAIL_FROM, paused: env.TRELLIS_MAIL_PAUSED === '1',
    suspended: (env.TRELLIS_MAIL_SUSPENDED || '').split(',').map(id => id.trim()),
    deliver: smtpDelivery({ host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587), user: env.SMTP_USER, pass: env.SMTP_PASSWORD })
});
const server = createMailHttpServer(service, true);
server.listen(8788, '127.0.0.1');
const worker = setInterval(() => {
    service.tick()?.catch(() => console.error('Mail worker failed. Check storage and service availability.'));
}, 2000);
let stopping = false;
async function stop() {
    if (stopping) return;
    stopping = true;
    clearInterval(worker);
    await new Promise(resolve => server.close(resolve));
    await service.stop();
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
