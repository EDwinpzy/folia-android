package top.izuna.foliamajor;

import android.content.Context;
import android.net.Uri;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONObject;

import java.io.IOException;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.TimeUnit;

import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

/**
 * Background WorkManager worker that rotates the KuGou Android-bridge login token every 12 hours
 * when network connectivity is available, preventing multi-day idle projector/car sessions from expiring.
 */
public final class KugouTokenRefreshWorker extends Worker {
    private static final String TAG = "FoliaKgRefreshWorker";
    private static final String UNIQUE_WORK_NAME = "folia_kugou_token_keepalive";
    private static final long REFRESH_INTERVAL_HOURS = 12L;
    private static final long MIN_REFRESH_GAP_MS = 6L * 60L * 60L * 1000L;

    private static final int KG_ANDROID_APPID = 3116;
    private static final int KG_ANDROID_CLIENTVER = 11440;
    private static final String KG_ANDROID_UA = "Android15-1070-11083-46-0-DiscoveryDRADProtocol-wifi";
    private static final String KG_ANDROID_SIGN_SALT = "LnT6xpN3khm36zse0QzvmgTZ3waWdRSA";
    private static final String KG_LOGIN_AES_KEY = "c24f74ca2820225badc01946dba4fdf7";
    private static final String KG_LOGIN_AES_IV = "adc01946dba4fdf7";
    private static final String KG_LITE_T2_KEY = "fd14b35e3f81af3817a20ae7adae7020";
    private static final String KG_LITE_T2_IV = "17a20ae7adae7020";
    private static final String KG_LITE_T1_KEY = "5e4ef500e9597fe004bd09a46d8add98";
    private static final String KG_LITE_T1_IV = "04bd09a46d8add98";
    private static final BigInteger KG_RSA_MODULUS = new BigInteger(
        "c40a2d0da76511f3bb1cc2bbd3afbd8bea83b4d6b05b6c13eb8920c53f1af767"
            + "9b32ba0d0edb843240ef1b836efed3ee240734c14c1399fd6594d16af22f5252"
            + "5d14d72e0155c6dcc8638d4f7bb94f3a0b1f4c29f991972f2a160a25eb0a9e72"
            + "4336be7f69bbd319ffab1c6dd8470b021dc434f3faba89f4a2a01b33bdbdd08b",
        16
    );
    private static final BigInteger KG_RSA_EXP = BigInteger.valueOf(65537L);
    private static final int KG_RSA_KEY_BYTES = 128;
    private static final String RANDOM_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final MediaType JSON_MEDIA = MediaType.parse("application/json; charset=utf-8");

    public KugouTokenRefreshWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    public static void schedule(Context context) {
        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();
        PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(
            KugouTokenRefreshWorker.class,
            REFRESH_INTERVAL_HOURS,
            TimeUnit.HOURS
        )
            .setConstraints(constraints)
            .build();
        WorkManager.getInstance(context.getApplicationContext()).enqueueUniquePeriodicWork(
            UNIQUE_WORK_NAME,
            ExistingPeriodicWorkPolicy.KEEP,
            request
        );
    }

    public static void scheduleIfLoggedIn(Context context) {
        KugouSessionStore.Session session = KugouSessionStore.load(context);
        if (session.hasCredentials() && !session.authExpired) {
            schedule(context);
        }
    }

    public static void cancel(Context context) {
        WorkManager.getInstance(context.getApplicationContext()).cancelUniqueWork(UNIQUE_WORK_NAME);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context appContext = getApplicationContext();
        KugouSessionStore.Session session = KugouSessionStore.load(appContext);
        if (!session.hasCredentials() || session.authExpired) {
            cancel(appContext);
            return Result.success();
        }
        long now = System.currentTimeMillis();
        if (session.lastRefreshAt > 0L && (now - session.lastRefreshAt) < MIN_REFRESH_GAP_MS) {
            return Result.success();
        }
        try {
            return performRefresh(appContext, session);
        } catch (IOException error) {
            Log.w(TAG, "Background refresh network error; will retry", error);
            return Result.retry();
        } catch (Exception error) {
            Log.w(TAG, "Background refresh unexpected error", error);
            return Result.retry();
        }
    }

    private Result performRefresh(Context context, KugouSessionStore.Session session) throws Exception {
        long dateNow = System.currentTimeMillis();
        long clienttime = dateNow / 1000L;
        String tempKey = randomString(16);
        String encKey = md5Hex(tempKey).substring(0, 32);
        String encIv = encKey.substring(16);
        String paramsEncrypted = aesEncryptHex("{}", encKey, encIv);
        String dfid = session.dfid.isEmpty() ? "-" : session.dfid;
        String guid = session.guid.isEmpty() ? "00000000000000000000000000000000" : session.guid;
        String mid = session.mid.isEmpty() ? "0" : session.mid;
        String dev = session.dev.isEmpty() ? "0000000000" : session.dev;
        String mac = session.mac.isEmpty() ? "00:00:00:00:00:00" : session.mac;

        JSONObject p3Json = new JSONObject();
        p3Json.put("clienttime", clienttime);
        p3Json.put("token", session.token);
        JSONObject pkJson = new JSONObject();
        pkJson.put("clienttime_ms", dateNow);
        pkJson.put("key", tempKey);

        JSONObject bodyData = new JSONObject();
        bodyData.put("dfid", dfid);
        bodyData.put("p3", aesEncryptHex(p3Json.toString(), KG_LOGIN_AES_KEY, KG_LOGIN_AES_IV));
        bodyData.put("plat", 1);
        bodyData.put("t1", aesEncryptHex(session.t1 + "|" + dateNow, KG_LITE_T1_KEY, KG_LITE_T1_IV));
        bodyData.put("t2", aesEncryptHex(
            guid + "|0f607264fc6318a92b9e13c65db7cd3c|" + mac + "|" + dev + "|" + dateNow,
            KG_LITE_T2_KEY,
            KG_LITE_T2_IV
        ));
        bodyData.put("t3", "MCwwLDAsMCwwLDAsMCwwLDA=");
        bodyData.put("pk", rsaEncryptRaw(pkJson.toString()));
        bodyData.put("params", paramsEncrypted);
        bodyData.put("userid", session.userId);
        bodyData.put("clienttime_ms", dateNow);
        bodyData.put("dev", dev);
        String bodyJson = bodyData.toString();

        TreeMap<String, String> queryParams = new TreeMap<>();
        queryParams.put("appid", String.valueOf(KG_ANDROID_APPID));
        queryParams.put("clienttime", String.valueOf(clienttime));
        queryParams.put("clientver", String.valueOf(KG_ANDROID_CLIENTVER));
        queryParams.put("dfid", dfid);
        queryParams.put("mid", mid);
        queryParams.put("token", session.token);
        queryParams.put("userid", session.userId);
        queryParams.put("uuid", "-");
        queryParams.put("signature", signAndroidParams(queryParams, bodyJson));

        Uri.Builder uriBuilder = Uri.parse("https://gateway.kugou.com/v5/login_by_token").buildUpon();
        for (Map.Entry<String, String> entry : queryParams.entrySet()) {
            uriBuilder.appendQueryParameter(entry.getKey(), entry.getValue());
        }

        StringBuilder cookie = new StringBuilder();
        cookie.append("userid=").append(session.userId)
            .append("; KugooID=").append(session.userId)
            .append("; token=").append(session.token)
            .append("; t=").append(session.token);
        if (!"-".equals(dfid)) cookie.append("; dfid=").append(dfid);
        if (!session.t1.isEmpty()) cookie.append("; t1=").append(session.t1);

        OkHttpClient client = new OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(12, TimeUnit.SECONDS)
            .writeTimeout(10, TimeUnit.SECONDS)
            .build();
        Request request = new Request.Builder()
            .url(uriBuilder.build().toString())
            .post(RequestBody.create(bodyJson, JSON_MEDIA))
            .header("Cookie", cookie.toString())
            .header("Authorization", "KugooToken " + session.token)
            .header("User-Agent", KG_ANDROID_UA)
            .header("Referer", "https://www.kugou.com/")
            .header("dfid", dfid)
            .header("clienttime", String.valueOf(clienttime))
            .header("mid", mid)
            .header("kg-rc", "1")
            .header("kg-thash", "5d816a0")
            .header("kg-rec", "1")
            .header("kg-rf", "B9EDA08A64250DEFFBCADDEE00F8F25F")
            .header("x-router", "login.user.kugou.com")
            .build();

        try (Response response = client.newCall(request).execute()) {
            if (!response.isSuccessful() || response.body() == null) {
                return Result.retry();
            }
            JSONObject json = new JSONObject(response.body().string());
            int status = json.optInt("status", 0);
            int errorCode = json.optInt("error_code", json.optInt("errcode", json.optInt("err_code", 0)));
            if (status != 1) {
                if (errorCode == 152 || errorCode == 20018) {
                    KugouSessionStore.markExpired(context, session.userId, session.token, errorCode);
                    cancel(context);
                    Log.w(TAG, "KuGou session rejected in background with code " + errorCode);
                    return Result.success();
                }
                return Result.retry();
            }
            JSONObject data = json.optJSONObject("data");
            if (data == null) return Result.retry();
            String nextToken = data.optString("token", data.optString("t", "")).trim();
            String nextT1 = data.optString("t1", "").trim();
            String vipToken = data.optString("vip_token", data.optString("vipToken", "")).trim();
            String vipType = data.optInt("vip_type", data.optInt("vipType", 0)) > 0
                ? String.valueOf(data.optInt("vip_type", data.optInt("vipType", 0)))
                : "";
            String secuParams = data.optString("secu_params", "").trim();
            if (!secuParams.isEmpty()) {
                String decryptedText = aesDecryptHex(secuParams, encKey, encIv);
                if (!decryptedText.isEmpty()) {
                    if (decryptedText.startsWith("{")) {
                        JSONObject secu = new JSONObject(decryptedText);
                        String secuToken = secu.optString("token", secu.optString("t", "")).trim();
                        if (!secuToken.isEmpty()) nextToken = secuToken;
                        String secuVipToken = secu.optString("vip_token", secu.optString("vipToken", "")).trim();
                        if (!secuVipToken.isEmpty()) vipToken = secuVipToken;
                        int secuVipType = secu.optInt("vip_type", secu.optInt("vipType", 0));
                        if (secuVipType > 0) vipType = String.valueOf(secuVipType);
                    } else if (nextToken.isEmpty()) {
                        nextToken = decryptedText.trim();
                    }
                }
            }
            if (nextToken.isEmpty() && vipToken.isEmpty()) {
                return Result.retry();
            }
            boolean saved = KugouSessionStore.saveRotatedToken(
                context,
                session.userId,
                session.token,
                nextToken,
                nextT1,
                vipToken,
                vipType
            );
            Log.i(TAG, "KuGou background token refresh completed, persisted=" + saved);
            return Result.success();
        }
    }

    static String signAndroidParams(TreeMap<String, String> sortedParams, String bodyJson) throws Exception {
        StringBuilder sb = new StringBuilder();
        sb.append(KG_ANDROID_SIGN_SALT);
        for (Map.Entry<String, String> entry : sortedParams.entrySet()) {
            sb.append(entry.getKey()).append('=').append(entry.getValue());
        }
        if (bodyJson != null) sb.append(bodyJson);
        sb.append(KG_ANDROID_SIGN_SALT);
        return md5Hex(sb.toString());
    }

    static String aesEncryptHex(String plaintext, String key, String iv) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/CBC/PKCS5Padding");
        cipher.init(
            Cipher.ENCRYPT_MODE,
            new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "AES"),
            new IvParameterSpec(iv.getBytes(StandardCharsets.UTF_8))
        );
        return toHex(cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8)));
    }

    static String aesDecryptHex(String cipherHex, String key, String iv) {
        try {
            Cipher cipher = Cipher.getInstance("AES/CBC/PKCS5Padding");
            cipher.init(
                Cipher.DECRYPT_MODE,
                new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "AES"),
                new IvParameterSpec(iv.getBytes(StandardCharsets.UTF_8))
            );
            byte[] decoded = cipher.doFinal(fromHex(cipherHex));
            return new String(decoded, StandardCharsets.UTF_8);
        } catch (Exception ignored) {
            return "";
        }
    }

    static String rsaEncryptRaw(String plaintext) {
        byte[] raw = plaintext.getBytes(StandardCharsets.UTF_8);
        if (raw.length > KG_RSA_KEY_BYTES) {
            throw new IllegalArgumentException("KG_RSA_OVERFLOW");
        }
        byte[] padded = new byte[KG_RSA_KEY_BYTES];
        System.arraycopy(raw, 0, padded, 0, raw.length);
        BigInteger message = new BigInteger(1, padded);
        BigInteger encrypted = message.modPow(KG_RSA_EXP, KG_RSA_MODULUS);
        String hex = encrypted.toString(16);
        int targetLen = KG_RSA_KEY_BYTES * 2;
        if (hex.length() >= targetLen) return hex;
        StringBuilder sb = new StringBuilder(targetLen);
        for (int i = hex.length(); i < targetLen; i++) sb.append('0');
        sb.append(hex);
        return sb.toString();
    }

    private static String randomString(int len) {
        StringBuilder sb = new StringBuilder(len);
        for (int i = 0; i < len; i++) {
            sb.append(RANDOM_ALPHABET.charAt(RANDOM.nextInt(RANDOM_ALPHABET.length())));
        }
        return sb.toString();
    }

    private static String md5Hex(String text) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("MD5");
        return toHex(digest.digest(text.getBytes(StandardCharsets.UTF_8)));
    }

    private static String toHex(byte[] bytes) {
        char[] digits = "0123456789abcdef".toCharArray();
        char[] out = new char[bytes.length * 2];
        for (int i = 0; i < bytes.length; i++) {
            int v = bytes[i] & 0xFF;
            out[i * 2] = digits[v >>> 4];
            out[i * 2 + 1] = digits[v & 0x0F];
        }
        return new String(out);
    }

    private static byte[] fromHex(String hex) {
        int len = hex.length();
        byte[] data = new byte[len / 2];
        for (int i = 0; i < len; i += 2) {
            data[i / 2] = (byte) ((Character.digit(hex.charAt(i), 16) << 4)
                + Character.digit(hex.charAt(i + 1), 16));
        }
        return data;
    }
}
