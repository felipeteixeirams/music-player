package app.aurastream.tv;

import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.ServiceWorkerController;
import android.webkit.ServiceWorkerWebSettings;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.util.ArrayList;
import java.util.List;

/**
 * The whole app: a full-screen WebView of the production site. The remote's arrows and OK go to the page as ordinary
 * keys; only "back" needs help. The page gets no native bridge. Until the app is painted it is covered by the opening,
 * or by an error screen with "try again" (TV-2, TV-4); which one is decided by LoadState.
 */
public class MainActivity extends Activity {
    private final LoadState state = new LoadState();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable timeout = () -> {
        state.timedOut();
        render();
    };
    /** Asks the page, again and again, whether the app is painted. */
    private final Runnable probe = new Runnable() {
        @Override
        public void run() {
            if (!state.probes()) return;
            webView.evaluateJavascript(LoadState.PAINT_SCRIPT, answer -> {
                state.paintAnswer(answer);
                render();
            });
            handler.postDelayed(this, LoadState.PROBE_MS);
        }
    };
    private final List<ObjectAnimator> barAnimators = new ArrayList<>();
    private LoadState.Screen rendered;
    private WebView webView;
    private View splash;
    private View error;
    private View retry;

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

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                state.pageVisible();
                handler.removeCallbacks(probe);
                handler.post(probe);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError failure) {
                state.loadFailed(request.isForMainFrame());
                render();
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                state.loadFailed(request.isForMainFrame());
                render();
            }
        });
        // Without one, the page's alert() and confirm() are dropped in silence
        webView.setWebChromeClient(new WebChromeClient());

        // A WebView is white until the page paints
        webView.setBackgroundColor(Color.BLACK);

        setContentView(R.layout.overlay);
        ViewGroup root = findViewById(R.id.root);
        root.addView(webView, 0, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        splash = findViewById(R.id.splash);
        error = findViewById(R.id.error);
        retry = findViewById(R.id.retry);
        retry.setOnClickListener(button -> {
            if (state.retry()) {
                render();
                load();
            }
        });
        render();
        load();
    }

    private void load() {
        handler.removeCallbacks(timeout);
        handler.postDelayed(timeout, LoadState.TIMEOUT_MS);
        webView.loadUrl(NavigationPolicy.START_URL);
    }

    /** Puts on screen what LoadState says. The keys go only to what is on screen. */
    private void render() {
        LoadState.Screen screen = state.screen();
        if (screen == rendered) return;
        rendered = screen;
        if (screen != LoadState.Screen.SPLASH) {
            handler.removeCallbacks(timeout);
            handler.removeCallbacks(probe);
        }
        if (screen == LoadState.Screen.SITE) {
            error.setVisibility(View.GONE);
            splash.setFocusable(false);
            webView.setFocusableInTouchMode(true);
            webView.requestFocus();
            leaveOpening();
            return;
        }
        // Covered: OK must not press something in a page nobody sees
        webView.setFocusable(false);
        if (screen == LoadState.Screen.SPLASH) {
            startOpening();
            splash.setFocusableInTouchMode(true);
            splash.requestFocus();
            error.setVisibility(View.GONE);
        } else {
            webView.stopLoading();
            splash.animate().cancel();
            stopOpening();
            splash.setVisibility(View.GONE);
            error.setVisibility(View.VISIBLE);
            retry.requestFocus();
        }
    }

    /** The bars and the name come in smoothly; the bars then go up and down while the site loads. */
    private void startOpening() {
        splash.animate().cancel();
        splash.setAlpha(1f);
        splash.setVisibility(View.VISIBLE);
        View opening = findViewById(R.id.opening);
        opening.setAlpha(0f);
        opening.setTranslationY(24 * getResources().getDisplayMetrics().density);
        opening.animate().alpha(1f).translationY(0f).setDuration(600);

        stopOpening();
        ViewGroup bars = findViewById(R.id.bars);
        for (int i = 0; i < bars.getChildCount(); i++) {
            View bar = bars.getChildAt(i);
            // Grows from the base; the height is not measured yet, so it comes from the layout
            bar.setPivotY(bar.getLayoutParams().height);
            ObjectAnimator animator = ObjectAnimator.ofFloat(bar, View.SCALE_Y, 1f, 0.45f);
            animator.setDuration(500);
            animator.setStartDelay(i * 150L);
            animator.setRepeatCount(ValueAnimator.INFINITE);
            animator.setRepeatMode(ValueAnimator.REVERSE);
            animator.start();
            barAnimators.add(animator);
        }
    }

    /** The app is already painted under the opening: this short fade delays nothing. */
    private void leaveOpening() {
        splash.animate().alpha(0f).setDuration(250).withEndAction(() -> {
            splash.setVisibility(View.GONE);
            stopOpening();
        });
    }

    private void stopOpening() {
        for (ObjectAnimator animator : barAnimators) animator.cancel();
        barAnimators.clear();
    }

    /** Still called with targetSdk 34, since the manifest does not opt in to the predictive back callback. */
    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (state.backLeaves()) {
            finish();
            return;
        }
        webView.evaluateJavascript(NavigationPolicy.BACK_SCRIPT, result -> {
            if (NavigationPolicy.shouldExit(result)) finish();
        });
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(timeout);
        handler.removeCallbacks(probe);
        splash.animate().cancel();
        stopOpening();
        // Stops the sound when the app is left with "back"
        webView.destroy();
        super.onDestroy();
    }
}
