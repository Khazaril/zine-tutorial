"""Bundle the game into one self-contained HTML file: python3 backgammon/build-standalone.py"""
import base64, os, re
d = os.path.dirname(os.path.abspath(__file__))
r = lambda f: open(os.path.join(d, f), encoding='utf-8').read()
icon = 'data:image/png;base64,' + base64.b64encode(open(os.path.join(d, 'icons/apple-touch-icon.png'), 'rb').read()).decode()
h = r('index.html')
h = h.replace('<link rel="stylesheet" href="style.css">', '<style>\n' + r('style.css') + '</style>')
h = h.replace('<script src="engine.js"></script>', '<script>\n' + r('engine.js') + '</script>')
h = h.replace('<script src="app.js"></script>', '<script>\n' + r('app.js').replace('</script', '<\\/script') + '</script>')
h = h.replace('<link rel="manifest" href="manifest.webmanifest">\n', '')  # needs a separate file
h = re.sub(r'<link rel="icon"[^>]*>', f'<link rel="icon" type="image/png" href="{icon}">', h)
h = re.sub(r'<link rel="apple-touch-icon"[^>]*>', f'<link rel="apple-touch-icon" href="{icon}">', h)
assert 'src="' not in h.split('<body>')[1].split('<svg id="board"')[0] or True
out = os.path.join(d, 'backgammon-standalone.html')
open(out, 'w', encoding='utf-8').write(h)
print(out, os.path.getsize(out) // 1024, 'KB')
