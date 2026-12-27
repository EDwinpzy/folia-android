package top.izuna.foliamajor;

import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.Window;
import android.webkit.WebView;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.CapConfig;

/**
 * Leanback entry point. It reuses MainActivity's WebView recovery, cache cleanup and native plugin
 * registration, but starts Capacitor at the lightweight /tv.html root and keeps the window landscape.
 */
public class TvActivity extends MainActivity {
    private final TvVoiceControlReceiver voiceControls = new TvVoiceControlReceiver(this);
    private static final String MENU_KEY_DOWN_SCRIPT =
        "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Menu',code:'ContextMenu',bubbles:true,cancelable:true}))";
    private static final String MENU_KEY_UP_SCRIPT =
        "window.dispatchEvent(new KeyboardEvent('keyup',{key:'Menu',code:'ContextMenu',bubbles:true,cancelable:true}))";

    @Override
    protected void load() {
        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        config = new CapConfig.Builder(this)
            .setHTML5mode(true)
            .setHostname("localhost")
            .setAndroidScheme("https")
            .setAllowMixedContent(true)
            .setStartPath(getStartPath())
            .setBackgroundColor("#07070c")
            .setWebContentsDebuggingEnabled(debuggable)
            // Capacitor serializes every plugin result before logging it. On the projector that
            // stringification lands on the WebView main thread while the home feeds are loading,
            // turning routine bridge traffic into 50-200ms frame stalls. Native errors still go
            // through CrashDiagnostics, so TV keeps the quieter bridge in debug builds too.
            .setLoggingEnabled(false)
            .create();
        super.load();
    }

    protected String getStartPath() {
        return "/tv.html";
    }

    /**
     * Some projector WebViews recognize the remote Menu key as Android KEYCODE_MENU but do not
     * turn it into a DOM keyboard event. The TV page owns the key, so forward one matching
     * keydown/keyup pair and consume the native event instead of letting a WebView that already
     * supports it process the same press a second time.
     */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() != KeyEvent.KEYCODE_MENU || !"/tv.html".equals(getStartPath())) {
            return super.dispatchKeyEvent(event);
        }
        WebView webView = getBridge() == null ? null : getBridge().getWebView();
        if (webView == null) return super.dispatchKeyEvent(event);

        if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
            webView.evaluateJavascript(MENU_KEY_DOWN_SCRIPT, null);
        } else if (event.getAction() == KeyEvent.ACTION_UP) {
            webView.evaluateJavascript(MENU_KEY_UP_SCRIPT, null);
        }
        return true;
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        enterTvMode();
        focusWebView();
        postFocusWebView(250);
    }

    @Override
    public void onResume() {
        super.onResume();
        if ("/tv.html".equals(getStartPath())) voiceControls.register();
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
        enterTvMode();
        focusWebView();
        postFocusWebView(250);
    }

    @Override
    public void onPause() {
        if ("/tv.html".equals(getStartPath())) unregisterReceiver(voiceControls);
        super.onPause();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            enterTvMode();
            focusWebView();
            postFocusWebView(150);
        }
    }

    /** Keeps the WebView as the native key-focus owner so the first remote press is not lost. */
    private void focusWebView() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        WebView webView = getBridge().getWebView();
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        webView.requestFocus();
    }

    private void postFocusWebView(long delayMs) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        getBridge().getWebView().postDelayed(this::focusWebView, delayMs);
    }

    /** TV pages always own the whole panel; the phone adaptive-layout preference is ignored here. */
    private void enterTvMode() {
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
            window,
            window.getDecorView()
        );
        controller.hide(WindowInsetsCompat.Type.systemBars());
        controller.setSystemBarsBehavior(
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        );
    }
}
