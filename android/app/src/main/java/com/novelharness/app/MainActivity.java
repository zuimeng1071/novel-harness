package com.novelharness.app;

import android.graphics.Color;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.view.Window;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;

import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

/**
 * 系统栏/输入法/原生能力 → JS 信号。
 *
 * 1. 强制 edge-to-edge（Android 15 起对 targetSdk 35 已是默认，这里在旧系统也统一开启）：
 *    WebView 铺满整屏，状态栏与导航栏绘制在内容之上，因此页面必须自己为系统栏让位。
 * 2. 通过 ViewCompat.setOnApplyWindowInsetsListener 读取：
 *    - systemBars()：状态栏顶边 / 导航栏底边 → CSS --native-safe-top / --native-safe-bottom；
 *    - ime()：软键盘底边（含导航栏区域）→ CSS --kb-inset；
 *    CSS 里用 max(--kb-inset, --safe-bottom) 决定底部让位，键盘与导航栏不会重复叠加。
 * 3. 同一份值既主动 evaluateJavascript 推送，也通过 window.__novelHost.getInsets() 供网页
 *    加载完成后主动拉取——首屏回调可能早于页面脚本注册，只推不拉会永久丢失。
 * 4. SSE 流式桥 window.__novelStream、导出桥 window.__novelFiles 在 super.load() 之前注入。
 */
public class MainActivity extends BridgeActivity {

    /** 供网页主动查询当前 insets 的原生对象。 */
    private static final String HOST_JS_INTERFACE_NAME = "__novelHost";
    private static final long EXIT_CONFIRM_WINDOW_MS = 2000L;
    private static final String EXIT_HINT = "再按一次返回退出";

    private int lastPushedKeyboardCssPx = -1;
    private int lastPushedSafeTopCssPx = -1;
    private int lastPushedSafeBottomCssPx = -1;

    /** JS 桥线程会读这些字段，主线程 onApplyWindowInsets 更新。 */
    private volatile int safeTopCssPx = 0;
    private volatile int safeBottomCssPx = 0;
    private volatile int keyboardCssPx = 0;
    /** 网页注册的菜单/弹层/侧栏是否能消费本次返回键。 */
    private volatile boolean backInterceptActive = false;
    private long lastExitBackAtMs = 0L;
    private Toast exitToast;
    /** 冷启动时若由点按完成通知拉起，暂存通知 extra 里的会话 id，等网页就绪后取走。 */
    private volatile String pendingNotificationSessionId = null;
    /** @capacitor/local-notifications 把整条通知的原始 JSON 放在这个 extra 里（key 的拼写是插件的既有拼写）。 */
    private static final String NOTIFICATION_OBJECT_EXTRA = "LocalNotficationObject";
    /** 不可见超过数分钟后 Chromium 会挂起后台 WebView 页面；进入后台约 1 秒后把窗口可见性“扶正”。 */
    private static final long BACKGROUND_VISIBILITY_KICK_DELAY_MS = 1000L;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    /** 是否有会话正在运行；由 JS 的 BackgroundRunRuntime 在活动运行数变化时同步。 */
    private volatile boolean backgroundRunActive = false;
    /**
     * 应用是否真的在前台：后台保活时 dispatchWindowVisibilityChanged(VISIBLE) 会让页面误以为
     * document.visibilityState=visible / hasFocus()，所以“是否正在看这个会话”必须由 Activity 生命周期说了算。
     */
    private volatile boolean appInForeground = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        captureNotificationLaunch(getIntent());
        configureEdgeToEdge();
        installKeyboardInsetReporter();
        installBackNavigation();
    }

    /**
     * 冷启动点按通知：插件的 PendingIntent 带着通知原始 JSON（含 extra.sessionId）。
     * 旧版插件/非完成通知没有这个 extra 时静默跳过，不影响正常启动。
     */
    private void captureNotificationLaunch(Intent intent) {
        if (intent == null) {
            return;
        }
        String raw = intent.getStringExtra(NOTIFICATION_OBJECT_EXTRA);
        if (raw == null || raw.isEmpty()) {
            return;
        }
        try {
            JSONObject notification = new JSONObject(raw);
            JSONObject extra = notification.optJSONObject("extra");
            if (extra == null) {
                return;
            }
            String sessionId = extra.optString("sessionId", "").trim();
            if (!sessionId.isEmpty()) {
                pendingNotificationSessionId = sessionId;
            }
        } catch (JSONException exception) {
            // 不是本应用约定的完成通知结构：当作普通启动处理。
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        lastExitBackAtMs = 0L;
        appInForeground = true;
        notifyWebAppForeground();
    }

    @Override
    public void onPause() {
        appInForeground = false;
        notifyWebAppForeground();
        super.onPause();
    }

    /** 通知网页重新同步“真实前后台”（页面的事件不一定会在 workaround 之后再次触发）。 */
    private void notifyWebAppForeground() {
        WebView page = bridge == null ? null : bridge.getWebView();
        if (page != null) {
            page.evaluateJavascript(
                "window.dispatchEvent(new Event('novel-app-foreground'))",
                null
            );
        }
    }

    @Override
    public void onStop() {
        super.onStop();
        if (backgroundRunActive) {
            mainHandler.postDelayed(this::keepWebViewVisibleForBackgroundRun, BACKGROUND_VISIBILITY_KICK_DELAY_MS);
        }
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    /**
     * 让 WebView 在后台运行期间仍按“窗口可见”处理。
     *
     * <p>前台服务与 PARTIAL_WAKE_LOCK 只保住进程；活动不可见约数分钟后，WebView 的渲染进程会被
     * Chromium 当成后台页面挂起（evaluateJavascript 不再执行、流式回调收不到），长任务便停在那里。
     * 这里与 cordova-plugin-force-webview-visibility 同一手法：进入后台约 1 秒后主动派发
     * dispatchWindowVisibilityChanged(VISIBLE)，并 resumeTimers。只在有活动运行期间这样做。
     */
    private void keepWebViewVisibleForBackgroundRun() {
        if (!backgroundRunActive) {
            return;
        }
        WebView page = bridge == null ? null : bridge.getWebView();
        if (page == null) {
            return;
        }
        page.dispatchWindowVisibilityChanged(View.VISIBLE);
        page.resumeTimers();
    }

    /**
     * Capacitor 的 BridgeActivity.onCreate() 先 setContentView（布局里的 WebView 已实例化），
     * 再调用本方法；而 super.load() 里同步 loadUrl。因此桥必须在 super.load() 之前注入，
     * 否则首屏脚本拿不到 window.__novelStream / __novelFiles / __novelHost。
     */
    @Override
    protected void load() {
        installHostBridge();
        installStreamBridge();
        installFileSaveBridge();
        super.load();
    }

    /** 内容画到系统栏下面；栏本身透明、图标深色以适配暖纸色背景。 */
    private void configureEdgeToEdge() {
        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        View decor = window.getDecorView();
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
        controller.setAppearanceLightStatusBars(true);
        controller.setAppearanceLightNavigationBars(true);
    }

    private void installKeyboardInsetReporter() {
        WebView webView = bridge == null ? null : bridge.getWebView();
        if (webView == null) {
            return;
        }
        final float density = getResources().getDisplayMetrics().density;
        final WebView page = webView;
        ViewCompat.setOnApplyWindowInsetsListener(webView, (view, windowInsets) -> {
            Insets bars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars());
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());

            int newSafeTop = density > 0f ? Math.round(bars.top / density) : 0;
            int newSafeBottom = density > 0f ? Math.round(bars.bottom / density) : 0;
            int newKeyboard = density > 0f ? Math.round(ime.bottom / density) : 0;
            safeTopCssPx = newSafeTop;
            safeBottomCssPx = newSafeBottom;
            keyboardCssPx = newKeyboard;

            if (newKeyboard != lastPushedKeyboardCssPx) {
                lastPushedKeyboardCssPx = newKeyboard;
                page.evaluateJavascript(
                    "window.__novelSetKeyboardInset && window.__novelSetKeyboardInset(" + newKeyboard + ")",
                    null
                );
            }
            if (newSafeTop != lastPushedSafeTopCssPx || newSafeBottom != lastPushedSafeBottomCssPx) {
                lastPushedSafeTopCssPx = newSafeTop;
                lastPushedSafeBottomCssPx = newSafeBottom;
                page.evaluateJavascript(
                    "window.__novelSetSafeInsets && window.__novelSetSafeInsets({top:"
                        + newSafeTop + ",bottom:" + newSafeBottom + "})",
                    null
                );
            }
            return windowInsets;
        });
        ViewCompat.requestApplyInsets(webView);
    }

    /**
     * 系统返回键逐层收起：
     * 1) 输入法弹起时先收起键盘；
     * 2) 网页有菜单/弹层/侧栏时交给最近的 JS 层关闭（不回退到退出应用）；
     * 3) 主页面第一次返回只显示提示，2 秒内再次返回才退出任务。
     */
    private void installBackNavigation() {
        getOnBackPressedDispatcher().addCallback(
            this,
            new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    handleSystemBack();
                }
            }
        );
    }

    private void handleSystemBack() {
        if (hideSoftKeyboardIfVisible()) {
            lastExitBackAtMs = 0L;
            return;
        }
        if (backInterceptActive) {
            lastExitBackAtMs = 0L;
            WebView page = bridge == null ? null : bridge.getWebView();
            if (page != null) {
                page.evaluateJavascript(
                    "window.__novelHandleBack && window.__novelHandleBack()",
                    null
                );
            }
            return;
        }
        long now = SystemClock.uptimeMillis();
        if (lastExitBackAtMs > 0L && now - lastExitBackAtMs <= EXIT_CONFIRM_WINDOW_MS) {
            lastExitBackAtMs = 0L;
            if (exitToast != null) {
                exitToast.cancel();
                exitToast = null;
            }
            finishAndRemoveTask();
            return;
        }
        lastExitBackAtMs = now;
        showExitHint();
    }

    private boolean hideSoftKeyboardIfVisible() {
        WebView page = bridge == null ? null : bridge.getWebView();
        if (keyboardCssPx <= 0 || page == null) {
            return false;
        }
        InputMethodManager inputMethodManager =
            (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
        if (inputMethodManager != null) {
            inputMethodManager.hideSoftInputFromWindow(page.getWindowToken(), 0);
        }
        return true;
    }

    private void showExitHint() {
        if (exitToast != null) {
            exitToast.cancel();
        }
        exitToast = Toast.makeText(getApplicationContext(), EXIT_HINT, Toast.LENGTH_SHORT);
        exitToast.show();
    }

    private void installHostBridge() {
        WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
        if (webView == null) {
            return;
        }
        webView.addJavascriptInterface(new HostInsetsBridge(), HOST_JS_INTERFACE_NAME);
    }

    private void installStreamBridge() {
        WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
        if (webView == null) {
            return;
        }
        webView.addJavascriptInterface(
            new SseStreamBridge(this, webView),
            SseStreamBridge.JS_INTERFACE_NAME
        );
    }

    private void installFileSaveBridge() {
        WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
        if (webView == null) {
            return;
        }
        webView.addJavascriptInterface(
            new FileSaveBridge(this),
            FileSaveBridge.JS_INTERFACE_NAME
        );
    }

    /** 网页启动或从后台回来时主动拉取当前值，避免错过只推一次的首屏回调。 */
    private final class HostInsetsBridge {
        @JavascriptInterface
        public String getInsets() {
            return "{\"top\":" + safeTopCssPx + ",\"bottom\":" + safeBottomCssPx
                + ",\"keyboard\":" + keyboardCssPx + "}";
        }

        @JavascriptInterface
        public void setBackIntercept(boolean active) {
            backInterceptActive = active;
        }

        /** 有 / 没有正在运行的会话：决定进入后台后是否把 WebView 视为窗口可见。 */
        @JavascriptInterface
        public void setBackgroundRunActive(boolean active) {
            backgroundRunActive = active;
            if (active) {
                mainHandler.postDelayed(
                    MainActivity.this::keepWebViewVisibleForBackgroundRun,
                    BACKGROUND_VISIBILITY_KICK_DELAY_MS
                );
            }
        }

        /** 真实前后台状态（不受后台保活时 WebView 窗口可见性 workaround 的影响）。 */
        @JavascriptInterface
        public boolean isAppInForeground() {
            return appInForeground;
        }

        /** 网页就绪后取走冷启动通知的会话 id；只消费一次。 */
        @JavascriptInterface
        public String consumeNotificationLaunchSessionId() {
            String sessionId = pendingNotificationSessionId;
            pendingNotificationSessionId = null;
            return sessionId == null ? "" : sessionId;
        }
    }
}
