package pe.profit.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.RemoteInput;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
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

public class ProfitSyncJobService extends JobService {
    public static final int JOB_ID = 7701;
    public static final int JOB_ID_FALLBACK = 7702;

    public static void schedule(Context ctx) {
        scheduleNextQuick(ctx, 20_000L);
        schedulePeriodicFallback(ctx);
    }

    public static void scheduleNextQuick(Context ctx, long delayMs) {
        try {
            JobScheduler js = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null) return;
            ComponentName cn = new ComponentName(ctx, ProfitSyncJobService.class);
            JobInfo.Builder b = new JobInfo.Builder(JOB_ID, cn)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setMinimumLatency(Math.max(10_000L, delayMs))
                    .setOverrideDeadline(Math.max(30_000L, delayMs + 25_000L));
            js.schedule(b.build());
        } catch (Exception ignored) {}
    }

    private static void schedulePeriodicFallback(Context ctx) {
        try {
            JobScheduler js = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null) return;
            ComponentName cn = new ComponentName(ctx, ProfitSyncJobService.class);
            JobInfo.Builder b = new JobInfo.Builder(JOB_ID_FALLBACK, cn)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPersisted(true)
                    .setPeriodic(15 * 60 * 1000L);
            js.schedule(b.build());
        } catch (Exception ignored) {}
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            try {
                checkUpdates(this);
            } finally {
                // Re-chain a quick background check (20-45s) with zero permanent notification
                scheduleNextQuick(this, 20_000L);
                jobFinished(params, false);
            }
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }

    private void checkUpdates(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(MainActivity.PREFS_NAME, MODE_PRIVATE);
        String token = prefs.getString(MainActivity.PREF_AUTH_TOKEN, "");
        if (token == null || token.isEmpty()) return;
        if (MainActivity.isForeground) return;

        HttpURLConnection conn = null;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    NotificationChannel ch = new NotificationChannel(
                            MainActivity.NOTIF_CHANNEL_ID,
                            "Alertas PROFIT",
                            NotificationManager.IMPORTANCE_HIGH
                    );
                    ch.enableVibration(true);
                    nm.createNotificationChannel(ch);
                }
            }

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
                            postAlert(ctx, "Nueva rutina: " + rtTitle, note, Math.abs(id.hashCode()) % 90000 + 3000);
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
                            postAlert(ctx, title, body, Math.abs(id.hashCode()) % 90000 + 4000);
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
                            if (notifiedAssign && rawText.toLowerCase().startsWith("nueva rutina asignada:")) continue;
                            String sender = userNames.containsKey(fromId) ? userNames.get(fromId) : "Mensaje nuevo";
                            postChat(ctx, fromId, sender, cleanText(rawText));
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

    private void postAlert(Context ctx, String title, String body, int notifId) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            Intent tap = new Intent(ctx, MainActivity.class);
            tap.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent pi = PendingIntent.getActivity(ctx, notifId, tap, flags);

            Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(ctx, MainActivity.NOTIF_CHANNEL_ID)
                    : new Notification.Builder(ctx);
            b.setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setAutoCancel(true)
                    .setContentIntent(pi)
                    .setStyle(new Notification.BigTextStyle().bigText(body));
            nm.notify(notifId, b.build());
        } catch (Exception ignored) {}
    }

    private void postChat(Context ctx, String peerId, String title, String body) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            int notifId = Math.abs((peerId != null ? peerId : "chat").hashCode()) % 100000 + 2000;

            Intent tap = new Intent(ctx, MainActivity.class);
            tap.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int immFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent tapPi = PendingIntent.getActivity(ctx, notifId, tap, immFlags);

            RemoteInput ri = new RemoteInput.Builder(ReplyReceiver.KEY_TEXT_REPLY).setLabel("Responder...").build();
            Intent replyIntent = new Intent(ctx, ReplyReceiver.class);
            replyIntent.setAction(ReplyReceiver.ACTION_REPLY);
            replyIntent.putExtra(ReplyReceiver.EXTRA_PEER_ID, peerId);
            replyIntent.putExtra(ReplyReceiver.EXTRA_PEER_NAME, title);
            replyIntent.putExtra(ReplyReceiver.EXTRA_NOTIF_ID, notifId);
            int mutFlags = Build.VERSION.SDK_INT >= 31
                    ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent replyPi = PendingIntent.getBroadcast(ctx, notifId, replyIntent, mutFlags);

            Notification.Action action = new Notification.Action.Builder(R.mipmap.ic_launcher, "Responder", replyPi)
                    .addRemoteInput(ri)
                    .build();

            Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(ctx, MainActivity.NOTIF_CHANNEL_ID)
                    : new Notification.Builder(ctx);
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
}
