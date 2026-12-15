package app.tempo.tasks;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

/** Small native mirror of the web app's data, plus settings and a queue of widget actions. */
final class Store {

    private static final String FILE = "tempo";
    private static final String K_SNAPSHOT = "snapshot";
    private static final String K_THEME = "theme_pref";
    private static final String K_PENDING = "pending_ops";

    private Store() {}

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(FILE, Context.MODE_PRIVATE);
    }

    static void saveSnapshot(Context c, String json) {
        prefs(c).edit().putString(K_SNAPSHOT, json).apply();
    }

    static String snapshot(Context c) {
        String s = prefs(c).getString(K_SNAPSHOT, null);
        return s == null ? "{\"tasks\":[]}" : s;
    }

    static JSONArray tasks(Context c) {
        try {
            return new JSONObject(snapshot(c)).optJSONArray("tasks");
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    static void setThemePref(Context c, String mode) {
        prefs(c).edit().putString(K_THEME, mode).apply();
    }

    static String themePref(Context c) {
        return prefs(c).getString(K_THEME, "system");
    }

    /** Queue an action the widget performed, for the web app to apply on next open. */
    static synchronized void addPending(Context c, String op) {
        try {
            JSONArray arr = new JSONArray(prefs(c).getString(K_PENDING, "[]"));
            arr.put(op);
            prefs(c).edit().putString(K_PENDING, arr.toString()).apply();
        } catch (Exception ignored) {}
    }

    /** Tasks ticked from the widget, hidden there until the app applies the change. */
    static synchronized void hideTask(Context c, String id) {
        java.util.Set<String> set = new java.util.HashSet<>(prefs(c).getStringSet("widget_hidden", new java.util.HashSet<String>()));
        set.add(id);
        prefs(c).edit().putStringSet("widget_hidden", set).apply();
    }

    static java.util.Set<String> hiddenTasks(Context c) {
        return new java.util.HashSet<>(prefs(c).getStringSet("widget_hidden", new java.util.HashSet<String>()));
    }

    static void clearHidden(Context c) {
        prefs(c).edit().putStringSet("widget_hidden", new java.util.HashSet<String>()).apply();
    }

    /** Hand every queued action to the web app and clear the queue. */
    static synchronized String takePending(Context c) {
        String raw = prefs(c).getString(K_PENDING, "[]");
        prefs(c).edit().putString(K_PENDING, "[]").apply();
        return raw;
    }
}
