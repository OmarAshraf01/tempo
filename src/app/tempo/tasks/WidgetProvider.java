package app.tempo.tasks;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Today's tasks, drawn natively because a widget cannot host the web UI. */
public class WidgetProvider extends AppWidgetProvider {

    static final String ACTION_COMPLETE = "app.tempo.tasks.WIDGET_COMPLETE";
    static final String ACTION_REFRESH = "app.tempo.tasks.WIDGET_REFRESH";
    private static final int MAX_ROWS = 4;

    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) render(context, mgr, id);
        scheduleMidnight(context);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager mgr, int id, android.os.Bundle newOptions) {
        render(context, mgr, id);
    }

    @Override
    public void onEnabled(Context context) {
        scheduleMidnight(context);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (ACTION_COMPLETE.equals(action)) {
            String id = intent.getStringExtra("taskId");
            if (id != null) {
                Store.hideTask(context, id);
                Store.addPending(context, "complete:" + id);
                refreshAll(context);
            }
            return;
        }
        if (ACTION_REFRESH.equals(action)) {
            refreshAll(context);
            scheduleMidnight(context);
            return;
        }
        super.onReceive(context, intent);
    }

    static void refreshAll(Context context) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        ComponentName cn = new ComponentName(context, WidgetProvider.class);
        int[] ids = mgr.getAppWidgetIds(cn);
        for (int id : ids) render(context, mgr, id);
    }

    private static void scheduleMidnight(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Calendar next = Calendar.getInstance();
        next.add(Calendar.DAY_OF_MONTH, 1);
        next.set(Calendar.HOUR_OF_DAY, 0);
        next.set(Calendar.MINUTE, 0);
        next.set(Calendar.SECOND, 10);
        next.set(Calendar.MILLISECOND, 0);

        Intent i = new Intent(context, WidgetProvider.class);
        i.setAction(ACTION_REFRESH);
        PendingIntent pi = PendingIntent.getBroadcast(context, 9911, i,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        try {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.getTimeInMillis(), pi);
        } catch (Exception e) {
            am.set(AlarmManager.RTC_WAKEUP, next.getTimeInMillis(), pi);
        }
    }

    private static class Row {
        String id, title, meta;
        int color;
        int sortKey;
    }

    private static void render(Context context, AppWidgetManager mgr, int widgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_today);

        int maxRows = rowsForHeight(mgr, widgetId);
        java.util.HashMap<String, String> projectNames = new java.util.HashMap<>();
        try {
            JSONArray ps = new JSONObject(Store.snapshot(context)).optJSONArray("projects");
            for (int i = 0; ps != null && i < ps.length(); i++) {
                JSONObject p = ps.optJSONObject(i);
                if (p != null) projectNames.put(p.optString("id", ""), p.optString("name", ""));
            }
        } catch (Exception ignored) {}

        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        Set<String> hidden = Store.hiddenTasks(context);
        JSONArray tasks = Store.tasks(context);

        List<Row> rows = new ArrayList<>();
        int openToday = 0;

        for (int i = 0; i < tasks.length(); i++) {
            JSONObject t = tasks.optJSONObject(i);
            if (t == null) continue;
            String id = t.optString("id", "");
            if (id.isEmpty() || hidden.contains(id) || t.optBoolean("done", false)) continue;
            String due = t.optString("due", "");
            if (due.isEmpty() || "null".equals(due) || due.compareTo(today) > 0) continue;

            Row r = new Row();
            r.id = id;
            r.title = t.optString("title", "Task");
            String time = t.optString("time", "");
            String project = projectNames.containsKey(t.optString("projectId", ""))
                    ? projectNames.get(t.optString("projectId", "")) : "";
            boolean overdue = due.compareTo(today) < 0;
            String meta = overdue ? "Overdue" : (time.isEmpty() ? "" : pretty(time));
            if (!project.isEmpty()) meta = meta.isEmpty() ? project : meta + " · " + project;
            r.meta = meta;
            r.color = priorityColor(t.optInt("priority", 3));
            r.sortKey = (overdue ? 0 : 100000) + (time.isEmpty() ? 9000 : minutes(time));
            if (!overdue) openToday++;
            rows.add(r);
        }

        Collections.sort(rows, new Comparator<Row>() {
            @Override public int compare(Row a, Row b) { return Integer.compare(a.sortKey, b.sortKey); }
        });

        views.removeAllViews(R.id.w_rows);
        int shown = Math.min(rows.size(), maxRows);
        for (int i = 0; i < shown; i++) {
            Row r = rows.get(i);
            RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.widget_row);
            row.setTextViewText(R.id.w_row_title, r.title);
            row.setTextViewText(R.id.w_row_meta, r.meta);
            row.setViewVisibility(R.id.w_row_meta, r.meta.isEmpty() ? View.GONE : View.VISIBLE);
            row.setInt(R.id.w_dot, "setColorFilter", r.color);

            Intent complete = new Intent(context, WidgetProvider.class);
            complete.setAction(ACTION_COMPLETE);
            complete.putExtra("taskId", r.id);
            row.setOnClickPendingIntent(R.id.w_dot, PendingIntent.getBroadcast(context,
                    ("c" + r.id).hashCode(), complete,
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));

            Intent open = new Intent(context, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            open.putExtra("taskId", r.id);
            row.setOnClickPendingIntent(R.id.w_row, PendingIntent.getActivity(context,
                    ("o" + r.id).hashCode(), open,
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));

            views.addView(R.id.w_rows, row);
        }

        views.setViewVisibility(R.id.w_empty, rows.isEmpty() ? View.VISIBLE : View.GONE);
        // Overflow goes in the header, so a short widget never clips a "+N more" line.
        views.setViewVisibility(R.id.w_more, View.GONE);
        String countText = rows.isEmpty() ? "" : openToday + " today";
        int extra = rows.size() - shown;
        if (extra > 0) countText = countText + " \u00b7 +" + extra;
        views.setTextViewText(R.id.w_count, countText);

        Intent app = new Intent(context, MainActivity.class);
        app.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        views.setOnClickPendingIntent(R.id.w_root, PendingIntent.getActivity(context, 9912, app,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));

        mgr.updateAppWidget(widgetId, views);
    }

    /** How many rows fit the current widget height, so a short widget shows 1 row instead of clipping. */
    private static int rowsForHeight(AppWidgetManager mgr, int widgetId) {
        try {
            android.os.Bundle o = mgr.getAppWidgetOptions(widgetId);
            int h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110);
            int fit = (h - 46) / 30;
            return Math.max(1, Math.min(MAX_ROWS, fit));
        } catch (Exception e) {
            return 3;
        }
    }

    private static int minutes(String hhmm) {
        try {
            String[] p = hhmm.split(":");
            return Integer.parseInt(p[0]) * 60 + Integer.parseInt(p[1]);
        } catch (Exception e) {
            return 9000;
        }
    }

    private static String pretty(String hhmm) {
        try {
            String[] p = hhmm.split(":");
            int h = Integer.parseInt(p[0]), m = Integer.parseInt(p[1]);
            String ap = h >= 12 ? "PM" : "AM";
            int h12 = h % 12;
            if (h12 == 0) h12 = 12;
            return h12 + ":" + (m < 10 ? "0" + m : "" + m) + " " + ap;
        } catch (Exception e) {
            return hhmm;
        }
    }

    private static int priorityColor(int p) {
        switch (p) {
            case 1: return 0xFFE53935;
            case 2: return 0xFFFB8C00;
            case 3: return 0xFF1E88E5;
            default: return 0xFF90A4AE;
        }
    }
}
