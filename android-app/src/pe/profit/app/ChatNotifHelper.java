package pe.profit.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Person;
import android.app.RemoteInput;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;

public class ChatNotifHelper {
    private static final int MAX_HISTORY = 8;

    public static void appendAndShow(Context ctx, String peerId, String peerName, String senderName, String text, boolean isSelf, boolean silentUpdate) {
        if (ctx == null || text == null || text.trim().isEmpty()) return;
        String safePeerId = (peerId != null && !peerId.isEmpty()) ? peerId : "chat";
        String safePeerName = (peerName != null && !peerName.isEmpty()) ? peerName : "PROFIT";
        String safeSender = isSelf ? "Tú" : ((senderName != null && !senderName.isEmpty()) ? senderName : safePeerName);
        int notifId = Math.abs(safePeerId.hashCode()) % 100000 + 2000;

        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = new NotificationChannel(
                        MainActivity.NOTIF_CHANNEL_ID,
                        "Alertas PROFIT",
                        NotificationManager.IMPORTANCE_HIGH
                );
                ch.enableVibration(true);
                nm.createNotificationChannel(ch);
            }

            SharedPreferences prefs = ctx.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE);
            String key = "chat_hist_" + safePeerId;
            JSONArray hist;
            try {
                hist = new JSONArray(prefs.getString(key, "[]"));
            } catch (Exception e) {
                hist = new JSONArray();
            }

            JSONObject entry = new JSONObject();
            entry.put("sender", safeSender);
            entry.put("text", text.trim());
            entry.put("ts", System.currentTimeMillis());
            entry.put("self", isSelf);
            hist.put(entry);

            // Keep only the most recent messages so the shade stays clean like WhatsApp
            JSONArray trimmed = new JSONArray();
            int start = Math.max(0, hist.length() - MAX_HISTORY);
            for (int i = start; i < hist.length(); i++) {
                trimmed.put(hist.get(i));
            }
            prefs.edit().putString(key, trimmed.toString()).apply();

            Intent tap = new Intent(ctx, MainActivity.class);
            tap.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int immFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent tapPi = PendingIntent.getActivity(ctx, notifId, tap, immFlags);

            RemoteInput ri = new RemoteInput.Builder(ReplyReceiver.KEY_TEXT_REPLY)
                    .setLabel("Responder a " + safePeerName + "...")
                    .build();
            Intent replyIntent = new Intent(ctx, ReplyReceiver.class);
            replyIntent.setAction(ReplyReceiver.ACTION_REPLY);
            replyIntent.putExtra(ReplyReceiver.EXTRA_PEER_ID, safePeerId);
            replyIntent.putExtra(ReplyReceiver.EXTRA_PEER_NAME, safePeerName);
            replyIntent.putExtra(ReplyReceiver.EXTRA_NOTIF_ID, notifId);
            int mutFlags = Build.VERSION.SDK_INT >= 31
                    ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent replyPi = PendingIntent.getBroadcast(ctx, notifId, replyIntent, mutFlags);

            Notification.Action replyAction = new Notification.Action.Builder(
                    R.mipmap.ic_launcher,
                    "Responder",
                    replyPi
            )
                    .addRemoteInput(ri)
                    .build();

            Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(ctx, MainActivity.NOTIF_CHANNEL_ID)
                    : new Notification.Builder(ctx);
            b.setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle(safePeerName)
                    .setContentText(text.trim())
                    .setContentIntent(tapPi)
                    .setAutoCancel(false)
                    .setOnlyAlertOnce(silentUpdate)
                    .addAction(replyAction);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                Person mePerson = new Person.Builder().setName("Tú").build();
                Notification.MessagingStyle style = new Notification.MessagingStyle(mePerson)
                        .setConversationTitle(safePeerName);
                for (int i = 0; i < trimmed.length(); i++) {
                    JSONObject m = trimmed.optJSONObject(i);
                    if (m == null) continue;
                    boolean mSelf = m.optBoolean("self", false);
                    String mText = m.optString("text", "");
                    long mTs = m.optLong("ts", System.currentTimeMillis());
                    String mSender = m.optString("sender", safePeerName);
                    Person p = mSelf ? null : new Person.Builder().setName(mSender).build();
                    style.addMessage(mText, mTs, p);
                }
                b.setStyle(style);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                Notification.MessagingStyle style = new Notification.MessagingStyle("Tú")
                        .setConversationTitle(safePeerName);
                for (int i = 0; i < trimmed.length(); i++) {
                    JSONObject m = trimmed.optJSONObject(i);
                    if (m == null) continue;
                    boolean mSelf = m.optBoolean("self", false);
                    String mText = m.optString("text", "");
                    long mTs = m.optLong("ts", System.currentTimeMillis());
                    String mSender = m.optString("sender", safePeerName);
                    style.addMessage(mText, mTs, mSelf ? null : mSender);
                }
                b.setStyle(style);
            } else {
                b.setStyle(new Notification.BigTextStyle().bigText(text.trim()));
            }

            nm.notify(notifId, b.build());
        } catch (Exception ignored) {}
    }

    public static void clearHistory(Context ctx, String peerId) {
        if (ctx == null || peerId == null || peerId.isEmpty()) return;
        ctx.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .remove("chat_hist_" + peerId)
                .apply();
    }

    public static void clearAll(Context ctx) {
        if (ctx == null) return;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE);
            SharedPreferences.Editor ed = prefs.edit();
            for (String k : prefs.getAll().keySet()) {
                if (k != null && k.startsWith("chat_hist_")) {
                    ed.remove(k);
                }
            }
            ed.commit();
        } catch (Exception ignored) {}
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancelAll();
        } catch (Exception ignored) {}
    }
}
