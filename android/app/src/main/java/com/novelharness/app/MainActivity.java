package com.novelharness.app;

import android.os.Bundle;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

/**
 * 两件事，都是"系统信号转成 JS 信号"：
 *
     * 1. **软键盘高度**：Android 15 起 edge-to-edge 强制生效，键盘弹起时**窗口根本不 resize**
 *    （`window.innerHeight` 与 `visualViewport.height` 全程不变，实测 SDK 35 + Capacitor 7），
 *    网页侧无从得知键盘有多高，贴底的弹层就躲进键盘后面。
 *    这里读 `WindowInsetsCompat.Type.ime()` 的底边、按 density 换算成 CSS 像素，
     *    推给 `window.__novelSetKeyboardInset(px)`；前端把它写成 `--kb-inset`，
 *    贴底层据此让位（见 web/src/keyboard.ts）。
 *
 * 3. **系统栏安全区**：同上，`env(safe-area-inset-*)` 在 WebView 里常为 0，
 *    底部 tab 会和手势条重叠。把 `systemBars()` 的上下边同样换算成 CSS 像素推给
     *    `window.__novelSetSafeInsets({top,bottom})`，网页侧与 env 探针两路取最大。
 *
 * 4. **SSE 流式桥**：CapacitorHttp 会把响应体缓冲完再交回 JS，网页拿不到逐块增量。
     *    把 {@link SseStreamBridge} 注入成 `window.__novelStream`，由它用
 *    `HttpURLConnection` 读一块推一块（网页侧见 `web/src/native-stream.ts`）。
 *
     * 5. **导出文件保存**：把 {@link FileSaveBridge} 注入成 `window.__novelFiles`，
 *    `saveFile(name, mimeType, base64)` 同步返回 `ok:位置` / `error:原因`。
 */
public class MainActivity extends BridgeActivity {

    /** 上一次推给网页的值：insets 会在滚动等场景反复回调，同一个值不重复 evaluateJavascript。 */
    private int lastKeyboardInsetPx = -1;

    /** 系统栏（状态栏 / 手势条）的上下安全区，同理只在变化时推送。 */
    private int lastSafeTopPx = -1;
    private int lastSafeBottomPx = -1;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        installKeyboardInsetReporter();
    }

    /**
     * Capacitor 的 BridgeActivity.onCreate() 先 setContentView（布局里的 WebView 已实例化），
     * 再调用本方法（虚派发到子类）；而 super.load() 里 bridgeBuilder.create() → new Bridge(...)
     * 的构造函数会同步 loadWebView() → webView.loadUrl(appUrl)。所以必须在 super.load() 之前
     * 从布局拿到 WebView 注入 JS 接口；等 onCreate 返回再用 bridge.getWebView() 已经晚于
     * 首次 loadUrl，网页首屏会拿不到 window.__novelStream。
     */
    @Override
    protected void load() {
        installStreamBridge();
        installFileSaveBridge();
        super.load();
    }

    /**
     * 把 IME 底边高度推给网页。
     *
     * 三条要注意的：
     * - **不消费 insets**：把原样对象返回，输入法自己还要用（消费掉会出怪问题）；
     * - 高度换算用 `DisplayMetrics.density`，与网页的 CSS 像素同一比例（实测 2.75）；
     * - 首次要 `requestApplyInsets`，否则用户第一次点输入框之前收不到回调。
     */
    private void installKeyboardInsetReporter() {
        WebView webView = bridge == null ? null : bridge.getWebView();
        if (webView == null) {
            return;
        }
        final float density = getResources().getDisplayMetrics().density;
        // 用捕获的 webView 而不是 lambda 的 View 形参：evaluateJavascript 是 WebView 的方法
        final WebView page = webView;
        ViewCompat.setOnApplyWindowInsetsListener(webView, (view, windowInsets) -> {
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            int cssPx = density > 0f ? Math.round(ime.bottom / density) : 0;
            if (cssPx != lastKeyboardInsetPx) {
                lastKeyboardInsetPx = cssPx;
                page.evaluateJavascript(
                    "window.__novelSetKeyboardInset && window.__novelSetKeyboardInset(" + cssPx + ")",
                    null
                );
            }

            // 系统栏（状态栏 + 手势条/虚拟导航栏）：网页里 env(safe-area-inset-*) 在 WebView 中
            // 常为 0（除非系统真的把内容画到屏幕边缘），底部 tab 就会和手势条重叠。
            // 这里按 density 换算后推给前端，与 env 探针**两路取最大**（见 web/src/keyboard.ts）。
            Insets bars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars());
            int safeTopPx = density > 0f ? Math.round(bars.top / density) : 0;
            int safeBottomPx = density > 0f ? Math.round(bars.bottom / density) : 0;
            if (safeTopPx != lastSafeTopPx || safeBottomPx != lastSafeBottomPx) {
                lastSafeTopPx = safeTopPx;
                lastSafeBottomPx = safeBottomPx;
                page.evaluateJavascript(
                    "window.__novelSetSafeInsets && window.__novelSetSafeInsets({top:"
                        + safeTopPx + ",bottom:" + safeBottomPx + "})",
                    null
                );
            }

            return windowInsets;
        });
        ViewCompat.requestApplyInsets(webView);
    }

    /**
     * 把 SSE 流式桥注入网页（`window.__novelAiStream`）。
     *
     * 由 {@link #load()} 在 `super.load()` 之前调用：此时布局里的 WebView 已由
     * BridgeActivity.onCreate 的 setContentView 创建，但页面还没 loadUrl。
     * 注入绑定在 WebView 上，后续页面重载仍然有效；Activity 重建时新 WebView 会重新走 load()。
     * `addJavascriptInterface` 的方法在 JavaBridge 线程执行，网络全在
     * {@link SseStreamBridge} 自己的工作线程里，不碰主线程。
     */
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

    /**
     * 把导出文件保存桥注入网页（`window.__novelAiFiles`），与流式桥同一时机：
     * `load()` 里 `super.load()` 之前，保证首屏脚本就能同步调用 saveFile。
     * 注入绑定在 WebView 上，页面重载/Activity 重建后仍然有效。
     */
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
}
