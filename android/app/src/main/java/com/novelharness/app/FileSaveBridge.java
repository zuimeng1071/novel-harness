package com.novelharness.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;

import androidx.core.content.FileProvider;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.List;

/**
 * 导出文件保存的原生桥（`window.__novelAiFiles`）。
 *
 * 网页只传文件名 / MIME / base64，不直接碰文件系统：
 * - API 29+ 写 MediaStore Downloads（无需存储权限，重名由 MediaStore 自动加后缀）；
 * - API 23-28 写应用专属外部下载目录（无需权限，FileProvider 已声明可覆盖该路径）；
 *   拿不到外部目录时回落到内部 files/exports。
 *
 * `saveFile` 在 WebView 的 JavaBridge 线程同步执行，不做任何 UI 操作；
 * 1-5MB 的 base64 解码和落盘都在该线程完成，结果直接作为字符串返回给 JS。
 */
public final class FileSaveBridge {

    /** 注入到网页的对象名：`window.__novelFiles`。 */
    public static final String JS_INTERFACE_NAME = "__novelFiles";

    private static final String DEFAULT_MIME_TYPE = "application/octet-stream";
    private static final int MAX_FILE_NAME_LENGTH = 120;
    private static final int MAX_DUPLICATE_SUFFIX = 1000;
    private static final String TAG = "NovelFileSave";

    private final Activity activity;

    public FileSaveBridge(Activity activity) {
        this.activity = activity;
    }

    /**
     * 保存导出文件。
     *
     * @param name     目标文件名（会去掉路径分隔符与控制字符）
     * @param mimeType MIME 类型；空则 application/octet-stream
     * @param base64   文件内容的 base64（允许换行）
     * @return `ok:保存位置说明` 或 `error:原因`
     */
    @JavascriptInterface
    public String saveFile(String name, String mimeType, String base64) {
        String safeName = sanitizeFileName(name);
        if (safeName.isEmpty()) {
            return errorJson("文件名不能为空或包含非法路径");
        }
        if (base64 == null) {
            return errorJson("缺少文件内容");
        }
        byte[] bytes;
        try {
            bytes = Base64.decode(base64, Base64.DEFAULT);
        } catch (IllegalArgumentException error) {
            return errorJson("base64 数据无效");
        }
        String safeMimeType = sanitizeMimeType(mimeType);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            return saveToDownloads(safeName, safeMimeType, bytes);
        }
        return saveToAppFiles(safeName, safeMimeType, bytes);
    }

    /**
     * 用系统“选择应用打开”选择器打开刚导出的文件。
     *
     * <p>新版本导出桥返回 MediaStore（API 29+）或 FileProvider（API 23-28）的 content URI；
     * 这里只发 ACTION_VIEW + FLAG_GRANT_READ_URI_PERMISSION + Intent.createChooser，
     * 由系统列出能打开该文件的应用。没有应用能处理时返回可读错误，由网页提示作者。
     *
     * @return "ok" 或 "error:原因"
     */
    @JavascriptInterface
    public String openFile(String uriText, String mimeType) {
        if (uriText == null || uriText.trim().isEmpty()) {
            return "error:缺少文件地址";
        }
        Uri uri;
        try {
            uri = Uri.parse(uriText.trim());
        } catch (RuntimeException error) {
            return "error:文件地址无效";
        }
        if (!"content".equals(uri.getScheme())) {
            return "error:文件地址无效";
        }
        String safeMime = sanitizeMimeType(mimeType).split(";")[0].trim();
        if (safeMime.isEmpty()) {
            safeMime = DEFAULT_MIME_TYPE;
        }
        try {
            Intent view = new Intent(Intent.ACTION_VIEW);
            view.setDataAndType(uri, safeMime);
            view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            view.setClipData(ClipData.newRawUri("", uri));
            List<ResolveInfo> handlers = activity.getPackageManager()
                .queryIntentActivities(view, PackageManager.MATCH_DEFAULT_ONLY);
            if (handlers == null || handlers.isEmpty()) {
                return "error:没有可用于打开该文件的应用";
            }
            Intent chooser = Intent.createChooser(view, "选择应用打开");
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.runOnUiThread(() -> {
                try {
                    activity.startActivity(chooser);
                } catch (ActivityNotFoundException error) {
                    Log.w(TAG, "打开文件失败", error);
                }
            });
            return "ok";
        } catch (RuntimeException error) {
            return "error:" + describe(error);
        }
    }

    /** 保存成功 / 失败的 JSON 结果；网页兼容旧版 `ok:path` / `error:原因` 字符串。 */
    private static String successJson(String path, String uri) {
        try {
            JSONObject result = new JSONObject();
            result.put("ok", true);
            result.put("path", path);
            result.put("uri", uri == null ? "" : uri);
            return result.toString();
        } catch (JSONException error) {
            return "ok:" + path;
        }
    }

    private static String errorJson(String message) {
        try {
            JSONObject result = new JSONObject();
            result.put("ok", false);
            result.put("message", message);
            return result.toString();
        } catch (JSONException error) {
            return "error:" + message;
        }
    }
    /** API 29+：MediaStore Downloads，写入期间标记 IS_PENDING，失败清理挂起项。 */
    private String saveToDownloads(String safeName, String mimeType, byte[] bytes) {
        ContentResolver resolver = activity.getContentResolver();
        if (resolver == null) {
            return errorJson("无法访问系统存储");
        }
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
        values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        values.put(MediaStore.Downloads.IS_PENDING, 1);

        Uri target = null;
        try {
            Uri collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            target = resolver.insert(collection, values);
            if (target == null) {
                return errorJson("无法在下载目录创建文件");
            }
            try (OutputStream output = resolver.openOutputStream(target, "w")) {
                if (output == null) {
                    throw new IOException("无法打开输出流");
                }
                output.write(bytes);
                output.flush();
            }
            ContentValues completed = new ContentValues();
            completed.put(MediaStore.Downloads.IS_PENDING, 0);
            resolver.update(target, completed, null, null);
            // 给作者完整的落盘路径，方便在文件管理器里找到产物（不是只给相对目录）。
            File downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            String path = new File(downloads, readDisplayName(resolver, target, safeName)).getAbsolutePath();
            return successJson(path, target.toString());
        } catch (Exception error) {
            if (target != null) {
                try {
                    resolver.delete(target, null, null);
                } catch (Exception cleanupError) {
                    // 清理失败的挂起项不应掩盖原始写入错误
                }
            }
            return errorJson(describe(error));
        }
    }

    /** 读取 MediaStore 实际采用的显示名（重名时系统会自动加后缀）。 */
    private static String readDisplayName(ContentResolver resolver, Uri uri, String fallback) {
        try (Cursor cursor = resolver.query(
            uri,
            new String[] { MediaStore.Downloads.DISPLAY_NAME },
            null,
            null,
            null
        )) {
            if (cursor != null && cursor.moveToFirst()) {
                String actual = cursor.getString(0);
                if (actual != null && !actual.isEmpty()) {
                    return actual;
                }
            }
        } catch (RuntimeException error) {
            // 查询显示名只是提供更准确的反馈，失败时沿用清理后的文件名
        }
        return fallback;
    }

    /** API 23-28：应用专属外部下载目录（无需权限）；不可用时回落内部目录。 */
    private String saveToAppFiles(String safeName, String mimeType, byte[] bytes) {
        File directory = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        String locationLabel = "应用外部文件/Download/";
        if (directory == null) {
            directory = new File(activity.getFilesDir(), "exports");
            locationLabel = "应用内部文件/exports/";
        }
        if (!directory.exists() && !directory.mkdirs()) {
            return errorJson("无法创建保存目录");
        }
        File target = uniqueTarget(directory, safeName);
        try (FileOutputStream output = new FileOutputStream(target)) {
            output.write(bytes);
            output.flush();
        } catch (IOException error) {
            if (!target.delete()) {
                // 删除半截文件失败不覆盖原始写入错误，目录中的残留可由后续同名保存覆盖
            }
            return errorJson(describe(error));
        }
        String uri = "";
        try {
            uri = FileProvider.getUriForFile(
                activity,
                activity.getPackageName() + ".fileprovider",
                target
            ).toString();
        } catch (RuntimeException error) {
            Log.w(TAG, "生成导出文件 URI 失败", error);
        }
        return successJson(target.getAbsolutePath(), uri);
    }

    /** 旧系统没有 MediaStore 自动改名：与已有文件重名时追加 ` (n)`。 */
    private static File uniqueTarget(File directory, String safeName) {
        File candidate = new File(directory, safeName);
        if (!candidate.exists()) {
            return candidate;
        }
        String stem = safeName;
        String extension = "";
        int dot = safeName.lastIndexOf('.');
        if (dot > 0) {
            stem = safeName.substring(0, dot);
            extension = safeName.substring(dot);
        }
        for (int index = 1; index < MAX_DUPLICATE_SUFFIX; index += 1) {
            candidate = new File(directory, stem + " (" + index + ")" + extension);
            if (!candidate.exists()) {
                return candidate;
            }
        }
        return new File(directory, stem + "-" + System.currentTimeMillis() + extension);
    }

    /**
     * 去掉路径分隔符与控制字符；`.` / `..` 或清理后为空视为非法文件名。
     */
    static String sanitizeFileName(String raw) {
        if (raw == null) {
            return "";
        }
        StringBuilder cleaned = new StringBuilder(raw.length());
        for (int index = 0; index < raw.length(); index += 1) {
            char current = raw.charAt(index);
            if (current == '/' || current == '\\') {
                cleaned.append('_');
            } else if (current >= 0x20 && current != 0x7F) {
                cleaned.append(current);
            }
        }
        String result = cleaned.toString().trim();
        if (".".equals(result) || "..".equals(result)) {
            return "";
        }
        if (result.length() > MAX_FILE_NAME_LENGTH) {
            result = result.substring(0, MAX_FILE_NAME_LENGTH);
        }
        return result;
    }

    private static String sanitizeMimeType(String raw) {
        if (raw == null) {
            return DEFAULT_MIME_TYPE;
        }
        String trimmed = raw.trim();
        return trimmed.isEmpty() ? DEFAULT_MIME_TYPE : trimmed;
    }

    private static String describe(Exception error) {
        String message = error.getMessage();
        if (message == null || message.trim().isEmpty()) {
            return "写入文件失败";
        }
        return message;
    }
}
