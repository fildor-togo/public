# Pose l'icône Fil d'Or dans le projet Android (remplace l'icône par défaut de Capacitor).
# Usage : python3 icones.py icone.png android/app/src/main/res
import os
import sys

from PIL import Image

source, res = sys.argv[1], sys.argv[2]
logo = Image.open(source).convert('RGBA')
FOND = '#FFFFFF'  # le logo est sur fond blanc

# densité : (icône classique, calque avant de l'icône adaptative)
TAILLES = {'mdpi': (48, 108), 'hdpi': (72, 162), 'xhdpi': (96, 216), 'xxhdpi': (144, 324), 'xxxhdpi': (192, 432)}


def carre(taille, part, fond):
    """Le logo centré, occupant `part` du carré (le reste : marge)."""
    toile = Image.new('RGBA', (taille, taille), fond)
    cote = round(taille * part)
    l = logo.resize((cote, cote), Image.LANCZOS)
    toile.alpha_composite(l, ((taille - cote) // 2, (taille - cote) // 2))
    return toile


def rond(img):
    masque = Image.new('L', img.size, 0)
    from PIL import ImageDraw
    ImageDraw.Draw(masque).ellipse((0, 0, img.size[0] - 1, img.size[1] - 1), fill=255)
    out = Image.new('RGBA', img.size, (0, 0, 0, 0))
    out.paste(img, (0, 0), masque)
    return out


for densite, (classique, avant) in TAILLES.items():
    dossier = os.path.join(res, f'mipmap-{densite}')
    os.makedirs(dossier, exist_ok=True)
    icone = carre(classique, 0.92, FOND)
    icone.save(os.path.join(dossier, 'ic_launcher.png'))
    rond(carre(classique, 0.80, FOND)).save(os.path.join(dossier, 'ic_launcher_round.png'))
    # Icône adaptative (Android 8 et plus) : le logo reste dans la zone sûre (environ 66 % du calque)
    carre(avant, 0.64, (255, 255, 255, 0)).save(os.path.join(dossier, 'ic_launcher_foreground.png'))

# L'icône adaptative : fond blanc + logo, sans la grille de Capacitor
os.makedirs(os.path.join(res, 'mipmap-anydpi-v26'), exist_ok=True)
xml = ('<?xml version="1.0" encoding="utf-8"?>\n'
       '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
       '    <background android:drawable="@color/fildor_fond_icone"/>\n'
       '    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n'
       '</adaptive-icon>\n')
for nom in ('ic_launcher.xml', 'ic_launcher_round.xml'):
    with open(os.path.join(res, 'mipmap-anydpi-v26', nom), 'w', encoding='utf-8') as f:
        f.write(xml)
os.makedirs(os.path.join(res, 'values'), exist_ok=True)
with open(os.path.join(res, 'values', 'fildor_icone.xml'), 'w', encoding='utf-8') as f:
    f.write(f'<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="fildor_fond_icone">{FOND}</color>\n</resources>\n')
print('Icône Fil d\'Or posée')
