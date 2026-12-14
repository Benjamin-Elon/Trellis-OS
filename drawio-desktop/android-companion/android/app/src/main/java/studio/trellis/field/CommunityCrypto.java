package studio.trellis.field;

import android.content.Context;
import android.util.Base64;
import com.getcapacitor.JSObject;
import org.json.JSONObject;
import org.json.JSONArray; // NEW
import java.util.ArrayList; // NEW
import java.util.Collections; // NEW
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.concurrent.TimeUnit;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** Identity-password protected native signer. Neither private transport keys nor process arguments enter the WebView. */ // NEW
final class CommunityCrypto {
    private final Context context;
    CommunityCrypto(Context context) { this.context = context; }
    private File file(String identity) throws IOException {
        if (identity == null || !identity.matches("[A-Za-z0-9_-]{1,160}")) throw new IOException("Invalid identity.");
        return new File(context.getFilesDir(), "community-keys/" + identity + ".json");
    }
    private JSONObject crypt(JSONObject value, String key, String aad, boolean encrypt) throws Exception {
        byte[] bytes = Base64.decode(key, Base64.NO_WRAP);
        try {
            if (bytes.length != 32) throw new IOException("Invalid identity credential.");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            if (encrypt) cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(bytes, "AES"));
            else cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(bytes, "AES"), new GCMParameterSpec(128, Base64.decode(value.getString("iv"), Base64.NO_WRAP)));
            cipher.updateAAD(aad.getBytes(StandardCharsets.UTF_8));
            if (encrypt) return new JSONObject().put("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)).put("data", Base64.encodeToString(cipher.doFinal(value.toString().getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP));
            return new JSONObject(new String(cipher.doFinal(Base64.decode(value.getString("data"), Base64.NO_WRAP)), StandardCharsets.UTF_8));
        } finally { Arrays.fill(bytes, (byte) 0); }
    }
    /** Bounded standard-input protocol; no shell, networking, or arbitrary executable selection. */ // NEW
    private JSONObject helper(JSONObject request) throws Exception {
        File binary = new File(context.getApplicationInfo().nativeLibraryDir, "libtrelliscrypto.so");
        if (!binary.isFile()) throw new IOException("Community signing is unavailable in this build.");
        Process child = new ProcessBuilder(binary.getAbsolutePath()).start();
        try {
            byte[] input = request.toString().getBytes(StandardCharsets.UTF_8);
            if (input.length > 1024 * 1024) throw new IOException("Signing input exceeds its limit.");
            try (OutputStream stream = child.getOutputStream()) { stream.write(input); }
            if (!child.waitFor(15, TimeUnit.SECONDS)) throw new IOException("Community signing timed out.");
            if (child.exitValue() != 0) throw new IOException("Community signing failed.");
            ByteArrayOutputStream output = new ByteArrayOutputStream(); byte[] buffer = new byte[4096];
            try (InputStream stream = child.getInputStream()) { int count; while ((count = stream.read(buffer)) >= 0) { if (output.size() + count > 16384) throw new IOException("Invalid signing response."); output.write(buffer, 0, count); } }
            return new JSONObject(output.toString("UTF-8"));
        } finally { child.destroy(); }
    }
    private JSONObject read(File file) throws Exception { if (!file.isFile() || file.length() > 16384) throw new IOException("Identity signing key is unavailable."); return new JSONObject(new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8)); }
    private void save(File file, JSONObject value) throws Exception {
        file.getParentFile().mkdirs(); File temp = new File(file.getPath() + ".tmp");
        try (FileOutputStream stream = new FileOutputStream(temp)) { stream.write(value.toString().getBytes(StandardCharsets.UTF_8)); stream.getFD().sync(); }
        Files.move(temp.toPath(), file.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
    }
    /** JS JSON.stringify leaves slashes literal and escapes unpaired UTF-16 surrogates. */ // CHANGE
    private static String quote(String text) {
        StringBuilder out = new StringBuilder("\"");
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            switch (c) {
                case '"': case '\\': out.append('\\').append(c); break;
                case '\b': out.append("\\b"); break;
                case '\f': out.append("\\f"); break;
                case '\n': out.append("\\n"); break;
                case '\r': out.append("\\r"); break;
                case '\t': out.append("\\t"); break;
                default:
                    if (Character.isHighSurrogate(c) && i + 1 < text.length() && Character.isLowSurrogate(text.charAt(i + 1))) {
                        out.append(c).append(text.charAt(++i));
                    } else if (c < 32 || Character.isSurrogate(c)) {
                        out.append(String.format(java.util.Locale.ROOT, "\\u%04x", (int)c));
                    } else out.append(c);
            }
        }
        return out.append('"').toString();
    }
    /** Bind the native device checks to the exact canonical bytes being signed. */ // NEW
    private String canonical(Object value) throws Exception {
        if (value instanceof JSONObject) {
            JSONObject object = (JSONObject)value; ArrayList<String> keys = new ArrayList<>(); object.keys().forEachRemaining(keys::add); Collections.sort(keys);
            ArrayList<String> fields = new ArrayList<>(); for (String key : keys) fields.add(quote(key) + ":" + canonical(object.get(key))); // CHANGE
            return "{" + String.join(",", fields) + "}";
        }
        if (value instanceof JSONArray) { JSONArray array = (JSONArray)value; ArrayList<String> items = new ArrayList<>(); for (int i = 0; i < array.length(); i++) items.add(canonical(array.get(i))); return "[" + String.join(",", items) + "]"; }
        if (value == JSONObject.NULL) return "null";
        if (value instanceof Number) { // CHANGE: only interoperable protocol counters and timestamps may be signed.
            double n = ((Number)value).doubleValue();
            if (Math.abs(n) > 9007199254740991L || n != Math.rint(n)) throw new IOException("Invalid signing number.");
            return Long.toString((long)n);
        }
        return value instanceof String ? quote((String)value) : value.toString();
    } // NEW
    /** Pairing learns the identity only after desktop approval. Keep the pending key encrypted and bound to this transport. */ // NEW
    private JSObject stage(JSONObject request) throws Exception {
        String device = request.getString("deviceId");
        JSONObject secret = helper(new JSONObject().put("operation", "generate")).put("deviceId", device);
        String aad = "trellis-pair:" + request.getString("requestId") + ":" + device;
        return new JSObject().put("publicKey", secret.getString("publicKey"))
            .put("envelope", crypt(secret, request.getString("pendingKey"), aad, true));
    }
    /** A retry can finish an interrupted enrollment, but cannot replace an installed signer. */ // NEW
    private JSObject adopt(JSONObject request, String identity, File file) throws Exception {
        String device = request.getString("deviceId"), key = request.getString("wrapKey");
        String aad = "trellis-pair:" + request.getString("requestId") + ":" + device;
        JSONObject secret = crypt(request.getJSONObject("envelope"), request.getString("pendingKey"), aad, false);
        if (!device.equals(secret.getString("deviceId")) || !request.getString("publicKey").equals(secret.getString("publicKey")))
            throw new IOException("The approved key differs from this phone.");
        secret.put("identityId", identity);
        if (file.exists()) {
            JSONObject existing = crypt(read(file).getJSONObject("secret"), key, identity, false);
            if (!canonical(existing).equals(canonical(secret))) throw new IOException("This identity already has another signing key.");
        } else {
            save(file, new JSONObject().put("publicKey", secret.getString("publicKey")).put("secret", crypt(secret, key, identity, true)));
        }
        return new JSObject().put("publicKey", secret.getString("publicKey"));
    }
    JSObject execute(JSONObject request) throws Exception {
        if ("stage".equals(request.getString("operation"))) return stage(request); // NEW
        String identity = request.getString("identityId"), operation = request.getString("operation"); File file = file(identity);
        if (operation.equals("adopt")) return adopt(request, identity, file); // NEW
        if (operation.equals("create")) {
            if (file.exists()) throw new IOException("This identity already has a signing key.");
            JSONObject secret = helper(new JSONObject().put("operation", "generate")).put("identityId", identity).put("deviceId", request.getString("deviceId"));
            save(file, new JSONObject().put("publicKey", secret.getString("publicKey")).put("secret", crypt(secret, request.getString("wrapKey"), identity, true)));
            return new JSObject().put("publicKey", secret.getString("publicKey"));
        }
        JSONObject saved = read(file), secret = crypt(saved.getJSONObject("secret"), request.getString("wrapKey"), identity, false);
        if (operation.equals("public")) return new JSObject().put("publicKey", saved.getString("publicKey"));
        if (operation.equals("backup")) return new JSObject().put("envelope", crypt(secret, request.getString("backupKey"), "trellis-recovery:" + identity, true));
        if (!operation.equals("sign")) throw new IOException("Unsupported community key operation.");
        JSONObject payload = request.getJSONObject("payload");
        if (!canonical(payload).equals(request.getString("canonical"))) throw new IOException("Signing bytes differ from the checked payload."); // NEW
        if (!secret.getString("deviceId").equals(payload.optString("authorDeviceId", payload.optString("deviceId"))) || payload.has("identityId") && !identity.equals(payload.getString("identityId"))) throw new IOException("Signing authority differs from this identity device.");
        return new JSObject().put("signature", helper(new JSONObject().put("operation", "sign").put("privateKey", secret.getString("privateKey")).put("text", request.getString("canonical"))).getString("signature"));
    }
} // NEW
