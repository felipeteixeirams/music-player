package app.aurastream.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.os.Bundle;
import android.webkit.ServiceWorkerController;
import android.webkit.ServiceWorkerWebSettings;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * The whole app: a full-screen WebView of the production site. The remote's arrows and OK go to the page as ordinary
 * keys; only "back" needs help. The page gets no native bridge.
 */
public class MainActivity extends Activity {
    private WebView webView;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView.setWebContentsDebuggingEnabled(false);
        webView = new WebView(this);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        // The login (Supabase session) and the app's caches live here, in the app's private storage
        settings.setDomStorageEnabled(true);
        // There is no touch on a TV: without this the player could never start
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setUseWideViewPort(true);
        // Makes the site turn on its light mode for TVs by itself
        settings.setUserAgentString(settings.getUserAgentString() + NavigationPolicy.USER_AGENT_SUFFIX);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        // The site's service worker fetches on its own, with its own settings
        ServiceWorkerWebSettings worker = ServiceWorkerController.getInstance().getServiceWorkerWebSettings();
        worker.setAllowFileAccess(false);
        worker.setAllowContentAccess(false);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // true cancels: a refused address is not opened here nor handed to another app
                return !NavigationPolicy.allows(request.getUrl().toString(), request.isForMainFrame());
            }
        });
        // Without one, the page's alert() and confirm() are dropped in silence
        webView.setWebChromeClient(new WebChromeClient());

        setContentView(webView);
        webView.requestFocus();
        webView.loadUrl(NavigationPolicy.START_URL);
    }

    /** Still called with targetSdk 34, since the manifest does not opt in to the predictive back callback. */
    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        webView.evaluateJavascript(NavigationPolicy.BACK_SCRIPT, result -> {
            if (NavigationPolicy.shouldExit(result)) finish();
        });
    }

    @Override
    protected void onDestroy() {
        // Stops the sound when the app is left with "back"
        webView.destroy();
        super.onDestroy();
    }
}
