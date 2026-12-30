package pe.profit.app;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.RemoteInput;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.MediaMetadata;
import android.media.MediaMetadataRetriever;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.os.PowerManager;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

public class MainActivity extends Activity {
    private static final String APP_URL = "https://profit-pe.pages.dev/";
    private static final String LOCAL_AUDIO_PREFIX = "https://profit-pe.pages.dev/__local_audio__/";
    private static final String LOCAL_COVER_PREFIX = "https://profit-pe.pages.dev/__local_cover__/";
    static final String PREFS_NAME = "profit_prefs";
    static final String PREF_AUTH_TOKEN = "auth_token";
    private static final String PREF_MUSIC_TREE = "music_tree_uri";
    private static final String PREF_MUSIC_CACHE = "music_tracks_cache_v4";
    static final String NOTIF_CHANNEL_ID = "profit_alerts";
    static final String MEDIA_CHANNEL_ID = "profit_media";
    private static final int MEDIA_NOTIF_ID = 9001;
    private static final String APP_VERSION_NAME = "4.3.6";
    private int lastTopInsetDp = 0;
    private int lastBottomInsetDp = 0;

    private void pushInsetsToWebView() {
        if (webView == null) return;
        final String js = "try{var r=document.documentElement;r.classList.add('is-apk-edge');r.style.setProperty('--native-sat','" + lastTopInsetDp + "px');r.style.setProperty('--native-sab','" + lastBottomInsetDp + "px');}catch(e){}";
        webView.post(() -> {
            try { webView.evaluateJavascript(js, null); } catch (Exception ignored) {}
        });
    }
    static MainActivity activeInstance;
    static volatile boolean isForeground = false;
    private static final int FILE_CHOOSER_REQ = 4102;
    private static final int FOLDER_PICKER_REQ = 4103;
    private static final int NOTIF_PERM_REQ = 4104;
    private int notifCounter = 1000;

    private FrameLayout rootLayout;
    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private MediaPlayer nativePlayer;
    private MediaSession mediaSession;
    private Bitmap nativeCoverBitmap;
    private long nativeDurationMs = 0L;
    private float nativeVolume = 1.0f;
    private String nativeTitle = "";
    private String nativeArtist = "";
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private Runnable nativeProgressTick;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeInstance = this;
        setupNotifications();

        webView = new WebView(this);
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        webView.setBackgroundColor(Color.parseColor("#090a0d"));
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportMultipleWindows(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setUserAgentString(s.getUserAgentString() + " PROFIT-Android-APK/" + APP_VERSION_NAME);

        webView.addJavascriptInterface(new ProfitBridge(), "ProfitAndroid");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                pushInsetsToWebView();
            }
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (url.startsWith(LOCAL_AUDIO_PREFIX)) {
                    WebResourceResponse audioResp = serveLocalAudio(request, url);
                    if (audioResp != null) return audioResp;
                }
                if (url.startsWith(LOCAL_COVER_PREFIX)) {
                    WebResourceResponse coverResp = serveLocalCover(url);
                    if (coverResp != null) return coverResp;
                    return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
                }
                // Offline-first: serve bundled static assets from APK assets/www/ (0ms load) while keeping /api/* and /version.json 100% live
                if (url.startsWith("https://profit-pe.pages.dev/")) {
                    try {
                        String rel = request.getUrl().getPath();
                        if (rel == null || rel.equals("/") || rel.isEmpty()) rel = "/index.html";
                        if (!rel.startsWith("/api/")
                                && !rel.equals("/version.json")
                                && !rel.startsWith("/downloads/")
                                && !rel.startsWith("/assets/3d/")
                                && !rel.startsWith("/__local_audio__/")
                                && !rel.startsWith("/__local_cover__/")) {
                            String assetPath = "www" + rel;
                            InputStream ais = getAssets().open(assetPath);
                            String mime = guessAssetMime(rel);
                            return new WebResourceResponse(mime, mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json") ? "UTF-8" : null, ais);
                        }
                    } catch (Exception ignored) {}
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost();
                if (host != null && (
                        host.endsWith("profit-pe.pages.dev") ||
                        host.endsWith("accounts.spotify.com") ||
                        host.endsWith("accounts.google.com") ||
                        host.endsWith("open.spotify.com") ||
                        host.endsWith("youtube.com") ||
                        host.endsWith("youtube-nocookie.com"))) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException ignored) {}
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView vw, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try {
                    Intent intent = params.createIntent();
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    startActivityForResult(intent, FILE_CHOOSER_REQ);
                    return true;
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
            }
        });

        rootLayout = new FrameLayout(this);
        boolean isNight = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        rootLayout.setBackgroundColor(Color.parseColor(isNight ? "#090a0d" : "#f4f5f8"));
        rootLayout.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            rootLayout.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets sys = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                );
                android.graphics.Insets ime = insets.getInsets(WindowInsets.Type.ime());
                float d = getResources().getDisplayMetrics().density;
                lastTopInsetDp = Math.round(sys.top / (d > 0 ? d : 1f));
                lastBottomInsetDp = Math.round(sys.bottom / (d > 0 ? d : 1f));
                // WebView llega hasta Y=0 (bajo la status bar); solo el teclado empuja hacia arriba
                v.setPadding(sys.left, 0, sys.right, Math.max(0, ime.bottom));
                pushInsetsToWebView();
                return WindowInsets.CONSUMED;
            });
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            );
            rootLayout.setOnApplyWindowInsetsListener((v, insets) -> {
                float d = getResources().getDisplayMetrics().density;
                lastTopInsetDp = Math.round(insets.getSystemWindowInsetTop() / (d > 0 ? d : 1f));
                lastBottomInsetDp = Math.round(insets.getSystemWindowInsetBottom() / (d > 0 ? d : 1f));
                v.setPadding(insets.getSystemWindowInsetLeft(), 0, insets.getSystemWindowInsetRight(), 0);
                pushInsetsToWebView();
                return insets.consumeSystemWindowInsets();
            });
        }

        setContentView(rootLayout);
        applySystemBars();
        startBgSyncService();
        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(APP_URL);
        }
    }

    private void applySystemBars() {
        boolean isNight = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        applySystemBarsForTheme(!isNight);
    }

    private void applySystemBarsForTheme(boolean isLight) {
        try {
            Window w = getWindow();
            w.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            w.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
            w.setStatusBarColor(Color.TRANSPARENT);
            w.setNavigationBarColor(Color.TRANSPARENT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                w.setStatusBarContrastEnforced(false);
                w.setNavigationBarContrastEnforced(false);
            }
            int bgFallback = Color.parseColor(isLight ? "#f4f5f8" : "#090a0d");
            if (rootLayout != null) rootLayout.setBackgroundColor(bgFallback);
            if (webView != null) webView.setBackgroundColor(bgFallback);
            View decor = w.getDecorView();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                android.view.WindowInsetsController ctrl = decor != null ? decor.getWindowInsetsController() : null;
                if (ctrl != null) {
                    int mask = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                            | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                    ctrl.setSystemBarsAppearance(isLight ? mask : 0, mask);
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && decor != null) {
                int flags = decor.getSystemUiVisibility();
                if (isLight) {
                    flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                } else {
                    flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                }
                decor.setSystemUiVisibility(flags);
            }
        } catch (Exception ignored) {}
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FOLDER_PICKER_REQ && resultCode == RESULT_OK && data != null && data.getData() != null) {
            Uri treeUri = data.getData();
            try {
                final int flags = data.getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                getContentResolver().takePersistableUriPermission(treeUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception ignored) {}
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            prefs.edit().putString(PREF_MUSIC_TREE, treeUri.toString()).apply();
            runMusicJs("window.ProfitMusic && window.ProfitMusic._onNativeImportStart();");
            new Thread(() -> {
                String json = scanTreeToJson(treeUri);
                prefs.edit().putString(PREF_MUSIC_CACHE, json).apply();
                int count = 0;
                try { count = new JSONArray(json).length(); } catch (Exception ignored) {}
                final int finalCount = count;
                runOnUiThread(() -> {
                    if (webView != null) {
                        String safe = JSONObject.quote(json);
                        webView.evaluateJavascript(
                                "window.ProfitMusic && (window.ProfitMusic.importNativeTracks(" + safe + ", true), window.ProfitMusic._onNativeImportDone(" + finalCount + "));",
                                null
                        );
                    }
                });
                preloadCoversFromJson(json);
            }).start();
            return;
        }
        if (requestCode == FILE_CHOOSER_REQ && fileCallback != null) {
            Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            if (results == null && resultCode == RESULT_OK && data != null && data.getClipData() != null) {
                int count = data.getClipData().getItemCount();
                results = new Uri[count];
                for (int i = 0; i < count; i++) {
                    results[i] = data.getClipData().getItemAt(i).getUri();
                }
            }
            fileCallback.onReceiveValue(results);
            fileCallback = null;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    private void startBgSyncService() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(9100);
        } catch (Exception ignored) {}
        try {
            ProfitSyncJobService.schedule(this);
            ProfitAlarmReceiver.scheduleNext(this, 25_000L);
        } catch (Exception ignored) {}
    }

    @Override
    protected void onResume() {
        super.onResume();
        isForeground = true;
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onPause() {
        isForeground = false;
        try {
            ProfitSyncJobService.scheduleNextQuick(this, 10_000L);
            ProfitAlarmReceiver.scheduleNext(this, 25_000L);
        } catch (Exception ignored) {}
        super.onPause();
    }

    private void setupNotifications() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                NotificationChannel ch = new NotificationChannel(
                        NOTIF_CHANNEL_ID,
                        "Alertas PROFIT",
                        NotificationManager.IMPORTANCE_HIGH
                );
                ch.setDescription("Rutinas asignadas, entrenamientos completados y mensajes.");
                ch.enableVibration(true);
                nm.createNotificationChannel(ch);

                NotificationChannel mediaCh = new NotificationChannel(
                        MEDIA_CHANNEL_ID,
                        "Reproductor PROFIT",
                        NotificationManager.IMPORTANCE_LOW
                );
                mediaCh.setDescription("Controles de reproducción de música en segundo plano.");
                mediaCh.setShowBadge(false);
                nm.createNotificationChannel(mediaCh);
            }
        }
        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, NOTIF_PERM_REQ);
            }
        }
    }

    private void postNativeNotification(String title, String body) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            Intent tapIntent = new Intent(this, MainActivity.class);
            tapIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent pi = PendingIntent.getActivity(this, notifCounter, tapIntent, piFlags);

            Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(this, NOTIF_CHANNEL_ID)
                    : new Notification.Builder(this);
            b.setContentTitle(title != null && !title.isEmpty() ? title : "PROFIT")
                    .setContentText(body != null ? body : "")
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setAutoCancel(true)
                    .setContentIntent(pi)
                    .setStyle(new Notification.BigTextStyle().bigText(body != null ? body : ""));
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                b.setPriority(Notification.PRIORITY_HIGH);
                b.setDefaults(Notification.DEFAULT_ALL);
            }
            nm.notify(notifCounter++, b.build());
        } catch (Exception ignored) {}
    }

    private void postChatNotification(String peerId, String title, String body) {
        if (body != null && body.toLowerCase(Locale.ROOT).contains("nueva rutina asignada:")) {
            // Assignments never get interactive chat reply buttons
            postNativeNotification(title, body);
            return;
        }
        ChatNotifHelper.appendAndShow(this, peerId, title, title, body, false, false);
    }

    private void downloadAndInstallApkInternal(String apkUrl) {
        new Thread(() -> {
            try {
                File dir = getExternalCacheDir();
                if (dir == null) dir = getCacheDir();
                File outApk = new File(dir, "PROFIT-update.apk");
                HttpURLConnection conn = (HttpURLConnection) new URL(apkUrl).openConnection();
                conn.setInstanceFollowRedirects(true);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                try (InputStream is = conn.getInputStream();
                     FileOutputStream fos = new FileOutputStream(outApk)) {
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = is.read(buf)) != -1) {
                        fos.write(buf, 0, n);
                    }
                    fos.flush();
                }
                conn.disconnect();

                runOnUiThread(() -> {
                    try {
                        Uri contentUri = Uri.parse("content://" + ProfitApkProvider.AUTHORITY + "/PROFIT-update.apk");
                        Intent install = new Intent(Intent.ACTION_VIEW);
                        install.setDataAndType(contentUri, "application/vnd.android.package-archive");
                        install.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(install);
                    } catch (Exception e) {
                        try {
                            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(apkUrl)));
                        } catch (Exception ignored) {}
                    }
                });
            } catch (Exception e) {
                runOnUiThread(() -> {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(apkUrl)));
                    } catch (Exception ignored) {}
                });
            }
        }).start();
    }

    void runMusicJs(String js) {
        runOnUiThread(() -> {
            if (webView != null) webView.evaluateJavascript(js, null);
        });
    }

    private String guessAssetMime(String path) {
        String l = path.toLowerCase(Locale.ROOT);
        if (l.endsWith(".html")) return "text/html";
        if (l.endsWith(".css")) return "text/css";
        if (l.endsWith(".js") || l.endsWith(".mjs")) return "application/javascript";
        if (l.endsWith(".json")) return "application/json";
        if (l.endsWith(".svg")) return "image/svg+xml";
        if (l.endsWith(".png")) return "image/png";
        if (l.endsWith(".jpg") || l.endsWith(".jpeg")) return "image/jpeg";
        if (l.endsWith(".webp")) return "image/webp";
        if (l.endsWith(".wav")) return "audio/wav";
        if (l.endsWith(".mp3")) return "audio/mpeg";
        if (l.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    private void ensureMediaSession() {
        if (mediaSession != null) return;
        try {
            mediaSession = new MediaSession(this, "PROFIT_MEDIA_SESSION");
            mediaSession.setCallback(new MediaSession.Callback() {
                @Override
                public void onPlay() {
                    if (nativePlayer != null) resumeNativeAudio();
                    else runMusicJs("window.ProfitMusic && window.ProfitMusic.play();");
                }

                @Override
                public void onPause() {
                    if (nativePlayer != null) pauseNativeAudio();
                    else runMusicJs("window.ProfitMusic && window.ProfitMusic.pause();");
                }

                @Override
                public void onSkipToNext() {
                    runMusicJs("window.ProfitMusic && window.ProfitMusic.next();");
                }

                @Override
                public void onSkipToPrevious() {
                    runMusicJs("window.ProfitMusic && window.ProfitMusic.prev();");
                }

                @Override
                public void onSeekTo(long pos) {
                    try {
                        if (nativePlayer != null) {
                            nativePlayer.seekTo((int) Math.max(0L, pos));
                            syncMediaSessionState(nativePlayer.isPlaying());
                        }
                    } catch (Exception ignored) {}
                }
            });
            mediaSession.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        } catch (Exception ignored) {}
    }

    private void syncMediaSessionState(boolean playing) {
        if (mediaSession == null) return;
        try {
            long pos = 0L;
            if (nativePlayer != null) {
                try { pos = Math.max(0L, nativePlayer.getCurrentPosition()); } catch (Exception ignored) {}
            }
            long actions = PlaybackState.ACTION_PLAY
                    | PlaybackState.ACTION_PAUSE
                    | PlaybackState.ACTION_PLAY_PAUSE
                    | PlaybackState.ACTION_SKIP_TO_NEXT
                    | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                    | PlaybackState.ACTION_SEEK_TO;
            PlaybackState ps = new PlaybackState.Builder()
                    .setActions(actions)
                    .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, pos, playing ? 1.0f : 0.0f)
                    .build();
            mediaSession.setPlaybackState(ps);
            mediaSession.setActive(true);
        } catch (Exception ignored) {}
    }

    private void updateNativeMusicNotification(String title, String artist, boolean playing) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            ensureMediaSession();

            String safeTitle = (title != null && !title.isEmpty()) ? title : "PROFIT Música";
            String safeArtist = (artist != null && !artist.isEmpty()) ? artist : "Reproduciendo en segundo plano";

            if (mediaSession != null) {
                MediaMetadata.Builder mb = new MediaMetadata.Builder()
                        .putString(MediaMetadata.METADATA_KEY_TITLE, safeTitle)
                        .putString(MediaMetadata.METADATA_KEY_ARTIST, safeArtist)
                        .putString(MediaMetadata.METADATA_KEY_ALBUM, "PROFIT");
                if (nativeDurationMs > 0L) {
                    mb.putLong(MediaMetadata.METADATA_KEY_DURATION, nativeDurationMs);
                }
                if (nativeCoverBitmap != null && !nativeCoverBitmap.isRecycled()) {
                    mb.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, nativeCoverBitmap);
                }
                mediaSession.setMetadata(mb.build());
                syncMediaSessionState(playing);
            }

            Intent openIntent = new Intent(this, MainActivity.class);
            openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int immFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent openPi = PendingIntent.getActivity(this, MEDIA_NOTIF_ID, openIntent, immFlags);

            PendingIntent prevPi = PendingIntent.getBroadcast(this, 901, new Intent(this, MusicActionReceiver.class).setAction(MusicActionReceiver.ACTION_PREV), immFlags);
            PendingIntent togglePi = PendingIntent.getBroadcast(this, 902, new Intent(this, MusicActionReceiver.class).setAction(MusicActionReceiver.ACTION_TOGGLE), immFlags);
            PendingIntent nextPi = PendingIntent.getBroadcast(this, 903, new Intent(this, MusicActionReceiver.class).setAction(MusicActionReceiver.ACTION_NEXT), immFlags);

            Notification.MediaStyle style = new Notification.MediaStyle()
                    .setShowActionsInCompactView(0, 1, 2);
            if (mediaSession != null) {
                style.setMediaSession(mediaSession.getSessionToken());
            }

            Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(this, MEDIA_CHANNEL_ID)
                    : new Notification.Builder(this);
            b.setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle(safeTitle)
                    .setContentText(safeArtist)
                    .setContentIntent(openPi)
                    .setOngoing(playing)
                    .setOnlyAlertOnce(true)
                    .setVisibility(Notification.VISIBILITY_PUBLIC)
                    .setCategory(Notification.CATEGORY_TRANSPORT)
                    .addAction(android.R.drawable.ic_media_previous, "Anterior", prevPi)
                    .addAction(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play, playing ? "Pausar" : "Play", togglePi)
                    .addAction(android.R.drawable.ic_media_next, "Siguiente", nextPi)
                    .setStyle(style);
            if (nativeCoverBitmap != null && !nativeCoverBitmap.isRecycled()) {
                b.setLargeIcon(nativeCoverBitmap);
            }
            nm.notify(MEDIA_NOTIF_ID, b.build());
        } catch (Exception ignored) {}
    }

    private void clearNativeMusicNotification() {
        try {
            if (mediaSession != null) {
                mediaSession.setPlaybackState(new PlaybackState.Builder()
                        .setState(PlaybackState.STATE_STOPPED, 0L, 0.0f)
                        .build());
                mediaSession.setActive(false);
            }
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(MEDIA_NOTIF_ID);
        } catch (Exception ignored) {}
    }

    private class ProfitBridge {
        @JavascriptInterface
        public void updateMusicNotification(String title, String artist, boolean playing) {
            runOnUiThread(() -> updateNativeMusicNotification(title, artist, playing));
        }

        @JavascriptInterface
        public void clearMusicNotification() {
            runOnUiThread(() -> clearNativeMusicNotification());
        }

        @JavascriptInterface
        public void setSystemBarTheme(String mode) {
            boolean isLight = "light".equalsIgnoreCase(mode);
            runOnUiThread(() -> applySystemBarsForTheme(isLight));
        }

        @JavascriptInterface
        public String getAppVersion() {
            try {
                android.content.pm.PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
                if (pInfo != null && pInfo.versionName != null && !pInfo.versionName.isEmpty()) {
                    return pInfo.versionName;
                }
            } catch (Exception ignored) {}
            return APP_VERSION_NAME;
        }

        @JavascriptInterface
        public void setAuthToken(String token) {
            String next = token != null ? token : "";
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            String prev = prefs.getString(PREF_AUTH_TOKEN, "");
            boolean changed = !next.equals(prev != null ? prev : "");
            SharedPreferences.Editor ed = prefs.edit().putString(PREF_AUTH_TOKEN, next);
            if (changed) {
                ed.putBoolean("bg_sync_init", false)
                        .remove("last_sync_user_id")
                        .remove("seen_msg_csv")
                        .remove("seen_notif_csv")
                        .remove("seen_asg_csv")
                        .remove("seen_msg_ids")
                        .remove("seen_notif_ids")
                        .remove("seen_asg_ids");
            }
            ed.commit();
            if (changed) {
                ChatNotifHelper.clearAll(MainActivity.this);
                if (!next.isEmpty()) {
                    try {
                        ProfitSyncJobService.schedule(MainActivity.this);
                        ProfitAlarmReceiver.scheduleNext(MainActivity.this, 18_000L);
                    } catch (Exception ignored) {}
                    requestIgnoreBatteryOnce();
                }
            }
        }

        private void requestIgnoreBatteryOnce() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
            try {
                SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                if (prefs.getBoolean("battery_opt_prompted", false)) return;
                android.os.PowerManager pm = (android.os.PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm == null || pm.isIgnoringBatteryOptimizations(getPackageName())) return;
                prefs.edit().putBoolean("battery_opt_prompted", true).apply();
                Intent i = new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                i.setData(android.net.Uri.parse("package:" + getPackageName()));
                startActivity(i);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void markSeenId(String kind, String id) {
            if (id == null || id.isEmpty()) return;
            String key;
            if ("msg".equals(kind)) key = "seen_msg_csv";
            else if ("notif".equals(kind)) key = "seen_notif_csv";
            else if ("asg".equals(kind)) key = "seen_asg_csv";
            else return;
            try {
                SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                String cur = prefs.getString(key, "");
                if (cur != null && ("," + cur + ",").contains("," + id + ",")) return;
                String next = (cur == null || cur.isEmpty()) ? id : (cur + "," + id);
                if (next.length() > 16000) {
                    int cut = next.indexOf(',', next.length() - 12000);
                    if (cut > 0) next = next.substring(cut + 1);
                }
                prefs.edit().putString(key, next).commit();
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void downloadAndInstallApk(String apkUrl) {
            String safeUrl = (apkUrl != null && apkUrl.startsWith("https://"))
                    ? apkUrl
                    : "https://profit-pe.pages.dev/downloads/PROFIT.apk";
            downloadAndInstallApkInternal(safeUrl);
        }

        @JavascriptInterface
        public void showNotification(String title, String body) {
            runOnUiThread(() -> postNativeNotification(title, body));
        }

        @JavascriptInterface
        public void showChatNotification(String peerId, String title, String body) {
            runOnUiThread(() -> postChatNotification(peerId, title, body));
        }

        @JavascriptInterface
        public void pickMusicFolder() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                    startActivityForResult(intent, FOLDER_PICKER_REQ);
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public String getSavedFolderTracks() {
            try {
                SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                String raw = prefs.getString(PREF_MUSIC_TREE, "");
                if (raw == null || raw.isEmpty()) return "[]";
                String cached = prefs.getString(PREF_MUSIC_CACHE, "");
                final Uri treeUri = Uri.parse(raw);
                // Always refresh asynchronously on a worker thread so the UI & splash screen never block
                new Thread(() -> {
                    try {
                        // Immediately push already-cached cover thumbnails so covers appear right after app restart
                        if (cached != null && !cached.isEmpty()) {
                            preloadCoversFromJson(cached);
                        }
                        String json = scanTreeToJson(treeUri);
                        prefs.edit().putString(PREF_MUSIC_CACHE, json).apply();
                        if (cached == null || cached.isEmpty() || !json.equals(cached)) {
                            runOnUiThread(() -> {
                                if (webView != null) {
                                    String safe = JSONObject.quote(json);
                                    webView.evaluateJavascript("window.ProfitMusic && window.ProfitMusic.importNativeTracks(" + safe + ", true);", null);
                                }
                            });
                            preloadCoversFromJson(json);
                        }
                    } catch (Exception ignored) {}
                }).start();
                return (cached != null && !cached.isEmpty()) ? cached : "[]";
            } catch (Exception e) {
                return "[]";
            }
        }

        @JavascriptInterface
        public void clearSavedFolder() {
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit()
                    .remove(PREF_MUSIC_TREE)
                    .remove(PREF_MUSIC_CACHE)
                    .apply();
        }

        @JavascriptInterface
        public void nativeAudioPlay(String docUrl, String title, String artist) {
            runOnUiThread(() -> startNativeAudio(docUrl, title, artist));
        }

        @JavascriptInterface
        public void nativeAudioPause() {
            runOnUiThread(() -> pauseNativeAudio());
        }

        @JavascriptInterface
        public void nativeAudioResume() {
            runOnUiThread(() -> resumeNativeAudio());
        }

        @JavascriptInterface
        public void nativeAudioSeek(double seconds) {
            runOnUiThread(() -> {
                try {
                    if (nativePlayer != null) nativePlayer.seekTo(Math.max(0, (int) Math.round(seconds * 1000.0)));
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void nativeAudioVolume(double vol) {
            nativeVolume = (float) Math.max(0.0, Math.min(1.0, vol));
            runOnUiThread(() -> {
                try {
                    if (nativePlayer != null) nativePlayer.setVolume(nativeVolume, nativeVolume);
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void nativeAudioStop() {
            runOnUiThread(() -> stopNativeAudio());
        }
    }

    private Uri decodeLocalAudioUri(String rawUrl) {
        if (rawUrl == null || rawUrl.isEmpty()) return null;
        if (rawUrl.startsWith(LOCAL_AUDIO_PREFIX)) {
            String encoded = rawUrl.substring(LOCAL_AUDIO_PREFIX.length());
            int qIdx = encoded.indexOf('?');
            if (qIdx >= 0) encoded = encoded.substring(0, qIdx);
            return Uri.parse(Uri.decode(encoded));
        }
        if (rawUrl.startsWith("content://") || rawUrl.startsWith("file://")) {
            return Uri.parse(rawUrl);
        }
        return null;
    }

    private void startProgressTicker() {
        stopProgressTicker();
        nativeProgressTick = new Runnable() {
            @Override
            public void run() {
                try {
                    if (nativePlayer != null && nativePlayer.isPlaying()) {
                        double pos = nativePlayer.getCurrentPosition() / 1000.0;
                        double dur = Math.max(0, nativePlayer.getDuration()) / 1000.0;
                        runMusicJs("window.ProfitMusic && window.ProfitMusic._onNativeProgress(" + pos + "," + dur + ",true);");
                        mainHandler.postDelayed(this, 450);
                    }
                } catch (Exception ignored) {}
            }
        };
        mainHandler.post(nativeProgressTick);
    }

    private void stopProgressTicker() {
        if (nativeProgressTick != null) {
            mainHandler.removeCallbacks(nativeProgressTick);
            nativeProgressTick = null;
        }
    }

    private void startNativeAudio(String rawUrl, String title, String artist) {
        Uri docUri = decodeLocalAudioUri(rawUrl);
        if (docUri == null) {
            runMusicJs("window.ProfitMusic && window.ProfitMusic._onNativeError('Ruta de audio inválida');");
            return;
        }
        stopProgressTicker();
        nativeTitle = (title != null && !title.isEmpty()) ? title : "Pista";
        nativeArtist = (artist != null && !artist.isEmpty()) ? artist : "Archivo local";
        try {
            if (nativePlayer != null) {
                try { nativePlayer.stop(); } catch (Exception ignored) {}
                try { nativePlayer.release(); } catch (Exception ignored) {}
                nativePlayer = null;
            }
            MediaPlayer mp = new MediaPlayer();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                mp.setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build());
            }
            mp.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
            mp.setVolume(nativeVolume, nativeVolume);

            boolean sourceSet = false;
            try {
                mp.setDataSource(this, docUri);
                sourceSet = true;
            } catch (Exception e1) {
                ParcelFileDescriptor pfd = getContentResolver().openFileDescriptor(docUri, "r");
                if (pfd != null) {
                    mp.setDataSource(pfd.getFileDescriptor());
                    pfd.close();
                    sourceSet = true;
                }
            }
            if (!sourceSet) throw new IOException("No se pudo abrir el archivo de audio");

            mp.setOnPreparedListener(player -> {
                try {
                    player.start();
                    nativeDurationMs = Math.max(0L, player.getDuration());
                    double dur = nativeDurationMs / 1000.0;
                    updateNativeMusicNotification(nativeTitle, nativeArtist, true);
                    runMusicJs("window.ProfitMusic && window.ProfitMusic._onNativeProgress(0," + dur + ",true);");
                    startProgressTicker();
                } catch (Exception ignored) {}
            });
            mp.setOnCompletionListener(player -> {
                stopProgressTicker();
                runMusicJs("window.ProfitMusic && window.ProfitMusic._onNativeEnded();");
            });
            mp.setOnErrorListener((player, what, extra) -> {
                stopProgressTicker();
                runMusicJs("window.ProfitMusic && window.ProfitMusic._onNativeError('Error " + what + "');");
                return true;
            });
            nativePlayer = mp;
            mp.prepareAsync();

            // Load embedded cover art on worker thread, update MediaSession + lock screen, and push to UI
            final Uri artUri = docUri;
            nativeCoverBitmap = null;
            new Thread(() -> {
                byte[] art = extractCoverBytes(artUri, 320);
                if (art != null && art.length > 0) {
                    try {
                        nativeCoverBitmap = BitmapFactory.decodeByteArray(art, 0, art.length);
                        runOnUiThread(() -> {
                            boolean isPlaying = false;
                            try { isPlaying = nativePlayer != null && nativePlayer.isPlaying(); } catch (Exception ignored) {}
                            updateNativeMusicNotification(nativeTitle, nativeArtist, isPlaying);
                        });
                    } catch (Exception ignored) {}
                    String dataUrl = "data:image/jpeg;base64," + Base64.encodeToString(art, Base64.NO_WRAP);
                    String safe = JSONObject.quote(dataUrl);
                    runMusicJs("window.ProfitMusic && window.ProfitMusic._onNativeCover(" + safe + ");");
                }
            }).start();
        } catch (Exception e) {
            runMusicJs("window.ProfitMusic && window.ProfitMusic._onNativeError(" + JSONObject.quote(String.valueOf(e.getMessage())) + ");");
        }
    }

    private void pauseNativeAudio() {
        stopProgressTicker();
        try {
            if (nativePlayer != null && nativePlayer.isPlaying()) {
                nativePlayer.pause();
                double pos = nativePlayer.getCurrentPosition() / 1000.0;
                double dur = Math.max(0, nativePlayer.getDuration()) / 1000.0;
                updateNativeMusicNotification(nativeTitle, nativeArtist, false);
                runMusicJs("window.ProfitMusic && window.ProfitMusic._onNativeProgress(" + pos + "," + dur + ",false);");
            }
        } catch (Exception ignored) {}
    }

    private void resumeNativeAudio() {
        try {
            if (nativePlayer != null) {
                nativePlayer.start();
                double pos = nativePlayer.getCurrentPosition() / 1000.0;
                double dur = Math.max(0, nativePlayer.getDuration()) / 1000.0;
                updateNativeMusicNotification(nativeTitle, nativeArtist, true);
                runMusicJs("window.ProfitMusic && window.ProfitMusic._onNativeProgress(" + pos + "," + dur + ",true);");
                startProgressTicker();
            }
        } catch (Exception ignored) {}
    }

    private void stopNativeAudio() {
        stopProgressTicker();
        try {
            if (nativePlayer != null) {
                try { nativePlayer.stop(); } catch (Exception ignored) {}
                try { nativePlayer.release(); } catch (Exception ignored) {}
                nativePlayer = null;
            }
        } catch (Exception ignored) {}
        clearNativeMusicNotification();
    }

    private File getCoverCacheFile(Uri docUri) {
        File dir = new File(getCacheDir(), "covers");
        if (!dir.exists()) dir.mkdirs();
        String key = String.valueOf(docUri.toString().hashCode()).replace('-', 'n');
        return new File(dir, "c_" + key + ".jpg");
    }

    private byte[] readStreamBytes(InputStream is) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
        return bos.toByteArray();
    }

    private byte[] extractCoverBytes(Uri docUri, int maxPx) {
        File cacheFile = getCoverCacheFile(docUri);
        if (cacheFile.exists() && cacheFile.length() > 64) {
            try (FileInputStream fis = new FileInputStream(cacheFile)) {
                return readStreamBytes(fis);
            } catch (Exception ignored) {}
        }

        byte[] raw = null;
        MediaMetadataRetriever mmr = null;
        ParcelFileDescriptor pfd = null;
        try {
            mmr = new MediaMetadataRetriever();
            boolean loaded = false;
            try {
                pfd = getContentResolver().openFileDescriptor(docUri, "r");
                if (pfd != null) {
                    mmr.setDataSource(pfd.getFileDescriptor());
                    loaded = true;
                }
            } catch (Exception ignored) {}
            if (!loaded) {
                mmr.setDataSource(this, docUri);
            }
            raw = mmr.getEmbeddedPicture();
        } catch (Exception ignored) {
        } finally {
            if (mmr != null) { try { mmr.release(); } catch (Exception ignored) {} }
            if (pfd != null) { try { pfd.close(); } catch (Exception ignored) {} }
        }

        // Fallback: check Android MediaStore album art by filename
        if (raw == null || raw.length == 0) {
            Cursor c = null;
            try {
                String seg = docUri.getLastPathSegment();
                String fileName = (seg != null && seg.contains("/")) ? seg.substring(seg.lastIndexOf('/') + 1) : seg;
                if (fileName != null && fileName.contains(":")) fileName = fileName.substring(fileName.lastIndexOf(':') + 1);
                if (fileName != null && !fileName.isEmpty()) {
                    c = getContentResolver().query(
                            MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                            new String[]{MediaStore.Audio.Media.ALBUM_ID},
                            MediaStore.Audio.Media.DISPLAY_NAME + "=?",
                            new String[]{fileName},
                            null
                    );
                    if (c != null && c.moveToFirst()) {
                        long albumId = c.getLong(0);
                        if (albumId > 0) {
                            Uri artUri = Uri.parse("content://media/external/audio/albumart/" + albumId);
                            try (InputStream is = getContentResolver().openInputStream(artUri)) {
                                if (is != null) raw = readStreamBytes(is);
                            } catch (Exception ignored) {}
                        }
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (c != null) c.close();
            }
        }

        if (raw == null || raw.length == 0) return null;

        byte[] out = raw;
        try {
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(raw, 0, raw.length, opts);
            int sample = 1;
            int maxDim = Math.max(opts.outWidth, opts.outHeight);
            while (maxDim / sample > maxPx * 2) sample *= 2;
            opts.inJustDecodeBounds = false;
            opts.inSampleSize = sample;
            Bitmap bmp = BitmapFactory.decodeByteArray(raw, 0, raw.length, opts);
            if (bmp != null) {
                int w = bmp.getWidth();
                int h = bmp.getHeight();
                if (w > maxPx || h > maxPx) {
                    float scale = Math.min((float) maxPx / w, (float) maxPx / h);
                    Bitmap scaled = Bitmap.createScaledBitmap(bmp, Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), true);
                    if (scaled != bmp) bmp.recycle();
                    bmp = scaled;
                }
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                bmp.compress(Bitmap.CompressFormat.JPEG, 82, bos);
                bmp.recycle();
                out = bos.toByteArray();
            }
        } catch (Exception ignored) {}

        try (FileOutputStream fos = new FileOutputStream(cacheFile)) {
            fos.write(out);
        } catch (Exception ignored) {}
        return out;
    }

    private void preloadCoversFromJson(String jsonStr) {
        try {
            JSONArray arr = new JSONArray(jsonStr);
            JSONObject batch = new JSONObject();
            int count = 0;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject it = arr.optJSONObject(i);
                if (it == null) continue;
                String audioUrl = it.optString("url", "");
                if (audioUrl.isEmpty()) continue;
                Uri docUri = decodeLocalAudioUri(audioUrl);
                if (docUri == null) continue;
                byte[] thumb = extractCoverBytes(docUri, 128);
                if (thumb != null && thumb.length > 0) {
                    String dataUrl = "data:image/jpeg;base64," + Base64.encodeToString(thumb, Base64.NO_WRAP);
                    batch.put(audioUrl, dataUrl);
                    count++;
                }
                if (count >= 10) {
                    final String payload = JSONObject.quote(batch.toString());
                    runMusicJs("window.ProfitMusic && window.ProfitMusic._onNativeCoversBatch(" + payload + ");");
                    batch = new JSONObject();
                    count = 0;
                }
            }
            if (count > 0) {
                final String payload = JSONObject.quote(batch.toString());
                runMusicJs("window.ProfitMusic && window.ProfitMusic._onNativeCoversBatch(" + payload + ");");
            }
            runMusicJs("window.ProfitMusic && window.ProfitMusic._onNativeCoversFinished();");
        } catch (Exception ignored) {}
    }

    private String extractCoverDataUrl(Uri docUri) {
        try {
            byte[] art = extractCoverBytes(docUri, 320);
            if (art == null || art.length == 0) return "";
            return "data:image/jpeg;base64," + Base64.encodeToString(art, Base64.NO_WRAP);
        } catch (Exception ignored) {
            return "";
        }
    }

    private String guessAudioMime(String name) {
        String lower = name.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".m4a") || lower.endsWith(".mp4") || lower.endsWith(".aac")) return "audio/mp4";
        if (lower.endsWith(".wav")) return "audio/wav";
        if (lower.endsWith(".ogg") || lower.endsWith(".opus")) return "audio/ogg";
        if (lower.endsWith(".flac")) return "audio/flac";
        return "audio/mpeg";
    }

    private boolean isAudioFileStrict(String name, String mime) {
        if (mime != null) {
            String ml = mime.toLowerCase(Locale.ROOT);
            if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime) || ml.contains("directory") || ml.equals("inode/directory")) {
                return false;
            }
        }
        if (name == null || name.isEmpty() || name.startsWith(".")) return false;
        String lower = name.toLowerCase(Locale.ROOT);
        return lower.endsWith(".mp3") || lower.endsWith(".m4a") || lower.endsWith(".wav")
                || lower.endsWith(".ogg") || lower.endsWith(".flac") || lower.endsWith(".aac")
                || lower.endsWith(".opus");
    }

    private WebResourceResponse serveLocalAudio(WebResourceRequest request, String url) {
        ParcelFileDescriptor pfd = null;
        try {
            String encoded = url.substring(LOCAL_AUDIO_PREFIX.length());
            int qIdx = encoded.indexOf('?');
            if (qIdx >= 0) encoded = encoded.substring(0, qIdx);
            Uri docUri = Uri.parse(Uri.decode(encoded));
            ContentResolver cr = getContentResolver();
            String mime = cr.getType(docUri);
            if (mime == null || !mime.startsWith("audio/")) {
                mime = guessAudioMime(docUri.toString());
            }

            long totalLen = -1;
            try {
                AssetFileDescriptor afd = cr.openAssetFileDescriptor(docUri, "r");
                if (afd != null) {
                    totalLen = afd.getLength();
                    afd.close();
                }
            } catch (Exception ignored) {}

            pfd = cr.openFileDescriptor(docUri, "r");
            if (pfd == null) return null;
            if (totalLen <= 0) totalLen = pfd.getStatSize();

            final ParcelFileDescriptor finalPfd = pfd;
            FileInputStream fis = new FileInputStream(finalPfd.getFileDescriptor());

            String rangeHeader = null;
            Map<String, String> reqHeaders = request.getRequestHeaders();
            if (reqHeaders != null) {
                for (Map.Entry<String, String> e : reqHeaders.entrySet()) {
                    if ("range".equalsIgnoreCase(e.getKey())) {
                        rangeHeader = e.getValue();
                        break;
                    }
                }
            }

            long start = 0;
            long end = totalLen > 0 ? totalLen - 1 : -1;
            boolean isPartial = false;

            if (rangeHeader != null && rangeHeader.startsWith("bytes=") && totalLen > 0) {
                String spec = rangeHeader.substring(6).trim();
                int comma = spec.indexOf(',');
                if (comma >= 0) spec = spec.substring(0, comma).trim();
                int dash = spec.indexOf('-');
                if (dash >= 0) {
                    String sStart = spec.substring(0, dash).trim();
                    String sEnd = spec.substring(dash + 1).trim();
                    if (!sStart.isEmpty()) {
                        start = Long.parseLong(sStart);
                        end = !sEnd.isEmpty() ? Math.min(Long.parseLong(sEnd), totalLen - 1) : totalLen - 1;
                    } else if (!sEnd.isEmpty()) {
                        long suffix = Long.parseLong(sEnd);
                        start = Math.max(0, totalLen - suffix);
                        end = totalLen - 1;
                    }
                    if (start >= 0 && start <= end && start < totalLen) {
                        isPartial = true;
                        try {
                            fis.getChannel().position(start);
                        } catch (Exception posErr) {
                            long toSkip = start;
                            while (toSkip > 0) {
                                long skipped = fis.skip(toSkip);
                                if (skipped <= 0) break;
                                toSkip -= skipped;
                            }
                        }
                    }
                }
            }

            final long remainingInit = totalLen > 0 ? (end - start + 1) : -1;
            InputStream stream = new InputStream() {
                private long remaining = remainingInit;
                private boolean closed = false;

                @Override
                public int read() throws IOException {
                    if (remaining == 0) return -1;
                    int b = fis.read();
                    if (b >= 0 && remaining > 0) remaining--;
                    return b;
                }

                @Override
                public int read(byte[] b, int off, int len) throws IOException {
                    if (remaining == 0) return -1;
                    int toRead = (remaining > 0 && len > remaining) ? (int) remaining : len;
                    int n = fis.read(b, off, toRead);
                    if (n > 0 && remaining > 0) remaining -= n;
                    return n;
                }

                @Override
                public void close() throws IOException {
                    if (closed) return;
                    closed = true;
                    try { fis.close(); } finally {
                        try { finalPfd.close(); } catch (Exception ignored) {}
                    }
                }
            };

            Map<String, String> headers = new HashMap<>();
            headers.put("Access-Control-Allow-Origin", "*");
            headers.put("Accept-Ranges", "bytes");
            headers.put("Cache-Control", "no-store");
            if (totalLen > 0) {
                headers.put("Content-Length", String.valueOf(remainingInit));
            }
            if (isPartial && totalLen > 0) {
                headers.put("Content-Range", "bytes " + start + "-" + end + "/" + totalLen);
                return new WebResourceResponse(mime, null, 206, "Partial Content", headers, stream);
            }
            return new WebResourceResponse(mime, null, 200, "OK", headers, stream);
        } catch (Exception e) {
            if (pfd != null) {
                try { pfd.close(); } catch (Exception ignored) {}
            }
            return null;
        }
    }

    private WebResourceResponse serveLocalCover(String url) {
        try {
            String encoded = url.substring(LOCAL_COVER_PREFIX.length());
            int qIdx = encoded.indexOf('?');
            if (qIdx >= 0) encoded = encoded.substring(0, qIdx);
            Uri docUri = Uri.parse(Uri.decode(encoded));
            byte[] art = extractCoverBytes(docUri, 320);
            if (art == null || art.length == 0) return null;
            Map<String, String> headers = new HashMap<>();
            headers.put("Access-Control-Allow-Origin", "*");
            headers.put("Cache-Control", "public, max-age=86400");
            headers.put("Content-Length", String.valueOf(art.length));
            return new WebResourceResponse("image/jpeg", null, 200, "OK", headers, new ByteArrayInputStream(art));
        } catch (Exception ignored) {
            return null;
        }
    }

    private String[] readAudioMetadata(Uri docUri, String displayName) {
        String title = "";
        String artist = "";
        String hasArt = "0";
        MediaMetadataRetriever mmr = null;
        ParcelFileDescriptor pfd = null;
        try {
            mmr = new MediaMetadataRetriever();
            boolean loaded = false;
            try {
                pfd = getContentResolver().openFileDescriptor(docUri, "r");
                if (pfd != null) {
                    mmr.setDataSource(pfd.getFileDescriptor());
                    loaded = true;
                }
            } catch (Exception ignored) {}
            if (!loaded) {
                mmr.setDataSource(this, docUri);
            }
            String t = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE);
            String a = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST);
            if (a == null || a.trim().isEmpty()) {
                a = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST);
            }
            if (t != null) title = t.trim();
            if (a != null) artist = a.trim();
            try {
                byte[] art = mmr.getEmbeddedPicture();
                if (art != null && art.length > 0) hasArt = "1";
            } catch (Exception ignored) {}
        } catch (Exception ignored) {
        } finally {
            if (mmr != null) { try { mmr.release(); } catch (Exception ignored) {} }
            if (pfd != null) { try { pfd.close(); } catch (Exception ignored) {} }
        }

        // Layer 3 fallback: query Android MediaStore by DISPLAY_NAME if tags were missing
        if ((title.isEmpty() || artist.isEmpty()) && displayName != null && !displayName.isEmpty()) {
            Cursor mc = null;
            try {
                String[] proj = new String[]{
                        MediaStore.Audio.Media.TITLE,
                        MediaStore.Audio.Media.ARTIST
                };
                mc = getContentResolver().query(
                        MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                        proj,
                        MediaStore.Audio.Media.DISPLAY_NAME + "=?",
                        new String[]{displayName},
                        null
                );
                if (mc != null && mc.moveToFirst()) {
                    String mt = mc.getString(0);
                    String ma = mc.getString(1);
                    if (title.isEmpty() && mt != null && !mt.trim().isEmpty() && !"<unknown>".equalsIgnoreCase(mt.trim())) {
                        title = mt.trim();
                    }
                    if (artist.isEmpty() && ma != null && !ma.trim().isEmpty() && !"<unknown>".equalsIgnoreCase(ma.trim())) {
                        artist = ma.trim();
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (mc != null) mc.close();
            }
        }
        return new String[]{title, artist, hasArt};
    }

    private String scanTreeToJson(Uri treeUri) {
        List<JSONObject> items = new ArrayList<>();
        try {
            String rootId = DocumentsContract.getTreeDocumentId(treeUri);
            String folderName = rootId.contains(":") ? rootId.substring(rootId.lastIndexOf(':') + 1) : "Música local";
            if (folderName.contains("/")) folderName = folderName.substring(folderName.lastIndexOf('/') + 1);
            collectAudioDocs(treeUri, rootId, folderName, items, 0);
            Collections.sort(items, (a, b) -> a.optString("name").compareToIgnoreCase(b.optString("name")));
        } catch (Exception ignored) {}
        JSONArray arr = new JSONArray();
        for (JSONObject o : items) arr.put(o);
        return arr.toString();
    }

    private void collectAudioDocs(Uri treeUri, String parentDocId, String folderLabel, List<JSONObject> out, int depth) {
        if (depth > 4 || out.size() >= 600) return;
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        String[] proj = new String[]{
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE
        };
        Cursor c = null;
        try {
            c = getContentResolver().query(childrenUri, proj, null, null, null);
            if (c == null) return;
            while (c.moveToNext() && out.size() < 600) {
                String docId = c.getString(0);
                String name = c.getString(1) != null ? c.getString(1) : "";
                String mime = c.getString(2) != null ? c.getString(2) : "";
                String mimeLower = mime.toLowerCase(Locale.ROOT);
                boolean isDir = DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)
                        || mimeLower.contains("directory")
                        || mimeLower.equals("inode/directory");
                if (isDir) {
                    // Never add folders to the song list — recurse inside to find audio files only
                    collectAudioDocs(treeUri, docId, name.isEmpty() ? folderLabel : name, out, depth + 1);
                } else if (isAudioFileStrict(name, mime)) {
                    Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
                    String cleanFile = name.replaceAll("\\.[^.]+$", "").replaceAll("[_]+", " ").trim();
                    String fallbackTitle = cleanFile;
                    String fallbackArtist = "Archivo local";
                    int sep = cleanFile.indexOf(" - ");
                    if (sep > 0 && sep + 3 < cleanFile.length()) {
                        fallbackArtist = cleanFile.substring(0, sep).trim();
                        fallbackTitle = cleanFile.substring(sep + 3).trim();
                    }
                    String[] meta = readAudioMetadata(docUri, name);
                    String finalTitle = !meta[0].isEmpty() ? meta[0] : (fallbackTitle.isEmpty() ? name : fallbackTitle);
                    String finalArtist = !meta[1].isEmpty() ? meta[1] : fallbackArtist;
                    String encodedUri = Uri.encode(docUri.toString());
                    // Always expose cover endpoint so queue + player thumbnails load simultaneously (with clean icon fallback if absent)
                    JSONObject obj = new JSONObject();
                    obj.put("id", docId);
                    obj.put("name", finalTitle);
                    obj.put("artist", finalArtist);
                    obj.put("cover", LOCAL_COVER_PREFIX + encodedUri);
                    obj.put("url", LOCAL_AUDIO_PREFIX + encodedUri);
                    out.add(obj);
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
    }

    @Override
    protected void onDestroy() {
        stopNativeAudio();
        if (mediaSession != null) {
            try { mediaSession.release(); } catch (Exception ignored) {}
            mediaSession = null;
        }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
