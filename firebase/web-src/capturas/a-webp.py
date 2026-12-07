# Pasa las capturas a WebP livianas. Uso: python -X utf8 firebase/web-src/capturas/a-webp.py <carpeta de los png>
import sys, os
from PIL import Image
png = sys.argv[1]
raiz = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..')
mk = os.path.join(raiz, 'marketing', 'capturas-app')
out = os.path.join(raiz, 'firebase', 'web', 'rubros', 'img')
def cel(src, nombre, corte=0, ancho=560):
    im = Image.open(src).convert('RGB')
    if corte: im = im.crop((0, corte, im.width, im.height))
    alto = round(im.width * 2.06)  # todas las pantallas con la misma proporción
    im = im.crop((0, 0, im.width, min(alto, im.height)))
    im = im.resize((ancho, round(im.height * ancho / im.width)), Image.LANCZOS)
    im.save(os.path.join(out, nombre + '.webp'), quality=80, method=6); print(nombre, im.size, os.path.getsize(os.path.join(out, nombre + '.webp')) // 1024, 'KB')
def pc(src, nombre, ancho=1280):
    im = Image.open(src).convert('RGB'); im = im.resize((ancho, round(im.height * ancho / im.width)), Image.LANCZOS)
    im.save(os.path.join(out, nombre + '.webp'), quality=78, method=6); print(nombre, im.size, os.path.getsize(os.path.join(out, nombre + '.webp')) // 1024, 'KB')
p = lambda n: os.path.join(png, n + '.png')
if os.path.exists(p('barberias-1')): cel(p('barberias-1'), 'barberias-pagina', 81); cel(p('barberias-2'), 'barberias-horario')
cel(os.path.join(mk, 'ya-guardadas', 'celular', 'agenda-hoy.png'), 'agenda-hoy')
if os.path.exists(p('comida-1')): cel(p('comida-1'), 'comida-carta', 81); cel(p('comida-2'), 'comida-producto'); cel(p('comida-3'), 'comida-pedido')
cel(os.path.join(mk, '2026-12', 'cel-inicio.png'), 'kiosco-inicio'); cel(os.path.join(mk, '2026-12', 'cel-vender.png'), 'kiosco-vender')
pc(os.path.join(mk, '2026-12', 'pc-caja-ticket.png'), 'kiosco-caja')
for r in ('unas', 'tatuajes', 'canchas', 'lavadero'):
    if not os.path.exists(p(r + '-1')): continue
    cel(p(r + '-1'), r + '-pagina', 81); cel(p(r + '-2'), r + '-horario'); cel(p(r + '-3'), r + '-sena')
