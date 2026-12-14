package studio.trellis.field;

import androidx.test.platform.app.InstrumentationRegistry;
import android.content.Context;
import android.util.Base64;
import java.io.File;
import java.io.IOException;
import java.util.UUID;
import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

/** Cross the real Android JSONObject and packaged native signer boundary. */ // NEW
public class CommunityCryptoTest {
    @Test public void pairedSignerSurvivesInterruptedInstallation() throws Exception { // NEW
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        String id = UUID.randomUUID().toString();
        CommunityCrypto signer = new CommunityCrypto(context);
        JSONObject request = new JSONObject().put("operation", "stage").put("deviceId", "transport")
            .put("requestId", UUID.randomUUID().toString()).put("pendingKey", Base64.encodeToString(new byte[32], Base64.NO_WRAP));
        JSONObject pending = signer.execute(request);
        assertFalse(pending.has("privateKey"));
        byte[] key = new byte[32]; key[0] = 42;
        request.put("identityId", id).put("operation", "adopt").put("wrapKey", Base64.encodeToString(key, Base64.NO_WRAP))
            .put("envelope", pending.getJSONObject("envelope")).put("publicKey", pending.getString("publicKey"));
        try {
            signer.execute(request);
            assertEquals(pending.getString("publicKey"), new CommunityCrypto(context).execute(request).getString("publicKey"));
            JSONObject other = signer.execute(new JSONObject(request.toString()).put("operation", "stage"));
            try {
                signer.execute(request.put("envelope", other.getJSONObject("envelope")).put("publicKey", other.getString("publicKey")));
                fail("Replaced an enrolled signer");
            } catch (IOException expected) { assertTrue(expected.getMessage().contains("another signing key")); }
            assertEquals(pending.getString("publicKey"), signer.execute(request.put("operation", "public")).getString("publicKey"));
        } finally { new File(context.getFilesDir(), "community-keys/" + id + ".json").delete(); }
    }
    @Test public void signExactJavaScriptBytes() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        String id = UUID.randomUUID().toString();
        CommunityCrypto signer = new CommunityCrypto(context);
        JSONObject request = new JSONObject().put("operation", "create").put("identityId", id)
            .put("deviceId", "test").put("wrapKey", Base64.encodeToString(new byte[32], Base64.NO_WRAP));
        try {
            signer.execute(request);
            String bytes = "{\"authorDeviceId\":\"test\",\"body\":[\"a/b+//==\",\"🌱\\n\",123,true,null]}";
            request.put("operation", "sign").put("payload", new JSONObject(bytes)).put("canonical", bytes);
            assertEquals(64, Base64.decode(signer.execute(request).getString("signature"), Base64.NO_WRAP).length);
            try {
                signer.execute(request.put("canonical", bytes.replace("test", "other")));
                fail("Accepted different signing bytes");
            } catch (IOException expected) { assertTrue(expected.getMessage().contains("Signing bytes")); }
        } finally {
            new File(context.getFilesDir(), "community-keys/" + id + ".json").delete();
        }
    }
}
