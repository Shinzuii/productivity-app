package io.github.shinzuii.bossfight;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Must be registered before the web page loads
        registerPlugin(WidgetPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
