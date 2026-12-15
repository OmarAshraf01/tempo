package app.tempo.tasks;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;

/** One exact alarm per dated task; the alarm itself just posts a notification. */
final class Reminders {

    static final String CHANNEL = "reminders";
    private static final long WINDOW_DAYS = 30L;

    private Reminders() {}

    static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Task reminders", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("A notification when a task with a time comes due.");
        ch.enableVibration(true);
        nm.createNotificationChannel(ch);
    }

    static boolean canNotify(Context c) {
        if (Build.VERSION.SDK_INT < 33) return true;
        return c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
    }

    static boolean canScheduleExact(Context c) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        return am != null && am.canScheduleExactAlarms();
    }

    static boolean batteryExempt(Context c) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        android.os.PowerManager pm = (android.os.PowerManager) c.getSystemService(Context.POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(c.getPackageName());
    }

    private static long triggerAt(String due, String time) {
        try {
            String[] d = due.split("-");
            String t = (time == null || time.isEmpty()) ? "09:00" : time;
            String[] hm = t.split(":");
            Calendar cal = Calendar.getInstance();
            cal.set(Calendar.YEAR, Integer.parseInt(d[0]));
            cal.set(Calendar.MONTH, Integer.parseInt(d[1]) - 1);
            cal.set(Calendar.DAY_OF_MONTH, Integer.parseInt(d[2]));
            cal.set(Calendar.HOUR_OF_DAY, Integer.parseInt(hm[0]));
            cal.set(Calendar.MINUTE, Integer.parseInt(hm[1]));
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);
            return cal.getTimeInMillis();
        } catch (Exception e) {
            return -1;
        }
    }

    private static PendingIntent intentFor(Context c, String id, String title, String when, boolean create) {
        Intent i = new Intent(c, ReminderReceiver.class);
        i.setAction("app.tempo.tasks.REMIND");
        i.putExtra("taskId", id);
        i.putExtra("title", title);
        i.putExtra("when", when);
        int flags = PendingIntent.FLAG_IMMUTABLE | (create ? PendingIntent.FLAG_UPDATE_CURRENT : PendingIntent.FLAG_NO_CREATE);
        return PendingIntent.getBroadcast(c, id.hashCode(), i, flags);
    }

    /** Rebuild every alarm from the mirrored snapshot. Cheap enough to run on each change. */
    static void rescheduleAll(Context c) {
        ensureChannel(c);
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        JSONArray tasks = Store.tasks(c);
        long now = System.currentTimeMillis();
        long horizon = now + WINDOW_DAYS * 24L * 3600L * 1000L;
        boolean exact = canScheduleExact(c);

        for (int i = 0; i < tasks.length(); i++) {
            JSONObject t = tasks.optJSONObject(i);
            if (t == null) continue;
            String id = t.optString("id", "");
            if (id.isEmpty()) continue;

            PendingIntent existing = intentFor(c, id, "", "", false);
            if (existing != null) {
                am.cancel(existing);
                existing.cancel();
            }
            if (t.optBoolean("done", false)) continue;
            String due = t.optString("due", "");
            if (due.isEmpty() || "null".equals(due)) continue;

            long at = triggerAt(due, t.optString("time", ""));
            if (at < now - 60_000L || at > horizon) continue;

            String when = t.optString("time", "");
            PendingIntent pi = intentFor(c, id, t.optString("title", "Task"), when, true);
            try {
                if (exact) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
                } else {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
                }
            } catch (SecurityException e) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            }
        }
    }

    static String statusJson(Context c) {
        JSONObject o = new JSONObject();
        try {
            o.put("notif", canNotify(c));
            o.put("exact", canScheduleExact(c));
            o.put("battery", batteryExempt(c));
            o.put("sdk", Build.VERSION.SDK_INT);
        } catch (Exception ignored) {}
        return o.toString();
    }
}
