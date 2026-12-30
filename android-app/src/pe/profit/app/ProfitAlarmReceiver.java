package pe.profit.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.SystemClock;

public class ProfitAlarmReceiver extends BroadcastReceiver {
    public static final String ACTION_BG_SYNC = "pe.profit.app.ACTION_BG_SYNC";
    private static final int ALARM_REQ_CODE = 8801;

    public static void scheduleNext(Context ctx, long delayMs) {
        try {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent intent = new Intent(ctx, ProfitAlarmReceiver.class);
            intent.setAction(ACTION_BG_SYNC);
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent pi = PendingIntent.getBroadcast(ctx, ALARM_REQ_CODE, intent, flags);
            long triggerAt = SystemClock.elapsedRealtime() + Math.max(15_000L, delayMs);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            } else {
                am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null) return;
        final PendingResult pending = goAsync();
        final android.os.PowerManager pm = (android.os.PowerManager) context.getSystemService(Context.POWER_SERVICE);
        final android.os.PowerManager.WakeLock wl = pm != null
                ? pm.newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "profit:bg_sync")
                : null;
        if (wl != null) {
            try { wl.acquire(10_000L); } catch (Exception ignored) {}
        }
        new Thread(() -> {
            try {
                ProfitSyncJobService.schedule(context);
                ProfitSyncJobService.runCheckFromOutside(context);
                scheduleNext(context, 20_000L);
            } catch (Exception ignored) {
            } finally {
                if (wl != null && wl.isHeld()) {
                    try { wl.release(); } catch (Exception ignored) {}
                }
                pending.finish();
            }
        }).start();
    }
}
