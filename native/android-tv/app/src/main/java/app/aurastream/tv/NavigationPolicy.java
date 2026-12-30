package app.aurastream.tv;

import java.net.URI;
import java.net.URISyntaxException;

/** The decisions of the shell, free of Android classes so they are unit tested with the JDK alone (checks/run.sh). */
public final class NavigationPolicy {
    private static final String APP_HOST = "music-player-two-gold.vercel.app";
    /** The hidden player is an iframe of this host (src/utils/youtubeEngine.ts). */
    private static final String PLAYER_HOST = "www.youtube.com";

    public static final String START_URL = "https://" + APP_HOST + "/";

    /**
     * The Android "back" never reaches a WebView page by itself. This sends the page the key its remote navigation
     * already understands (src/utils/tvRemote.ts); the page cancels the event when it had something to close, and
     * dispatchEvent then answers false. So the value of this script is "was it handled?".
     */
    public static final String BACK_SCRIPT =
        "!window.dispatchEvent(new KeyboardEvent('keydown',{key:'GoBack',bubbles:true,cancelable:true}))";

    private NavigationPolicy() {
    }

    /**
     * May the WebView go to this address? The main frame stays on the app; subframes also take the YouTube player.
     * Supabase is not here on purpose: the app only calls it with fetch (login by typed code), never navigates to it.
     */
    public static boolean allows(String url, boolean mainFrame) {
        if (url == null) return false;
        if (!mainFrame && (url.equals("about:blank") || url.equals("about:srcdoc"))) return true;
        final URI uri;
        try {
            uri = new URI(url);
        } catch (URISyntaxException e) {
            return false;
        }
        if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
        if (uri.getRawUserInfo() != null || (uri.getPort() != -1 && uri.getPort() != 443)) return false;
        String host = uri.getHost();
        if (APP_HOST.equalsIgnoreCase(host)) return true;
        return !mainFrame && PLAYER_HOST.equalsIgnoreCase(host);
    }

    /** Leave the app unless the page said it handled "back" (first screen, login screen or page not loaded). */
    public static boolean shouldExit(String scriptResult) {
        return !"true".equals(scriptResult);
    }
}
