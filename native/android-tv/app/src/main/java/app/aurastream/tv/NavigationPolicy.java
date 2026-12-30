package app.aurastream.tv;

import java.net.URI;
import java.net.URISyntaxException;

/** The decisions of the shell, free of Android classes so they are unit tested with the JDK alone (checks/run.sh). */
public final class NavigationPolicy {
    private static final String APP_HOST = "music-player-two-gold.vercel.app";
    /** The hidden player is an iframe of this host (src/utils/youtubeEngine.ts). */
    private static final String PLAYER_HOST = "www.youtube.com";

    public static final String START_URL = "https://" + APP_HOST + "/";
    /** Added to the WebView's user agent: the site knows a TV by it (src/utils/tvMode.ts) whatever the model is called. */
    public static final String USER_AGENT_SUFFIX = " AuraStreamTV (Android TV)";

    /**
     * The Android "back" never reaches a WebView page by itself, and this script answers "did the page use it?".
     * A page that says it closes one level at a time (data-tv-back="page" on <html>, src/utils/tvRemote.ts) only gets
     * the key: the script clicking too would close two levels. What follows is for a page that does not say so.
     * First, what is open on top (a sheet, a dialog, the "⋯" menu of the player): the page's own handler does not know
     * most of them and would leave the app over them. The topmost one is closed the way a finger would do it, by its
     * "close"/"cancel" button or by the backdrop, never by any other button (nothing is deleted or sent), and the app
     * stays even if it did not close. Only with nothing open does the page get the key its remote navigation already
     * understands (src/utils/tvRemote.ts): it cancels the event when it had a screen to leave, so dispatchEvent
     * answers false.
     */
    public static final String BACK_SCRIPT = String.join("\n",
        "(function(){",
        "  function visible(e){var s=getComputedStyle(e),r=e.getBoundingClientRect();",
        "    return s.display!=='none'&&s.visibility!=='hidden'&&r.width>0&&r.height>0}",
        "  function layer(e){var z=0;for(;e;e=e.parentElement){var v=parseInt(getComputedStyle(e).zIndex,10);if(v>z)z=v}return z}",
        "  function key(){return !window.dispatchEvent(new KeyboardEvent('keydown',{key:'GoBack',bubbles:true,cancelable:true}))}",
        "  if(document.documentElement.dataset.tvBack==='page') return key();",
        "  var open=Array.from(document.querySelectorAll('[role=\"dialog\"],[role=\"alertdialog\"],[role=\"menu\"]')).filter(visible);",
        "  if(!open.length) return key();",
        "  var top=open.reduce(function(a,b){return layer(b)>=layer(a)?b:a});",
        "  var buttons=Array.from(top.querySelectorAll('button')).filter(function(b){return !b.disabled&&visible(b)});",
        "  var close=buttons.find(function(b){return /^Fechar( |$)/.test(b.getAttribute('aria-label')||'')})",
        "    ||buttons.find(function(b){return /^(Cancelar|Fechar|Pronto)$/.test(b.textContent.trim())});",
        "  if(close){close.click();return true}",
        "  var backdrop=top.getAttribute('role')==='menu'?top.previousElementSibling",
        "    :getComputedStyle(top).position==='fixed'?top:top.parentElement;",
        "  if(backdrop&&getComputedStyle(backdrop).position==='fixed') backdrop.click();",
        "  return true;",
        "})()");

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
