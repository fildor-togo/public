// Utilisé à la construction du logiciel : copie dans bureau/site la version du site publiée en ligne
// (adresse lue dans serveur.json). Le logiciel s'ouvre ainsi sans réseau, avec le même site que le jury voit.
const fs = require('fs')
const path = require('path')
const maj = require('./maj.js')

const RACINE_EN_PLUS = ['logo-fildor.png', 'logo-rond.png', 'icone-192.png', 'icone-512.png', 'favicon-64.png',
  'favicon.svg', 'manifest.webmanifest', 'sw.js', 'partenaires/unicef-logo.png']
// Fichiers appelés par leur chemin absolu dans le code (images, logos…)
const MOTIF_ABSOLU = /["'`(]\/((?:[\w-]+\/)*[\w.-]+\.(?:png|jpg|jpeg|svg|webp|gif|ico|webmanifest|mp3|pdf))["'`)]/g

async function main() {
  const annuaire = JSON.parse((await maj.telecharger(`${maj.ANNUAIRE}?t=${Date.now()}`)).toString('utf8'))
  const serveur = process.env.FILDOR_SITE || annuaire.site
  console.log('Site :', serveur)
  const travail = path.join(__dirname, '.construction')
  fs.rmSync(travail, { recursive: true, force: true })
  const etat = await maj.mettreAJourSite({ serveur, dossierUtilisateur: travail, siteEmbarque: path.join(travail, 'aucun'), delai: 90000 })
  console.log('Site :', etat)
  const site = path.join(__dirname, 'site')
  fs.rmSync(site, { recursive: true, force: true })
  fs.renameSync(path.join(travail, 'site-suivant'), site)

  const noms = new Set(RACINE_EN_PLUS)
  const lire = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? lire(path.join(d, e.name)) : [path.join(d, e.name)])
  for (const f of lire(site).filter((f) => /\.(html|js|css)$/.test(f))) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(MOTIF_ABSOLU)) if (!m[1].startsWith('assets/')) noms.add(m[1])
  }
  for (const nom of noms) {
    const cible = path.join(site, nom)
    if (fs.existsSync(cible)) continue
    try {
      const contenu = await maj.telecharger(new URL('/' + nom, serveur).toString(), 60000)
      if (contenu.subarray(0, 15).toString().toLowerCase().includes('<!doctype')) continue // page du site, pas un fichier
      fs.mkdirSync(path.dirname(cible), { recursive: true })
      fs.writeFileSync(cible, contenu)
    } catch { /* fichier facultatif */ }
  }
  fs.rmSync(travail, { recursive: true, force: true })
  console.log('Fichiers du site embarqués :', lire(site).length)
}

main().catch((e) => { console.error(e); process.exit(1) })
