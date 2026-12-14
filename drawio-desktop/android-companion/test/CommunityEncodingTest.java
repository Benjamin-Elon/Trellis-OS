package studio.trellis.field;

import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

/** Exercise the compiled app's encoder against JSON.stringify vectors supplied by Node. */ // NEW
public final class CommunityEncodingTest {
    public static void main(String[] vectors) throws Exception {
        Method quote = CommunityCrypto.class.getDeclaredMethod("quote", String.class);
        quote.setAccessible(true);
        for (String vector : vectors) {
            String input = new String(Base64.getDecoder().decode(vector), StandardCharsets.UTF_8);
            String encoded = (String)quote.invoke(null, input);
            System.out.println(Base64.getEncoder().encodeToString(encoded.getBytes(StandardCharsets.UTF_8)));
        }
    }
}
