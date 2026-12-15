package app.tempo.tasks;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.widget.Toast;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Locale;

/**
 * Tempo - a thin native shell around the local web UI in assets/.
 * It also owns the things a web page cannot do: exact reminders, the home-screen widget and
 * the system bar colours.
 */
public class MainActivity extends Activity {

    private static final String HOST = "tempo.app";
    private static final int REQ_NOTIF = 41;

    private WebView web;
    private int insetTopCss = 0;
    private int insetBottomCss = 0;
    private boolean pageReady = false;
    private String pendingTaskId = null;
    private boolean usedFallback = false;
    private boolean contentReady = false;
    private boolean darkNow = false;
    private String lastError = "none";

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        CrashHandler.install(this);
        try {
            start(saved);
        } catch (Throwable t) {
            // Never bounce back to the home screen with nothing to show: put the trace on screen.
            CrashHandler.show(this, CrashHandler.write(this, t, "failed to start"), effectiveDark());
        }
    }

    private void start(Bundle saved) {
        // Set before anything can fail: if this launch dies (even natively), the next one knows.
        CrashHandler.setCrashFlag(this);
        Reminders.ensureChannel(this);

        boolean dark = effectiveDark();

        try {
            web = new WebView(this);
        } catch (Throwable t) {
            // Some phones ship without Android System WebView; the app has no screen to draw then.
            CrashHandler.showNoWebView(this, dark, t);
            return;
        }
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        s.setUseWideViewPort(false);   // lay out at the real device width, never the 980px fallback
        s.setLoadWithOverviewMode(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            s.setForceDark(WebSettings.FORCE_DARK_OFF);
        }
        web.setBackgroundColor(Color.parseColor(dark ? "#0B1614" : "#F2FAF9"));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);

        web.addJavascriptInterface(new Bridge(), "TempoHost");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                if (!HOST.equals(req.getUrl().getHost())) return null;
                String path = req.getUrl().getPath();
                if (path == null || path.isEmpty() || "/".equals(path)) path = "/index.html";
                try {
                    InputStream in = getAssets().open(path.substring(1));
                    return new WebResourceResponse(mimeOf(path), "utf-8", in);
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "utf-8",
                            new ByteArrayInputStream("not found".getBytes()));
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                return true; // self-contained app: never navigate away
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (req != null && req.isForMainFrame()) {
                    lastError = "main frame: " + err.getDescription() + " (" + err.getErrorCode() + ")";
                    recover();
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest req, WebResourceResponse r) {
                if (req != null && req.isForMainFrame()) {
                    lastError = "main frame http " + (r == null ? "?" : r.getStatusCode());
                    recover();
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                CrashHandler.clearCrashFlag(MainActivity.this);
                pushInsets();
                if (pendingTaskId != null) {
                    openTaskInPage(pendingTaskId);
                    pendingTaskId = null;
                }
            }
        });

        // If the last launch died before painting, draw the WebView in software this time:
        // a GPU path that crashes one driver should not lock the app out for good.
        if (CrashHandler.hadCrash(this)) {
            web.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
        }
        edgeToEdge();
        setContentView(web);
        contentReady = true;
        safeApplySystemBars(dark);
        applyInsets();

        if (saved != null) pendingTaskId = saved.getString("taskId");
        if (getIntent() != null && getIntent().getStringExtra("taskId") != null) {
            pendingTaskId = getIntent().getStringExtra("taskId");
        }

        loadApp();
    }

    /** Load the UI from a real https origin so storage works, without ever touching the network. */
    private void loadApp() {
        darkNow = effectiveDark();
        usedFallback = false;
        pageReady = false;
        try {
            String html = readAsset("index.html");
            web.loadDataWithBaseURL("https://" + HOST + "/", html, "text/html", "UTF-8", null);
        } catch (Exception e) {
            lastError = "asset read: " + e;
            recover();
        }
        watch(4000);
    }

    private void watch(final long afterMs) {
        if (web == null) return;
        web.postDelayed(new Runnable() {
            @Override public void run() {
                if (pageReady) return;
                if (!usedFallback) {
                    lastError = lastError + " | no paint after " + afterMs + "ms";
                    recover();
                } else {
                    showProblem();
                }
            }
        }, afterMs);
    }

    private String readAsset(String name) throws IOException {
        InputStream in = getAssets().open(name);
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
        in.close();
        return bo.toString("UTF-8");
    }

    /**
     * Second attempt: fetch the page through the https interceptor instead of loadDataWithBaseURL.
     * Both keep the same origin, so a fallback can never show the user an empty app by accident.
     */
    private void recover() {
        if (web == null) return;
        if (!usedFallback) {
            usedFallback = true;
            try {
                web.loadUrl("https://" + HOST + "/index.html");
                watch(4000);
                return;
            } catch (Exception e) {
                lastError = lastError + " | retry: " + e;
            }
        }
        showProblem();
    }

    private void showProblem() {
        final float d = getResources().getDisplayMetrics().density;
        android.widget.LinearLayout box = new android.widget.LinearLayout(this);
        box.setOrientation(android.widget.LinearLayout.VERTICAL);
        box.setBackgroundColor(Color.parseColor(darkNow ? "#0B1614" : "#F2FAF9"));
        int pad = Math.round(24 * d);
        box.setPadding(pad, Math.round(72 * d), pad, pad);

        android.widget.TextView t = new android.widget.TextView(this);
        t.setText("Tempo could not start its screen.");
        t.setTextSize(20);
        t.setTextColor(Color.parseColor(darkNow ? "#E9F4F1" : "#0E2A27"));
        box.addView(t);

        android.widget.TextView sub = new android.widget.TextView(this);
        sub.setText("This is usually the phone's WebView being out of date. Updating \"Android System WebView\" in the Play Store fixes it. Details for support:\n\n" + diagnostics());
        sub.setTextSize(14);
        sub.setPadding(0, Math.round(12 * d), 0, 0);
        sub.setTextColor(Color.parseColor(darkNow ? "#87A5A0" : "#6B8A86"));
        box.addView(sub);

        android.widget.Button b = new android.widget.Button(this);
        b.setText("Try again");
        b.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { setContentView(web); contentReady = true; loadApp(); }
        });
        android.widget.LinearLayout.LayoutParams lp = new android.widget.LinearLayout.LayoutParams(
                android.widget.LinearLayout.LayoutParams.WRAP_CONTENT,
                android.widget.LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = Math.round(20 * d);
        box.addView(b, lp);

        setContentView(box);
    }

    /* ---------------- backup ---------------- */

    private static final int REQ_IMPORT = 77;

    private String exportData(String json) {
        String name = "tempo-backup-" + new java.text.SimpleDateFormat("yyyy-MM-dd-HHmm", Locale.US).format(new java.util.Date()) + ".json";
        try {
            byte[] bytes = json.getBytes("UTF-8");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                android.content.ContentValues cv = new android.content.ContentValues();
                cv.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, name);
                cv.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, "application/json");
                cv.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS + "/Tempo");
                android.net.Uri uri = getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) return "";
                java.io.OutputStream out = getContentResolver().openOutputStream(uri);
                if (out == null) return "";
                out.write(bytes);
                out.close();
                return "Downloads/Tempo/" + name;
            }
            java.io.File dir = getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS);
            if (dir == null) dir = getFilesDir();
            if (!dir.exists()) dir.mkdirs();
            java.io.File f = new java.io.File(dir, name);
            java.io.FileOutputStream fo = new java.io.FileOutputStream(f);
            fo.write(bytes);
            fo.close();
            return f.getAbsolutePath();
        } catch (Throwable e) {
            CrashHandler.write(this, e, "export failed");
            return "";
        }
    }

    private void pickBackup() {
        try {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("*/*");
            startActivityForResult(i, REQ_IMPORT);
        } catch (Throwable e) {
            Toast.makeText(this, "No file picker on this phone", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req != REQ_IMPORT || res != RESULT_OK || data == null || data.getData() == null) return;
        try {
            java.io.InputStream in = getContentResolver().openInputStream(data.getData());
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
            in.close();
            final String json = bo.toString("UTF-8");
            final String quoted = org.json.JSONObject.quote(json);
            if (web != null) {
                web.post(new Runnable() {
                    @Override public void run() {
                        web.evaluateJavascript("window.tempoImport && window.tempoImport(" + quoted + ")", null);
                    }
                });
            }
        } catch (Throwable e) {
            Toast.makeText(this, "That file could not be read", Toast.LENGTH_SHORT).show();
        }
    }

    private String diagnostics() {
        String ua = "unknown";
        try { ua = WebSettings.getDefaultUserAgent(this); } catch (Exception ignored) {}
        String wv = "unknown";
        try {
            int i = ua.indexOf("Chrome/");
            if (i >= 0) wv = ua.substring(i + 7).split("\\.")[0];
        } catch (Exception ignored) {}
        return "Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")\n"
                + "WebView " + wv + "\n"
                + "Last error: " + lastError;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent != null && intent.getStringExtra("taskId") != null) {
            openTaskInPage(intent.getStringExtra("taskId"));
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (pageReady && web != null) {
            web.evaluateJavascript("window.tempoResume && window.tempoResume()", null);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (pendingTaskId != null) out.putString("taskId", pendingTaskId);
    }

    private void openTaskInPage(String id) {
        if (web == null) return;
        if (!pageReady) { pendingTaskId = id; return; }
        web.evaluateJavascript("window.tempoOpenTask && window.tempoOpenTask(" + quote(id) + ")", null);
    }

    private static String quote(String s) {
        return "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'";
    }

    /* ---------------- theme ---------------- */

    private boolean effectiveDark() {
        String pref = Store.themePref(this);
        if ("dark".equals(pref)) return true;
        if ("light".equals(pref)) return false;
        int mode = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return mode == Configuration.UI_MODE_NIGHT_YES;
    }

    /**
     * A bar colour is cosmetic. It must never be able to stop the app starting, and it must never
     * touch the window before the content view has created the decor: Window.getInsetsController()
     * throws on some devices when the DecorView does not exist yet.
     */
    private void edgeToEdge() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                getWindow().setDecorFitsSystemWindows(false);
            } else {
                getWindow().getDecorView().setSystemUiVisibility(
                        View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
            }
            getWindow().setStatusBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarColor(Color.TRANSPARENT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                getWindow().setStatusBarContrastEnforced(false);
                getWindow().setNavigationBarContrastEnforced(false);
            }
        } catch (Throwable ignored) {}
    }

    private void safeApplySystemBars(boolean dark) {
        try {
            applySystemBars(dark);
        } catch (Throwable ignored) {
            try { legacyBars(dark); } catch (Throwable ignored2) {}
        }
    }

    private void applySystemBars(boolean dark) {
        if (!contentReady) return; // nothing to style yet
        boolean done = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController c = null;
            try { c = getWindow().getInsetsController(); } catch (Throwable ignored) {}
            if (c != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                c.setSystemBarsAppearance(dark ? 0 : mask, mask);
                done = true;
            }
        }
        if (!done) {
            legacyBars(dark);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                // The controller can be missing for one frame; try once the decor is attached.
                final boolean d2 = dark;
                try {
                    getWindow().getDecorView().post(new Runnable() {
                        @Override public void run() {
                            try {
                                WindowInsetsController c2 = getWindow().getInsetsController();
                                if (c2 == null) return;
                                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                                c2.setSystemBarsAppearance(d2 ? 0 : mask, mask);
                            } catch (Throwable ignored) {}
                        }
                    });
                } catch (Throwable ignored) {}
            }
        }
        try {
            int bg = Color.parseColor(dark ? "#0B1614" : "#F2FAF9");
            getWindow().setBackgroundDrawable(new ColorDrawable(bg));
            if (web != null) web.setBackgroundColor(bg);
        } catch (Throwable ignored) {}
    }

    private void legacyBars(boolean dark) {
        View decor = getWindow().getDecorView();
        int flags = decor.getSystemUiVisibility();
        if (dark) flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        else flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        decor.setSystemUiVisibility(flags);
    }

    @Override
    public void onConfigurationChanged(Configuration cfg) {
        super.onConfigurationChanged(cfg);
        if ("system".equals(Store.themePref(this))) {
            boolean dark = (cfg.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
            safeApplySystemBars(dark);
            if (pageReady && web != null) {
                web.evaluateJavascript("window.tempoApplySystemTheme && window.tempoApplySystemTheme()", null);
            }
        }
    }

    /* ---------------- insets ---------------- */

    private static String mimeOf(String path) {
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".js")) return "application/javascript";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".png")) return "image/png";
        return "text/html";
    }

    private void applyInsets() {
        final float density = getResources().getDisplayMetrics().density;
        web.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                int top, bottom;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                    Insets ime = insets.getInsets(WindowInsets.Type.ime());
                    top = bars.top;
                    bottom = Math.max(bars.bottom, ime.bottom);
                } else {
                    top = insets.getSystemWindowInsetTop();
                    bottom = Math.max(insets.getSystemWindowInsetBottom(), 0);
                }
                v.setPadding(0, 0, 0, 0);
                insetTopCss = Math.round(top / density);
                insetBottomCss = Math.round(bottom / density);
                pushInsets();
                return insets;
            }
        });
        web.requestApplyInsets();
    }

    private void pushInsets() {
        if (!pageReady || web == null) return;
        web.evaluateJavascript("document.documentElement.style.setProperty('--inset-top','" + insetTopCss + "px');"
                + "document.documentElement.style.setProperty('--inset-bottom','" + insetBottomCss + "px');", null);
    }

    /* ---------------- bridge ---------------- */

    private class Bridge {

        @JavascriptInterface
        public void sync(final String json) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    Store.saveSnapshot(MainActivity.this, json);
                    Store.clearHidden(MainActivity.this);
                    Reminders.rescheduleAll(MainActivity.this);
                    WidgetProvider.refreshAll(MainActivity.this);
                }
            });
        }

        @JavascriptInterface
        public void setTheme(final boolean dark) {
            runOnUiThread(new Runnable() {
                @Override public void run() { safeApplySystemBars(dark); }
            });
        }

        @JavascriptInterface
        public void setThemePref(String mode) {
            Store.setThemePref(MainActivity.this, mode);
        }

        @JavascriptInterface
        public String takePending() {
            return Store.takePending(MainActivity.this);
        }

        @JavascriptInterface
        public String diagnostics() { return MainActivity.this.diagnostics(); }

        @JavascriptInterface
        public String exportData(final String json) { return MainActivity.this.exportData(json); }

        @JavascriptInterface
        public void importData() {
            runOnUiThread(new Runnable() {
                @Override public void run() { pickBackup(); }
            });
        }

        @JavascriptInterface
        public String status() {
            return Reminders.statusJson(MainActivity.this);
        }

        @JavascriptInterface
        public void ensureNotifications() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    if (Build.VERSION.SDK_INT >= 33 && !Reminders.canNotify(MainActivity.this)) {
                        requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ_NOTIF);
                    }
                }
            });
        }

        @JavascriptInterface
        public void requestExactAlarms() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !Reminders.canScheduleExact(MainActivity.this)) {
                        try {
                            startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                                    Uri.parse("package:" + getPackageName())));
                        } catch (Exception e) {
                            try {
                                startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                        Uri.parse("package:" + getPackageName())));
                            } catch (Exception ignored) {}
                        }
                    }
                }
            });
        }

        @JavascriptInterface
        public void requestBatteryExemption() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
                    try {
                        startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                                Uri.parse("package:" + getPackageName())));
                    } catch (Exception e) {
                        try {
                            startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                        } catch (Exception ignored) {}
                    }
                }
            });
        }

        @JavascriptInterface
        public void testReminder() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    Reminders.ensureChannel(MainActivity.this);
                    Notification.Builder b = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
                            ? new Notification.Builder(MainActivity.this, Reminders.CHANNEL)
                            : new Notification.Builder(MainActivity.this);
                    b.setSmallIcon(R.drawable.ic_notification)
                            .setContentTitle("Tempo test reminder")
                            .setContentText("If you can see this, reminders are working.")
                            .setAutoCancel(true)
                            .setPriority(Notification.PRIORITY_HIGH)
                            .setDefaults(Notification.DEFAULT_ALL);
                    NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                    if (nm != null) nm.notify(4242, b.build());
                }
            });
        }

        @JavascriptInterface
        public String platform() {
            return "android";
        }
    }

    /* ---------------- lifecycle ---------------- */

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code == REQ_NOTIF && pageReady && web != null) {
            web.evaluateJavascript("window.tempoPermissionsChanged && window.tempoPermissionsChanged()", null);
        }
    }

    @Override
    public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("(window.tempoHandleBack && window.tempoHandleBack()) || false",
                new ValueCallback<String>() {
                    @Override public void onReceiveValue(String value) {
                        if (!"true".equals(value)) finish();
                    }
                });
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.loadUrl("about:blank");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
