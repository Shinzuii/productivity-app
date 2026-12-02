package io.github.shinzuii.bossfight;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;

import java.text.DateFormat;
import java.util.Date;

/** Home screen widget showing the boss with the nearest deadline. */
public class NextBossWidget extends AppWidgetProvider {
    static final String PREFS = "boss_widget";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) {
            manager.updateAppWidget(id, build(context));
        }
    }

    static void refresh(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, NextBossWidget.class));
        for (int id : ids) {
            manager.updateAppWidget(id, build(context));
        }
    }

    private static RemoteViews build(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String name = prefs.getString("name", "");
        long deadline = prefs.getLong("deadline", 0);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_next_boss);
        if (name == null || name.isEmpty()) {
            views.setTextViewText(R.id.widget_name, "The arena is quiet");
            views.setTextViewText(R.id.widget_due, "Tap to summon a boss");
        } else {
            String when = DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT)
                    .format(new Date(deadline));
            boolean overdue = deadline <= System.currentTimeMillis();
            views.setTextViewText(R.id.widget_name, name);
            views.setTextViewText(R.id.widget_due, (overdue ? "OVERDUE since " : "Due ") + when);
        }

        Intent open = new Intent(context, MainActivity.class);
        views.setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(
                context, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        return views;
    }
}
