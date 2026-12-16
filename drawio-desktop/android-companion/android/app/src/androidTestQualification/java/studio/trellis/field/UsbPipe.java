package studio.trellis.field;

import java.io.Closeable;
import java.io.IOException;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/** Pair local HTTPS connections with ADB stdio streams. No TLS termination on the relay. */
final class UsbPipe implements Closeable {
    private final ServerSocket client, usb;
    private final Set<Socket> connections = ConcurrentHashMap.newKeySet();
    private final Thread listener;

    UsbPipe() throws IOException {
        InetAddress local = InetAddress.getByName("127.0.0.1");
        int port = URI.create(BuildConfig.TRELLIS_BROKER_URL).getPort();
        client = new ServerSocket(port, 8, local);
        try { usb = new ServerSocket(port + 1, 8, local); }
        catch (IOException e) { client.close(); throw e; }
        listener = new Thread(this::accept, "qualification-usb");
        listener.start();
    }

    private void accept() {
        try {
            while (!client.isClosed()) {
                Socket app = client.accept();
                connections.add(app);
                Socket host = usb.accept();
                connections.add(host);
                new Thread(() -> copy(app, host, true)).start();
                new Thread(() -> copy(host, app, false)).start();
            }
        } catch (IOException ignored) { /* closed when instrumentation finishes */ }
    }

    private void copy(Socket input, Socket output, boolean encode) {
        try {
            // Windows adb stdio translates CR/LF and treats 0x1a as end-of-file.
            if (encode) {
                byte[] bytes = new byte[16384];
                int count;
                while ((count = input.getInputStream().read(bytes)) != -1) {
                    output.getOutputStream().write(Base64.getEncoder().encode(java.util.Arrays.copyOf(bytes, count)));
                    output.getOutputStream().write('\n');
                }
            } else {
                BufferedReader lines = new BufferedReader(new InputStreamReader(input.getInputStream(), StandardCharsets.US_ASCII));
                for (String line; (line = lines.readLine()) != null;) {
                    if (line.length() > 87384) throw new IOException("Oversized USB frame");
                    if (!line.isEmpty()) output.getOutputStream().write(Base64.getDecoder().decode(line));
                }
            }
        } catch (IOException | IllegalArgumentException ignored) { /* a closed connection reaches the real HTTPS client */ }
        finally {
            for (Socket socket : new Socket[]{input, output}) {
                try { socket.close(); } catch (IOException ignored) {}
                connections.remove(socket);
            }
        }
    }

    public void close() throws IOException {
        client.close();
        usb.close();
        try { listener.join(1000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        for (Socket socket : connections) socket.close();
    }
}
