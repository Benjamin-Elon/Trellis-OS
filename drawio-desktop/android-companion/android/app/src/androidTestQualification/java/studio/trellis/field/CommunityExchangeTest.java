package studio.trellis.field;

import android.app.Instrumentation;
import android.content.Intent;
import android.os.SystemClock;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

/** Run the packaged modules through Capacitor on a disposable installation only. */ // NEW
public class CommunityExchangeTest {
    private final Instrumentation runner = InstrumentationRegistry.getInstrumentation();

    private String evaluate(MainActivity activity, String script) throws Exception {
        ArrayBlockingQueue<String> result = new ArrayBlockingQueue<>(1);
        runner.runOnMainSync(() -> activity.getBridge().getWebView().evaluateJavascript(script, result::offer));
        String value = result.poll(10, TimeUnit.SECONDS);
        assertNotNull("WebView did not respond", value);
        return value;
    }

    @Test public void encryptedRoundTrip() throws Exception {
        assertEquals("studio.trellis.field.qualification", runner.getTargetContext().getPackageName());
        String challenge = InstrumentationRegistry.getArguments().getString("challenge", "");
        assertTrue(challenge.matches("[a-f0-9]{32}"));
        String anchor = InstrumentationRegistry.getArguments().getString("anchor", ""); // NEW
        boolean restore = "true".equals(InstrumentationRegistry.getArguments().getString("restore")); // NEW
        assertTrue(anchor.isEmpty() || anchor.matches("[a-f0-9]{64}"));
        Intent intent = new Intent(runner.getTargetContext(), MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        MainActivity activity = (MainActivity) runner.startActivitySync(intent);
        boolean stream = "true".equals(InstrumentationRegistry.getArguments().getString("usbStream"));
        try (UsbPipe pipe = stream ? new UsbPipe() : null) {
            long deadline = SystemClock.elapsedRealtime() + 120000;
            while (!"true".equals(evaluate(activity, "document.readyState === 'complete' && !!window.TrellisMobileCommunity"))) {
                assertTrue("Packaged community modules did not load", SystemClock.elapsedRealtime() < deadline);
                SystemClock.sleep(200);
            }
            java.io.File file = new java.io.File(activity.getFilesDir(), "usb-recovery.json"); // NEW
            String backup = restore ? new String(java.nio.file.Files.readAllBytes(file.toPath()), java.nio.charset.StandardCharsets.UTF_8) : "";
            evaluate(activity, "window.usbChallenge = " + JSONObject.quote(challenge) + ";"
                + "window.usbBackup = " + JSONObject.quote(backup) + ";"
                + "window.usbAnchor = " + JSONObject.quote(anchor) + ";" // NEW
                + "window.usbStage = 'module'; const usb = document.createElement('script');"
                + "usb.type='module'; usb.src='/community-exchange.js';"
                + "usb.onerror=()=>window.usbStage='module failed'; document.head.appendChild(usb); void 0;");
            String state;
            do {
                SystemClock.sleep(250);
                state = evaluate(activity, "window.usbStage");
                if ("\"verified\"".equals(state)) { // CHANGE
                    if (anchor.isEmpty() && !restore) {
                        JSONObject exported = new JSONObject(evaluate(activity, "window.usbExport"));
                        java.nio.file.Files.write(file.toPath(), exported.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
                    }
                    return;
                }
            } while (!state.contains("failed") && SystemClock.elapsedRealtime() < deadline);
            fail("Encrypted exchange stopped at " + state);
        } finally {
            TrellisSyncPlugin.stopAll();
            runner.runOnMainSync(activity::finish);
        }
    }
}
