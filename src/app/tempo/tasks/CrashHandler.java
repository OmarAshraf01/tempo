package app.tempo.tasks;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Everything that can go wrong before the web screen exists lands here: the stack trace goes to a
 * file in app storage and onto a plain native screen with a Copy button, so a failure is one
 * screenshot away instead of a silent bounce back to the home screen.
 */
final class CrashHandler {

    private static final String FILE = "last-crash.txt";
    private static final String FLAG = "crashed.flag";
    private static boolean installed = false;

    private CrashHandler() {}

    /** Catch anything thrown later in the activity lifecycle, too. */
    static void install(final Activity a) {
        if (installed) return;
        installed = true;
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            @Override public void uncaughtException(Thread t, Throwable e) {
                try { setCrashFlag(a); write(a, e, "crashed"); } catch (Throwable ignored) {}
                if (prev != null) prev.uncaughtException(t, e);
            }
        });
    }

    static String write(Context c, Throwable e, String where) {
        StringWriter sw = new StringWriter();
        PrintWriter pw = new PrintWriter(sw);
        pw.println("Tempo " + where + " at " + new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new Date()));
        pw.println("Device: " + Build.MANUFACTURER + " " + Build.MODEL);
        pw.println("Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")");
        pw.println("WebView: " + webViewPackage(c));
        pw.println();
        e.printStackTrace(pw);
        pw.flush();
        String text = sw.toString();
        try {
            FileOutputStream fo = c.openFileOutput(FILE, Context.MODE_PRIVATE);
            fo.write(text.getBytes("UTF-8"));
            fo.close();
        } catch (Throwable ignored) {}
        return text;
    }

    /** True when the last launch died before the screen painted. */
    /** Only a crash from this same build counts; a new version starts clean and hardware-accelerated. */
    static boolean hadCrash(Context c) {
        try {
            FileInputStream in = c.openFileInput(FLAG);
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[64];
            int n;
            while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
            in.close();
            return bo.toString("UTF-8").trim().equals(String.valueOf(versionCode(c)));
        } catch (Throwable e) {
            return false;
        }
    }

    static void setCrashFlag(Context c) {
        try {
            FileOutputStream fo = c.openFileOutput(FLAG, Context.MODE_PRIVATE);
            fo.write(String.valueOf(versionCode(c)).getBytes("UTF-8"));
            fo.close();
        } catch (Throwable ignored) {}
    }

    private static int versionCode(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionCode; }
        catch (Throwable e) { return -1; }
    }

    static void clearCrashFlag(Context c) {
        try { c.deleteFile(FLAG); } catch (Throwable ignored) {}
    }

    static String last(Context c) {
        try {
            FileInputStream in = c.openFileInput(FILE);
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
            in.close();
            return bo.toString("UTF-8");
        } catch (Throwable e) {
            return "";
        }
    }

    /** Which WebView provider this phone has, or "none". */
    static String webViewPackage(Context c) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                android.content.pm.PackageInfo pi = android.webkit.WebView.getCurrentWebViewPackage();
                if (pi == null) return "none installed";
                return pi.packageName + " " + (pi.versionName == null ? "" : pi.versionName);
            }
            return "unknown (API " + Build.VERSION.SDK_INT + ")";
        } catch (Throwable e) {
            return "unavailable: " + e.getClass().getSimpleName();
        }
    }

    private static LinearLayout base(Activity a, boolean dark) {
        LinearLayout box = new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setBackgroundColor(Color.parseColor(dark ? "#0B1614" : "#F2FAF9"));
        float d = a.getResources().getDisplayMetrics().density;
        int pad = Math.round(22 * d);
        box.setPadding(pad, Math.round(48 * d), pad, pad);
        return box;
    }

    private static TextView text(Activity a, String s, int size, String color) {
        TextView t = new TextView(a);
        t.setText(s);
        t.setTextSize(size);
        t.setTextColor(Color.parseColor(color));
        t.setLineSpacing(0, 1.15f);
        return t;
    }

    private static Button button(Activity a, String label, View.OnClickListener l) {
        Button b = new Button(a);
        b.setText(label);
        b.setAllCaps(false);
        b.setOnClickListener(l);
        return b;
    }

    /** The phone has no usable Android System WebView, so the app has no screen to draw. */
    static void showNoWebView(final Activity a, boolean dark, Throwable cause) {
        String details = write(a, cause, "no web view");
        LinearLayout box = base(a, dark);
        box.addView(text(a, "Tempo cannot draw its screen on this phone", 20, dark ? "#E9F4F1" : "#0E2A27"));
        box.addView(text(a,
                "Tempo's screen is drawn by Android System WebView, and this phone either does not have it "
                        + "or has it switched off. Installing or enabling it fixes this. On Huawei phones it is "
                        + "called WebView in AppGallery; on other phones it is Android System WebView in the Play Store.\n\n"
                        + "What this phone reports: " + webViewPackage(a),
                14, dark ? "#87A5A0" : "#6B8A86"));
        box.addView(button(a, "Open the app store", new View.OnClickListener() {
            @Override public void onClick(View v) { openStore(a); }
        }));
        box.addView(button(a, "Copy details", new View.OnClickListener() {
            @Override public void onClick(View v) { copy(a, details); }
        }));
        a.setContentView(wrap(box, details, dark, a));
    }

    /** Generic failure screen: what broke, the trace, a copy button. */
    static void show(Activity a, String details, boolean dark) {
        LinearLayout box = base(a, dark);
        box.addView(text(a, "Tempo could not start", 20, dark ? "#E9F4F1" : "#0E2A27"));
        box.addView(text(a, "Copy this and send it, and the cause is in there.", 14, dark ? "#87A5A0" : "#6B8A86"));
        final Activity act = a;
        box.addView(button(a, "Copy details", new View.OnClickListener() {
            @Override public void onClick(View v) { copy(act, details); }
        }));
        a.setContentView(wrap(box, details, dark, a));
    }

    private static View wrap(LinearLayout box, String details, boolean dark, Activity a) {
        ScrollView sc = new ScrollView(a);
        LinearLayout outer = new LinearLayout(a);
        outer.setOrientation(LinearLayout.VERTICAL);
        outer.setBackgroundColor(Color.parseColor(dark ? "#0B1614" : "#F2FAF9"));
        outer.addView(box);
        TextView trace = text(a, details, 11, dark ? "#9FBDB7" : "#43635F");
        trace.setTextIsSelectable(true);
        float d = a.getResources().getDisplayMetrics().density;
        int pad = Math.round(22 * d);
        trace.setPadding(pad, 0, pad, pad);
        outer.addView(trace);
        sc.addView(outer);
        return sc;
    }

    private static void copy(Activity a, String s) {
        try {
            ClipboardManager cm = (ClipboardManager) a.getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("Tempo crash", s));
            Toast.makeText(a, "Copied", Toast.LENGTH_SHORT).show();
        } catch (Throwable ignored) {}
    }

    private static void openStore(Activity a) {
        String[] ids = { "com.google.android.webview", "com.huawei.webview", "com.android.webview" };
        for (String id : ids) {
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + id));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                a.startActivity(i);
                return;
            } catch (Throwable ignored) {}
        }
        Toast.makeText(a, "Open AppGallery or the Play Store and search for WebView", Toast.LENGTH_LONG).show();
    }
}
