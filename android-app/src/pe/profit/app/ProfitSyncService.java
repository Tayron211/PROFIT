package pe.profit.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.RemoteInput;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

public class ProfitSyncService extends Service {
    private static final String SYNC_CHANNEL_ID = "profit_bg_sync";
    private static final int FG_ID = 9100;
    private static final long POLL_MS = 15000L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean running = false;

    private final Runnable pollTask = new Runnable() {
        @Override
        public void run() {
            if (!running) return;
            new Thread(ProfitSyncService.this::checkUpdates).start();
            handler.postDelayed(this, POLL_MS);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        startForegroundSilent();
        running = true;
        handler.postDelayed(pollTask, 4000L);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startForegroundSilent();
        if (!running) {
            running = true;
            handler.postDelayed(pollTask, 2000L);
        }
        return START_STICKY;
    }

    private void startForegroundSilent() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    NotificationChannel ch = new NotificationChannel(
                            SYNC_CHANNEL_ID,
                            "Sincronización PROFIT",
                            NotificationManager.IMPORTANCE_MIN
                    );
                    ch.setShowBadge(false);
                    ch.setSound(null, null);
                    nm.createNotificationChannel(ch);

                    NotificationChannel alertsCh = new NotificationChannel(
                            MainActivity.NOTIF_CHANNEL_ID,
                            "Alertas PROFIT",
                            NotificationManager.IMPORTANCE_HIGH
                    );
                    alertsCh.enableVibration(true);
                    nm.createNotificationChannel(alertsCh);
                }
            }
            Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(this, SYNC_CHANNEL_ID)
                    : new Notification.Builder(this);
            b.setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle("PROFIT")
                    .setContentText("Alertas en segundo plano activas")
                    .setOngoing(true);
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                b.setPriority(Notification.PRIORITY_MIN);
            }
            startForeground(FG_ID, b.build());
        } catch (Exception ignored) {}
    }

    private void checkUpdates() {
        SharedPreferences prefs = getSharedPreferences(MainActivity.PREFS_NAME, MODE_PRIVATE);
        String token = prefs.getString(MainActivity.PREF_AUTH_TOKEN, "");
        if (token == null || token.isEmpty()) return;

        // If the app is currently open in foreground, WebView JS already notifies to avoid duplicates
        if (MainActivity.isForeground) return;

        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://profit-pe.pages.dev/api/bootstrap");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setRequestProperty("Authorization", "Bearer " + token);
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            if (conn.getResponseCode() != 200) return;

            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
            }

            JSONObject data = new JSONObject(sb.toString());
            JSONObject me = data.optJSONObject("user");
            if (me == null) return;
            String myId = me.optString("id", "");
            String myRole = me.optString("role", "student");

            Map<String, String> userNames = new HashMap<>();
            JSONArray users = data.optJSONArray("users");
            if (users != null) {
                for (int i = 0; i < users.length(); i++) {
                    JSONObject u = users.optJSONObject(i);
                    if (u != null) userNames.put(u.optString("id"), u.optString("name", "Usuario"));
                }
            }

            Map<String, String> routineTitles = new HashMap<>();
            JSONArray customRts = data.optJSONArray("custom_routines");
            if (customRts != null) {
                for (int i = 0; i < customRts.length(); i++) {
                    JSONObject r = customRts.optJSONObject(i);
                    if (r != null) routineTitles.put(r.optString("id"), r.optString("title", "Plan personalizado"));
                }
            }

            boolean initialized = prefs.getBoolean("bg_sync_init", false);
            Set<String> seenAsg = new HashSet<>(prefs.getStringSet("seen_asg_ids", new HashSet<>()));
            Set<String> seenNotif = new HashSet<>(prefs.getStringSet("seen_notif_ids", new HashSet<>()));
            Set<String> seenMsg = new HashSet<>(prefs.getStringSet("seen_msg_ids", new HashSet<>()));

            boolean notifiedAssign = false;
            JSONArray asgs = data.optJSONArray("assignments");
            if (asgs != null) {
                for (int i = 0; i < asgs.length(); i++) {
                    JSONObject a = asgs.optJSONObject(i);
                    if (a == null) continue;
                    String id = a.optString("id", "");
                    if (id.isEmpty()) continue;
                    if (!seenAsg.contains(id)) {
                        seenAsg.add(id);
                        if (initialized && "student".equals(myRole)) {
                            String rtId = a.optString("routine_id", "");
                            String rtTitle = routineTitles.containsKey(rtId) ? routineTitles.get(rtId) : a.optString("routine_title", "");
                            if (rtTitle.isEmpty() || rtTitle.startsWith("rt-")) rtTitle = "Nuevo plan de entrenamiento";
                            String note = cleanText(a.optString("coach_note", ""));
                            if (note.isEmpty()) note = "Ya está listo en Mi rutina.";
                            postAlert("Nueva rutina: " + rtTitle, note, Math.abs(id.hashCode()) % 90000 + 3000);
                            notifiedAssign = true;
                        }
                    }
                }
            }

            JSONArray notifs = data.optJSONArray("notifications");
            if (notifs != null) {
                for (int i = 0; i < notifs.length(); i++) {
                    JSONObject n = notifs.optJSONObject(i);
                    if (n == null) continue;
                    String id = n.optString("id", "");
                    if (id.isEmpty()) continue;
                    if (!seenNotif.contains(id)) {
                        seenNotif.add(id);
                        if (initialized && "coach".equals(myRole) && !n.optBoolean("read", false)) {
                            String title = n.optString("title", "Progreso actualizado");
                            String body = cleanText(n.optString("body", "Un alumno completó su sesión."));
                            postAlert(title, body, Math.abs(id.hashCode()) % 90000 + 4000);
                        }
                    }
                }
            }

            JSONArray msgs = data.optJSONArray("messages");
            if (msgs != null) {
                for (int i = 0; i < msgs.length(); i++) {
                    JSONObject m = msgs.optJSONObject(i);
                    if (m == null) continue;
                    String id = m.optString("id", "");
                    String fromId = m.optString("from_id", "");
                    if (id.isEmpty()) continue;
                    if (!seenMsg.contains(id)) {
                        seenMsg.add(id);
                        if (initialized && !fromId.equals(myId) && !m.optBoolean("read", false)) {
                            String rawText = m.optString("text", "");
                            if (notifiedAssign && rawText.toLowerCase().startsWith("nueva rutina asignada:")) {
                                continue;
                            }
                            String sender = userNames.containsKey(fromId) ? userNames.get(fromId) : "Mensaje nuevo";
                            postChat(fromId, sender, cleanText(rawText));
                        }
                    }
                }
            }

            prefs.edit()
                    .putBoolean("bg_sync_init", true)
                    .putStringSet("seen_asg_ids", seenAsg)
                    .putStringSet("seen_notif_ids", seenNotif)
                    .putStringSet("seen_msg_ids", seenMsg)
                    .apply();
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private String cleanText(String s) {
        if (s == null) return "";
        return s.replaceAll("\\[\\[routine:[^|\\]]+\\|[^\\]]+\\]\\]", "")
                .replaceAll("\\[\\[ex:[^|\\]]+\\|([^\\]]+)\\]\\]", "@$1")
                .replaceAll("\\s{2,}", " ")
                .trim();
    }

    private void postAlert(String title, String body, int notifId) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            Intent tap = new Intent(this, MainActivity.class);
            tap.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent pi = PendingIntent.getActivity(this, notifId, tap, flags);

            Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(this, MainActivity.NOTIF_CHANNEL_ID)
                    : new Notification.Builder(this);
            b.setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setAutoCancel(true)
                    .setContentIntent(pi)
                    .setStyle(new Notification.BigTextStyle().bigText(body));
            nm.notify(notifId, b.build());
        } catch (Exception ignored) {}
    }

    private void postChat(String peerId, String title, String body) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            int notifId = Math.abs((peerId != null ? peerId : "chat").hashCode()) % 100000 + 2000;

            Intent tap = new Intent(this, MainActivity.class);
            tap.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int immFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent tapPi = PendingIntent.getActivity(this, notifId, tap, immFlags);

            RemoteInput ri = new RemoteInput.Builder(ReplyReceiver.KEY_TEXT_REPLY).setLabel("Responder...").build();
            Intent replyIntent = new Intent(this, ReplyReceiver.class);
            replyIntent.setAction(ReplyReceiver.ACTION_REPLY);
            replyIntent.putExtra(ReplyReceiver.EXTRA_PEER_ID, peerId);
            replyIntent.putExtra(ReplyReceiver.EXTRA_PEER_NAME, title);
            replyIntent.putExtra(ReplyReceiver.EXTRA_NOTIF_ID, notifId);
            int mutFlags = Build.VERSION.SDK_INT >= 31
                    ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent replyPi = PendingIntent.getBroadcast(this, notifId, replyIntent, mutFlags);

            Notification.Action action = new Notification.Action.Builder(R.mipmap.ic_launcher, "Responder", replyPi)
                    .addRemoteInput(ri)
                    .build();

            Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(this, MainActivity.NOTIF_CHANNEL_ID)
                    : new Notification.Builder(this);
            b.setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setAutoCancel(true)
                    .setCategory(Notification.CATEGORY_MESSAGE)
                    .setContentIntent(tapPi)
                    .addAction(action)
                    .setStyle(new Notification.BigTextStyle().bigText(body));
            nm.notify(notifId, b.build());
        } catch (Exception ignored) {}
    }

    @Override
    public void onDestroy() {
        running = false;
        handler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
