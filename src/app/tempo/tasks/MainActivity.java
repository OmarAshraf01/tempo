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
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;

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
    private boolean pageReady = false;
    private String pendingTaskId = null;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Reminders.ensureChannel(this);

        boolean dark = effectiveDark();
        applySystemBars(dark);

        web = new WebView(this);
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
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                pushInsets();
                if (pendingTaskId != null) {
                    openTaskInPage(pendingTaskId);
                    pendingTaskId = null;
                }
            }
        });

        setContentView(web);
        applyInsets();

        if (saved != null) pendingTaskId = saved.getString("taskId");
        if (getIntent() != null && getIntent().getStringExtra("taskId") != null) {
            pendingTaskId = getIntent().getStringExtra("taskId");
        }

        web.loadUrl("https://" + HOST + "/index.html?t=" + (dark ? "dark" : "light"));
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

    private void applySystemBars(boolean dark) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                c.setSystemBarsAppearance(dark ? 0 : mask, mask);
            }
        } else {
            View decor = getWindow().getDecorView();
            int flags = decor.getSystemUiVisibility();
            if (dark) flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            else flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            decor.setSystemUiVisibility(flags);
        }
        int bg = Color.parseColor(dark ? "#0B1614" : "#F2FAF9");
        getWindow().setBackgroundDrawable(new ColorDrawable(bg));
        if (web != null) web.setBackgroundColor(bg);
    }

    @Override
    public void onConfigurationChanged(Configuration cfg) {
        super.onConfigurationChanged(cfg);
        if ("system".equals(Store.themePref(this))) {
            boolean dark = (cfg.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
            applySystemBars(dark);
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
                v.setPadding(0, 0, 0, bottom);
                insetTopCss = Math.round(top / density);
                pushInsets();
                return insets;
            }
        });
        web.requestApplyInsets();
    }

    private void pushInsets() {
        if (!pageReady || web == null) return;
        web.evaluateJavascript("document.documentElement.style.setProperty('--inset-top','" + insetTopCss + "px');", null);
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
                @Override public void run() { applySystemBars(dark); }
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
