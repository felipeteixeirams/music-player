import app.aurastream.tv.NavigationPolicy;

/** Unit tests of the pure decisions of the shell. No library: run by run.sh with the JDK. */
public class NavigationPolicyTest {
    private static int run = 0;
    private static int failed = 0;

    private static void check(String name, boolean ok) {
        run++;
        if (!ok) failed++;
        System.out.println((ok ? "ok   " : "FAIL ") + name);
    }

    public static void main(String[] args) {
        // back-script.mjs runs the real script in a browser and asks for its text here
        if (args.length == 1 && args[0].equals("--back-script")) {
            System.out.print(NavigationPolicy.BACK_SCRIPT);
            return;
        }
        String app = "https://music-player-two-gold.vercel.app";
        check("AC1 start url is the production site", NavigationPolicy.START_URL.equals(app + "/"));
        check("AC6 main frame: app domain allowed", NavigationPolicy.allows(app + "/?a=1#b", true));
        check("AC6 main frame: explicit 443 allowed", NavigationPolicy.allows(app + ":443/", true));
        String[] denied = {
            "http://music-player-two-gold.vercel.app/",
            app + ".evil.example/",
            "https://evil.vercel.app/",
            "https://music-player-two-gold.vercel.app@evil.example/",
            "https://user@music-player-two-gold.vercel.app/",
            app + ":8443/",
            "https://evil.example/?u=" + app,
            "https://evil.example\\@music-player-two-gold.vercel.app/",
            "https://www.youtube.com/watch?v=x",
            "https://abc.supabase.co/auth/v1/verify",
            "file:///etc/hosts",
            "content://media/external",
            "javascript:alert(1)",
            "data:text/html,x",
            "intent://x#Intent;end",
            "market://details?id=x",
            "about:blank",
            "",
            null
        };
        for (String url : denied) check("AC6 main frame denied: " + url, !NavigationPolicy.allows(url, true));

        check("AC6 subframe: YouTube embed allowed", NavigationPolicy.allows("https://www.youtube.com/embed/x?enablejsapi=1&origin=https%3A%2F%2Fmusic-player-two-gold.vercel.app", false));
        check("AC6 subframe: app domain allowed", NavigationPolicy.allows(app + "/x", false));
        check("AC6 subframe: about:blank allowed", NavigationPolicy.allows("about:blank", false));
        String[] deniedFrames = {
            "http://www.youtube.com/embed/x",
            "https://youtube.com.evil.example/embed/x",
            "https://evil.example/",
            "file:///etc/hosts",
            "intent://x#Intent;end"
        };
        for (String url : deniedFrames) check("AC6 subframe denied: " + url, !NavigationPolicy.allows(url, false));

        String js = NavigationPolicy.BACK_SCRIPT;
        check("AC4 back is sent to the page as a cancelable GoBack keydown on window",
            js.contains("window.dispatchEvent") && js.contains("'keydown'") && js.contains("key:'GoBack'") && js.contains("cancelable:true"));
        check("AC4 page handled back: stay", !NavigationPolicy.shouldExit("true"));
        check("AC4 first screen (page did not handle back): exit", NavigationPolicy.shouldExit("false"));
        check("AC4 no usable answer (page not loaded): exit", NavigationPolicy.shouldExit("null") && NavigationPolicy.shouldExit(null));

        System.out.println(run + " tests, " + failed + " failed");
        System.exit(failed == 0 ? 0 : 1);
    }
}
