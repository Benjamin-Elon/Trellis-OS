/** NEW: isolated loopback STARTTLS sink. The generated certificate is trusted only by this transport. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import net from 'node:net';
import tls from 'node:tls';
import { smtpDelivery } from '../src/main/trellis-mail-smtp.js';

function certificate() {
    if (process.platform === 'win32') {
        const script = [
            '$k = [System.Security.Cryptography.RSA]::Create(2048)',
            '$req = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new("CN=localhost",$k,[System.Security.Cryptography.HashAlgorithmName]::SHA256,[System.Security.Cryptography.RSASignaturePadding]::Pkcs1)',
            '$names = [System.Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()',
            '$names.AddIpAddress([System.Net.IPAddress]::Loopback)',
            '$names.AddDnsName("localhost")',
            '$req.CertificateExtensions.Add($names.Build())',
            '$cert = $req.CreateSelfSigned([DateTimeOffset]::Now.AddMinutes(-5),[DateTimeOffset]::Now.AddDays(1))',
            '@{cert=$cert.ExportCertificatePem();key=$k.ExportPkcs8PrivateKeyPem()} | ConvertTo-Json'
        ];
        return JSON.parse(execFileSync('pwsh.exe', ['-NoProfile', '-Command', script.join(';')], { windowsHide: true }));
    }
    const pem = execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost',
        '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost', '-keyout', '/dev/stdout', '-out', '/dev/stdout'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return { key: pem, cert: pem };
}
test('authenticated SMTP upgrades to trusted TLS before sending the reviewed plain-text message', { timeout: 30000 }, async t => {
    const keys = certificate(), secureContext = tls.createSecureContext(keys), received = [];
    let authenticated = false, data = false;
    function listen(socket, secure) {
        let buffer = '';
        socket.on('error', () => {});
        function read(chunk) {
            buffer += chunk.toString();
            while (buffer.includes('\r\n')) {
                const index = buffer.indexOf('\r\n'), line = buffer.slice(0, index);
                buffer = buffer.slice(index + 2);
                if (data) {
                    if (line !== '.') { received.push(line); continue; }
                    data = false;
                } else if (line.startsWith('EHLO')) {
                    socket.write('250-localhost\r\n250 ' + (secure ? 'AUTH PLAIN' : 'STARTTLS') + '\r\n');
                    continue;
                } else if (line === 'STARTTLS') {
                    socket.off('data', read);
                    socket.write('220 ready\r\n');
                    listen(new tls.TLSSocket(socket, { isServer: true, secureContext }), true);
                    return;
                } else if (line.startsWith('AUTH PLAIN')) {
                    authenticated = secure;
                    socket.write('235 authorized\r\n');
                    continue;
                } else if (line === 'DATA') {
                    data = true;
                    socket.write('354 send\r\n');
                    continue;
                } else if (line === 'QUIT') return socket.end('221 bye\r\n');
                socket.write('250 ok\r\n');
            }
        }
        socket.on('data', read);
    }
    const server = net.createServer(socket => { listen(socket, false); socket.write('220 localhost\r\n'); });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const deliver = smtpDelivery({ host: '127.0.0.1', port: server.address().port, user: 'test', pass: 'test', ca: keys.cert });
    await deliver({ from: 'trellis@example.org', replyTo: 'grower@example.org', to: 'recipient@example.org',
        subject: 'Invitation', text: 'Visit https://example.org/connect#example' }, 'test');
    assert.equal(authenticated, true);
    const raw = received.join('\n');
    assert.match(raw, /^From: trellis@example.org$/m);
    assert.match(raw, /^To: recipient@example.org$/m);
    assert.match(raw, /^Reply-To: grower@example.org$/m);
    assert.match(raw, /connect#example/);
    assert.doesNotMatch(raw, /attachment/i);
});
