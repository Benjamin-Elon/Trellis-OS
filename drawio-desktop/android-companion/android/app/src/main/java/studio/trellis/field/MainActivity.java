package studio.trellis.field;

import com.getcapacitor.BridgeActivity;
import androidx.activity.OnBackPressedCallback; // NEW

public class MainActivity extends BridgeActivity { // CHANGE: register only the fixed native field adapter.
    @Override public void onCreate(android.os.Bundle state) { // CHANGE
        registerPlugin(TrellisSyncPlugin.class);
        registerPlugin(MessageNotifications.class); // NEW
        super.onCreate(state);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                // The active screen cancels the event when it handles Back. Preserve the task at a root destination. // NEW
                getBridge().getWebView().evaluateJavascript("window.dispatchEvent(new Event('trellisBack',{cancelable:true}))",
                    result -> { if ("true".equals(result) && !isFinishing()) moveTaskToBack(true); });
            }
        });
    }
}
