package com.jspark5938.attendance;

import android.os.Bundle;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private volatile int navBarHeightPx = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 스플래시 스크린을 super.onCreate 이전에 설치해야 올바르게 dismiss됨
        SplashScreen.installSplashScreen(this);
        // super.onCreate 이전에 호출해야 ActionBar가 생성되지 않음
        supportRequestWindowFeature(Window.FEATURE_NO_TITLE);
        EdgeToEdge.enable(this);
        // 앱 내부 플러그인은 super.onCreate(브리지 생성) 이전에 등록해야 JS에 노출됨
        registerPlugin(InAppReviewPlugin.class);
        super.onCreate(savedInstanceState);
        if (getSupportActionBar() != null) {
            getSupportActionBar().hide();
        }

        // WebView 리스너는 건드리지 않음 (Capacitor 내부 리스너 유지 → env() CSS 정상 동작)
        // 루트 콘텐츠뷰에서 네비게이션 바 높이만 캐시하고 인셋을 소비하지 않고 전파
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content), (v, insets) -> {
            navBarHeightPx = insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom;
            return insets; // 소비하지 않음 → 자식(WebView)에 전파되어 env() 유지
        });

        // JS에서 네비게이션 바 높이를 조회 (AdMob 배너 margin 계산용)
        WebView webView = getBridge().getWebView();
        if (webView == null) return;
        webView.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public int getNavBarHeight() {
                return navBarHeightPx;
            }
        }, "AndroidBridge");
    }
}
