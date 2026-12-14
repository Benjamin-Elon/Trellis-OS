package studio.trellis.field;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** Only opaque conversation targets cross this boundary. The signed-in library resolves every tap again. */ // NEW
@CapacitorPlugin(name = "MessageNotifications", permissions = {
    @Permission(alias = "messages", strings = { android.Manifest.permission.POST_NOTIFICATIONS })
})
public final class MessageNotifications extends Plugin {
    private static final String CHANNEL = "trellis-messages";
    private static final String TARGET = "trellis.message.target";
    private static final int NOTICE = 2;
    private NotificationManager manager;
    private String pending;

    @Override public void load() {
        manager = getContext().getSystemService(NotificationManager.class);
        handleOnNewIntent(getActivity().getIntent());
    }
    @Override protected synchronized void handleOnNewIntent(Intent intent) {
        if (intent == null) return;
        String target = intent.getStringExtra(TARGET);
        intent.removeExtra(TARGET);
        if (target != null && target.matches("[a-f0-9]{64}")) pending = target;
    }
    @PluginMethod public synchronized void takeTarget(PluginCall call) {
        String value = pending; pending = null;
        call.resolve(new JSObject().put("target", value == null ? "" : value));
    }
    private boolean allowed() {
        NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
        return manager.areNotificationsEnabled() && channel != null && channel.getImportance() != NotificationManager.IMPORTANCE_NONE &&
            (Build.VERSION.SDK_INT < 33 || getPermissionState("messages") == PermissionState.GRANTED);
    }
    @PluginMethod public void enable(PluginCall call) {
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Community messages", NotificationManager.IMPORTANCE_DEFAULT));
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("messages") != PermissionState.GRANTED)
            requestPermissionForAlias("messages", call, "permissionResult");
        else permissionResult(call);
    }
    @PermissionCallback private void permissionResult(PluginCall call) {
        call.resolve(new JSObject().put("allowed", allowed()));
    }
    @PluginMethod public void show(PluginCall call) {
        String target = call.getString("target", "");
        if (!target.matches("[a-f0-9]{64}")) { call.reject("Invalid message target."); return; }
        if (!allowed()) { call.resolve(new JSObject().put("posted", false)); return; }
        Intent intent = new Intent(getContext(), MainActivity.class).setAction(CHANNEL + "." + target).putExtra(TARGET, target);
        PendingIntent open = PendingIntent.getActivity(getContext(), 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification notification = new Notification.Builder(getContext(), CHANNEL)
            .setContentTitle("Trellis Field").setContentText("You have a new message.")
            .setSmallIcon(android.R.drawable.stat_notify_chat).setVisibility(Notification.VISIBILITY_PRIVATE)
            .setAutoCancel(true).setContentIntent(open).build();
        try {
            manager.notify(target, NOTICE, notification);
            call.resolve(new JSObject().put("posted", true));
        } catch (SecurityException denied) { call.resolve(new JSObject().put("posted", false)); }
    }
    /** Leave the separate foreground synchronization service running. */ // NEW
    @PluginMethod public synchronized void clear(PluginCall call) {
        String target = call.getString("target", "");
        if (target.matches("[a-f0-9]{64}")) manager.cancel(target, NOTICE);
        else {
            pending = null;
            for (android.service.notification.StatusBarNotification notice : manager.getActiveNotifications())
                if (notice.getId() == NOTICE && CHANNEL.equals(notice.getNotification().getChannelId())) manager.cancel(notice.getTag(), NOTICE);
        }
        call.resolve();
    }
}
