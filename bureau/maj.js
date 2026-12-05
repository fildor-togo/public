// Fil d'Or pour Windows : trouver le serveur et garder le site à jour, sans jamais casser le mode hors réseau.
//
// 1. L'adresse du serveur n'est pas gravée dans le logiciel : elle est lue dans l'annuaire public (dépôt fildor-togo/public, qui ne contient pas le code)
//    (serveur.json). Si l'hébergement change, on modifie ce fichier et tous les logiciels installés suivent.
// 2. Le site est embarqué dans le logiciel (il s'ouvre sans réseau). Quand le réseau est là, la nouvelle version
//    du site est téléchargée en entier, à côté ; elle ne sert qu'au démarrage suivant et seulement si elle est complète.
const fs = require('fs')
const http = require('http')
const https = require('https')
const path = require('path')
const crypto = require('crypto')

const ANNUAIRE = 'https://raw.githubusercontent.com/fildor-togo/public/main/serveur.json'
const SERVEUR_PAR_DEFAUT = 'https://fildor.onrender.com'

function telecharger(adresse, delai = 15000, sauts = 3) {
  return new Promise((resolve, reject) => {
    const u = new URL(adresse)
    const client = u.protocol === 'https:' ? https : http
    const req = client.get(u, { timeout: delai, headers: { 'Cache-Control': 'no-cache', 'User-Agent': 'FilDor-Windows' } }, (r) => {
      if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location && sauts > 0) {
        r.resume()
        return resolve(telecharger(new URL(r.headers.location, u).toString(), delai, sauts - 1))
      }
      if (r.statusCode !== 200) { r.resume(); return reject(Object.assign(new Error(`${adresse} : ${r.statusCode}`), { statut: r.statusCode })) }
      const morceaux = []
      r.on('data', (c) => morceaux.push(c))
      r.on('end', () => resolve(Buffer.concat(morceaux)))
      r.on('error', reject)
    })
    req.on('timeout', () => req.destroy(new Error(`${adresse} : délai dépassé`)))
    req.on('error', reject)
  })
}

function httpsValide(adresse) {
  try {
    const u = new URL(adresse)
    return u.protocol === 'https:' || u.hostname === '127.0.0.1' || u.hostname === 'localhost' ? u.origin : null
  } catch {
    return null
  }
}

/**
 * Choisit le serveur : configuration.json (choix explicite) > annuaire GitHub > dernière adresse connue > défaut.
 * Ne bloque jamais plus de quelques secondes : sans réseau, on garde la dernière adresse connue.
 */
async function trouverServeur({ config = {}, dossierUtilisateur, annuaire = ANNUAIRE, defaut = SERVEUR_PAR_DEFAUT, delai = 6000 }) {
  const explicite = httpsValide(config.serveur || '')
  if (explicite) return { serveur: explicite, source: 'configuration.json' }
  const fichier = path.join(dossierUtilisateur, 'serveur.txt')
  let connu = null
  try { connu = httpsValide(fs.readFileSync(fichier, 'utf8').trim()) } catch { /* première ouverture */ }
  try {
    const d = JSON.parse((await telecharger(`${annuaire}?t=${Date.now()}`, delai)).toString('utf8'))
    const adresse = httpsValide(d.site || '')
    if (adresse) {
      try { fs.mkdirSync(dossierUtilisateur, { recursive: true }); fs.writeFileSync(fichier, adresse) } catch { /* lecture seule */ }
      return { serveur: adresse, source: 'annuaire' }
    }
  } catch { /* pas de réseau ou annuaire illisible */ }
  if (connu) return { serveur: connu, source: 'dernière adresse connue' }
  return { serveur: defaut, source: 'défaut' }
}

/**
 * Le dossier du site à servir, choisi UNE fois au démarrage (jamais pendant une séance, pour ne pas mélanger deux versions) :
 * une version téléchargée lors d'une séance précédente devient active maintenant ; sinon la dernière active ;
 * sinon celle embarquée dans le logiciel.
 */
function siteActif(dossierUtilisateur, siteEmbarque) {
  const actif = path.join(dossierUtilisateur, 'site-actif')
  const suivant = path.join(dossierUtilisateur, 'site-suivant')
  const complet = (d) => fs.existsSync(path.join(d, 'index.html')) && fs.existsSync(path.join(d, 'version.txt'))
  try {
    if (complet(suivant)) {
      const ancien = path.join(dossierUtilisateur, 'site-ancien')
      fs.rmSync(ancien, { recursive: true, force: true })
      if (fs.existsSync(actif)) fs.renameSync(actif, ancien)
      fs.renameSync(suivant, actif)
      fs.rmSync(ancien, { recursive: true, force: true })
    }
  } catch { /* bascule impossible : on garde ce qui marche */ }
  try { if (complet(actif)) return actif } catch { /* illisible */ }
  return siteEmbarque
}

// Tout ce que le site charge : les fichiers du dossier assets (y compris les pages chargées à la demande,
// listées dans le code principal) et quelques fichiers de la racine.
const MOTIF_ASSET = /\/?assets\/[A-Za-z0-9_.-]+\.(?:js|css|woff2?|png|svg|jpg|jpeg|webp|gif|json)/g
// Dans un fichier de assets/, les pages chargées à la demande sont aussi appelées en relatif : import("./Page-abc.js").
const MOTIF_RELATIF = /["'`]\.\/([A-Za-z0-9_.-]+\.(?:js|css))["'`]/g
const RACINE_FIXE = ['sw.js', 'manifest.webmanifest', 'favicon.svg']

/**
 * Télécharge la version du site publiée sur le serveur, si elle diffère de la version active.
 * Tout ou rien : la nouvelle version ne devient active que si chaque fichier est arrivé.
 * Elle servira au prochain démarrage. Retourne 'à jour', 'nouvelle version' ou lève une erreur (réseau absent, fichier manquant).
 */
async function mettreAJourSite({ serveur, dossierUtilisateur, siteEmbarque, delai = 20000 }) {
  const index = await telecharger(new URL('/index.html', serveur).toString(), delai)
  const version = crypto.createHash('sha256').update(index).digest('hex').slice(0, 16)
  // Version déjà là : la dernière téléchargée (en attente du prochain démarrage), sinon l'active, sinon l'embarquée.
  const lire = (d) => { try { return fs.readFileSync(path.join(d, 'version.txt'), 'utf8').trim() } catch { return null } }
  const dejaLa = lire(path.join(dossierUtilisateur, 'site-suivant')) || lire(path.join(dossierUtilisateur, 'site-actif'))
  if (dejaLa === version) return 'à jour'
  try { if (!dejaLa && fs.readFileSync(path.join(siteEmbarque, 'index.html')).equals(index)) return 'à jour' } catch { /* pas d'index embarqué */ }

  const travail = path.join(dossierUtilisateur, `site-travail-${process.pid}`)
  fs.rmSync(travail, { recursive: true, force: true })
  fs.mkdirSync(path.join(travail, 'assets'), { recursive: true })
  fs.writeFileSync(path.join(travail, 'index.html'), index)

  const vus = new Set()
  const file = []
  const ajouter = (texte, dansAssets = false) => {
    const noms = [...texte.matchAll(MOTIF_ASSET)].map((m) => m[0].replace(/^\//, ''))
    if (dansAssets) for (const m of texte.matchAll(MOTIF_RELATIF)) noms.push('assets/' + m[1])
    for (const nom of noms) if (!vus.has(nom)) { vus.add(nom); file.push(nom) }
  }
  ajouter(index.toString('utf8'))
  while (file.length) {
    const nom = file.shift()
    let contenu
    try {
      contenu = await telecharger(new URL('/' + nom, serveur).toString(), delai)
    } catch (e) {
      if (e.statut === 404) continue // un nom repéré dans le code qui n'est pas un fichier : on l'ignore
      throw e // réseau coupé : la mise à jour attendra la prochaine ouverture
    }
    const cible = path.join(travail, nom)
    if (!cible.startsWith(travail)) continue
    fs.mkdirSync(path.dirname(cible), { recursive: true })
    fs.writeFileSync(cible, contenu)
    if (/\.(js|css)$/.test(nom)) ajouter(contenu.toString('utf8'), true)
  }
  for (const nom of RACINE_FIXE) {
    try { fs.writeFileSync(path.join(travail, nom), await telecharger(new URL('/' + nom, serveur).toString(), delai)) } catch { /* facultatif */ }
  }
  fs.writeFileSync(path.join(travail, 'version.txt'), version)

  // Prête pour le prochain démarrage : la séance en cours continue avec sa version, sans mélange.
  const suivant = path.join(dossierUtilisateur, 'site-suivant')
  fs.rmSync(suivant, { recursive: true, force: true })
  fs.renameSync(travail, suivant)
  return 'nouvelle version'
}

module.exports = { ANNUAIRE, SERVEUR_PAR_DEFAUT, telecharger, trouverServeur, siteActif, mettreAJourSite }
