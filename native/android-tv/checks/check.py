#!/usr/bin/env python3
"""Static checks of the Android TV shell (TVAPP-1). `check.py` reads the sources; `check.py --apk FILE` reads a built APK."""
import json, os, re, subprocess, sys
import xml.etree.ElementTree as ET

PROJECT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(PROJECT))
A = '{http://schemas.android.com/apk/res/android}'
results = []


def check(name, fn):
    try:
        ok = bool(fn())
    except Exception as error:  # a missing file is a failed check, not a crash
        ok, name = False, f'{name} ({type(error).__name__}: {error})'
    results.append(ok)
    print(('ok   ' if ok else 'FAIL ') + name)


def read(*parts):
    with open(os.path.join(*parts), encoding='utf-8') as handle:
        return handle.read()


def manifest():
    return ET.fromstring(read(PROJECT, 'app/src/main/AndroidManifest.xml'))


def java():
    base = os.path.join(PROJECT, 'app/src/main/java')
    text = ''.join(read(d, f) for d, _, files in os.walk(base) for f in files if f.endswith('.java'))
    if not text:
        raise FileNotFoundError(base)
    return re.sub(r'//[^\n]*|/\*.*?\*/', '', text, flags=re.S)


def workflow():
    return read(ROOT, '.github/workflows/android-tv.yml')


def gradle_block(name):
    """The text between the braces that open `name` in settings.gradle."""
    text = re.sub(r'//[^\n]*', '', read(PROJECT, 'settings.gradle'))
    start = text.index('{', text.index(name)) + 1
    depth = 1
    for end in range(start, len(text)):
        depth += {'{': 1, '}': -1}.get(text[end], 0)
        if depth == 0:
            return text[start:end]
    return ''


def tracked():
    out = subprocess.run(['git', 'ls-files', '--cached', '--others', '--exclude-standard', PROJECT], cwd=ROOT, capture_output=True, text=True, check=True)
    return out.stdout.split()


APK_URL = 'https://github.com/felipeteixeirams/music-player/releases/download/tv-teste/tv.apk'
PUBLISH_IF = "(github.event_name == 'push' || github.event_name == 'workflow_dispatch') && github.ref == 'refs/heads/main'"
SECRETS = ['ANDROID_TV_KEYSTORE', 'ANDROID_TV_KEYSTORE_PASSWORD']


def job(name):
    """The text of one job of the workflow, up to the next job."""
    return re.search(rf'^  {name}:\n(.*?)(?=^  \S|\Z)', workflow().split('\njobs:\n', 1)[1], re.M | re.S).group(1)


def run_scripts(text):
    """The shell of every `run:` step, block or one line."""
    return re.findall(r'^ +(?:- )?run: \|\n((?:(?: {10}.*)?\n)+)', text, re.M) + re.findall(r'^ +(?:- )?run: (?!\|)(.*)$', text, re.M)


def steps(name):
    """The text of each step of one job."""
    return re.split(r'^      - ', job(name), flags=re.M)[1:]


def features():
    return {f.get(A + 'name'): f.get(A + 'required') for f in manifest().findall('uses-feature')}


def app():
    return manifest().find('application')


def res(*parts):
    return ET.fromstring(read(PROJECT, 'app/src/main/res', *parts))


def view(view_id):
    """The element of the overlay layout with this id."""
    return next(e for e in res('layout/overlay.xml').iter() if e.get(A + 'id') == '@+id/' + view_id)


def method(name):
    """The body of one method of the Java sources."""
    text = java()
    start = text.index('{', re.search(rf'\b(?:void|boolean) {name}\(', text).end()) + 1
    depth = 1
    for end in range(start, len(text)):
        depth += {'{': 1, '}': -1}.get(text[end], 0)
        if depth == 0:
            return text[start:end]
    return ''


def resources_resolve():
    """Every @drawable, @string and @layout used in XML or Java exists (there is no SDK here to say so)."""
    base = os.path.join(PROJECT, 'app/src/main/res')
    files = [os.path.join(d, f) for d, _, fs in os.walk(base) for f in fs]
    strings = {s.get('name') for s in res('values/strings.xml')}
    ids = set()
    for path in files:
        ids.update(re.findall(r'"@\+id/(\w+)"', read(path)))
        ET.fromstring(read(path))
    names = {(os.path.basename(os.path.dirname(p)).split('-')[0], os.path.splitext(os.path.basename(p))[0]) for p in files}
    text = ''.join(read(p) for p in files) + read(PROJECT, 'app/src/main/AndroidManifest.xml') + java()
    used = re.findall(r'(?:@|\bR\.)(drawable|string|layout|id)[/.](\w+)', text)
    return used and all(n in strings if t == 'string' else n in ids if t == 'id' else (t, n) in names for t, n in used)


def sources():
    check('AC1 isolated project: tsc excludes native/ and there is no npm package', lambda: '"native"' in read(ROOT, 'tsconfig.json') and not any(p.endswith('package.json') for p in tracked()))
    check('AC1 exception registered in AGENTS.md', lambda: 'native/android-tv/' in read(ROOT, 'AGENTS.md'))
    check('AC2 R-1: repositories for the build dependencies (aapt2), not only for plugins', lambda: all(s in gradle_block('dependencyResolutionManagement') for s in ['google()', 'mavenCentral()']))
    check('AC2 S-1: a pull request from a fork does not publish the APK', lambda: re.search(r"- uses: actions/upload-artifact@\S+\n        if: github\.event_name != 'pull_request' \|\| github\.event\.pull_request\.head\.repo\.full_name == github\.repository\n", workflow()) and workflow().count('upload-artifact') == 1 and 'pull_request_target' not in workflow())
    check('AC2 S-1: the checkout keeps no credential', lambda: 'persist-credentials: false' in workflow())
    check('AC2 S-1: README says which runs to download from', lambda: all(s in read(PROJECT, 'README.md') for s in ['push', 'workflow_dispatch', 'fork', 'commit']))
    check('AC1 full-screen WebView of the production site', lambda: 'new WebView(' in java() and 'loadUrl(NavigationPolicy.START_URL)' in java() and 'Fullscreen' in read(PROJECT, 'app/src/main/res/values/styles.xml'))
    check('AC1 no library dependency', lambda: 'dependencies' not in read(PROJECT, 'app/build.gradle'))
    check('AC2 workflow: dispatch, push and pull request filtered by path', lambda: all(s in workflow() for s in ['workflow_dispatch:', 'push:', 'pull_request:', "'native/android-tv/**'"]))
    check('AC2 workflow: contents: read by default, no secret in the build job', lambda: re.search(r'^permissions:\n  contents: read\n(?! )', workflow(), re.M) and 'permissions:' not in job('apk') and 'secrets' not in job('apk') and 'environment:' not in job('apk'))
    check('TV-5 AC2 the two secrets appear only in the env of the signing step', lambda: re.findall(r'secrets\.(\w+)', workflow()) == SECRETS and [re.findall(r'secrets\.(\w+)', s) for s in steps('publish') if 'secrets.' in s] == [SECRETS] and 'secrets: ' not in workflow() and 'toJSON(secrets' not in workflow())
    check('TV-5 AC2 the publish job is bound to the environment tv-release', lambda: re.findall(r'^    environment: (.*)$', job('publish'), re.M) == ['tv-release'] and workflow().count('environment:') == 1)
    check('TV-5 AC2 no shell tracing and no artifact out of the publish job', lambda: not re.search(r'set -\w*x|ACTIONS_STEP_DEBUG', workflow()) and 'upload-artifact' not in job('publish') and not re.search(r'echo[^\n]*\$\{?(KEYSTORE_B64|KS_PASS)', workflow()))
    check('TV-5 AC1 versionCode comes from the run number', lambda: re.search(r"versionCode\b.*System\.getenv\('GITHUB_RUN_NUMBER'\)", read(PROJECT, 'app/build.gradle')))
    check('TV-5 AC2 keystore files are ignored by git', lambda: all(s in read(PROJECT, '.gitignore').split() for s in ['*.p12', '*.jks', '*.keystore']))
    check('TV-5 AC4 README: key, environment restricted to main, token, warning', lambda: all(s in read(PROJECT, 'README.md') for s in SECRETS + ['tv-release', 'Selected branches and tags', 'Codespace', 'Fine-grained', 'Environments', 'create-key.sh', 'Revoke', 'perder a chave', 'desinstalar']))
    check('AC7 only the publish job writes: two permission blocks, one write', lambda: workflow().count('permissions:') == 2 and re.findall(r'^ *([\w-]+): write\b', workflow(), re.M) == ['contents'] and '    permissions:\n      contents: write\n' in job('publish') and 'write-all' not in workflow())
    check('AC7 publishes only on push or manual run of main, after the build', lambda: f'    if: {PUBLISH_IF}\n' in job('publish') and len(re.findall(r'^    if:', job('publish'), re.M)) == 1 and 'TVAPP' not in workflow() and '    needs: apk\n' in job('publish'))
    check('AC7 publish job runs no repository code: only the artifact download', lambda: 'checkout' not in job('publish') and re.findall(r'uses: (\S+)', job('publish')) == ['actions/download-artifact@v4'] and not re.search(r'\b(bash|sh|python3?|node|npm|gradle)\b|\./', ''.join(run_scripts(job('publish')))))
    check('AC7 no expression is interpolated into a shell script', lambda: run_scripts(job('publish')) and not any('${{' in r for r in run_scripts(workflow())))
    check('AC7 asset tv.apk of the prerelease tv-teste, commit in the text', lambda: all(s in job('publish') for s in ['tv-teste', 'tv.apk', '--prerelease', '--clobber', '$GITHUB_SHA', 'GH_TOKEN: ${{ github.token }}']))
    check('AC7 /tv.apk redirects (temporary) to the release asset, no binary in public/', lambda: {'source': '/tv.apk', 'destination': APK_URL, 'permanent': False} in json.loads(read(ROOT, 'vercel.json'))['redirects'] and not os.path.exists(os.path.join(ROOT, 'public/tv.apk')))
    check('AC7 README: Downloader, short and direct addresses', lambda: all(s in read(PROJECT, 'README.md') for s in ['Downloader', '/tv.apk', APK_URL, 'main']))
    check('AC2 workflow: fixed Gradle version, debug APK uploaded', lambda: re.search(r"gradle-version: '\d+\.\d+(\.\d+)?'", workflow()) and 'assembleDebug' in workflow() and 'actions/upload-artifact@v4' in workflow())
    check('AC2 no binary, wrapper or keystore in the project', lambda: not any(re.search(r'\.(jar|aar|apk|aab|keystore|jks|p12|pem|png|jpe?g|webp|class|dex)$|gradlew', p) for p in tracked()))
    check('AC2 README tells how to download and install', lambda: all(s in read(PROJECT, 'README.md') for s in ['Artifacts', 'adb install']))
    check('AC3 leanback launcher', lambda: any(c.get(A + 'name') == 'android.intent.category.LEANBACK_LAUNCHER' for c in app().iter('category')))
    check('AC3 banner exists', lambda: app().get(A + 'banner') == '@drawable/banner' and os.path.isfile(os.path.join(PROJECT, 'app/src/main/res/drawable/banner.xml')))
    check('AC3 touchscreen not required', lambda: features().get('android.hardware.touchscreen') == 'false')
    check('AC4 back asks the page; arrows and OK are not intercepted', lambda: 'onBackPressed' in java() and 'BACK_SCRIPT' in java() and not re.search(r'dispatchKeyEvent|onKeyDown|setOnKeyListener', java()))
    check('TV-1 AC4: the WebView identifies itself as an Android TV', lambda: 'setUserAgentString(settings.getUserAgentString() + NavigationPolicy.USER_AGENT_SUFFIX)' in java() and 'USER_AGENT_SUFFIX = " AuraStreamTV (Android TV)"' in java())
    check('AC4 the WebView takes the focus', lambda: 'requestFocus()' in java())
    check('AC5 DOM storage on (the login is kept there)', lambda: 'setDomStorageEnabled(true)' in java())
    check('AC5 playback without a touch', lambda: 'setMediaPlaybackRequiresUserGesture(false)' in java())
    check('AC5 nothing clears the stored login', lambda: not re.search(r'clearCache|clearHistory|removeAllCookies|deleteAllData|LOAD_NO_CACHE', java()))
    check('AC6 no native bridge', lambda: 'addJavascriptInterface' not in java() and 'addWebMessageListener' not in java())
    check('AC6 navigation goes through the policy', lambda: 'shouldOverrideUrlLoading' in java() and 'NavigationPolicy.allows(' in java())
    check('AC6 HTTPS only', lambda: app().get(A + 'usesCleartextTraffic') == 'false' and 'MIXED_CONTENT_NEVER_ALLOW' in java() and 'onReceivedSslError' not in java())
    check('AC6 no file or content access', lambda: all(java().count(s) >= 1 for s in ['setAllowFileAccess(false)', 'setAllowContentAccess(false)', 'setAllowFileAccessFromFileURLs(false)', 'setAllowUniversalAccessFromFileURLs(false)']))
    check('AC6 WebView debugging off, APK not debuggable', lambda: 'setWebContentsDebuggingEnabled(false)' in java() and 'debuggable false' in read(PROJECT, 'app/build.gradle'))
    check('AC6 no backup', lambda: app().get(A + 'allowBackup') == 'false')
    check('AC6 only the INTERNET permission', lambda: [p.get(A + 'name') for p in manifest().findall('uses-permission')] == ['android.permission.INTERNET'])
    check('TV-2 AC1 opening: dark, the four bars of the icon and the name', lambda: view('splash').get(A + 'background') == '#000000' and [b.get(A + 'background') for b in view('bars')] == [p.get(A + 'fillColor') for p in res('drawable/ic_launcher.xml')][1:] and any(e.get(A + 'text') == '@string/brand' for e in view('splash').iter()) and '<string name="brand">AuraStream</string>' in read(PROJECT, 'app/src/main/res/values/strings.xml'))
    check('TV-2 AC1 no white screen: black window and black WebView', lambda: 'windowBackground">@android:color/black' in read(PROJECT, 'app/src/main/res/values/styles.xml') and 'webView.setBackgroundColor(Color.BLACK)' in java())
    check('TV-2 AC1 the opening comes in smoothly and leaves when the site is visible', lambda: 'alpha(1f)' in method('startOpening') and 'state.pageVisible()' in method('onPageCommitVisible'))
    check('TV-2 AC2 the site starts loading in onCreate, without waiting for the animation', lambda: 'load();' in method('onCreate') and 'loadUrl(NavigationPolicy.START_URL)' in method('load') and not re.search(r'withEndAction\([^;]*load|onAnimationEnd', java()))
    check('TV-2 AC2 no video in the opening', lambda: not re.search(r'VideoView|MediaPlayer|AnimationDrawable', java()) and not os.path.exists(os.path.join(PROJECT, 'app/src/main/res/raw')))
    check('TV-2 AC2 the WebView takes no key while covered and gets the focus back', lambda: all(s in method('render') for s in ['webView.setFocusable(false)', 'webView.setFocusableInTouchMode(true)', 'webView.requestFocus()', 'retry.requestFocus()']))
    check('TV-2 AC3 only failures of the main page count', lambda: all('state.loadFailed(request.isForMainFrame())' in method(m) for m in ['onReceivedError', 'onReceivedHttpError']))
    check('TV-2 AC3 time limit armed on each load and disarmed outside the opening', lambda: 'postDelayed(timeout, LoadState.TIMEOUT_MS)' in method('load') and 'removeCallbacks(timeout)' in method('render') and 'removeCallbacks(timeout)' in method('onDestroy'))
    check('TV-2 AC3 message and a try again button that OK presses', lambda: view('retry').tag == 'Button' and view('retry').get(A + 'text') == '@string/retry' and any(e.get(A + 'text') == '@string/load_error' for e in view('error').iter()) and 'retry.setOnClickListener' in java())
    check('TV-2 AC3 back leaves the app when the site is not on screen', lambda: re.search(r'if \(state\.backLeaves\(\)\) \{\s*finish\(\);\s*return;', method('onBackPressed')))
    check('TV-4 AC1 the site starts with the mark pending and sets it painted', lambda: re.search(r'<html[^>]* data-app-paint="pending"', read(ROOT, 'index.html')) and "dataset.appPaint = 'painted'" in read(ROOT, 'src/main.tsx'))
    check('TV-4 AC1 the shell asks the page with the constant script, after the first drawing', lambda: 'evaluateJavascript(LoadState.PAINT_SCRIPT' in java() and 'handler.post(probe)' in method('onPageCommitVisible'))
    check('TV-4 AC2 the asking stops with the opening and with the app', lambda: all('removeCallbacks(probe)' in method(m) for m in ['render', 'onDestroy']))
    check('TV-2 every resource used exists and every XML parses', resources_resolve)


def apk(path):
    tools = os.path.join(os.environ['ANDROID_HOME'], 'build-tools')
    aapt2 = os.path.join(tools, max(os.listdir(tools), key=lambda v: [int(n) for n in re.findall(r'\d+', v)]), 'aapt2')

    def dump(*args):
        return subprocess.run([aapt2, 'dump', *args, path], capture_output=True, text=True, check=True).stdout

    badging, tree = dump('badging'), dump('xmltree', '--file', 'AndroidManifest.xml')
    print(badging)
    number = os.environ.get('GITHUB_RUN_NUMBER')
    check('TV-5 AC1 APK: versionCode is the run number of the workflow', lambda: not number or f"versionCode='{number}'" in badging)
    check('AC3 APK: leanback launchable activity with banner', lambda: 'leanback-launchable-activity' in badging and re.search(r'android:banner\(', tree))
    check('AC3 APK: touchscreen not required', lambda: "uses-feature-not-required: name='android.hardware.touchscreen'" in badging)
    check('AC6 APK: only INTERNET', lambda: re.findall(r"uses-permission: name='([^']+)'", badging) == ['android.permission.INTERNET'])
    check('AC6 APK: not debuggable', lambda: 'application-debuggable' not in badging)
    check('AC6 APK: no backup, no cleartext', lambda: all(re.search(rf'android:{a}\([^)]*\)=(false|\(type 0x12\)0x0)', tree) for a in ['allowBackup', 'usesCleartextTraffic']))


if len(sys.argv) == 3 and sys.argv[1] == '--apk':
    apk(sys.argv[2])
else:
    sources()
print(f'{len(results)} checks, {results.count(False)} failed')
sys.exit(1 if not results or not all(results) else 0)
