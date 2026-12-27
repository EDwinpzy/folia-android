package top.izuna.foliamajor;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.PermissionInfo;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;

import androidx.core.content.ContextCompat;

import org.json.JSONObject;

final class TvVoiceControlReceiver extends BroadcastReceiver {
    private static final String PERMISSION = "com.dongpiandi.voicehelper.permission.FOREGROUND_CONTROL";
    private final TvActivity activity;

    TvVoiceControlReceiver(TvActivity activity) {
        this.activity = activity;
    }

    void register() {
        ContextCompat.registerReceiver(
            activity, this,
            new IntentFilter("com.dongpiandi.voicehelper.action.FOREGROUND_CONTROL_V1"),
            PERMISSION,
            null, ContextCompat.RECEIVER_EXPORTED
        );
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!isOrderedBroadcast() || !activity.hasWindowFocus() || activity.getBridge() == null
            || !trustedPermissionOwner(context)) return;
        WebView view = activity.getBridge().getWebView();
        if (view == null || view.getUrl() == null) return;
        Uri location = Uri.parse(view.getUrl());
        if (!"https".equals(location.getScheme()) || !"localhost".equals(location.getHost())
            || !"/tv.html".equals(location.getPath())) return;
        String operation = intent.getStringExtra("operation");
        String argument = intent.getStringExtra("argument");
        if (operation == null || !operation.matches("[a-z_]{1,30}")
            || (argument != null && !argument.matches("-?[0-9]{1,10}"))) return;

        PendingResult result = goAsync();
        Handler handler = new Handler(Looper.getMainLooper());
        boolean[] completed = { false };
        Runnable expiry = () -> {
            completed[0] = true;
            result.finish();
        };
        handler.postDelayed(expiry, 2500L);
        String payload = "{operation:" + JSONObject.quote(operation) + ",argument:"
            + (argument == null ? "null" : JSONObject.quote(argument)) + "}";
        view.evaluateJavascript("!window.dispatchEvent(new CustomEvent('folia-tv-voice-control',"
            + "{cancelable:true,detail:" + payload + "}))", accepted -> {
                if (completed[0]) return;
                completed[0] = true;
                handler.removeCallbacks(expiry);
                if ("true".equals(accepted)) result.setResultCode(Activity.RESULT_OK);
                result.finish();
            });
    }

    private boolean trustedPermissionOwner(Context context) {
        try {
            PermissionInfo permission = context.getPackageManager().getPermissionInfo(PERMISSION, 0);
            return "com.dongpiandi.voicehelper".equals(permission.packageName)
                && permission.protectionLevel == PermissionInfo.PROTECTION_SIGNATURE;
        } catch (PackageManager.NameNotFoundException missing) {
            return false;
        }
    }
}
