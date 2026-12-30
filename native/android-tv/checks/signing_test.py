#!/usr/bin/env python3
"""Behaviour of the fixed signing key (TV-5): runs the shell of the publish job and signing/create-key.sh as they are,
with a key made here, a fake `gh` and `curl`, and the real apksigner, aapt2 and keytool. Nothing touches the network."""
import base64, glob, os, re, shutil, subprocess, sys, tempfile

PROJECT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(PROJECT))
results = []
PASSWORD = 'senha-de-teste-nada-secreta'
TOKEN = 'token-de-teste-nada-secreto'


def check(name, ok):
    results.append(bool(ok))
    print(('ok   ' if ok else 'FAIL ') + name)


def find_tools():
    home = os.environ.get('ANDROID_HOME', '')
    builds = sorted(glob.glob(os.path.join(home, 'build-tools', '*')), key=lambda v: [int(n) for n in re.findall(r'\d+', os.path.basename(v))]) if home else []
    jars = sorted(glob.glob(os.path.join(home, 'platforms', '*', 'android.jar'))) if home else []
    jars += sorted(glob.glob('/usr/lib/android-sdk/platforms/*/android.jar'))
    found = {t: (os.path.join(builds[-1], t) if builds else shutil.which(t)) for t in ['apksigner', 'aapt2']}
    found['jar'] = jars[-1] if jars else None
    found['keytool'] = shutil.which('keytool')
    return found if all(found.values()) else None


def run(args, env=None, cwd=None, stdin=None):
    return subprocess.run(args, env=env, cwd=cwd, input=stdin, capture_output=True, text=True)


def write(path, text, mode=0o644):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as handle:
        handle.write(text)
    os.chmod(path, mode)


def read(path):
    with open(path, encoding='utf-8') as handle:
        return handle.read()


def keystore(tools, path, password):
    subprocess.run([tools['keytool'], '-genkeypair', '-keystore', path, '-storetype', 'PKCS12', '-alias', 'tv', '-keyalg', 'RSA', '-keysize', '2048',
                    '-validity', '30', '-dname', 'CN=teste', '-storepass', password, '-keypass', password], check=True, capture_output=True)


def make_apk(tools, work, code, ks):
    """A minimal APK with this versionCode, signed with a throwaway key (as the debug build is)."""
    manifest = os.path.join(work, 'AndroidManifest.xml')
    write(manifest, f'<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="app.aurastream.tv" android:versionCode="{code}" android:versionName="t">'
                    '<uses-sdk android:minSdkVersion="26" android:targetSdkVersion="34"/><application android:hasCode="false"/></manifest>')
    out = os.path.join(work, f'{code}.apk')
    subprocess.run([tools['aapt2'], 'link', '--manifest', manifest, '-I', tools['jar'], '-o', out], check=True, capture_output=True)
    subprocess.run([tools['apksigner'], 'sign', '--ks', ks, '--ks-pass', f'pass:{PASSWORD}', out], check=True, capture_output=True)
    return out


def publish_steps():
    text = read(os.path.join(ROOT, '.github/workflows/android-tv.yml'))
    job = text.split('\n  publish:\n', 1)[1]
    steps = []
    for block in re.split(r'^      - ', job, flags=re.M)[1:]:
        script = re.search(r'^        run: \|\n((?:(?: {10}.*)?\n?)+)', block, re.M)
        if not script:
            continue
        condition = re.search(r'^        if: (.*)$', block, re.M)
        env = re.search(r'^        env:\n((?: {10}\S.*\n)+)', block, re.M)
        steps.append({
            'if': condition.group(1) if condition else None,
            'env': dict(line.strip().split(': ', 1) for line in env.group(1).splitlines()) if env else {},
            'run': re.sub(r'^ {10}', '', script.group(1), flags=re.M),
        })
    return steps


FAKE_GH = '''#!/usr/bin/env bash
# fake gh: the release lives in $FAKE_RELEASE, every call is logged in $FAKE_LOG
echo "$*" >> "$FAKE_LOG"
case "$1 $2" in
  "release view") [ -d "$FAKE_RELEASE" ] || exit 1; case "$*" in *assets*) ls "$FAKE_RELEASE";; esac;;
  "release download") while [ $# -gt 0 ]; do [ "$1" = --dir ] && dir=$2; shift; done; mkdir -p "$dir"; cp "$FAKE_RELEASE/tv.apk" "$dir/";;
  "release upload") cp "$4" "$FAKE_RELEASE/";;
  "release create") mkdir -p "$FAKE_RELEASE"; cp "$4" "$FAKE_RELEASE/";;
  "release edit") ;;
  "secret set") cat > "$FAKE_SECRETS/$3";;
  "secret list") [ -z "${FAKE_LIST_FAILS:-}" ] || exit 1; ls "$FAKE_SECRETS";;
  *) exit 2;;
esac
'''


def publish(tools, base, secrets, new_code, old_code):
    """One run of the publish job over a release holding `old_code` (None: no release). Returns what happened."""
    work = tempfile.mkdtemp(dir=base)
    ks = os.path.join(work, 'debug.p12')
    keystore(tools, ks, PASSWORD)
    job = os.path.join(work, 'job')
    release = os.path.join(work, 'release')
    temp = os.path.join(work, 'runner-temp')
    home = os.path.join(work, 'sdk', 'build-tools', '34.0.0')
    for path in [job, temp, home, os.path.join(work, 'bin')]:
        os.makedirs(path)
    os.symlink(tools['apksigner'], os.path.join(home, 'apksigner'))
    os.symlink(tools['aapt2'], os.path.join(home, 'aapt2'))
    write(os.path.join(work, 'bin/gh'), FAKE_GH, 0o755)
    shutil.copy(make_apk(tools, work, new_code, ks), os.path.join(job, 'app-debug.apk'))
    old = None
    if old_code is not None:
        os.makedirs(release)
        old = make_apk(tools, work, old_code, ks)
        shutil.copy(old, os.path.join(release, 'tv.apk'))
    output = os.path.join(work, 'output')
    write(output, '')
    write(os.path.join(work, 'log'), '')
    env = {**os.environ, 'PATH': os.path.join(work, 'bin') + os.pathsep + os.environ['PATH'], 'ANDROID_HOME': os.path.join(work, 'sdk'),
           'RUNNER_TEMP': temp, 'GITHUB_OUTPUT': output, 'GITHUB_SHA': 'a' * 40, 'GITHUB_REF_NAME': 'main', 'GITHUB_SERVER_URL': 'https://example.invalid',
           'GITHUB_REPOSITORY': 'o/r', 'GITHUB_RUN_ID': '1', 'FAKE_RELEASE': release, 'FAKE_LOG': os.path.join(work, 'log')}
    values = {'${{ secrets.ANDROID_TV_KEYSTORE }}': secrets[0], '${{ secrets.ANDROID_TV_KEYSTORE_PASSWORD }}': secrets[1],
              '${{ github.token }}': TOKEN, '${{ github.repository }}': 'o/r'}
    said, code = '', 0
    for step in publish_steps():
        if step['if'] is not None:
            assert step['if'] == "steps.sign.outputs.assinado == 'true'", step['if']
            if 'assinado=true' not in read(output):
                continue
        done = run(['bash', '-e', '-c', step['run']], env={**env, **{k: values.get(v, v) for k, v in step['env'].items()}}, cwd=job)
        said += done.stdout + done.stderr
        code = done.returncode
        if code:
            break
    published = os.path.join(release, 'tv.apk')
    now = read_bytes(published) if os.path.exists(published) else None
    return {'code': code, 'said': said, 'log': read(os.path.join(work, 'log')), 'published': published if now is not None else None,
            'changed': now != (read_bytes(old) if old else None), 'leftovers': os.listdir(temp)}


def read_bytes(path):
    with open(path, 'rb') as handle:
        return handle.read()


def cert(tools, path):
    return re.findall(r'certificate SHA-256 digest: (\w+)', run([tools['apksigner'], 'verify', '--print-certs', path]).stdout)


def workflow_scenarios(tools, base):
    fixed = os.path.join(base, 'fixed.p12')
    keystore(tools, fixed, PASSWORD)
    b64 = base64.b64encode(read_bytes(fixed)).decode()
    want = re.search(r'SHA256: ([0-9A-F:]+)', run([tools['keytool'], '-list', '-v', '-keystore', fixed, '-storepass', PASSWORD, '-J-Duser.language=en']).stdout).group(1).replace(':', '').lower()
    secrets = (b64, PASSWORD)

    r = publish(tools, base, secrets, 7, 1)
    check('TV-5 AC1 publishes the APK signed with the fixed key over a lower versionCode', r['code'] == 0 and r['changed'] and cert(tools, r['published']) == [want])
    check('TV-5 AC2 the job log has no password nor keystore, and the key file is removed', PASSWORD not in r['said'] + r['log'] and b64[:40] not in r['said'] + r['log'] and not r['leftovers'])
    r = publish(tools, base, secrets, 7, None)
    check('TV-5 AC1 creates the release when there is none', r['code'] == 0 and r['published'] and cert(tools, r['published']) == [want])
    for new, old in [(7, 7), (6, 7)]:
        r = publish(tools, base, secrets, new, old)
        check(f'TV-5 AC1 refuses versionCode {new} over {old}', r['code'] != 0 and not r['changed'] and 'release upload' not in r['log'])
    r = publish(tools, base, ('', ''), 7, 1)
    check('TV-5 AC3 without the secrets the published APK stays, with a warning and a green job', r['code'] == 0 and not r['changed'] and not r['log'] and '::warning::' in r['said'])
    for label, half in [('keystore', ('', PASSWORD)), ('password', (b64, ''))]:
        r = publish(tools, base, half, 7, 1)
        check(f'TV-5 AC3 with the {label} missing it fails and publishes nothing', r['code'] != 0 and not r['changed'])
    r = publish(tools, base, (b64, 'outra-senha-qualquer'), 7, 1)
    check('TV-5 AC3 a wrong password publishes nothing and leaves no key file', r['code'] != 0 and not r['changed'] and not r['leftovers'])


FAKE_CURL = '''#!/usr/bin/env bash
for last; do :; done
[ "${FAKE_HTTP:-}" != offline ] || exit 6
if [ -n "${FAKE_HTTP:-}" ]; then printf '{}\n%s' "$FAKE_HTTP"; exit 0; fi
case "$last" in
  */deployment-branch-policies) printf '%s\n200' "$FAKE_POLICIES";;
  */environments/tv-release) printf '%s\n200' "$FAKE_ENVIRONMENT";;
  *) printf '{}\n404';;
esac
'''


def create_key(base, typed, custom=True, branches=('main',), again=None, extra=None):
    work = again or tempfile.mkdtemp(dir=base)
    script = os.path.join(work, 'project/signing/create-key.sh')
    if not again:
        os.makedirs(os.path.dirname(script))
        os.makedirs(os.path.join(work, 'secrets'))
        shutil.copy(os.path.join(PROJECT, 'signing/create-key.sh'), script)
        write(os.path.join(work, 'bin/gh'), FAKE_GH, 0o755)
        write(os.path.join(work, 'bin/curl'), FAKE_CURL, 0o755)
    write(os.path.join(work, 'log'), '')
    policies = ','.join('{"name": "%s", "type": "branch"}' % b for b in branches)
    env = {**os.environ, 'PATH': os.path.join(work, 'bin') + os.pathsep + os.environ['PATH'], 'GITHUB_REPOSITORY': 'o/r', 'FAKE_LOG': os.path.join(work, 'log'),
           'FAKE_SECRETS': os.path.join(work, 'secrets'),
           'FAKE_ENVIRONMENT': '{"deployment_branch_policy": %s}' % ('{"protected_branches": false, "custom_branch_policies": true}' if custom else 'null'),
           'FAKE_POLICIES': '{"branch_policies": [%s]}' % policies}
    done = run(['bash', script], env={**env, **(extra or {})}, stdin=typed)
    return {'work': work, 'code': done.returncode, 'said': done.stdout + done.stderr, 'log': read(os.path.join(work, 'log')),
            'file': os.path.join(work, 'project/aurastream-tv.p12'), 'secrets': os.path.join(work, 'secrets')}


def script_scenarios(tools, base):
    typed = f'{PASSWORD}\n{TOKEN}\n'
    r = create_key(base, typed)
    names = sorted(os.listdir(r['secrets']))
    check('TV-5 AC4 create-key.sh stores the two secrets in the environment tv-release', r['code'] == 0 and names == ['ANDROID_TV_KEYSTORE', 'ANDROID_TV_KEYSTORE_PASSWORD']
          and sum('--env tv-release' in c for c in r['log'].splitlines() if c.startswith('secret set')) == 2 and r['log'].count('secret set') == 2)
    stored = read(os.path.join(r['secrets'], names[0])) if names else ''
    check('TV-5 AC4 the stored keystore opens with the stored password', stored and '\n' not in stored and base64.b64decode(stored) == read_bytes(r['file'])
          and read(os.path.join(r['secrets'], names[1])) == PASSWORD and run([tools['keytool'], '-list', '-alias', 'tv', '-keystore', r['file'], '-storepass', PASSWORD]).returncode == 0)
    check('TV-5 AC2 create-key.sh prints no password, token nor keystore and passes none as an argument', not any(s and s in r['said'] + r['log'] for s in [PASSWORD, TOKEN, stored[:40]]))
    first = read_bytes(r['file'])
    r = create_key(base, typed, again=r['work'])
    check('TV-5 AC4 with the secrets already there, it warns and writes nothing without a confirmation', r['code'] != 0 and 'secret set' not in r['log'] and 'ATENÇÃO' in r['said'])
    r = create_key(base, typed + 'SUBSTITUIR\n', again=r['work'])
    check('TV-5 AC4 running again reuses the key instead of making another', r['code'] == 0 and read_bytes(r['file']) == first and r['log'].count('secret set') == 2)
    os.remove(r['file'])
    kept = read(os.path.join(r['secrets'], 'ANDROID_TV_KEYSTORE'))
    r = create_key(base, typed + 'nao\n', again=r['work'])
    check('TV-5 AC4 another Codespace (no local file) makes no key and keeps the stored one without a confirmation',
          r['code'] != 0 and not os.path.exists(r['file']) and read(os.path.join(r['secrets'], 'ANDROID_TV_KEYSTORE')) == kept)
    r = create_key(base, typed, extra={'FAKE_LIST_FAILS': '1'})
    check('TV-5 AC4 when the secrets cannot be listed, nothing is written', r['code'] != 0 and not os.listdir(r['secrets']) and not os.path.exists(r['file']))
    for status in ['offline', '403', '500']:
        r = create_key(base, typed, extra={'FAKE_HTTP': status})
        check(f'TV-5 AC4 a failed query ({status}) is not reported as a missing environment', r['code'] != 0 and 'não existe' not in r['said'] and 'tente de novo' in r['said'])
    r = create_key(base, typed, extra={'FAKE_HTTP': '404'})
    check('TV-5 AC4 a 404 says to open or create the environment', r['code'] != 0 and 'não existe' in r['said'])
    for label, options in [('no branch restriction', {'custom': False}), ('another branch allowed', {'branches': ('main', 'dev')}), ('no branch', {'branches': ()})]:
        r = create_key(base, typed, **options)
        check(f'TV-5 AC2 create-key.sh refuses an environment with {label}', r['code'] != 0 and not os.listdir(r['secrets']) and not os.path.exists(r['file']))
    r = create_key(base, 'curta\n')
    check('TV-5 AC4 create-key.sh refuses a short password', r['code'] != 0 and not os.listdir(r['secrets']) and not os.path.exists(r['file']))
    r = create_key(base, f'curta\n{PASSWORD}\n\n{TOKEN}\n')
    check('TV-5 AC4 a short password or an empty token is asked again', r['code'] == 0 and read(os.path.join(r['secrets'], 'ANDROID_TV_KEYSTORE_PASSWORD')) == PASSWORD)


def main():
    tools = find_tools()
    if not tools:
        # On the CI runner the Android SDK is there: a missing tool is a failure, not a pass
        print('SKIP signing tests: need keytool, apksigner, aapt2 and an android.jar')
        sys.exit(1 if os.environ.get('CI') else 0)
    with tempfile.TemporaryDirectory() as base:
        for scenarios in [workflow_scenarios, script_scenarios]:
            try:
                scenarios(tools, base)
            except Exception as error:  # a missing file is a failed check, not a crash
                check(f'{scenarios.__name__} ({type(error).__name__}: {error})', False)
    print(f'{len(results)} signing checks, {results.count(False)} failed')
    sys.exit(1 if not results or not all(results) else 0)


main()
