package app.aurastream.tv;

/**
 * What is on screen (TV-2): the opening, the site or the error screen. The opening stays until the page says the app is
 * painted (TV-4). Free of Android classes, so it is unit tested with the JDK alone (checks/run.sh).
 */
public final class LoadState {
    public enum Screen { SPLASH, SITE, ERROR }

    /** Longest wait, from the start of a load to the app painted, before the error screen. */
    public static final long TIMEOUT_MS = 30_000L;

    /** How often the drawn page is asked whether the app is painted. */
    public static final long PROBE_MS = 200L;

    /** Reads the page's mark: "pending" until the app is painted; a site older than TV-4 has none. */
    public static final String PAINT_SCRIPT = "document.documentElement.getAttribute('data-app-paint')";

    private Screen screen = Screen.SPLASH;
    private boolean drawn;

    public Screen screen() {
        return screen;
    }

    /** The WebView drew the new page. It also draws its own error page, which must not hide ours. */
    public void pageVisible() {
        if (screen == Screen.SPLASH) drawn = true;
    }

    /** True while the page has to be asked whether the app is painted. */
    public boolean probes() {
        return screen == Screen.SPLASH && drawn;
    }

    /**
     * The answer of PAINT_SCRIPT, as JSON. Anything but "pending" shows the site: a site without the mark answers "null"
     * and is shown at its first drawing, as before TV-4, so it is never held or taken for a failure.
     */
    public void paintAnswer(String json) {
        if (probes() && !"\"pending\"".equals(json)) screen = Screen.SITE;
    }

    /** A network or HTTP error. Only the main page counts: a cover or a script that fails is the site's business. */
    public void loadFailed(boolean mainFrame) {
        if (mainFrame) screen = Screen.ERROR;
    }

    public void timedOut() {
        if (screen == Screen.SPLASH) screen = Screen.ERROR;
    }

    /** True if the page has to be loaded again (only from the error screen). */
    public boolean retry() {
        if (screen != Screen.ERROR) return false;
        screen = Screen.SPLASH;
        drawn = false;
        return true;
    }

    /** With no site on screen there is nothing to ask the page: "back" leaves the app. */
    public boolean backLeaves() {
        return screen != Screen.SITE;
    }
}
