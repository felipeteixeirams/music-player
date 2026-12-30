import app.aurastream.tv.LoadState;
import app.aurastream.tv.LoadState.Screen;

/** Unit tests of what covers the WebView (TV-2): the opening, the site or the error screen. Run by run.sh with the JDK. */
public class LoadStateTest {
    private static int run = 0;
    private static int failed = 0;

    private static void check(String name, boolean ok) {
        run++;
        if (!ok) failed++;
        System.out.println((ok ? "ok   " : "FAIL ") + name);
    }

    private static LoadState shown() {
        LoadState state = new LoadState();
        state.pageVisible();
        return state;
    }

    private static LoadState failedLoad() {
        LoadState state = new LoadState();
        state.loadFailed(true);
        return state;
    }

    public static void main(String[] args) {
        check("TV-2 AC1 the app opens on the splash", new LoadState().screen() == Screen.SPLASH);
        check("TV-2 AC1 the splash stays until the site is visible, then leaves", shown().screen() == Screen.SITE);

        LoadState late = shown();
        late.timedOut();
        check("TV-2 AC2 the timeout never covers a site already visible", late.screen() == Screen.SITE);

        check("TV-2 AC3 main page failure (network or HTTP) shows the error", failedLoad().screen() == Screen.ERROR);

        LoadState sub = new LoadState();
        sub.loadFailed(false);
        check("TV-2 AC3 a subresource failure does not count while loading", sub.screen() == Screen.SPLASH);
        LoadState subShown = shown();
        subShown.loadFailed(false);
        check("TV-2 AC3 a subresource failure does not count on the visible site", subShown.screen() == Screen.SITE);

        LoadState errorPage = failedLoad();
        errorPage.pageVisible();
        check("TV-2 AC3 the WebView drawing its own error page does not hide the error", errorPage.screen() == Screen.ERROR);

        LoadState lost = shown();
        lost.loadFailed(true);
        check("TV-2 AC3 a later failure of the main page shows the error", lost.screen() == Screen.ERROR);

        LoadState slow = new LoadState();
        slow.timedOut();
        check("TV-2 AC3 too long without the site shows the error", slow.screen() == Screen.ERROR);
        check("TV-2 AC3 the time limit is 30 s", LoadState.TIMEOUT_MS == 30_000L);

        LoadState again = failedLoad();
        check("TV-2 AC3 try again goes back to the splash", again.retry() && again.screen() == Screen.SPLASH);
        check("TV-2 AC3 a second OK does not load twice", !again.retry());
        again.pageVisible();
        check("TV-2 AC3 the site shows after trying again", again.screen() == Screen.SITE);
        check("TV-2 AC3 nothing to try again on the visible site", !shown().retry());

        check("TV-2 AC3 back on the error screen leaves the app", failedLoad().backLeaves());
        check("TV-2 AC3 back on the splash leaves the app", new LoadState().backLeaves());
        check("TV-2 AC3 back on the site is asked to the page", !shown().backLeaves());

        System.out.println(run + " tests, " + failed + " failed");
        System.exit(failed == 0 ? 0 : 1);
    }
}
