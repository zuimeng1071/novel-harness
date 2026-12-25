package com.novelharness.app;

import android.app.Activity;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;

/**
 * 原生 SSE 流式桥：把"逐块读到的响应字节"推给网页。
 *
 * ## 为什么需要它
 * 安卓 WebView 里 `fetch` 直连模型 API 会被 CORS 拦（origin 是 `https://localhost`），
 * 所以 `capacitor.config.ts` 开了 `CapacitorHttp`。但 CapacitorHttp 的原生实现会
 * **把响应体缓冲完再交回 JS**，网页拿不到逐块增量 —— 表现就是"等生成完，正文一次性出现"。
 *
 * 这里绕开 CapacitorHttp：用 `HttpURLConnection` 自己读 `inputStream`，读一块
 * base64 编码一块，经 `evaluateJavascript` 调 `window.__novelAiStreamChunk(streamId, base64)`
 * 推过去；网页侧（`web/src/native-stream.ts`）解码成 `Uint8Array` 塞进 `ReadableStream`，
 * 于是上层 SDK 的流式解析器能照常工作。**桥不解析 SSE**，只透传字节。
 *
 * ## 线程与生命周期
 * `@JavascriptInterface` 方法跑在 WebView 的 JavaBridge 线程上，**绝不能在那里做网络**：
 * `start()` 只登记一个 {@link Call} 并起工作线程，立即返回。
 * `evaluateJavascript` 必须在主线程，统一经 `Activity.runOnUiThread` 投递。
 * 取消由 `cancel()` 置标记并 `disconnect()`；读循环发现标记就安静退出，不回调错误。
 */
public final class SseStreamBridge {

    /** 注入到网页的对象名：`window.__novelAiStream`。 */
    public static final String JS_INTERFACE_NAME = "__novelStream";

    /** 建连超时：DNS + TCP + TLS，留足移动网络抖动。 */
    private static final int CONNECT_TIMEOUT_MS = 15_000;

    /** 读超时：**空闲**超时，不是总时长 —— 逐块到达的 SSE 不会触发它。 */
    private static final int READ_TIMEOUT_MS = 120_000;

    /** 读流缓冲：8KB，边读边推，不攒整包。 */
    private static final int READ_BUFFER_BYTES = 8 * 1024;

    /** 流 id 由网页生成；限定字符与长度，避免被拿来拼奇怪的东西。 */
    private static final int MAX_STREAM_ID_LENGTH = 128;
    private static final int MAX_BUFFERED_RESPONSE_BYTES = 4 * 1024 * 1024;
    private static final Pattern STREAM_ID_PATTERN =
        Pattern.compile("[A-Za-z0-9_-]{1," + MAX_STREAM_ID_LENGTH + "}");

    private static final String DEFAULT_METHOD = "POST";
    private static final String DEFAULT_ACCEPT = "text/event-stream";
    private static final String CALLBACK_CHUNK = "window.__novelStreamChunk";
    private static final String CALLBACK_DONE = "window.__novelStreamDone";
    private static final String CALLBACK_ERROR = "window.__novelStreamError";

    /**
     * `HttpURLConnection` 自己管理的头，手动设置会抛 IllegalArgumentException /
     * IllegalStateException（`Content-Length` 由 `setFixedLengthStreamingMode` 算）。
     */
    private static final Set<String> RESTRICTED_HEADERS = new HashSet<>(Arrays.asList(
        "host",
        "content-length",
        "connection",
        "keep-alive",
        "proxy-connection",
        "transfer-encoding",
        "upgrade",
        "expect"
    ));

    private final Activity activity;
    private final WebView page;

    /** 在途请求：`cancel(streamId)` 靠它找到连接。id 由网页生成，正常不会撞。 */
    private final Map<String, Call> activeCalls = new ConcurrentHashMap<>();

    public SseStreamBridge(Activity activity, WebView page) {
        this.activity = activity;
        this.page = page;
    }

    /**
     * 起一条流。立即返回，真正的网络在后台线程。
     *
     * @param streamId    网页生成的流标识（`[A-Za-z0-9_-]{1,128}`）
     * @param url         模型 API 地址（只允许 http/https）
     * @param method      HTTP 方法；空则 POST
     * @param headersJson 请求头 JSON 对象；空则只带默认 Accept
     * @param body        请求体（UTF-8）；空则不发 body
     */
    @JavascriptInterface
    public void start(String streamId, String url, String method, String headersJson, String body) {
        // id 非法时连回调都无法定位，只能丢弃：这是网页侧的编程错误，不是运行期可恢复状态
        if (streamId == null || !STREAM_ID_PATTERN.matcher(streamId).matches()) {
            return;
        }
        if (url == null || url.trim().isEmpty()) {
            emitError(streamId, "流式请求缺少 URL");
            return;
        }
        Call call = new Call();
        if (activeCalls.putIfAbsent(streamId, call) != null) {
            emitError(streamId, "流式请求 id 重复：" + streamId);
            return;
        }
        Thread worker = new Thread(
            () -> run(streamId, call, url.trim(), method, headersJson, body),
            "novel-harness-sse-" + streamId
        );
        worker.setDaemon(true);
        worker.start();
    }

    /** 取消一条流：置标记并断开连接，让阻塞中的 `read()` 立刻抛出来。 */
    @JavascriptInterface
    public void cancel(String streamId) {
        if (streamId == null) {
            return;
        }
        Call call = activeCalls.get(streamId);
        if (call != null) {
            call.cancel();
        }
    }

    /**
     * 通用缓冲请求：供 MCP、嵌入与设置页连接测试使用，保留真实 HTTP 状态码、响应头与正文。
     * 完成后回调 {@code window.__novelRequestResult(requestId, payloadJson)}，其中 payloadJson 含
     * status/statusText/headers/bodyBase64 或 error。
     */
    @JavascriptInterface
    public void request(String requestId, String url, String method, String headersJson, String body) {
        if (requestId == null || !STREAM_ID_PATTERN.matcher(requestId).matches()) {
            return;
        }
        if (url == null || url.trim().isEmpty()) {
            emitRequestError(requestId, "请求缺少 URL");
            return;
        }
        Call call = new Call();
        if (activeCalls.putIfAbsent(requestId, call) != null) {
            emitRequestError(requestId, "请求 id 重复：" + requestId);
            return;
        }
        Thread worker = new Thread(
            () -> runRequest(requestId, call, url.trim(), method, headersJson, body),
            "novel-harness-http-" + requestId
        );
        worker.setDaemon(true);
        worker.start();
    }

    private void runRequest(
        String requestId,
        Call call,
        String url,
        String method,
        String headersJson,
        String body
    ) {
        try {
            HttpURLConnection connection = openConnection(url, method, headersJson, body, false);
            call.bind(connection);
            if (call.isCancelled()) {
                return;
            }
            int status = connection.getResponseCode();
            String statusText = connection.getResponseMessage();
            JSONObject responseHeaders = new JSONObject();
            Map<String, List<String>> headerFields = connection.getHeaderFields();
            if (headerFields != null) {
                for (Map.Entry<String, List<String>> entry : headerFields.entrySet()) {
                    String name = entry.getKey();
                    if (name == null || entry.getValue() == null) {
                        continue;
                    }
                    StringBuilder joined = new StringBuilder();
                    for (String value : entry.getValue()) {
                        if (value == null) {
                            continue;
                        }
                        if (joined.length() > 0) {
                            joined.append(", ");
                        }
                        joined.append(value);
                    }
                    responseHeaders.put(name, joined.toString());
                }
            }
            InputStream raw = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            byte[] bytes = raw == null ? new byte[0] : readLimited(raw);
            if (call.isCancelled()) {
                return;
            }
            JSONObject payload = new JSONObject();
            payload.put("status", status);
            payload.put("statusText", statusText == null ? "" : statusText);
            payload.put("headers", responseHeaders);
            payload.put("bodyBase64", Base64.encodeToString(bytes, Base64.NO_WRAP));
            emitRequestResult(requestId, payload.toString());
        } catch (IOException error) {
            if (!call.isCancelled()) {
                emitRequestError(requestId, describe(error));
            }
        } catch (JSONException error) {
            if (!call.isCancelled()) {
                emitRequestError(requestId, "请求响应序列化失败：" + safeMessage(error));
            }
        } finally {
            call.disconnect();
            if (activeCalls.get(requestId) == call) {
                activeCalls.remove(requestId);
            }
        }
    }

    private static byte[] readLimited(InputStream raw) throws IOException {
        try (InputStream input = new BufferedInputStream(raw)) {
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] buffer = new byte[8 * 1024];
            int total = 0;
            while (true) {
                int read = input.read(buffer);
                if (read < 0) {
                    break;
                }
                if (total + read > MAX_BUFFERED_RESPONSE_BYTES) {
                    throw new IOException("响应体超过 4MB 上限");
                }
                output.write(buffer, 0, read);
                total += read;
            }
            return output.toByteArray();
        }
    }

    /** 工作线程主体：建连 → 逐块推 → done / error → 收尾。 */
    private void run(
        String streamId,
        Call call,
        String url,
        String method,
        String headersJson,
        String body
    ) {
        try {
            HttpURLConnection connection = openConnection(url, method, headersJson, body, true);
            call.bind(connection);
            if (call.isCancelled()) {
                return;
            }
            int status = connection.getResponseCode();
            if (status >= 400) {
                // 在首块 SSE 之前把 HTTP 错误作为传输错误抛给 JS，上层才能区分 401/429/5xx
                // 并只对 429/5xx/网络错误自动重试；不能把错误 JSON 当 SSE 灌进解析器。
                String detail = readErrorDetail(connection.getErrorStream());
                if (!call.isCancelled()) {
                    emitError(streamId, "HTTP " + status + (detail.isEmpty() ? "" : "：" + detail));
                }
                return;
            }
            InputStream raw = connection.getInputStream();
            if (raw == null) {
                throw new IOException("响应没有可读内容（HTTP " + status + "）");
            }
            pump(streamId, call, raw);
            if (!call.isCancelled()) {
                emitDone(streamId);
            }
        } catch (IOException error) {
            // 取消导致的 disconnect 也会走到这里；那不是故障，不推错误
            if (!call.isCancelled()) {
                emitError(streamId, describe(error));
            }
        } catch (JSONException error) {
            emitError(streamId, "流式请求的请求头不是合法 JSON：" + safeMessage(error));
        } finally {
            call.disconnect();
            if (activeCalls.get(streamId) == call) {
                activeCalls.remove(streamId);
            }
        }
    }

    /** 读一块推一块；返回即流结束（对端关闭）。 */
    private void pump(String streamId, Call call, InputStream raw) throws IOException {
        try (InputStream input = new BufferedInputStream(raw, READ_BUFFER_BYTES)) {
            byte[] buffer = new byte[READ_BUFFER_BYTES];
            while (!call.isCancelled()) {
                int read = input.read(buffer);
                if (read < 0) {
                    return;
                }
                if (read == 0) {
                    continue;
                }
                emitChunk(streamId, Base64.encodeToString(buffer, 0, read, Base64.NO_WRAP));
            }
        }
    }

    /** 读一小段错误正文用于界面显示/判断能否重试，避免把整页网关错误读进内存。 */
    private static String readErrorDetail(InputStream errorStream) {
        if (errorStream == null) {
            return "";
        }
        try (InputStream input = new BufferedInputStream(errorStream)) {
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] buffer = new byte[1024];
            int remaining = 1200;
            while (remaining > 0) {
                int read = input.read(buffer, 0, Math.min(buffer.length, remaining));
                if (read < 0) {
                    break;
                }
                output.write(buffer, 0, read);
                remaining -= read;
            }
            // Android 12 的 ByteArrayOutputStream 没有 toString(Charset)（API 33+ 才有），用字节数组构造。
            String text = new String(output.toByteArray(), StandardCharsets.UTF_8).replaceAll("\\s+", " ").trim();
            return text.length() <= 300 ? text : text.substring(0, 300) + "…";
        } catch (IOException ignored) {
            return "";
        }
    }

    private static HttpURLConnection openConnection(
        String urlText,
        String method,
        String headersJson,
        String body,
        boolean defaultSseAccept
    ) throws IOException, JSONException {
        URL url = new URL(urlText);
        String protocol = url.getProtocol();
        if (!"http".equals(protocol) && !"https".equals(protocol)) {
            throw new IOException("只支持 http/https 地址，收到：" + protocol);
        }
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
        connection.setReadTimeout(READ_TIMEOUT_MS);
        connection.setUseCaches(false);
        connection.setDoInput(true);
        connection.setRequestMethod(normalizeMethod(method));
        applyHeaders(connection, headersJson);
        if (defaultSseAccept && connection.getRequestProperty("Accept") == null) {
            connection.setRequestProperty("Accept", DEFAULT_ACCEPT);
        }
        if (body != null && !body.isEmpty()) {
            byte[] payload = body.getBytes(StandardCharsets.UTF_8);
            connection.setDoOutput(true);
            connection.setFixedLengthStreamingMode(payload.length);
            try (OutputStream output = connection.getOutputStream()) {
                output.write(payload);
                output.flush();
            }
        }
        return connection;
    }

    private static void applyHeaders(HttpURLConnection connection, String headersJson)
        throws JSONException {
        if (headersJson == null || headersJson.trim().isEmpty()) {
            return;
        }
        JSONObject headers = new JSONObject(headersJson);
        Iterator<String> names = headers.keys();
        while (names.hasNext()) {
            String name = names.next();
            if (name == null || name.trim().isEmpty()) {
                continue;
            }
            if (RESTRICTED_HEADERS.contains(name.toLowerCase(Locale.ROOT))) {
                continue;
            }
            String value = headers.optString(name, "");
            if (value.isEmpty()) {
                continue;
            }
            connection.setRequestProperty(name, value);
        }
    }

    private static String normalizeMethod(String method) {
        if (method == null || method.trim().isEmpty()) {
            return DEFAULT_METHOD;
        }
        return method.trim().toUpperCase(Locale.ROOT);
    }

    private void emitChunk(String streamId, String base64) {
        evaluate(CALLBACK_CHUNK + " && " + CALLBACK_CHUNK
            + "(" + jsString(streamId) + "," + jsString(base64) + ")");
    }

    private void emitDone(String streamId) {
        evaluate(CALLBACK_DONE + " && " + CALLBACK_DONE + "(" + jsString(streamId) + ")");
    }

    private void emitError(String streamId, String message) {
        evaluate(CALLBACK_ERROR + " && " + CALLBACK_ERROR
            + "(" + jsString(streamId) + "," + jsString(message) + ")");
    }

    private void emitRequestResult(String requestId, String payloadJson) {
        evaluate("window.__novelRequestResult && window.__novelRequestResult("
            + jsString(requestId) + "," + jsString(payloadJson) + ")");
    }

    private void emitRequestError(String requestId, String message) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("error", message);
            emitRequestResult(requestId, payload.toString());
        } catch (JSONException error) {
            emitRequestResult(requestId, "{\"error\":\"请求失败\"}");
        }
    }

    /** `evaluateJavascript` 只能在主线程；Activity 已经关了就别再往 WebView 里塞脚本。 */
    private void evaluate(String script) {
        if (activity.isFinishing() || activity.isDestroyed()) {
            return;
        }
        activity.runOnUiThread(() -> {
            if (!activity.isFinishing() && !activity.isDestroyed()) {
                page.evaluateJavascript(script, null);
            }
        });
    }

    /**
     * 生成 JS 字符串字面量。
     *
     * `JSONObject.quote` 负责引号、反斜杠、换行等转义；它不处理 U+2028/U+2029，
     * 而这两个字符在部分 WebView 的 JS 解析器里会直接断行，所以补一刀。
     */
    private static String jsString(String value) {
        String quoted = JSONObject.quote(value == null ? "" : value);
        return quoted.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
    }

    private static String describe(IOException error) {
        String message = safeMessage(error);
        return message.isEmpty() ? "流式请求失败（网络异常）" : "流式请求失败：" + message;
    }

    private static String safeMessage(Exception error) {
        String message = error.getMessage();
        return message == null ? "" : message;
    }

    /** 一条在途请求的取消标记与连接句柄；跨线程读写。 */
    private static final class Call {
        private final AtomicBoolean cancelled = new AtomicBoolean(false);
        private volatile HttpURLConnection connection;

        boolean isCancelled() {
            return cancelled.get();
        }

        /** 建连完成后交给 Call；若在此之前已被取消，立刻断开，别再发请求。 */
        void bind(HttpURLConnection bound) {
            connection = bound;
            if (cancelled.get()) {
                bound.disconnect();
            }
        }

        void cancel() {
            cancelled.set(true);
            disconnect();
        }

        void disconnect() {
            HttpURLConnection current = connection;
            connection = null;
            if (current == null) {
                return;
            }
            try {
                current.disconnect();
            } catch (RuntimeException ignored) {
                // 断开失败没有补救手段，也不能影响上层收尾；连接会被 GC 回收
            }
        }
    }
}
