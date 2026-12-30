package top.izuna.foliamajor;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * Persists the minimal KuGou session credentials needed by WorkManager to rotate tokens
 * while the app is closed, and exposes rotated tokens back to the WebView bridge on launch.
 */
public final class KugouSessionStore {
    private static final String PREFS_NAME = "folia_kugou_bg_session";

    public static final class Session {
        public final String userId;
        public final String token;
        public final String t1;
        public final String dfid;
        public final String guid;
        public final String mid;
        public final String dev;
        public final String mac;
        public final String vipToken;
        public final String vipType;
        public final long savedAt;
        public final long lastRefreshAt;
        public final boolean authExpired;
        public final int lastErrorCode;

        public Session(
            String userId,
            String token,
            String t1,
            String dfid,
            String guid,
            String mid,
            String dev,
            String mac,
            String vipToken,
            String vipType,
            long savedAt,
            long lastRefreshAt,
            boolean authExpired,
            int lastErrorCode
        ) {
            this.userId = userId;
            this.token = token;
            this.t1 = t1;
            this.dfid = dfid;
            this.guid = guid;
            this.mid = mid;
            this.dev = dev;
            this.mac = mac;
            this.vipToken = vipToken;
            this.vipType = vipType;
            this.savedAt = savedAt;
            this.lastRefreshAt = lastRefreshAt;
            this.authExpired = authExpired;
            this.lastErrorCode = lastErrorCode;
        }

        public boolean hasCredentials() {
            return !userId.isEmpty() && !token.isEmpty();
        }
    }

    private KugouSessionStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private static String safe(String value) {
        return value == null ? "" : value.trim();
    }

    public static synchronized Session load(Context context) {
        SharedPreferences sp = prefs(context);
        return new Session(
            safe(sp.getString("userid", "")),
            safe(sp.getString("token", "")),
            safe(sp.getString("t1", "")),
            safe(sp.getString("dfid", "")),
            safe(sp.getString("guid", "")),
            safe(sp.getString("mid", "")),
            safe(sp.getString("dev", "")),
            safe(sp.getString("mac", "")),
            safe(sp.getString("vip_token", "")),
            safe(sp.getString("vip_type", "")),
            sp.getLong("saved_at", 0L),
            sp.getLong("last_refresh_at", 0L),
            sp.getBoolean("auth_expired", false),
            sp.getInt("last_error_code", 0)
        );
    }

    public static synchronized void saveFromBridge(
        Context context,
        String userId,
        String token,
        String t1,
        String dfid,
        String guid,
        String mid,
        String dev,
        String mac,
        String vipToken,
        String vipType,
        long savedAt
    ) {
        String cleanUser = safe(userId);
        String cleanToken = safe(token);
        if (cleanUser.isEmpty() || cleanToken.isEmpty()) return;
        Session existing = load(context);
        long now = savedAt > 0L ? savedAt : System.currentTimeMillis();
        // Never let a stale WebView snapshot overwrite a newer token rotated in the background.
        if (existing.hasCredentials()
            && !existing.authExpired
            && existing.userId.equals(cleanUser)
            && !existing.token.equals(cleanToken)
            && existing.savedAt > now) {
            return;
        }
        SharedPreferences.Editor editor = prefs(context).edit();
        editor.putString("userid", cleanUser);
        editor.putString("token", cleanToken);
        if (!safe(t1).isEmpty()) editor.putString("t1", safe(t1));
        if (!safe(dfid).isEmpty()) editor.putString("dfid", safe(dfid));
        if (!safe(guid).isEmpty()) editor.putString("guid", safe(guid));
        if (!safe(mid).isEmpty()) editor.putString("mid", safe(mid));
        if (!safe(dev).isEmpty()) editor.putString("dev", safe(dev));
        if (!safe(mac).isEmpty()) editor.putString("mac", safe(mac));
        if (!safe(vipToken).isEmpty()) editor.putString("vip_token", safe(vipToken));
        if (!safe(vipType).isEmpty()) editor.putString("vip_type", safe(vipType));
        editor.putLong("saved_at", now);
        editor.putBoolean("auth_expired", false);
        editor.putInt("last_error_code", 0);
        editor.apply();
    }

    public static synchronized boolean saveRotatedToken(
        Context context,
        String expectedUserId,
        String expectedToken,
        String nextToken,
        String t1,
        String vipToken,
        String vipType
    ) {
        Session current = load(context);
        if (!current.hasCredentials()) return false;
        if (!current.userId.equals(safe(expectedUserId)) || !current.token.equals(safe(expectedToken))) {
            return false;
        }
        String cleanNext = safe(nextToken);
        long now = System.currentTimeMillis();
        SharedPreferences.Editor editor = prefs(context).edit();
        if (!cleanNext.isEmpty()) editor.putString("token", cleanNext);
        if (!safe(t1).isEmpty()) editor.putString("t1", safe(t1));
        if (!safe(vipToken).isEmpty()) editor.putString("vip_token", safe(vipToken));
        if (!safe(vipType).isEmpty()) editor.putString("vip_type", safe(vipType));
        editor.putLong("saved_at", now);
        editor.putLong("last_refresh_at", now);
        editor.putBoolean("auth_expired", false);
        editor.putInt("last_error_code", 0);
        editor.apply();
        return true;
    }

    public static synchronized void markExpired(Context context, String expectedUserId, String expectedToken, int errorCode) {
        Session current = load(context);
        if (!current.hasCredentials()) return;
        if (!current.userId.equals(safe(expectedUserId)) || !current.token.equals(safe(expectedToken))) return;
        prefs(context).edit()
            .putBoolean("auth_expired", true)
            .putInt("last_error_code", errorCode)
            .putLong("last_refresh_at", System.currentTimeMillis())
            .apply();
    }

    public static synchronized void clear(Context context) {
        prefs(context).edit().clear().apply();
    }
}
