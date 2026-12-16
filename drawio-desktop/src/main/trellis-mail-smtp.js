/** NEW: only the isolated service loads the operator's SMTP account. */
import nodemailer from 'nodemailer';

export function smtpDelivery({ host, port, user, pass, ca }) {
    if (!host || !user || !pass || !Number.isInteger(port) || port < 1 || port > 65535)
        throw Error('Configure an authenticated SMTP server and port.');
    const transport = nodemailer.createTransport({
        host, port, secure: port === 465, requireTLS: true, auth: { user, pass },
        tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2', ...(ca ? { ca } : {}) },
        disableFileAccess: true, disableUrlAccess: true, logger: false, debug: false,
        connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 30000
    });
    return async ({ from, to, replyTo, subject, text }, id) => {
        const result = await transport.sendMail({ from, to, replyTo, subject, text,
            messageId: '<' + id + '@' + from.split('@')[1] + '>' });
        if (result.accepted?.length !== 1) throw Error('Delivery unconfirmed.');
    };
}
