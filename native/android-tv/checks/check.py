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
PUBLISH_IF = "(github.event_name == 'push' || github.event_name == 'workflow_dispatch') && (github.ref == 'refs/heads/main' || github.ref == 'refs/heads/feat/TVAPP-1')"


def job(name):
    """The text of one job of the workflow, up to the next job."""
    return re.search(rf'^  {name}:\n(.*?)(?=^  \S|\Z)', workflow().split('\njobs:\n', 1)[1], re.M | re.S).group(1)


def run_scripts(text):
    """The shell of every `run:` step, block or one line."""
    return re.findall(r'^ +(?:- )?run: \|\n((?:(?: {10}.*)?\n)+)', text, re.M) + re.findall(r'^ +(?:- )?run: (?!\|)(.*)$', text, re.M)


def features():
    return {f.get(A + 'name'): f.get(A + 'required') for f in manifest().findall('uses-feature')}


def app():
    return manifest().find('application')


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
    check('AC2 workflow: contents: read by default, no secret', lambda: re.search(r'^permissions:\n  contents: read\n(?! )', workflow(), re.M) and 'permissions:' not in job('apk') and 'secrets.' not in workflow())
    check('AC7 only the publish job writes: two permission blocks, one write', lambda: workflow().count('permissions:') == 2 and re.findall(r'^ *([\w-]+): write\b', workflow(), re.M) == ['contents'] and '    permissions:\n      contents: write\n' in job('publish') and 'write-all' not in workflow())
    check('AC7 publishes only on push or manual run of main or feat/TVAPP-1, after the build', lambda: f'    if: {PUBLISH_IF}\n' in job('publish') and job('publish').count(' if:') == 1 and '    needs: apk\n' in job('publish'))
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


def apk(path):
    tools = os.path.join(os.environ['ANDROID_HOME'], 'build-tools')
    aapt2 = os.path.join(tools, max(os.listdir(tools), key=lambda v: [int(n) for n in re.findall(r'\d+', v)]), 'aapt2')

    def dump(*args):
        return subprocess.run([aapt2, 'dump', *args, path], capture_output=True, text=True, check=True).stdout

    badging, tree = dump('badging'), dump('xmltree', '--file', 'AndroidManifest.xml')
    print(badging)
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
