package com.novelharness.app;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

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

    private int lastPushedKeyboardCssPx = -1;
    private int lastPushedSafeTopCssPx = -1;
    private int lastPushedSafeBottomCssPx = -1;

    /** JS 桥线程会读这些字段，主线程 onApplyWindowInsets 更新。 */
    private volatile int safeTopCssPx = 0;
    private volatile int safeBottomCssPx = 0;
    private volatile int keyboardCssPx = 0;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureEdgeToEdge();
        installKeyboardInsetReporter();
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
    }
}
