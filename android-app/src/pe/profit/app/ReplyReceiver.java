package pe.profit.app;

import android.app.RemoteInput;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import org.json.JSONObject;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

public class ReplyReceiver extends BroadcastReceiver {
    public static final String ACTION_REPLY = "pe.profit.app.ACTION_CHAT_REPLY";
    public static final String KEY_TEXT_REPLY = "key_text_reply";
    public static final String EXTRA_PEER_ID = "peer_id";
    public static final String EXTRA_NOTIF_ID = "notif_id";
    public static final String EXTRA_PEER_NAME = "peer_name";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!ACTION_REPLY.equals(intent.getAction())) return;
        Bundle remoteInput = RemoteInput.getResultsFromIntent(intent);
        if (remoteInput == null) return;
        CharSequence replyChars = remoteInput.getCharSequence(KEY_TEXT_REPLY);
        String replyText = replyChars != null ? replyChars.toString().trim() : "";
        String peerId = intent.getStringExtra(EXTRA_PEER_ID);
        String peerName = intent.getStringExtra(EXTRA_PEER_NAME);
        if (replyText.isEmpty() || peerId == null || peerId.isEmpty()) return;

        SharedPreferences prefs = context.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE);
        String token = prefs.getString(MainActivity.PREF_AUTH_TOKEN, "");

        final PendingResult pending = goAsync();
        new Thread(() -> {
            boolean ok = false;
            try {
                URL url = new URL("https://profit-pe.pages.dev/api/messages");
                HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                if (token != null && !token.isEmpty()) {
                    conn.setRequestProperty("Authorization", "Bearer " + token);
                }
                conn.setDoOutput(true);
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(10000);

                JSONObject body = new JSONObject();
                body.put("to_id", peerId);
                body.put("text", replyText);
                byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bytes);
                }
                int code = conn.getResponseCode();
                ok = code >= 200 && code < 300;
                conn.disconnect();
            } catch (Exception ignored) {}

            // Keep the full MessagingStyle conversation & RemoteInput alive like WhatsApp!
            if (ok) {
                ChatNotifHelper.appendAndShow(context, peerId, peerName, "Tú", replyText, true, true);
            } else {
                ChatNotifHelper.appendAndShow(context, peerId, peerName, "PROFIT", "No se pudo enviar. Reintenta.", true, true);
            }
            pending.finish();
        }).start();
    }
}
