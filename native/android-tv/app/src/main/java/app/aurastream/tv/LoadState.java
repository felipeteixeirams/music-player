package app.aurastream.tv;

/**
 * What is on screen (TV-2): the opening, the site or the error screen. Free of Android classes, so it is unit tested
 * with the JDK alone (checks/run.sh).
 */
public final class LoadState {
    public enum Screen { SPLASH, SITE, ERROR }

    /** Longest wait, from the start of a load to the first drawing of the site, before the error screen. */
    public static final long TIMEOUT_MS = 30_000L;

    private Screen screen = Screen.SPLASH;

    public Screen screen() {
        return screen;
    }

    /** The WebView drew the new page. It also draws its own error page, which must not hide ours. */
    public void pageVisible() {
        if (screen == Screen.SPLASH) screen = Screen.SITE;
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
        return true;
    }

    /** With no site on screen there is nothing to ask the page: "back" leaves the app. */
    public boolean backLeaves() {
        return screen != Screen.SITE;
    }
}
