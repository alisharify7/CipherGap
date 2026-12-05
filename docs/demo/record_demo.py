"""Record the CipherGap demo against the LOCAL mock messenger fixtures.

Never touches real messengers or your own browser profile. Two chats of the
mock Telegram Web A page (tests/messenger_fixtures.py) run in a throw-away
Chromium profile with the unpacked extension from CipherGap/. Screenshots of
both sides are composed into captioned frames and encoded to WebM and GIF.

Setup (once):
  python3 -m venv .venv && .venv/bin/pip install playwright pillow
  .venv/bin/playwright install chromium
  Install ffmpeg with the libvpx-vp9 encoder.
Run from the repository root:
  .venv/bin/python docs/demo/record_demo.py --screenshots /tmp/ciphergap-shots
FFMPEG=/path/to/ffmpeg overrides the encoder. --screenshots also captures the
Security, Files and Transfer tabs in English and Persian.
"""
import argparse, base64, html, os, shutil, subprocess, sys, tempfile
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
out = Path(__file__).resolve().parent
sys.path.insert(0, str(root / 'tests'))
from messenger_fixtures import html as fixture_html  # noqa: E402

STYLE = '''<style>
body{font:15px system-ui,sans-serif;background:#e9eee3;margin:0;padding:12px}
#messages{height:250px;overflow:auto;background:#fff;border-radius:12px;padding:10px;margin-bottom:10px;display:flex;flex-direction:column;gap:8px}
#messages>div{max-width:92%}
#messages>div>div>div{background:#eef3e8;padding:8px 12px;border-radius:12px}
[contenteditable]{background:#fff;border:1px solid #cdd7c8;border-radius:10px;padding:8px 12px;min-height:24px}
button{border-radius:8px;border:1px solid #bcc9b5;background:#fff}
#attach-menu-button,#attach-menu-controls,#native-send{display:none}
</style>'''
W, H = 520, 560


def find_ffmpeg():
    found = os.environ.get('FFMPEG') or shutil.which('ffmpeg')
    if found:
        return found
    raise SystemExit('Install ffmpeg with libvpx-vp9 or set FFMPEG.')


def page_html():
    h = fixture_html('telegram').replace('<style>', STYLE + '<style>', 1)
    return h.replace('<body>', '<body><h3 style="margin:0 0 8px;font-size:15px"></h3>', 1)


def main(screenshots):
    ffmpeg = find_ffmpeg()
    work = Path(tempfile.mkdtemp(prefix='cg-demo-'))
    profile = Path(tempfile.mkdtemp(prefix='cg-demo-profile-'))
    shots = []  # (png path, seconds)
    logo = base64.b64encode((root / 'CipherGap/assets/ciphergap.svg').read_bytes()).decode()
    base = 'https://web.telegram.org/a/'
    with sync_playwright() as pw:
        ctx = pw.chromium.launch_persistent_context(str(profile), channel='chromium', headless=True,
            args=[f'--disable-extensions-except={root}/CipherGap', f'--load-extension={root}/CipherGap'],
            viewport={'width': W, 'height': H})
        ctx.route(base + '**', lambda route, req: route.fulfill(body=page_html(), content_type='text/html'))
        worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
        worker.evaluate('()=>chrome.storage.local.set({ciphergap_ui_language:"en",ciphergap_ui_theme:"light"})')
        pages = []
        for uid, who in (('601', 'Alice'), ('602', 'Bob')):
            p = ctx.new_page(); p.goto(base + '#' + uid); p.wait_for_selector('#ciphergap-toolbar')
            p.evaluate('w=>{document.querySelector("h3").textContent=w}', who + ' - mock messenger page (local test fixture)')
            pages.append(p)
        tabs = worker.evaluate('b=>chrome.tabs.query({url:b+"*"}).then(t=>t.map(x=>x.id))', base)
        contexts = [worker.evaluate('id=>chrome.tabs.sendMessage(id,{action:"get_chat_context"})', t) for t in tabs]
        order = sorted(range(2), key=lambda i: contexts[i]['storageKey'])
        pages = [pages[i] for i in order]; tabs = [tabs[i] for i in order]; contexts = [contexts[i] for i in order]
        # Tab ids come back in tab order; re-label so Alice is always chat 601.
        for p, who in zip(pages, ('Alice', 'Bob')):
            p.evaluate('w=>{document.querySelector("h3").textContent=w}', who + ' - mock messenger page (local test fixture)')

        assert [context['chatId'] for context in contexts] == ['601', '602'], contexts
        popup_url = worker.url.rsplit('/', 1)[0] + '/popup/popup.html'
        popups = []
        for tab in tabs:
            popup = ctx.new_page()
            popup.set_viewport_size({'width': 440, 'height': 590})
            popup.goto(f'{popup_url}?tabId={tab}')
            popup.locator('#exchangeBtn').wait_for()
            popup.evaluate('document.fonts.ready')
            popups.append(popup)
        renderer = ctx.new_page()

        def frame(caption, seconds, note=None, panels=None):
            images = []
            for i, panel in enumerate(panels or pages):
                panel.bring_to_front()
                shot = base64.b64encode(panel.screenshot()).decode()
                label = ('Alice', 'Bob')[i]
                images.append(f'<figure><figcaption>{label}</figcaption><img src="data:image/png;base64,{shot}"></figure>')
            n = f'<div class="note">{html.escape(note)}</div>' if note else ''
            renderer.set_viewport_size({'width': 1280, 'height': 720})
            renderer.set_content(f'''<style>*{{box-sizing:border-box}}body{{margin:0;width:1280px;height:720px;background:#163b32;color:#fff;font-family:system-ui,sans-serif;position:relative}}
header{{display:flex;align-items:center;gap:14px;padding:20px 40px}}header img{{width:44px}}header b{{font-size:26px}}header span{{margin-inline-start:auto;color:#d6ed91;font-size:15px}}
.cap{{padding:0 40px 14px;font-size:27px;font-weight:650;color:#d6ed91;height:50px}}.row{{display:flex;gap:24px;justify-content:center}}.row figure{{margin:0;width:550px;text-align:center}}.row figcaption{{margin:0 0 6px;font-weight:600}}.row img{{max-width:100%;height:500px;object-fit:contain;border-radius:12px}}
.note{{position:absolute;left:40px;right:40px;bottom:18px;background:#0c2620;border:1px solid #3f6f5f;border-radius:10px;padding:10px 16px;font:14px/1.4 ui-monospace,monospace;color:#cfe6c0;overflow-wrap:anywhere}}</style>
<header><img src="data:image/svg+xml;base64,{logo}"><b>CipherGap</b><span>Local demo with sample messages</span></header>
<div class="cap">{html.escape(caption)}</div><div class="row">{"".join(images)}</div>{n}''')
            path = work / f'f{len(shots):03d}.jpg'; renderer.screenshot(path=str(path), type='jpeg', quality=92); shots.append((path, seconds))

        def capture_sections(*sections):
            if not screenshots:
                return
            screenshots.mkdir(parents=True, exist_ok=True)
            popup = popups[0]
            for language in ('en', 'fa'):
                worker.evaluate('lang=>chrome.storage.local.set({ciphergap_ui_language:lang})', language)
                popup.wait_for_function('lang=>document.documentElement.lang===lang', arg=language)
                popup.evaluate('document.fonts.ready')
                for section in sections:
                    popup.locator('#nav-' + section).click()
                    popup.locator('#page-' + section).wait_for()
                    popup.screenshot(path=str(screenshots / f'desktop-{section}-{language}.png'))
            worker.evaluate('()=>chrome.storage.local.set({ciphergap_ui_language:"en"})')
            for popup in popups:
                popup.wait_for_function('document.documentElement.lang==="en"')

        editor = '#editable-message-text'
        frame('Set up a private chat with CipherGap 1.9.0', 3, panels=popups)
        popups[0].locator('#exchangeBtn').click()
        popups[0].locator('#waitingPanel').wait_for()
        request = pages[0].evaluate('testSent.find(s=>s.startsWith("cg-hybrid-start:"))')
        assert request, 'The extension did not send a hybrid request'
        pages[0].evaluate('s=>addMessage(s,false)', request)
        frame('1. Alice sends a post-quantum key exchange request', 4, panels=[popups[0], pages[1]])
        pages[1].evaluate('s=>addMessage(s)', request)
        accept = pages[1].locator('[data-ciphergap-exchange-action=accept]')
        accept.wait_for(state='visible')
        frame('2. Bob opens the request and accepts it', 4)
        accept.click()
        pages[1].wait_for_function('testSent.some(s=>s.startsWith("cg-hybrid-ack:"))')
        ack = pages[1].evaluate('testSent.find(s=>s.startsWith("cg-hybrid-ack:"))')
        pages[0].evaluate('s=>addMessage(s)', ack)
        for popup in popups:
            popup.locator('#sasPanel').wait_for()
        codes = [''.join(popup.locator('#sasCode').inner_text().split()) for popup in popups]
        assert len(codes[0]) == 18 and codes[0].isdigit() and codes[0] == codes[1], codes
        frame('3. Compare the 18-digit codes on a trusted call', 5, panels=popups)
        capture_sections('security')
        for popup in popups:
            popup.locator('#sasVerifiedBtn').click()
            popup.locator('#verifiedPanel').wait_for()
        frame('4. Both people confirm that the codes match', 4, panels=popups)
        pages[0].locator(editor).fill('Meet at 7. Bring the signed documents.')
        frame('5. Alice writes a normal message', 3)
        pages[0].locator('#ciphergap-btn').click(); pages[0].wait_for_function('!document.getElementById("ciphergap-btn").disabled')
        packet = pages[0].evaluate('testSent.at(-1)'); assert packet.startswith('CGP|')
        sid = pages[1].evaluate('s=>addMessage(s)', packet)
        row = pages[1].locator('#message-' + sid); row.locator('.ciphergap-decrypt-button').wait_for()
        frame('6. Alice selects Encrypt to send the message', 5, note='Ciphertext sent through the messenger: ' + packet[:88] + '…')
        row.locator('.ciphergap-decrypt-button').click(); row.locator('.ciphergap-plaintext').wait_for()
        assert row.locator('.ciphergap-plaintext').inner_text() == 'Meet at 7. Bring the signed documents.'
        frame('7. Bob selects Decrypt to read the message', 6)
        if screenshots:
            popups[0].locator('#status[data-tone="success"]').wait_for(state='detached')
            capture_sections('files', 'transfer')
        ctx.close()
    # Playwright's minimal ffmpeg only reads piped images: repeat frames at 4 fps.
    webm = out / 'ciphergap-demo.webm'
    feed = subprocess.Popen([ffmpeg, '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', '4', '-c:v', 'mjpeg', '-i', 'pipe:0', '-vf', 'scale=1280:-2,format=yuv420p',
                    '-c:v', 'libvpx-vp9', '-crf', '38', '-b:v', '0', '-deadline', 'good', '-an', str(webm)], stdin=subprocess.PIPE)
    for path, secs in shots:
        data = Path(path).read_bytes()
        for _ in range(int(secs * 4)):
            feed.stdin.write(data)
    feed.stdin.close()
    assert feed.wait() == 0, 'ffmpeg failed'
    shutil.copy(shots[-1][0], out / 'poster.jpg')
    frames, durations = [], []
    for path, secs in shots:
        with Image.open(path) as source:
            im = source.convert('RGB').resize((720, 405), Image.Resampling.LANCZOS)
        frames.append(im.quantize(colors=96, method=Image.Quantize.MEDIANCUT))
        durations.append(int(secs * 1000))
    frames[0].save(out / 'ciphergap-demo.gif', save_all=True, append_images=frames[1:],
                   duration=durations, loop=0, optimize=True)
    print('frames:', len(shots), 'seconds:', sum(s for _, s in shots))
    shutil.rmtree(work)
    shutil.rmtree(profile)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--screenshots', type=Path, help='Optional output directory for six extension screenshots')
    main(parser.parse_args().screenshots)
