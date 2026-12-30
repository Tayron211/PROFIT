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
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

public class ProfitSyncJobService extends JobService {
    public static final int JOB_ID = 7701;
    public static final int JOB_ID_FALLBACK = 7702;
    private static final Object SYNC_LOCK = new Object();

    public static void schedule(Context ctx) {
        scheduleNextQuick(ctx, 12_000L);
        schedulePeriodicFallback(ctx);
    }

    public static void scheduleNextQuick(Context ctx, long delayMs) {
        try {
            JobScheduler js = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null) return;
            ComponentName cn = new ComponentName(ctx, ProfitSyncJobService.class);
            JobInfo.Builder b = new JobInfo.Builder(JOB_ID, cn)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setMinimumLatency(Math.max(8_000L, delayMs))
                    .setOverrideDeadline(Math.max(22_000L, delayMs + 15_000L));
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
                // Re-chain a quick background check (12-27s) with zero permanent notification
                scheduleNextQuick(this, 12_000L);
                jobFinished(params, false);
            }
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }

    public static void runCheckFromOutside(Context ctx) {
        try {
            new ProfitSyncJobService().checkUpdates(ctx);
        } catch (Exception ignored) {}
    }

    private void checkUpdates(Context ctx) {
        synchronized (SYNC_LOCK) {
            checkUpdatesLocked(ctx);
        }
    }

    private void checkUpdatesLocked(Context ctx) {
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

            String currentToken = prefs.getString(MainActivity.PREF_AUTH_TOKEN, "");
            if (!token.equals(currentToken)) return;

            String lastUserId = prefs.getString("last_sync_user_id", "");
            boolean accountChanged = !myId.isEmpty() && !myId.equals(lastUserId);
            boolean initialized = !accountChanged && prefs.getBoolean("bg_sync_init", false);
            Set<String> seenAsg;
            Set<String> seenNotif;
            Set<String> seenMsg;
            if (accountChanged) {
                seenAsg = new LinkedHashSet<>();
                seenNotif = new LinkedHashSet<>();
                seenMsg = new LinkedHashSet<>();
                ChatNotifHelper.clearAll(ctx);
            } else {
                seenAsg = loadSeenSet(prefs, "seen_asg_csv", "seen_asg_ids");
                seenNotif = loadSeenSet(prefs, "seen_notif_csv", "seen_notif_ids");
                seenMsg = loadSeenSet(prefs, "seen_msg_csv", "seen_msg_ids");
            }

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
                        if (initialized && "student".equals(myRole) && !"completed".equals(a.optString("status", ""))) {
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
            long nowMs = System.currentTimeMillis();
            if (notifs != null) {
                for (int i = 0; i < notifs.length(); i++) {
                    JSONObject n = notifs.optJSONObject(i);
                    if (n == null) continue;
                    String id = n.optString("id", "");
                    if (id.isEmpty()) continue;
                    if (!seenNotif.contains(id)) {
                        seenNotif.add(id);
                        boolean isFresh = !isOlderThanMs(n.optString("created_at", ""), nowMs, 3 * 60 * 1000L);
                        boolean shouldAlert = (initialized || isFresh)
                                && ("coach".equals(myRole) || "assistant".equals(myRole))
                                && !n.optBoolean("read", false);
                        if (shouldAlert) {
                            String title = n.optString("title", "Progreso actualizado");
                            String body = cleanText(n.optString("body", "Actividad registrada."));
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
                    String toId = m.optString("to_id", "");
                    if (id.isEmpty()) continue;
                    if (!seenMsg.contains(id)) {
                        seenMsg.add(id);
                        if (!toId.isEmpty() && !toId.equals(myId)) continue;
                        String iso = m.optString("created_iso", "");
                        boolean isFresh = !isOlderThanMs(iso, nowMs, 3 * 60 * 1000L);
                        if ((initialized || isFresh) && !fromId.equals(myId) && !m.optBoolean("read", false)) {
                            // Skip stale historical messages older than 10 minutes
                            if (isOlderThanMs(iso, nowMs, 10 * 60 * 1000L)) continue;
                            String rawText = m.optString("text", "");
                            // Never fire a second duplicate push for auto-generated routine assignment chat messages
                            if (rawText.toLowerCase().startsWith("nueva rutina asignada:")) continue;
                            String sender = userNames.containsKey(fromId) ? userNames.get(fromId) : "Mensaje nuevo";
                            postChat(ctx, fromId, "PROFIT · " + sender, cleanText(rawText));
                        }
                    }
                }
            }

            // Use synchronous commit() with CSV strings (avoids Android putStringSet() persistence bugs causing duplicate alerts)
            prefs.edit()
                    .putBoolean("bg_sync_init", true)
                    .putString("last_sync_user_id", myId)
                    .putString("seen_asg_csv", setToCsv(seenAsg))
                    .putString("seen_notif_csv", setToCsv(seenNotif))
                    .putString("seen_msg_csv", setToCsv(seenMsg))
                    .commit();
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private boolean isOlderThanMs(String iso, long nowMs, long maxAgeMs) {
        if (iso == null || iso.length() < 19) return false;
        try {
            String base = iso.length() > 19 ? iso.substring(0, 19) + "Z" : iso + "Z";
            java.text.SimpleDateFormat sdf = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.US);
            sdf.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
            java.util.Date parsed = sdf.parse(base);
            if (parsed == null) return false;
            return (nowMs - parsed.getTime()) > maxAgeMs;
        } catch (Exception e) {
            return false;
        }
    }

    private Set<String> loadSeenSet(SharedPreferences prefs, String csvKey, String legacyKey) {
        Set<String> out = new LinkedHashSet<>();
        String csv = prefs.getString(csvKey, "");
        if (csv != null && !csv.isEmpty()) {
            for (String p : csv.split(",")) {
                if (p != null && !p.isEmpty()) out.add(p);
            }
        }
        try {
            Set<String> legacy = prefs.getStringSet(legacyKey, null);
            if (legacy != null) out.addAll(legacy);
        } catch (Exception ignored) {}
        return out;
    }

    private String setToCsv(Set<String> set) {
        StringBuilder sb = new StringBuilder();
        int count = 0;
        for (String id : set) {
            if (id == null || id.isEmpty()) continue;
            if (count >= 250) break;
            if (sb.length() > 0) sb.append(',');
            sb.append(id);
            count++;
        }
        return sb.toString();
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
        ChatNotifHelper.appendAndShow(ctx, peerId, title, title, body, false, false);
    }
}
