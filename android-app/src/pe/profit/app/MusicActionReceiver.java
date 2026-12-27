package pe.profit.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class MusicActionReceiver extends BroadcastReceiver {
    public static final String ACTION_PREV = "pe.profit.app.MUSIC_PREV";
    public static final String ACTION_TOGGLE = "pe.profit.app.MUSIC_TOGGLE";
    public static final String ACTION_NEXT = "pe.profit.app.MUSIC_NEXT";

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent != null ? intent.getAction() : null;
        if (action == null) return;
        MainActivity inst = MainActivity.activeInstance;
        if (inst == null) return;
        if (ACTION_PREV.equals(action)) {
            inst.runMusicJs("window.ProfitMusic && window.ProfitMusic.prev && window.ProfitMusic.prev();");
        } else if (ACTION_TOGGLE.equals(action)) {
            inst.runMusicJs("window.ProfitMusic && window.ProfitMusic.togglePlay && window.ProfitMusic.togglePlay();");
        } else if (ACTION_NEXT.equals(action)) {
            inst.runMusicJs("window.ProfitMusic && window.ProfitMusic.next && window.ProfitMusic.next();");
        }
    }
}
