package io.github.shinzuii.bossfight;

import android.content.Context;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Lets the web code tell the home screen widget which boss is next. */
@CapacitorPlugin(name = "BossWidget")
public class WidgetPlugin extends Plugin {
    @PluginMethod
    public void update(PluginCall call) {
        Context context = getContext();
        context.getSharedPreferences(NextBossWidget.PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString("name", call.getString("name", ""))
                .putLong("deadline", call.getData().optLong("deadline", 0))
                .apply();
        NextBossWidget.refresh(context);
        call.resolve();
    }
}
