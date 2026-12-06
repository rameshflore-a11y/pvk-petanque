/* ===================== FIREBASE — SYNC MEMBRES ===================== */
var db = null;
var fbAuth = null;
var authEnCours = false; // connexion/inscription manuelle en cours
(function() {
  try {
    if (typeof firebase === 'undefined') return;
    if (!firebase.apps || !firebase.apps.length) {
      firebase.initializeApp({
        apiKey: "AIzaSyBUgYyG7dG0ecBpc8Pnr4AuWFn8yhc42dQ",
        authDomain: "pvk-petanque.firebaseapp.com",
        databaseURL: "https://pvk-petanque-default-rtdb.europe-west1.firebasedatabase.app",
        projectId: "pvk-petanque",
        storageBucket: "pvk-petanque.firebasestorage.app",
        messagingSenderId: "331977904647",
        appId: "1:331977904647:web:cb7b3f8d30826c01a410a2"
      });
    }
    db = firebase.database();
    fbAuth = firebase.auth();
  } catch(e) { console.warn('Firebase:', e.message); }
})();

// Champs de profil qu'un membre peut écrire lui-même (les règles Firebase l'imposent aussi)
const CHAMPS_PROFIL = ['id','email','prenom','nom','tel','naissance','adresse','fonction','inscritLe'];

// Profil écrit par le membre lui-même (jamais le rôle, l'abonnement ni les paiements)
function fbSaveProfil(user) {
  if (!db) return Promise.reject(new Error('hors ligne'));
  var copy = {};
  CHAMPS_PROFIL.forEach(function(k){ if (user[k] !== undefined && user[k] !== null) copy[k] = user[k]; });
  return Promise.all([
    db.ref('users/' + user.id).update(copy),
    db.ref('annuaire/' + user.id).update(ficheAnnuaire(user))
  ]);
}
// Fiche publique de l'annuaire : pas d'adresse, pas de date de naissance, pas d'email
function ficheAnnuaire(u) {
  return { prenom: u.prenom || '', nom: u.nom || '', tel: u.tel || '', fonction: u.fonction || 'Membre' };
}
// Lire une liste Firebase (news, agenda, annuaire) — callback(null) si refusé / hors ligne
// ----- Alias des membres (annuaire/<uid>/alias, écrit par l'admin) -----
// Le nom complet reste la référence (classement, parties) ; l'alias ne sert qu'à l'affichage.
const ALIAS = { uid: {}, nom: {} };
function normNom(n) { return String(n || '').trim().replace(/\s+/g, ' ').toLowerCase(); }
function majAlias(list) {
  ALIAS.uid = {}; ALIAS.nom = {};
  (list || []).forEach(u => { const a = String(u.alias || '').trim(); if (!a) return;
    ALIAS.uid[u.id] = a; ALIAS.nom[normNom((u.prenom || '') + ' ' + (u.nom || ''))] = a; });
}
function aff(nom) { return ALIAS.nom[normNom(nom)] || nom; }
function chargerAlias(cb) { if (!db || !currentUser || !canAccess('membres')) { if (cb) cb(); return; } fbList('annuaire', function() { if (cb) cb(); }); }
function prenomEquipe(nom) { const a = ALIAS.nom[normNom(nom)]; return a || String(nom || '').split(' ')[0]; }
function adminAlias(uid, nomComplet) {
  if (!db || !currentUser || currentUser.role !== 'admin') return;
  const a = prompt('Alias de ' + nomComplet + ' (laisser vide pour enlever) :', ALIAS.uid[uid] || '');
  if (a === null) return;
  const v = a.trim().slice(0, 40);
  db.ref('annuaire/' + uid + '/alias').set(v || null).then(function() {
    showToast(v ? '🏷️ Alias enregistré : ' + v : '🏷️ Alias supprimé'); chargerAlias(renderAdmin);
  }).catch(() => showToast('⚠️ Enregistrement impossible'));
}
function fbList(path, callback) {
  if (!db) { callback(null); return; }
  db.ref(path).once('value')
    .then(function(snap) {
      var list = [];
      snap.forEach(function(child) { var v = child.val() || {}; v.id = child.key; list.push(v); });
      if (path === 'annuaire') majAlias(list);
      callback(list);
    })
    .catch(function(e) { console.warn(path + ':', e.message); callback(null); });
}

// Écriture admin : abonnement (validation)
function fbSyncUser(user) {
  if (!db) return;
  try { db.ref('users/' + user.id + '/abonnement').set(user.abonnement || null); } catch(e) {}
}

// Paiements mensuels : users/<id>/paiements/<AAAA-MM> = true
function fbSetPaiement(userId, mois, paye) {
  if (!db) return Promise.reject(new Error('hors ligne'));
  return db.ref('users/' + userId + '/paiements/' + mois).set(paye ? true : null);
}
function fbLoadPaiements(userId, callback) {
  if (!db) { callback(null); return; }
  db.ref('users/' + userId + '/paiements').once('value')
    .then(function(snap) { callback(snap.val() || {}); })
    .catch(function() { callback(null); });
}

// Charger tous les membres depuis Firebase (admin uniquement) — callback(null) en cas d'échec
function fbLoadAllUsers(callback) {
  if (!db) { callback(null); return; }
  Promise.all([db.ref('users').once('value'), db.ref('admins').once('value')])
    .then(function(res) {
      var admins = res[1].val() || {};
      var list = [];
      res[0].forEach(function(child) {
        var u = child.val() || {};
        u.id = u.id || child.key;
        delete u.password;
        u.role = admins[u.id] ? 'admin' : 'membre';
        list.push(u);
      });
      callback(list);
    })
    .catch(function(e) { console.warn('Chargement membres:', e.message); callback(null); });
}

// Charger le profil du membre connecté (+ savoir s'il est admin)
function fbLoadProfil(authUser) {
  return Promise.all([
    db.ref('users/' + authUser.uid).once('value'),
    db.ref('admins/' + authUser.uid).once('value')
  ]).then(function(res) {
    var u = res[0].val() || { id: authUser.uid, email: estEmailTechnique(authUser.email) ? '' : authUser.email, prenom: '', nom: '' };
    u.id = authUser.uid;
    delete u.password;
    u.estAdmin = !!res[1].val();          // vrai rôle (ne change pas en « vue membre »)
    u.role = u.estAdmin ? 'admin' : 'membre';
    return u;
  });
}

/* ===================== STOCKAGE localStorage ===================== */

/* ===================== DONNÉES ===================== */



const AGENDA_FRANCE = [
  // ── 2025 ──
  // Vacances scolaires Zone C (Paris / Île-de-France)
  { day:22, month:'Février',  year:2025, name:'🏫 Vacances Hiver — Zone C',    detail:'📚 Île-de-France · du 22 fév au 10 mars 2025', type:'vacances' },
  { day:10, month:'Mars',     year:2025, name:'🔔 Rentrée après Vacances Hiver',detail:'📚 Reprise des cours — Zone C Île-de-France', type:'vacances' },
  { day:26, month:'Avril',    year:2025, name:'🏫 Vacances Printemps — Zone C', detail:'📚 Île-de-France · du 26 avr au 12 mai 2025', type:'vacances' },
  { day:12, month:'Mai',      year:2025, name:'🔔 Rentrée après Vacances Printemps', detail:'📚 Reprise des cours — Zone C Île-de-France', type:'vacances' },
  { day:5,  month:'Juillet',  year:2025, name:'☀️ Grandes Vacances — Début',   detail:'📚 Vacances d\'été · du 5 juillet au 1er sept 2025', type:'vacances' },
  { day:2,  month:'Septembre',year:2025, name:'🔔 Rentrée Scolaire 2025-2026', detail:'📚 Reprise des cours — toutes zones', type:'vacances' },
  { day:18, month:'Octobre',  year:2025, name:'🏫 Vacances Toussaint — Zone C', detail:'📚 Île-de-France · du 18 oct au 3 nov 2025', type:'vacances' },
  { day:3,  month:'Novembre', year:2025, name:'🔔 Rentrée après Toussaint',     detail:'📚 Reprise des cours — Zone C Île-de-France', type:'vacances' },
  { day:20, month:'Décembre', year:2025, name:'🏫 Vacances Noël — Zone C',      detail:'📚 Île-de-France · du 20 déc 2025 au 5 jan 2026', type:'vacances' },
  // Jours fériés 2025
  { day:1,  month:'Janvier',  year:2025, name:"Jour de l'An 🎉",        detail:'🇫🇷 Jour férié national', type:'ferie' },
  { day:21, month:'Avril',    year:2025, name:'Lundi de Pâques 🐣',     detail:'🇫🇷 Pâques le 20 avril — férié le 21', type:'ferie' },
  { day:1,  month:'Mai',      year:2025, name:'Fête du Travail 🌹',     detail:'🇫🇷 Jour férié — manifestations syndicales', type:'ferie' },
  { day:8,  month:'Mai',      year:2025, name:'Victoire 1945 🕊️',       detail:'🇫🇷 Fin de la Seconde Guerre mondiale en Europe', type:'ferie' },
  { day:29, month:'Mai',      year:2025, name:'Ascension ✝️',           detail:'🇫🇷 Jeudi de l\'Ascension — jour férié', type:'ferie' },
  { day:9,  month:'Juin',     year:2025, name:'Lundi de Pentecôte 🕊️', detail:'🇫🇷 Jour de solidarité — jour férié', type:'ferie' },
  { day:14, month:'Juillet',  year:2025, name:'Fête Nationale 🎆',      detail:'🇫🇷 Défilé militaire · Feux d\'artifice · Bals', type:'ferie' },
  { day:15, month:'Août',     year:2025, name:'Assomption 🙏',          detail:'🇫🇷 Jour férié national', type:'ferie' },
  { day:1,  month:'Novembre', year:2025, name:'Toussaint 🕯️',          detail:'🇫🇷 Jour des défunts — cimetières ouverts', type:'ferie' },
  { day:11, month:'Novembre', year:2025, name:'Armistice 1918 🪖',      detail:'🇫🇷 Commémoration fin de la Grande Guerre', type:'ferie' },
  { day:25, month:'Décembre', year:2025, name:'Noël 🎄',               detail:'🇫🇷 Jour férié national', type:'ferie' },
  // ── 2026 ──
  // Vacances scolaires Zone C (Paris / Île-de-France)
  { day:5,  month:'Janvier',  year:2026, name:'🔔 Rentrée après Noël',          detail:'📚 Reprise des cours — Zone C Île-de-France', type:'vacances' },
  { day:21, month:'Février',  year:2026, name:'🏫 Vacances Hiver — Zone C',     detail:'📚 Île-de-France · du 21 fév au 9 mars 2026', type:'vacances' },
  { day:9,  month:'Mars',     year:2026, name:'🔔 Rentrée après Vacances Hiver', detail:'📚 Reprise des cours — Zone C Île-de-France', type:'vacances' },
  { day:25, month:'Avril',    year:2026, name:'🏫 Vacances Printemps — Zone C',  detail:'📚 Île-de-France · du 25 avr au 11 mai 2026', type:'vacances' },
  { day:11, month:'Mai',      year:2026, name:'🔔 Rentrée après Vacances Printemps', detail:'📚 Reprise des cours — Zone C Île-de-France', type:'vacances' },
  { day:4,  month:'Juillet',  year:2026, name:'☀️ Grandes Vacances — Début',    detail:'📚 Vacances d\'été · à partir du 4 juillet 2026', type:'vacances' },
  // Jours fériés 2026
  { day:1,  month:'Janvier',  year:2026, name:"Jour de l'An 🎉",        detail:'🇫🇷 Jour férié national', type:'ferie' },
  { day:6,  month:'Avril',    year:2026, name:'Lundi de Pâques 🐣',     detail:'🇫🇷 Pâques le 5 avril — férié le 6', type:'ferie' },
  { day:1,  month:'Mai',      year:2026, name:'Fête du Travail 🌹',     detail:'🇫🇷 Jour férié national', type:'ferie' },
  { day:8,  month:'Mai',      year:2026, name:'Victoire 1945 🕊️',       detail:'🇫🇷 Jour férié national', type:'ferie' },
  { day:14, month:'Mai',      year:2026, name:'Ascension ✝️',           detail:'🇫🇷 39 jours après Pâques — jour férié', type:'ferie' },
  { day:25, month:'Mai',      year:2026, name:'Lundi de Pentecôte 🕊️', detail:'🇫🇷 50 jours après Pâques — jour férié', type:'ferie' },
  { day:14, month:'Juillet',  year:2026, name:'Fête Nationale 🎆',      detail:'🇫🇷 Défilé militaire · Feux d\'artifice', type:'ferie' },
  { day:15, month:'Août',     year:2026, name:'Assomption 🙏',          detail:'🇫🇷 Jour férié national', type:'ferie' },
  { day:1,  month:'Novembre', year:2026, name:'Toussaint 🕯️',          detail:'🇫🇷 Jour des défunts', type:'ferie' },
  { day:11, month:'Novembre', year:2026, name:'Armistice 1918 🪖',      detail:'🇫🇷 Commémoration fin de la Grande Guerre', type:'ferie' },
  { day:25, month:'Décembre', year:2026, name:'Noël 🎄',               detail:'🇫🇷 Jour férié national', type:'ferie' },
  // Jours fériés 2027 (Pâques calculé : 2027-03-28)
  { day:1, month:'Janvier', year:2027, name:"Jour de l'An 🎆", detail:'🇫🇷 Jour férié national', type:'ferie' },
  { day:29, month:'Mars', year:2027, name:'Lundi de Pâques 🐣', detail:'🇫🇷 Jour férié national', type:'ferie' },
  { day:1, month:'Mai', year:2027, name:'Fête du Travail 💐', detail:'🇫🇷 Jour férié national', type:'ferie' },
  { day:8, month:'Mai', year:2027, name:'Victoire 1945 🎖️', detail:'🇫🇷 Jour férié national', type:'ferie' },
  { day:6, month:'Mai', year:2027, name:'Ascension ✝️', detail:'🇫🇷 Jour férié national', type:'ferie' },
  { day:17, month:'Mai', year:2027, name:'Lundi de Pentecôte 🕊️', detail:'🇫🇷 Jour férié national', type:'ferie' },
  { day:14, month:'Juillet', year:2027, name:'Fête Nationale 🇫🇷', detail:'🇫🇷 Jour férié national', type:'ferie' },
  { day:15, month:'Août', year:2027, name:'Assomption ⛪', detail:'🇫🇷 Jour férié national', type:'ferie' },
  { day:1, month:'Novembre', year:2027, name:'Toussaint 🕯️', detail:'🇫🇷 Jour férié national', type:'ferie' },
  { day:11, month:'Novembre', year:2027, name:'Armistice 1918 🪖', detail:'🇫🇷 Jour férié national', type:'ferie' },
  { day:25, month:'Décembre', year:2027, name:'Noël 🎄', detail:'🇫🇷 Jour férié national', type:'ferie' },
];

// Fêtes indiennes et tamoules — dates vérifiées en octobre 2026 (Drik Panchang, CalendarLabs)
const AGENDA_INDE = [
  { day:6, month:'Novembre', year:2026, name:'Dhanteras 🪙', detail:'🇮🇳 Début des 5 jours de Diwali', type:'fete' },
  { day:8, month:'Novembre', year:2026, name:'Diwali / Deepavali 🪔', detail:'🇮🇳 Fête des lumières — Lakshmi Puja', type:'fete' },
  { day:24, month:'Novembre', year:2026, name:'Karthigai Deepam 🪔', detail:'🇮🇳 Fête des lampes tamoule — Tiruvannamalai', type:'fete' },
  { day:24, month:'Novembre', year:2026, name:'Guru Nanak Jayanti 🌟', detail:'🇮🇳 Anniversaire du fondateur du sikhisme', type:'fete' },
  { day:25, month:'Décembre', year:2026, name:'Noël 🎄', detail:'🇮🇳 Jour férié en Inde', type:'ferie' },
  { day:15, month:'Janvier', year:2027, name:'Thai Pongal 🌾', detail:'🇮🇳 Fête tamoule des récoltes (Bhogi la veille, Mattu Pongal le lendemain)', type:'fete' },
  { day:22, month:'Janvier', year:2027, name:'Thaipusam 🙏', detail:'🇮🇳 Fête de Murugan — grande fête tamoule', type:'fete' },
  { day:26, month:'Janvier', year:2027, name:'Fête de la République 🇮🇳', detail:'🇮🇳 Jour férié national', type:'ferie' },
  { day:6, month:'Mars', year:2027, name:'Maha Shivaratri 🕉️', detail:'🇮🇳 Grande nuit de Shiva — jeûne et veillée', type:'fete' },
  { day:22, month:'Mars', year:2027, name:'Holi 🎨', detail:'🇮🇳 Fête des couleurs (Holika Dahan la veille au soir ; certains calendriers indiquent le 23)', type:'fete' },
  { day:7, month:'Avril', year:2027, name:'Ugadi / Gudi Padwa 🌼', detail:'🇮🇳 Nouvel an télougou, kannada et marathi', type:'fete' },
  { day:14, month:'Avril', year:2027, name:'Puthandu 🎊 — Nouvel An tamoul', detail:'🇮🇳 Premier jour du mois de Chithirai', type:'fete' },
  { day:15, month:'Avril', year:2027, name:'Ram Navami 🏹', detail:'🇮🇳 Naissance de Rama', type:'fete' },
  { day:15, month:'Août', year:2027, name:'Fête de l\'Indépendance 🇮🇳', detail:'🇮🇳 Jour férié national', type:'ferie' },
  { day:17, month:'Août', year:2027, name:'Raksha Bandhan 🧵', detail:'🇮🇳 Fête des frères et sœurs', type:'fete' },
  { day:4, month:'Septembre', year:2027, name:'Ganesh Chaturthi 🐘', detail:'🇮🇳 Fête de Ganesh — 10 jours de festivités', type:'fete' },
  { day:30, month:'Septembre', year:2027, name:'Navratri — début 💃', detail:'🇮🇳 9 nuits dédiées à la déesse Durga', type:'fete' },
  { day:2, month:'Octobre', year:2027, name:'Gandhi Jayanti 🕊️', detail:'🇮🇳 Anniversaire du Mahatma Gandhi — jour férié', type:'ferie' },
  { day:9, month:'Octobre', year:2027, name:'Dussehra / Vijayadashami ⚡', detail:'🇮🇳 Victoire du bien sur le mal', type:'fete' },
  { day:29, month:'Octobre', year:2027, name:'Diwali / Deepavali 🪔', detail:'🇮🇳 Fête des lumières — Lakshmi Puja (Dhanteras le 27)', type:'fete' },
  { day:14, month:'Novembre', year:2027, name:'Guru Nanak Jayanti 🌟', detail:'🇮🇳 Anniversaire du fondateur du sikhisme', type:'fete' },
  { day:12, month:'Décembre', year:2027, name:'Karthigai Deepam 🪔', detail:'🇮🇳 Fête des lampes tamoule', type:'fete' },
  { day:25, month:'Décembre', year:2027, name:'Noël 🎄', detail:'🇮🇳 Jour férié en Inde', type:'ferie' },
];

// Fêtes musulmanes — prévisions pour la France, à confirmer par la Grande Mosquée de Paris / le CFCM
const AGENDA_MUSULMAN = [
  { day:8, month:'Février', year:2027, name:'Début du Ramadan 🌙', detail:'☪️ Premier jour de jeûne (la veille au soir : première prière de tarawih) — Date prévisionnelle, à ±1 jour selon l\'observation de la lune', type:'fete' },
  { day:9, month:'Mars', year:2027, name:'Aïd el-Fitr 🎉', detail:'☪️ Fin du Ramadan — mardi 9 ou mercredi 10 mars selon la lune', type:'fete' },
  { day:16, month:'Mai', year:2027, name:'Aïd el-Adha (Aïd el-Kébir) 🐑', detail:'☪️ Fête du sacrifice — dimanche 16 ou lundi 17 mai selon la lune', type:'fete' },
];

const AGENDA_CIVIL = [
  { day:31, month:'Janvier', year:2026, name:"Date limite révision listes électorales", detail:'📋 Val d\'Oise — Inscription sur les listes électorales 2026', type:'admin' },
  { day:22, month:'Avril',   year:2026, name:'Déclaration d\'impôts (papier)', detail:'💰 Date limite envoi déclaration papier — Île-de-France', type:'impot' },
  { day:19, month:'Mai',     year:2026, name:'Déclaration d\'impôts en ligne (zone 1)', detail:'💰 Date limite déclaration en ligne — départements 1 à 19', type:'impot' },
  { day:26, month:'Mai',     year:2026, name:'Déclaration d\'impôts en ligne (zone 2)', detail:'💰 Date limite déclaration en ligne — départements 20 à 54', type:'impot' },
  { day:2,  month:'Juin',    year:2026, name:'Déclaration d\'impôts en ligne (zone 3)', detail:'💰 Date limite déclaration en ligne — Val d\'Oise (95) et autres', type:'impot' },
  { day:15, month:'Mars',    year:2026, name:'Élections Municipales — 1er tour', detail:'🗳️ Val d\'Oise · Apportez votre carte d\'identité', type:'election' },
  { day:22, month:'Mars',    year:2026, name:'Élections Municipales — 2ème tour', detail:'🗳️ Val d\'Oise · Si ballottage', type:'election' },
  { day:1,  month:'Avril',   year:2026, name:'Ouverture droits Pôle Emploi', detail:'📋 Vérification et renouvellement des droits CAF / France Travail', type:'admin' },
  { day:15, month:'Septembre',year:2026, name:'Rentrée scolaire Val d\'Oise', detail:'🎒 Rentrée des classes — académie de Versailles', type:'admin' },
  // Changements d'heure : dernier dimanche de mars et d'octobre (règle européenne)
  { day:25, month:'Octobre', year:2026, name:"Passage à l'heure d'hiver", detail:"⏰ Dans la nuit de samedi à dimanche : à 3h il sera 2h (on recule d'1 heure)", type:'heure' },
  { day:28, month:'Mars', year:2027, name:"Passage à l'heure d'été", detail:"⏰ Dans la nuit de samedi à dimanche : à 2h il sera 3h (on avance d'1 heure)", type:'heure' },
  { day:31, month:'Octobre', year:2027, name:"Passage à l'heure d'hiver", detail:"⏰ Dans la nuit de samedi à dimanche : à 3h il sera 2h (on recule d'1 heure)", type:'heure' },
];




/* ===================== ÉTAT ===================== */
let currentUser = null;
let currentPage = 'login';
let agendaMode = 'club';

// Pas de bureau pour le moment : tout le monde est adhérent.
// Pour réactiver un jour : const BUREAU_FONCTIONS = ['Président','Vice-Président','Secrétaire','Trésorier','Capitaine'];
const BUREAU_FONCTIONS = [];

const getUsers       = () => { try { return JSON.parse(localStorage.getItem('pvk_users')||'[]'); } catch { return []; } };
const saveUsers      = u  => localStorage.setItem('pvk_users', JSON.stringify(u));
const getCurrentUser = () => { try { return JSON.parse(localStorage.getItem('pvk_current')||'null'); } catch { return null; } };
const saveCurrentUser= u  => localStorage.setItem('pvk_current', JSON.stringify(u));

/* ===================== SAISON & COTISATION ===================== */
const SAISON_COURANTE = '2026-2027';
const SAISON_EXPIRE   = 'Sans date de fin';
const COTISATION_MOIS = 5;   // € par mois
const COTISATION_TOTALE = 30; // 6 mois × 5 €
// Cotisation sur 6 mois seulement : novembre 2026 → avril 2027.
// Reconductible si tout le monde est d'accord : il suffira d'ajouter les mois suivants ici.
const MOIS_COTISATION = ['2026-11','2026-12','2027-01','2027-02','2027-03','2027-04'];
const PERIODE_COTISATION = 'Nov. 2026 → avr. 2027 (6 mois)';
const MOIS_NOMS = ['Janv','Févr','Mars','Avr','Mai','Juin','Juil','Août','Sept','Oct','Nov','Déc'];

/* ===================== HELPERS ===================== */
const initials = (p, n) => ((p||'?')[0]+(n||'?')[0]).toUpperCase();

function getSaison(d) { return SAISON_COURANTE; }
function getExpiry(saison) { return SAISON_EXPIRE; }
function formatDateFr(iso) {
  if (!iso) return '—';
  var p = iso.split('-');
  return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : iso;
}

/* ===================== FINANCE (paiements mensuels) ===================== */
function paiementsResume(p) {
  p = p || {};
  var payes = MOIS_COTISATION.filter(function(m){ return p[m]; }).length;
  return { payes: payes, total: MOIS_COTISATION.length,
           montant: payes * COTISATION_MOIS,
           reste: (MOIS_COTISATION.length - payes) * COTISATION_MOIS };
}
// editable = true → cases à cocher (admin) ; false → lecture seule (adhérent)
function buildGrilleMois(p, userId, editable) {
  p = p || {};
  var annees = {};
  MOIS_COTISATION.forEach(function(m) {
    var y = m.split('-')[0];
    (annees[y] = annees[y] || []).push(m);
  });
  return Object.keys(annees).map(function(y) {
    return '<div class="fin-annee"><div class="fin-annee-titre">' + y + '</div><div class="fin-grille">' +
      annees[y].map(function(m) {
        var ok = !!p[m];
        var nom = MOIS_NOMS[parseInt(m.split('-')[1], 10) - 1];
        if (editable) {
          return '<label class="fin-mois' + (ok ? ' paye' : '') + '">' +
            '<input type="checkbox"' + (ok ? ' checked' : '') +
            ' onchange="adminTogglePaiement(\'' + userId + '\',\'' + m + '\',this.checked)"/>' +
            '<span>' + nom + '</span></label>';
        }
        return '<div class="fin-mois' + (ok ? ' paye' : '') + '"><span class="fin-check">' + (ok ? '✓' : '·') + '</span><span>' + nom + '</span></div>';
      }).join('') + '</div></div>';
  }).join('');
}
function buildResumeHtml(p) {
  var r = paiementsResume(p);
  return '<div class="fin-resume">' +
    '<span class="fin-pill ' + (r.payes ? 'ok' : 'du') + '">' + (r.payes ? '✓ ' : '') + r.payes + '/' + r.total + ' mois · ' + r.montant + ' €</span>' +
    (r.reste > 0 ? '<span class="fin-pill du">Reste ' + r.reste + ' €</span>' : '<span class="fin-pill ok">À jour 🎉</span>') +
    '</div>';
}
function getPaiementDate() {
  const n = new Date();
  return `${String(n.getDate()).padStart(2,'0')}/${String(n.getMonth()+1).padStart(2,'0')}/${n.getFullYear()}`;
}
// Pas de date de fin : un adhérent est actif tant que l'admin ne l'a pas désactivé
function isAbonnementActif(user) {
  return !!(user && user.abonnement && user.abonnement.statut === 'actif');
}
function daysUntilExpiry(user) { return isAbonnementActif(user) ? 99999 : -999; }
function saisonProgress(user) {
  if (!user?.abonnement) return 0;
  const sp = user.abonnement.paiement.split('/');
  const ep = user.abonnement.expire.split('/');
  const start = new Date(+sp[2], +sp[1]-1, +sp[0]);
  const end   = new Date(+ep[2], +ep[1]-1, +ep[0]);
  return Math.min(100, Math.max(0, Math.round(((new Date()-start)/(end-start))*100)));
}
function generateId() { return 'U' + String(getUsers().length + 1).padStart(6, '0'); }
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/* ===== CONTRÔLE D'ACCÈS ===== */
// Pages libres à tous les membres connectés (payants ou non)
const FREE_PAGES = ['accueil','club','agenda','actualites','adhesion','abonnement','profil','festivals','promos','carburants','voyage','rasi'];
// Pages réservées aux adhérents actifs
const MEMBER_PAGES = ['contacts','carte','membres','films','tirage','score','chat'];
// Page admin uniquement
const ADMIN_PAGES = ['admin'];

function canAccess(page) {
  if (!currentUser) return false;
  if (currentUser.role === 'admin') return true;
  if (FREE_PAGES.includes(page)) return true;
  if (MEMBER_PAGES.includes(page) && isAbonnementActif(currentUser)) return true;
  return false;
}

/* ===================== NETTOYAGE localStorage ===================== */
// Les anciennes versions gardaient des mots de passe en clair sur le téléphone : on les efface.
function nettoyerAnciennesDonnees() {
  try {
    var users = getUsers().filter(function(u){ return u.id !== 'admin'; });
    users.forEach(function(u){ delete u.password; });
    saveUsers(users);
    var cur = getCurrentUser();
    if (cur && cur.password) localStorage.removeItem('pvk_current');
  } catch(e) {}
}

/* ===================== AUTH ===================== */
function switchTab(tab) {
  document.getElementById('tabLogin').classList.toggle('active', tab==='login');
  document.getElementById('tabRegister').classList.toggle('active', tab==='register');
  document.getElementById('formLogin').classList.toggle('hidden', tab!=='login');
  document.getElementById('formRegister').classList.toggle('hidden', tab!=='register');
}

/* Identifiant de connexion : le numéro de portable.
   Firebase exige un email : on fabrique une adresse technique à partir du numéro
   (ex. 0612345678@tel.pvk-petanque.firebaseapp.com). Elle ne reçoit jamais de courrier. */
const DOMAINE_TEL = 'tel.pvk-petanque.firebaseapp.com';
function normaliserPortable(tel) {
  var d = (tel || '').replace(/\D/g, '');
  if (d.indexOf('0033') === 0) d = d.slice(4);
  if (d.indexOf('33') === 0 && d.length === 11) d = d.slice(2);
  if (d.length === 9) d = '0' + d;
  return d;
}
function identifiantVersEmailAuth(saisie) {
  saisie = (saisie || '').trim().toLowerCase();
  if (saisie.indexOf('@') >= 0) return saisie;          // compte créé avec un email (ex. admin)
  return normaliserPortable(saisie) + '@' + DOMAINE_TEL;
}
function estEmailTechnique(email) { return !!email && email.slice(-DOMAINE_TEL.length) === DOMAINE_TEL; }

function messageErreurAuth(err) {
  var c = (err && err.code) || '';
  if (c === 'auth/email-already-in-use') return 'Ce numéro de portable est déjà inscrit. Utilisez « Connexion ».';
  if (c === 'auth/invalid-email') return 'Numéro de portable ou email invalide.';
  if (c === 'auth/weak-password') return 'Mot de passe trop court (6 caractères minimum).';
  if (c === 'auth/user-not-found' || c === 'auth/wrong-password' || c === 'auth/invalid-credential' || c === 'auth/invalid-login-credentials')
    return 'Portable ou mot de passe incorrect.';
  if (c === 'auth/too-many-requests') return 'Trop de tentatives. Réessayez dans quelques minutes.';
  if (c === 'auth/network-request-failed') return 'Pas de connexion internet.';
  return 'Erreur : ' + ((err && err.message) || 'inconnue');
}

function ouvrirSession(authUser) {
  return fbLoadProfil(authUser).then(function(u) {
    currentUser = u; saveCurrentUser(u);
    var users = getUsers(), i = users.findIndex(function(x){ return x.id === u.id; });
    if (i < 0) users.push(u); else users[i] = u;
    saveUsers(users);
    enterApp();
  });
}

function doLogin(e) {
  e.preventDefault();
  if (!fbAuth) { showError('loginError', 'Service indisponible. Vérifiez votre connexion.'); return; }
  var email = identifiantVersEmailAuth(document.getElementById('loginEmail').value);
  var pass  = document.getElementById('loginPassword').value;
  showError('loginError', '⏳ Connexion en cours…');
  authEnCours = true;
  fbAuth.signInWithEmailAndPassword(email, pass)
    .then(function(cred) { return ouvrirSession(cred.user); })
    .catch(function(err) { showError('loginError', messageErreurAuth(err)); })
    .then(function() { authEnCours = false; });
}

function motDePasseOublie() {
  var saisie = document.getElementById('loginEmail').value.trim().toLowerCase();
  if (!saisie) { showError('loginError', 'Saisissez d\'abord votre portable ou email ci-dessus.'); return; }
  if (saisie.indexOf('@') < 0) {
    openModal('Mot de passe oublié', '<p>Pour un compte créé avec le numéro de portable, contactez l\'administrateur du club : il supprimera votre compte et vous pourrez vous réinscrire avec le même numéro.</p>');
    return;
  }
  var email = saisie;
  if (!fbAuth) { showError('loginError', 'Service indisponible.'); return; }
  fbAuth.sendPasswordResetEmail(email)
    .then(function() { showToast('📧 Email de réinitialisation envoyé à ' + email); })
    .catch(function(err) { showError('loginError', messageErreurAuth(err)); });
}

function doRegister(e) {
  e.preventDefault();
  const email   = document.getElementById('regEmail').value.trim().toLowerCase(); // facultatif, pour le contact
  const pass    = document.getElementById('regPassword').value;
  const prenom  = document.getElementById('regPrenom').value.trim();
  const nom     = document.getElementById('regNom').value.trim();
  const tel     = document.getElementById('regTel').value.trim();
  const fonction= 'Membre'; // la fonction (bureau) est attribuée par l'admin
  const adresse = document.getElementById('regAdresse').value.trim();
  const naissance = document.getElementById('regNaissance').value; // AAAA-MM-JJ
  // Champs obligatoires
  if (!nom || !prenom || !tel || !adresse || !naissance) {
    showError('regError', 'Merci de remplir : nom, prénom, portable, adresse et date de naissance.'); return;
  }
  if (!/^(?:\+33\s?|0)[67](?:[\s.-]?\d{2}){4}$/.test(tel)) {
    showError('regError', 'Numéro de portable invalide (ex : 06 12 34 56 78).'); return;
  }
  var dn = new Date(naissance);
  if (isNaN(dn.getTime()) || dn > new Date() || dn.getFullYear() < 1900) {
    showError('regError', 'Date de naissance invalide.'); return;
  }
  if (!fbAuth) { showError('regError', 'Service indisponible. Vérifiez votre connexion.'); return; }
  showError('regError', '⏳ Création du compte…');
  authEnCours = true;
  fbAuth.createUserWithEmailAndPassword(identifiantVersEmailAuth(tel), pass)
    .then(function(cred) {
      var profil = { id: cred.user.uid, email: email || '', prenom: prenom, nom: nom, tel: tel, naissance: naissance,
                     fonction: fonction || 'Membre', adresse: adresse, inscritLe: getPaiementDate() };
      return fbSaveProfil(profil).then(function() { return ouvrirSession(cred.user); });
    })
    .then(function() { showToast('✅ Compte créé ! L\'administrateur va valider votre adhésion.'); })
    .catch(function(err) { showError('regError', messageErreurAuth(err)); })
    .then(function() { authEnCours = false; });
}

function logout() {
  currentUser = null; localStorage.removeItem('pvk_current');
  if (fbAuth) fbAuth.signOut().catch(function(){});
  document.getElementById('app').classList.add('hidden');
  document.getElementById('page-login').classList.remove('hidden');
  document.getElementById('loginEmail').value = '';
  document.getElementById('loginPassword').value = '';
  closeSidebar();
}

function showError(id, msg) {
  const el = document.getElementById(id);
  el.textContent = msg; el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 4000);
}

/* ===================== APP SHELL ===================== */
/* ===================== 📈 CONNEXIONS PAR JOUR ===================== */
// stats/<AAAA-MM-JJ>/<uid> = { nom, n (ouvertures de l'appli ce jour-là), ts } — chacun écrit sa ligne, seul l'admin lit.
// Une « ouverture » = l'appli ouverte ou ramenée au premier plan après au moins 30 min.
function noterVisite() {
  if (!db || !currentUser) return;
  let der = 0; try { der = +localStorage.getItem('pvk_visite') || 0; } catch (e) {}
  if (Date.now() - der < 30 * 60000) return;
  try { localStorage.setItem('pvk_visite', String(Date.now())); } catch (e) {}
  const ref = db.ref('stats/' + dateISO(new Date()) + '/' + currentUser.id);
  ref.once('value').then(function(s) {
    const v = s.val() || {};
    return ref.update({ nom: nomCourt(currentUser), n: (+v.n || 0) + 1, ts: Date.now() });
  }).catch(function(){});
}
let visiteEcoute = false;
function suivreVisites() {
  noterVisite();
  if (!visiteEcoute) { visiteEcoute = true; document.addEventListener('visibilitychange', function() { if (!document.hidden) noterVisite(); }); }
}

// Rubriques utilisées : stats/<jour>/<uid>/pages/<page> = nombre de fois (envoyé quelques secondes après)
const RUBRIQUES = { club:['🤝','Club'], classement:['🏆','Podium'], agenda:['📅','Agenda'], actualites:['📰','Actus'], membres:['👥','Membres'],
  profil:['👤','Profil'], chat:['💬','Chat'], score:['🔴','Score'], promos:['🛒','Promos'], tirage:['🎲','Tirage'], films:['🎬','Films'],
  carburants:['⛽','Essence'], voyage:['✈️','Voyage'], rasi:['🔮','ராசி'], festivals:['🎉','Festivals'], contacts:['📞','Contacts'],
  carte:['🪪','Carte'], abonnement:['💶','Cotisation'], adhesion:['📝','Adhésion'] };
let pagesEnvoi = null;
function noterRubrique(page) {
  if (!db || !currentUser || !RUBRIQUES[page]) return;
  const jour = dateISO(new Date()), cle = 'pvk_rub_' + jour;
  let c = {}; try { c = JSON.parse(localStorage.getItem(cle) || '{}'); } catch (e) {}
  c[page] = (c[page] || 0) + 1;
  try { localStorage.setItem(cle, JSON.stringify(c)); } catch (e) {}
  clearTimeout(pagesEnvoi);
  pagesEnvoi = setTimeout(function() {
    db.ref('stats/' + jour + '/' + currentUser.id).update({ nom: nomCourt(currentUser), pages: c, ts: Date.now() }).catch(function(){});
  }, 4000);
}

function renderStatsConnexions() {
  const c = document.getElementById('statsConnexions'); if (!c || !db) return;
  const jours = []; for (let i = 13; i >= 0; i--) { const x = new Date(); x.setDate(x.getDate() - i); jours.push(dateISO(x)); }
  db.ref('stats').once('value').then(function(s) {
    const tout = s.val() || {}, moi = currentUser.id;
    const parJour = jours.map(j => {
      const l = Object.keys(tout[j] || {}).filter(u => u !== moi).map(u => tout[j][u]);
      return { j: j, membres: l.length, ouv: l.reduce((t, v) => t + (+v.n || 0), 0), noms: l.sort((a, b) => (b.ts || 0) - (a.ts || 0)) };
    });
    const auj = parJour[parJour.length - 1], max = Math.max(1, ...parJour.map(p => p.membres));
    const sem = parJour.slice(-7), moy = Math.round(sem.reduce((t, p) => t + p.membres, 0) / 7 * 10) / 10;
    const uniques = new Set(); jours.slice(-7).forEach(j => Object.keys(tout[j] || {}).forEach(u => { if (u !== moi) uniques.add(u); }));
    const jc = j => { const x = new Date(j + 'T12:00:00'); return ['D','L','M','M','J','V','S'][x.getDay()] + '<br/>' + x.getDate(); };
    c.innerHTML = `<div class="cx-chiffres">
        <div><span>${auj.membres}</span>membres aujourd'hui</div>
        <div><span>${auj.ouv}</span>ouvertures aujourd'hui</div>
        <div><span>${uniques.size}</span>membres sur 7 jours</div>
      </div>
      <div class="cx-graph">${parJour.map(p => `<div class="cx-col${p.j === auj.j ? ' auj' : ''}" title="${p.membres} membres · ${p.ouv} ouvertures"><div class="cx-b"><b>${p.membres || ''}</b><i style="height:${Math.round(p.membres / max * 85)}%"></i></div><small>${jc(p.j)}</small></div>`).join('')}</div>
      <p class="cx-note">Membres différents par jour, sur 14 jours · moyenne 7 jours : ${String(moy).replace('.', ',')} / jour · vos propres connexions ne sont pas comptées</p>
      ${rubriquesHtml(tout, jours.slice(-7), moi)}
      ${auj.noms.length ? `<div class="cx-noms"><b>Aujourd'hui :</b> ${auj.noms.map(v => `${escapeHtml(v.nom || '')}${+v.n > 1 ? ` <small>×${v.n}</small>` : ''}`).join(', ')}</div>` : ''}`;
    // Ménage : on garde 90 jours
    const lim = new Date(); lim.setDate(lim.getDate() - 90); const l = dateISO(lim), maj = {};
    Object.keys(tout).forEach(j => { if (j < l) maj['stats/' + j] = null; });
    if (Object.keys(maj).length) db.ref().update(maj).catch(function(){});
  }).catch(function() { c.innerHTML = '<p class="vide">Statistiques indisponibles (règles Firebase « stats » à publier ?).</p>'; });
}

function rubriquesHtml(tout, jours, moi) {
  const t = {};
  jours.forEach(j => Object.keys(tout[j] || {}).forEach(u => {
    if (u === moi) return;
    const p = (tout[j][u] || {}).pages || {};
    Object.keys(p).forEach(k => { if (!RUBRIQUES[k]) return; const x = t[k] || (t[k] = { vues: 0, membres: new Set() }); x.vues += +p[k] || 0; x.membres.add(u); });
  }));
  const l = Object.keys(t).map(k => ({ k: k, vues: t[k].vues, membres: t[k].membres.size })).sort((a, b) => b.membres - a.membres || b.vues - a.vues);
  if (!l.length) return '<p class="cx-note mt-8">Rubriques utilisées : pas encore de données.</p>';
  const max = Math.max(...l.map(x => x.membres));
  return `<div class="section-title mt-16 mb-8">Rubriques les plus utilisées · 7 jours</div>` + l.map(x =>
    `<div class="cx-rub"><span class="cx-rub-nom">${RUBRIQUES[x.k][0]} ${RUBRIQUES[x.k][1]}</span>
      <span class="cx-rub-barre"><i style="width:${Math.round(x.membres / max * 100)}%"></i></span>
      <span class="cx-rub-val">${x.membres} memb. · ${x.vues}×</span></div>`).join('');
}

function enterApp() {
  document.getElementById('page-login').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');
  updateSidebar();
  chargerAlias(function() { if (currentPage === 'accueil') renderPresence(); });
  showPage('accueil');
  suivreVisites();
}

function updateSidebar() {
  if (!currentUser) return;
  document.getElementById('sidebarAvatar').textContent = initials(currentUser.prenom, currentUser.nom);
  document.getElementById('sidebarName').textContent   = `${currentUser.prenom} ${currentUser.nom}`;
  const actif = isAbonnementActif(currentUser);
  document.getElementById('sidebarRole').textContent   = currentUser.role==='admin' ? '⚙️ Administrateur' : actif ? '✅ Adhérent' : '⚠️ Non-payant';
  document.getElementById('adminMenuItem').classList.toggle('hidden', currentUser.role!=='admin');
  // Bascule « Vue membre » (réservée aux vrais admins)
  const vueMembre = !!currentUser.estAdmin && currentUser.role !== 'admin';
  document.getElementById('vueMembreItem').classList.toggle('hidden', !currentUser.estAdmin);
  document.getElementById('vueMembreLabel').textContent = vueMembre ? 'Revenir en vue admin' : 'Vue membre';
  document.getElementById('vueMembreIcon').textContent  = vueMembre ? '⚙️' : '👁️';
  document.getElementById('bandeauVueMembre').classList.toggle('hidden', !vueMembre);
}

// L'admin voit l'appli exactement comme un membre (sans les outils admin), puis revient
function basculerVueMembre() {
  if (!currentUser || !currentUser.estAdmin) return;
  currentUser.role = currentUser.role === 'admin' ? 'membre' : 'admin';
  updateSidebar();
  closeSidebar();
  showPage('accueil');
  showToast(currentUser.role === 'admin' ? '⚙️ Retour en vue admin' : '👁️ Vue membre : vous voyez l\'appli comme un adhérent');
}

function nav(page) { showPage(page); closeSidebar(); }

function showPage(page) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  const el = document.getElementById(`page-${page}`);
  if (el) el.classList.add('active');
  const navMap = { accueil:'navAccueil', club:'navClub', classement:'navClassement', agenda:'navAgenda', actualites:'navActus', membres:'navMembres', profil:'navProfil' };
  if (navMap[page]) document.getElementById(navMap[page])?.classList.add('active');
  if (currentPage === 'chat' && page !== 'chat') { arreterChat(); if (chatEdition) annulerModifMessage(); }
  currentPage = page;
  if (page !== 'login') { renderPage(page); noterRubrique(page); }
  window.scrollTo(0,0);
}

function renderPage(page) {
  switch(page) {
    case 'accueil':    renderAccueil(); break;
    case 'club':       renderClub(); break;
    case 'actualites': renderActualites(); break;
    case 'agenda':     renderAgenda(); break;
    case 'contacts':   break;
    case 'adhesion':   break;
    case 'carte':      renderCarte(); break;
    case 'abonnement': renderAbonnement(); break;
    case 'membres':    renderMembres(); break;
    case 'profil':     renderProfil(); break;
    case 'films':      renderFilms(); break;
    case 'carburants': renderCarburants(); break;
    case 'voyage':     initVols(); break;
    case 'rasi':       renderRasi(); break;
    case 'tirage':     renderTirage(); break;
    case 'score':      renderScore(); break;
    case 'classement': renderClassement(); break;
    case 'chat':       renderChat(); break;
    case 'festivals':  renderFestivals(); break;
    case 'admin':      renderAdmin(); break;
  }
}

/* ===================== ACCUEIL ===================== */
function renderAccueil() {
  if (!currentUser) return;
  document.getElementById('welcomeName').textContent = `Bonjour, ${currentUser.prenom} !`;
  const isAdmin = currentUser.role === 'admin';
  document.getElementById('counterSimple').classList.toggle('hidden', isAdmin);
  document.getElementById('counterAdmin').classList.toggle('hidden', !isAdmin);
  if (isAdmin) {
    const users  = getUsers();
    const actifs = users.filter(u => isAbonnementActif(u));
    const majCompteurs = function(h) {
      document.getElementById('cntTotalA').textContent  = users.length + h;
      document.getElementById('cntActifs').textContent  = actifs.length + h;
      document.getElementById('cntExpires').textContent = users.length - actifs.length;
    };
    majCompteurs(nbHorsAppli); lireNbHorsAppli().then(majCompteurs);
  } else {
    document.getElementById('cntTotal').textContent = '—';
    if (isAbonnementActif(currentUser)) {
      Promise.all([fbListP('annuaire'), lireNbHorsAppli()]).then(function(r) {
        if (r[0]) document.getElementById('cntTotal').textContent = r[0].filter(m => m.actif).length + r[1];
      });
    }
  }
  // Statut perso
  const actif = isAbonnementActif(currentUser);
  const sc = document.getElementById('statusCard');
  sc.className = `status-card${actif?'':' expired'}`;
  document.getElementById('statusIcon').textContent = actif ? '✅' : '❌';
  document.getElementById('statusVal').textContent  = actif ? 'Actif' : 'Inactif';
  document.getElementById('statusExpiry').textContent = actif ? 'Adhésion sans date de fin' : 'En attente de validation par l\'administrateur';
  renderPresence();
  appliquerFete();
  majBadges();
  renderLive();
  nettoyerMatchs();
  renderKural();
  renderMeteo();
  renderChange();
  renderOr();
  nettoyerPresences();
  // Aperçu actualités
  const preview = document.getElementById('newsPreview');
  preview.innerHTML = '<p class="vide">⏳ Chargement…</p>';
  chargerNews(function(list) {
    preview.innerHTML = list === null ? '<p class="vide">Actualités indisponibles.</p>'
      : list.length ? list.slice(0,2).map(n => buildNewsCard(n, true)).join('')
      : '<p class="vide">Aucune actualité pour le moment.</p>';
  });
}

/* ===================== CLUB ===================== */
function renderClub() {
  renderCaisseMembres();
  const c = document.getElementById('bureauList');
  const carte = document.getElementById('bureauCard');
  carte.classList.add('hidden');   // la carte « Le Bureau » n'apparaît que s'il y a des membres du bureau
  if (!canAccess('membres')) { c.innerHTML = ''; return; }
  c.innerHTML = '<p class="vide">⏳ Chargement…</p>';
  fbList('annuaire', function(list) {
    if (list === null) { c.innerHTML = '<p class="vide">Bureau indisponible.</p>'; return; }
    const bureau = list.filter(u => u.actif && BUREAU_FONCTIONS.includes(u.fonction||''))
      .sort((a,b) => BUREAU_FONCTIONS.indexOf(a.fonction) - BUREAU_FONCTIONS.indexOf(b.fonction));
    c.innerHTML = bureau.map(u => `
      <div class="membre-card" style="cursor:default">
        <div class="membre-avatar gold">${initials(u.prenom,u.nom)}</div>
        <div class="membre-info">
          <div class="membre-name">${escapeHtml(u.prenom)} ${escapeHtml(u.nom)}</div>
          <span class="membre-fonction bureau">${escapeHtml(u.fonction)}</span>
          ${u.tel?`<div class="membre-row"><span>📞</span><a href="tel:${escapeHtml(u.tel)}" class="link-red">Appeler</a></div>`:''}
        </div>
      </div>`).join('');
    carte.classList.toggle('hidden', !bureau.length);
  });
}

/* ===================== ACTUALITÉS (Firebase, gérées par l'admin) ===================== */
const NEWS_TYPES = { info:'Info', annonce:'Annonce', tournoi:'Tournoi', urgent:'Urgent' };

function chargerNews(callback) {
  fbList('news', function(list) {
    genererActusAuto(function(auto) {
      if (list === null && !auto.length) { callback(null); return; }
      callback((list || []).concat(auto).sort((a,b) => (b.ts||0) - (a.ts||0)));
    });
  });
}

/* ----- Actualités générées automatiquement à partir des données de l'appli ----- */
function fbListP(path) { return new Promise(function(res) { fbList(path, res); }); }
function quandFr(dt) {
  const auj = new Date(); auj.setHours(0,0,0,0);
  const j = Math.round((new Date(dt).setHours(0,0,0,0) - auj) / 864e5);
  const txt = dt.toLocaleDateString('fr-FR', { weekday:'long', day:'numeric', month:'long' });
  return j === 0 ? 'Aujourd\'hui (' + txt + ')' : j === 1 ? 'Demain (' + txt + ')' : txt.charAt(0).toUpperCase() + txt.slice(1);
}
function dateCourteFr(ts) { return new Date(ts).toLocaleDateString('fr-FR', { day:'numeric', month:'long', year:'numeric' }); }

function genererActusAuto(callback) {
  try {
    const now = Date.now();
    const auj = new Date(); auj.setHours(0,0,0,0);
    const dans7 = new Date(auj); dans7.setDate(dans7.getDate() + 7);
    const adherent = currentUser && (currentUser.role === 'admin' || isAbonnementActif(currentUser));
    Promise.all([fbListP('films'), fbListP('agenda'), adherent ? fbListP('annuaire') : Promise.resolve(null)])
      .then(function(r) {
        const films = r[0] || [], agenda = r[1] || [], annuaire = r[2];
        const out = [];
        // 🎬 Films publiés ces 14 derniers jours (et toujours à l'affiche)
        films.forEach(function(f) {
          if (!f.ts || now - f.ts > 14 * 864e5 || (f.jusquau && f.jusquau < dateISO(auj))) return;
          const cines = Array.isArray(f.cinemas) ? f.cinemas : [];
          out.push({ id: 'auto-film-' + f.id, auto: true, type: 'annonce', badge: '🎬 Cinéma', ts: f.ts, date: dateCourteFr(f.ts),
            title: 'Nouveau film à l\'affiche : ' + (f.titre || ''),
            body: (LANGUES_FILMS[f.langue] ? 'Film ' + LANGUES_FILMS[f.langue].toLowerCase() + '. ' : '') +
                  (cines.length ? 'À voir à : ' + cines.join(', ') + '. ' : '') + 'Séances et réservation dans la rubrique Films.' });
        });
        // 📅 Événements du club dans les 7 prochains jours
        agenda.forEach(function(e) {
          const dt = new Date((e.date || '') + 'T12:00:00');
          if (isNaN(dt) || dt < auj || dt >= dans7) return;
          out.push({ id: 'auto-club-' + e.id, auto: true, type: 'tournoi', badge: '📅 Cette semaine au club',
            ts: now - (dt - auj) / 864e5 * 60000, date: dateCourteFr(now),
            title: e.name || 'Événement du club', body: quandFr(dt) + (e.detail ? ' — ' + e.detail : '') });
        });
        // 🔔 Rappels : jours fériés, changement d'heure, démarches (7 prochains jours)
        AGENDA_FRANCE_COMPLET.forEach(function(ev) {
          if (!['ferie','admin','election','impot','heure'].includes(ev.type)) return;
          const dt = dateEvenement(ev);
          if (dt < auj || dt >= dans7) return;
          out.push({ id: 'auto-fr-' + ev.year + ev.month + ev.day + ev.type, auto: true, type: 'info', badge: '🔔 Rappel',
            ts: now - 1000 - (dt - auj) / 864e5 * 60000, date: dateCourteFr(now),
            title: ev.name, body: quandFr(dt) + ' — ' + ev.detail });
        });
        // 👋 Nouveaux adhérents validés ces 30 derniers jours
        if (annuaire) {
          const nouveaux = annuaire.filter(function(u) {
            if (!u.actif || !u.inscritLe) return false;
            const p = String(u.inscritLe).split('/');
            const d = new Date(+p[2], +p[1]-1, +p[0]);
            return !isNaN(d) && (auj - d) / 864e5 <= 30;
          });
          if (nouveaux.length) {
            const noms = nouveaux.map(u => (u.prenom || '') + ' ' + (u.nom || '')).join(', ');
            out.push({ id: 'auto-bienvenue', auto: true, type: 'info', badge: '👋 Bienvenue', ts: now - 500, date: dateCourteFr(now),
              title: nouveaux.length === 1 ? 'Bienvenue à ' + noms + ' !' : 'Bienvenue à nos ' + nouveaux.length + ' nouveaux adhérents !',
              body: (nouveaux.length === 1 ? 'Un nouveau membre nous a rejoints ce mois-ci.' : 'Ils nous ont rejoints ce mois-ci : ' + noms + '.') + ' Bonne partie à tous !' });
          }
        }
        callback(out);
      })
      .catch(function() { callback([]); });
  } catch (e) { callback([]); }
}
function buildNewsCard(n, apercu) {
  const type = NEWS_TYPES[n.type] ? n.type : 'info';
  const body = escapeHtml(n.body || '');
  const badge = n.auto && n.badge ? escapeHtml(n.badge) : NEWS_TYPES[type];
  const isAdmin = currentUser && currentUser.role === 'admin';
  return `<div class="news-card"${apercu?' style="margin-bottom:10px"':''}>
    <div class="news-accent"></div>
    <span class="news-badge ${type}">${badge}</span>
    <div class="news-title">${escapeHtml(n.title || '')}</div>
    <div class="news-body">${apercu && body.length > 110 ? body.substring(0,110) + '…' : body.replace(/\n/g,'<br/>')}</div>
    <div class="news-date">📅 ${escapeHtml(n.date || '')}</div>
    ${!apercu && isAdmin && !n.auto ? `<button class="admin-btn del mt-8" onclick="adminSupprimerNews('${n.id}')">🗑️ Supprimer</button>` : ''}
  </div>`;
}
function renderActualites() {
  marquerVu('news');
  const isAdmin = currentUser && currentUser.role === 'admin';
  document.getElementById('newsAdminForm').classList.toggle('hidden', !isAdmin);
  const c = document.getElementById('newsContainer');
  c.innerHTML = '<p class="vide">⏳ Chargement…</p>';
  chargerNews(function(list) {
    c.innerHTML = list === null ? '<p class="vide">Actualités indisponibles (connexion ?).</p>'
      : list.length ? list.map(n => buildNewsCard(n, false)).join('')
      : '<p class="vide">Aucune actualité pour le moment.</p>';
  });
}
function adminPublierNews() {
  if (!currentUser || currentUser.role !== 'admin' || !db) return;
  const title = document.getElementById('newsTitre').value.trim();
  const body  = document.getElementById('newsTexte').value.trim();
  const type  = document.getElementById('newsType').value;
  if (!title || !body) { showToast('⚠️ Titre et texte obligatoires'); return; }
  const now = new Date();
  db.ref('news').push({ title: title.slice(0,150), body: body.slice(0,2000), type: type, ts: now.getTime(),
                        date: now.toLocaleDateString('fr-FR', { day:'numeric', month:'long', year:'numeric' }) })
    .then(function() {
      document.getElementById('newsTitre').value = ''; document.getElementById('newsTexte').value = '';
      showToast('✅ Actualité publiée'); renderActualites();
    })
    .catch(function() { showToast('⚠️ Publication impossible'); });
}
function adminSupprimerNews(id) {
  if (!confirm('Supprimer cette actualité ?')) return;
  db.ref('news/' + id).remove().then(function(){ showToast('🗑️ Actualité supprimée'); renderActualites(); })
    .catch(function(){ showToast('⚠️ Suppression impossible'); });
}

/* ===================== AGENDA ===================== */
const MOIS_LONGS = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
const AGENDA_FRANCE_COMPLET = [...AGENDA_FRANCE, ...AGENDA_CIVIL, ...AGENDA_MUSULMAN];   // les grandes fêtes musulmanes sont dans l'onglet France
function dateEvenement(ev) { return new Date(ev.year, MOIS_LONGS.indexOf(ev.month), ev.day); }
function aVenir(list) {
  const auj = new Date(); auj.setHours(0,0,0,0);
  return list.filter(ev => dateEvenement(ev) >= auj).sort((a,b) => dateEvenement(a) - dateEvenement(b));
}

function switchAgenda(mode) {
  agendaMode = mode;
  const ids = { club:'tabAgendaClub', france:'tabAgendaFr', inde:'tabAgendaInde' };
  Object.keys(ids).forEach(m => {
    document.getElementById(ids[m])?.classList.toggle('active', m === mode);
  });
  renderAgenda();
}

// Anniversaires : on ne garde que le jour et le mois (MM-JJ), jamais l'année ni l'âge
function jourAnniv(naissance) {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(naissance || ''));
  return m ? m[1] + '-' + m[2] : '';
}
function anniversairesAVenir(annuaire) {
  const auj = new Date(); auj.setHours(0,0,0,0);
  const evs = [];
  (annuaire || []).filter(u => u.actif && /^\d{2}-\d{2}$/.test(u.anniv || '')).forEach(u => {
    const mo = +u.anniv.slice(0,2) - 1, jo = +u.anniv.slice(3,5);
    let an = auj.getFullYear();
    let dt = new Date(an, mo, jo);
    if (dt < auj) { an++; dt = new Date(an, mo, jo); }
    if (dt.getMonth() !== mo) dt = new Date(an, mo, 28);   // 29 février les années non bissextiles
    if (dt - auj > 31 * 864e5) return;   // seulement le mois à venir, pour ne pas encombrer l'agenda
    const nom = (u.prenom || '') + (u.nom ? ' ' + u.nom.charAt(0).toUpperCase() + '.' : '');
    const cAuj = dt.getTime() === auj.getTime();
    evs.push({ id: 'anniv-' + u.id, day: dt.getDate(), month: MOIS_LONGS[dt.getMonth()], year: dt.getFullYear(),
               name: '🎂 Anniversaire ' + (/^[aeiouyéèêàâîôûh]/i.test(nom.trim()) ? "d'" : 'de ') + nom.trim(), detail: cAuj ? "C'est aujourd'hui ! Souhaitez-lui un bon anniversaire 🎉" : 'Pensez à lui souhaiter !',
               type: 'anniv', anniv: true });
  });
  return evs;
}

function renderAgenda() {
  if (agendaMode === 'club') marquerVu('agenda');
  const isAdmin = currentUser && currentUser.role === 'admin';
  document.getElementById('agendaAdminForm').classList.toggle('hidden', !(isAdmin && agendaMode === 'club'));
  const c = document.getElementById('agendaContainer');
  if (agendaMode !== 'club') {
    afficherAgenda(aVenir(agendaMode === 'inde' ? AGENDA_INDE : AGENDA_FRANCE_COMPLET), false);
    return;
  }
  c.innerHTML = '<p class="vide">⏳ Chargement…</p>';
  Promise.all([fbListP('agenda'), fbListP('annuaire')]).then(function(r) {
    const list = r[0];
    if (list === null) { c.innerHTML = '<p class="vide">Agenda indisponible (connexion ?).</p>'; return; }
    const evs = list.map(e => {
      const p = (e.date || '').split('-');
      return { id: e.id, day: +p[2], month: MOIS_LONGS[+p[1]-1], year: +p[0],
               name: e.name || '', detail: e.detail || '', type: e.type || 'special' };
    }).filter(e => e.month).concat(anniversairesAVenir(r[1]));
    afficherAgenda(aVenir(evs), isAdmin);
  });
}

function afficherAgenda(data, avecSuppression) {
  const typeLabel = { heure:'Changement d\'heure', fete:'Fête', tournoi:'Tournoi', special:'Événement', ferie:'Jour Férié', vacances:'Vacances 🏫', admin:'Démarche', impot:'Fiscal', election:'Élection', entrainement:'Entraînement', reunion:'Réunion', anniv:'Anniversaire' };
  let lastMonth = '';
  document.getElementById('agendaContainer').innerHTML = data.length ? data.map(ev => {
    let h = '';
    const m = ev.month + ev.year;
    if (m !== lastMonth) { lastMonth = m; h = `<div class="cal-month">${ev.month} ${ev.year}</div>`; }
    return `${h}<div class="cal-event">
      <div class="cal-date"><div class="cal-day">${ev.day}</div><div class="cal-mo">${ev.month.substring(0,3)}</div></div>
      <div class="cal-info"><div class="cal-name">${escapeHtml(ev.name)}</div><div class="cal-detail">${escapeHtml(ev.detail)}</div>
        ${avecSuppression && !ev.anniv ? `<button class="admin-btn del mt-8" onclick="adminSupprimerEvenement('${ev.id}')">🗑️ Supprimer</button>` : ''}</div>
      <span class="cal-type ${ev.type}">${typeLabel[ev.type]||ev.type}</span>
    </div>`;
  }).join('') : '<p class="vide">Aucun événement à venir.</p>';
}

function adminAjouterEvenement() {
  if (!currentUser || currentUser.role !== 'admin' || !db) return;
  const date   = document.getElementById('evDate').value;
  const name   = document.getElementById('evTitre').value.trim();
  const detail = document.getElementById('evDetail').value.trim();
  const type   = document.getElementById('evType').value;
  if (!date || !name) { showToast('⚠️ Date et titre obligatoires'); return; }
  db.ref('agenda').push({ date: date, name: name.slice(0,120), detail: detail.slice(0,300), type: type, ts: Date.now() })
    .then(function() {
      ['evDate','evTitre','evDetail'].forEach(id => document.getElementById(id).value = '');
      showToast('✅ Événement ajouté'); renderAgenda();
    })
    .catch(function() { showToast('⚠️ Ajout impossible'); });
}
function adminSupprimerEvenement(id) {
  if (!confirm('Supprimer cet événement ?')) return;
  db.ref('agenda/' + id).remove().then(function(){ showToast('🗑️ Événement supprimé'); renderAgenda(); })
    .catch(function(){ showToast('⚠️ Suppression impossible'); });
}

/* ===================== FILMS (tamouls & hindis) ===================== */
// Les fiches films viennent de TMDB (gratuit) ; l'admin choisit les cinémas et colle le lien des séances.
const TMDB_IMG = 'https://image.tmdb.org/t/p/w342';
const TMDB_IMG_PETIT = 'https://image.tmdb.org/t/p/w185';
const LANGUES_FILMS = { ta:'Tamoul', hi:'Hindi', te:'Télougou', ml:'Malayalam', kn:'Kannada' };
let tmdbCle = null, tmdbResultats = [], filmSelection = null, cinemasListe = [];

function dateISO(d) {
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}
function lienSur(url) { return /^https?:\/\/[^\s"'<>]+$/i.test(url || '') ? url : ''; }

function chargerConfigFilms(callback) {
  if (!db) { callback(); return; }
  Promise.all([db.ref('config/tmdb').once('value'), db.ref('config/cinemas').once('value')])
    .then(function(r) {
      tmdbCle = r[0].val() || null;
      cinemasListe = [];
      r[1].forEach(function(c) { cinemasListe.push(String(c.val())); });
      cinemasListe.sort((a,b) => a.localeCompare(b));
      callback();
    })
    .catch(function() { callback(); });
}

function renderFilms() {
  const ok = canAccess('films');
  document.getElementById('filmsAccessMsg').classList.toggle('hidden', ok);
  const c = document.getElementById('filmsContainer');
  if (!ok) { c.innerHTML = ''; document.getElementById('filmsAdmin').classList.add('hidden'); return; }
  const isAdmin = currentUser && currentUser.role === 'admin';
  document.getElementById('filmsAdmin').classList.toggle('hidden', !isAdmin);
  if (isAdmin) chargerConfigFilms(majOutilsFilms);
  c.innerHTML = '<p class="vide">⏳ Chargement…</p>';
  fbList('films', function(list) {
    if (list === null) { c.innerHTML = '<p class="vide">Films indisponibles (connexion ?).</p>'; return; }
    const auj = dateISO(new Date());
    list = list.filter(f => !f.jusquau || f.jusquau >= auj).sort((a,b) => (b.ts||0) - (a.ts||0));
    c.innerHTML = list.length ? list.map(f => buildFilmCard(f, isAdmin)).join('')
      : '<p class="vide">Aucun film à l\'affiche pour le moment.</p>';
  });
}

function buildFilmCard(f, isAdmin) {
  const lien = lienSur(f.lien);
  const cinemas = Array.isArray(f.cinemas) ? f.cinemas : [];
  const resume = escapeHtml(f.resume || '');
  return `<div class="film-card">
    ${f.affiche ? `<img class="film-affiche" src="${TMDB_IMG + escapeHtml(f.affiche)}" alt="" loading="lazy" onerror="this.style.display='none'"/>` : '<div class="film-affiche film-affiche-vide">🎬</div>'}
    <div class="film-infos">
      <span class="film-langue">${escapeHtml(LANGUES_FILMS[f.langue] || f.langue || '')}</span>
      <div class="film-titre">${escapeHtml(f.titre || '')}</div>
      ${f.titreOriginal && f.titreOriginal !== f.titre ? `<div class="film-meta">${escapeHtml(f.titreOriginal)}</div>` : ''}
      <div class="film-meta">${f.sortie ? 'Sortie : ' + formatDateFr(f.sortie) : ''}${f.jusquau ? ' · à l\'affiche jusqu\'au ' + formatDateFr(f.jusquau) : ''}</div>
      ${resume ? `<div class="film-resume">${resume.length > 220 ? resume.slice(0,220) + '…' : resume}</div>` : ''}
      ${cinemas.length ? `<div class="film-cinemas">${cinemas.map(x => '📍 ' + escapeHtml(x)).join('<br/>')}</div>` : ''}
      ${lien ? `<a class="btn-primary film-btn" href="${escapeHtml(lien)}" target="_blank" rel="noopener">🎟️ Séances & réservation</a>` : ''}
      ${isAdmin ? `<button class="admin-btn del mt-8" onclick="adminSupprimerFilm('${f.id}')">🗑️ Retirer</button>` : ''}
    </div>
  </div>`;
}

function majOutilsFilms() {
  document.getElementById('tmdbConfig').classList.toggle('hidden', !!tmdbCle);
  document.getElementById('tmdbOutils').classList.toggle('hidden', !tmdbCle);
}
function afficherConfigTmdb() {
  document.getElementById('tmdbConfig').classList.remove('hidden');
  document.getElementById('tmdbOutils').classList.add('hidden');
}

// Appel TMDB : accepte la « clé d'API » (v3) ou le « jeton d'accès en lecture » (v4, commence par eyJ)
function tmdb(chemin, params, cle) {
  cle = cle || tmdbCle;
  const u = new URL('https://api.themoviedb.org/3' + chemin);
  const opts = {};
  if (cle.indexOf('eyJ') === 0) opts.headers = { Authorization: 'Bearer ' + cle };
  else u.searchParams.set('api_key', cle);
  u.searchParams.set('language', 'fr-FR');
  Object.keys(params || {}).forEach(k => u.searchParams.set(k, params[k]));
  return fetch(u.toString(), opts).then(r => { if (!r.ok) throw new Error('TMDB ' + r.status); return r.json(); });
}

function adminEnregistrerCleTmdb() {
  const cle = document.getElementById('tmdbKeyInput').value.trim();
  if (!cle) { showToast('⚠️ Collez la clé TMDB'); return; }
  showToast('⏳ Vérification de la clé…');
  tmdb('/configuration', {}, cle)
    .then(() => db.ref('config/tmdb').set(cle))
    .then(() => { tmdbCle = cle; document.getElementById('tmdbKeyInput').value = ''; majOutilsFilms(); showToast('✅ Clé TMDB enregistrée'); })
    .catch(() => showToast('⚠️ Clé refusée par TMDB. Vérifiez-la.'));
}

function chercherFilmsDuMoment() {
  if (!tmdbCle) return;
  const zone = document.getElementById('tmdbResultats');
  zone.innerHTML = '<p class="vide">⏳ Recherche…</p>';
  const debut = new Date(); debut.setDate(debut.getDate() - 60);
  const fin = new Date(); fin.setDate(fin.getDate() + 30);
  Promise.all(['ta','hi'].map(lang => tmdb('/discover/movie', {
      with_original_language: lang, sort_by: 'popularity.desc',
      'primary_release_date.gte': dateISO(debut), 'primary_release_date.lte': dateISO(fin) })))
    .then(res => {
      const films = [].concat(res[0].results || [], res[1].results || [])
        .sort((a,b) => (b.popularity||0) - (a.popularity||0)).slice(0, 24);
      afficherResultatsTmdb(films);
    })
    .catch(() => { zone.innerHTML = '<p class="vide">⚠️ TMDB ne répond pas (clé ou connexion).</p>'; });
}
function chercherFilmTitre() {
  const q = document.getElementById('tmdbRecherche').value.trim();
  if (!q || !tmdbCle) return;
  const zone = document.getElementById('tmdbResultats');
  zone.innerHTML = '<p class="vide">⏳ Recherche…</p>';
  tmdb('/search/movie', { query: q })
    .then(r => afficherResultatsTmdb((r.results || []).slice(0, 24)))
    .catch(() => { zone.innerHTML = '<p class="vide">⚠️ TMDB ne répond pas (clé ou connexion).</p>'; });
}
function afficherResultatsTmdb(films) {
  tmdbResultats = films;
  document.getElementById('tmdbResultats').innerHTML = films.length ? films.map((f, i) => `
    <div class="tmdb-item" onclick="choisirFilm(${i})">
      ${f.poster_path ? `<img src="${TMDB_IMG_PETIT + f.poster_path}" alt="" loading="lazy"/>` : '<div class="tmdb-sans">🎬</div>'}
      <div class="tmdb-titre">${escapeHtml(f.title || f.original_title || '')}</div>
      <div class="tmdb-sous">${escapeHtml(LANGUES_FILMS[f.original_language] || f.original_language || '')}${f.release_date ? ' · ' + formatDateFr(f.release_date) : ''}</div>
    </div>`).join('') : '<p class="vide">Aucun film trouvé.</p>';
}

function choisirFilm(i) {
  const f = tmdbResultats[i]; if (!f) return;
  filmSelection = { tmdbId: f.id, titre: f.title || f.original_title || '', titreOriginal: f.original_title || '',
                    langue: f.original_language || '', affiche: f.poster_path || '', resume: f.overview || '', sortie: f.release_date || '' };
  document.getElementById('filmChoisi').innerHTML = buildFilmCard(filmSelection, false);
  const jusq = new Date(); jusq.setDate(jusq.getDate() + 28);
  document.getElementById('filmJusquau').value = dateISO(jusq);
  document.getElementById('filmLien').value = '';
  renderChoixCinemas([]);
  document.getElementById('tmdbOutils').classList.add('hidden');
  document.getElementById('filmForm').classList.remove('hidden');
}
function renderChoixCinemas(coches) {
  document.getElementById('cinemasChoix').innerHTML = cinemasListe.length ? cinemasListe.map((c, i) => `
    <label class="cine-choix"><input type="checkbox" value="${i}"${coches.includes(c) ? ' checked' : ''}/> ${escapeHtml(c)}</label>`).join('')
    : '<p class="pf-note">Aucun cinéma enregistré : ajoutez-en un ci-dessous.</p>';
}
function cinemasCoches() {
  return Array.from(document.querySelectorAll('#cinemasChoix input:checked')).map(x => cinemasListe[+x.value]);
}
function adminAjouterCinema() {
  const champ = document.getElementById('nouveauCinema');
  const nom = champ.value.trim();
  if (!nom) { showToast('✏️ Tapez d\'abord le nom du cinéma dans le champ'); champ.focus(); return; }
  const coches = cinemasCoches();
  const fin = function(msg) {
    champ.value = '';
    renderChoixCinemas(coches.concat([nom]));
    document.getElementById('cinemasChoix').scrollIntoView({ behavior: 'smooth', block: 'center' });
    showToast(msg);
  };
  if (cinemasListe.includes(nom)) { fin('✅ « ' + nom + ' » coché'); return; }
  if (!db) { showToast('⚠️ Pas de connexion à la base'); return; }
  db.ref('config/cinemas').push(nom.slice(0,100)).then(function() {
    cinemasListe.push(nom); cinemasListe.sort((a,b) => a.localeCompare(b));
    fin('✅ Cinéma ajouté et coché');
  }).catch(function(e) {
    console.warn('cinéma:', e);
    const refus = /permission/i.test((e && (e.code || e.message)) || '');
    showToast(refus ? '⚠️ Refusé par Firebase : collez les dernières règles (films / config)' : '⚠️ Ajout impossible : ' + ((e && e.message) || 'erreur'));
  });
}
function annulerFilm() {
  filmSelection = null;
  document.getElementById('filmForm').classList.add('hidden');
  document.getElementById('tmdbOutils').classList.remove('hidden');
}
function adminPublierFilm() {
  if (!filmSelection || !currentUser || currentUser.role !== 'admin') return;
  const lien = document.getElementById('filmLien').value.trim();
  if (lien && !lienSur(lien)) { showToast('⚠️ Le lien doit commencer par https://'); return; }
  const cinemas = cinemasCoches();
  if (!cinemas.length) { showToast('⚠️ Cochez au moins un cinéma'); return; }
  const film = Object.assign({}, filmSelection, { cinemas: cinemas, lien: lien,
                 jusquau: document.getElementById('filmJusquau').value || '', ts: Date.now() });
  db.ref('films').push(film).then(() => {
    showToast('✅ Film publié'); annulerFilm();
    document.getElementById('tmdbResultats').innerHTML = '';
    renderFilms();
  }).catch(() => showToast('⚠️ Publication impossible'));
}
function adminSupprimerFilm(id) {
  if (!confirm('Retirer ce film de l\'affiche ?')) return;
  db.ref('films/' + id).remove().then(() => { showToast('🗑️ Film retiré'); renderFilms(); })
    .catch(() => showToast('⚠️ Suppression impossible'));
}

/* ===================== FESTIVALS (Inde / Sri Lanka) ===================== */
const PAYS_FESTIVAL = { inde:'🇮🇳 Inde', srilanka:'🇱🇰 Sri Lanka', both:'🇮🇳 🇱🇰 Inde & Sri Lanka' };

function renderFestivals() {
  const isAdmin = currentUser && currentUser.role === 'admin';
  document.getElementById('festAdminForm').classList.toggle('hidden', !isAdmin);
  const c = document.getElementById('festContainer');
  c.innerHTML = '<p class="vide">⏳ Chargement…</p>';
  fbList('festivals', function(list) {
    if (list === null) { c.innerHTML = '<p class="vide">Événements indisponibles (connexion ?).</p>'; return; }
    const auj = dateISO(new Date());
    list = list.filter(f => (f.fin || f.debut || '') >= auj).sort((a,b) => (a.debut||'').localeCompare(b.debut||''));
    c.innerHTML = list.length ? list.map(f => buildFestCard(f, isAdmin)).join('')
      : '<p class="vide">Aucun événement annoncé pour le moment.</p>';
  });
  // Fêtes automatiques (clé Google stockée dans config/gcal)
  const fc = document.getElementById('fetesContainer');
  fc.innerHTML = '<p class="vide">⏳ Chargement…</p>';
  db.ref('config/gcal').once('value').then(function(s) {
    const cle = s.val();
    document.getElementById('gcalConfig').classList.toggle('hidden', !(isAdmin && !cle));
    if (!cle) { fc.innerHTML = '<p class="vide">' + (isAdmin ? 'Ajoutez la clé Google ci-dessus pour afficher les fêtes automatiquement.' : 'Bientôt disponible.') + '</p>'; return; }
    chargerFetes(cle, afficherFetes);
  }).catch(function() { fc.innerHTML = '<p class="vide">Fêtes indisponibles.</p>'; });
}
// Fêtes officielles automatiques : calendriers publics Google (Inde, Sri Lanka)
const CALENDRIERS_FETES = [
  { pays: 'inde',     ids: ['fr.indian#holiday@group.v.calendar.google.com', 'en.indian#holiday@group.v.calendar.google.com'] },
  { pays: 'srilanka', ids: ['fr.lk#holiday@group.v.calendar.google.com',     'en.lk#holiday@group.v.calendar.google.com'] }
];
let fetesCache = null, fetesToutes = false;

function lireCalendrier(cle, ids, debut, fin) {
  if (!ids.length) return Promise.resolve([]);
  const u = new URL('https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(ids[0]) + '/events');
  u.searchParams.set('key', cle); u.searchParams.set('timeMin', debut.toISOString()); u.searchParams.set('timeMax', fin.toISOString());
  u.searchParams.set('singleEvents', 'true'); u.searchParams.set('orderBy', 'startTime'); u.searchParams.set('maxResults', '250');
  return fetch(u.toString()).then(r => { if (!r.ok) throw new Error('GCAL ' + r.status); return r.json(); })
    .then(j => j.items || [])
    .catch(e => ids.length > 1 ? lireCalendrier(cle, ids.slice(1), debut, fin) : Promise.reject(e));  // repli en anglais
}

function chargerFetes(cle, callback) {
  if (fetesCache) { callback(fetesCache); return; }
  const debut = new Date(); debut.setHours(0,0,0,0);
  const fin = new Date(debut); fin.setFullYear(fin.getFullYear() + 1);
  Promise.all(CALENDRIERS_FETES.map(c => lireCalendrier(cle, c.ids, debut, fin).then(items => items.map(ev => {
      const d = (ev.start && (ev.start.date || (ev.start.dateTime || '').slice(0,10))) || '';
      let f = (ev.end && ev.end.date) || '';
      if (f) { const x = new Date(f + 'T12:00:00'); x.setDate(x.getDate() - 1); f = dateISO(x); }   // fin exclusive chez Google
      return { titre: ev.summary || '', pays: c.pays, debut: d, fin: f > d ? f : '', auto: true };
    })).catch(() => null)))
    .then(res => {
      if (res.every(r => r === null)) { callback(null); return; }
      // Fusion : même fête le même jour en Inde et au Sri Lanka → une seule carte « Inde & Sri Lanka »
      const map = {};
      [].concat(...res.filter(Boolean)).forEach(f => {
        const t = f.titre.toLowerCase();
        const theme = /deepavali|diwali|d[ée]pavali/.test(t) ? 'deepavali' : /pongal/.test(t) ? 'pongal'
                    : /new year|nouvel an/.test(t) ? 'nouvelan' : /vesak|buddha/.test(t) ? 'vesak'
                    : /maha ?shivaratri/.test(t) ? 'shivaratri' : t.replace(/[^a-zà-ÿ]/g, '');
        const k = f.debut + '|' + theme;
        if (map[k] && map[k].pays !== f.pays) map[k].pays = 'both'; else if (!map[k]) map[k] = f;
      });
      fetesCache = Object.values(map).filter(f => f.debut).sort((a,b) => a.debut.localeCompare(b.debut));
      callback(fetesCache);
    });
}

function afficherFetes(liste) {
  const c = document.getElementById('fetesContainer');
  if (liste === null) { c.innerHTML = '<p class="vide">Fêtes indisponibles pour le moment.</p>'; return; }
  const limite = new Date(); limite.setDate(limite.getDate() + 120);
  const visibles = fetesToutes ? liste : liste.filter(f => f.debut <= dateISO(limite));
  c.innerHTML = (visibles.length ? visibles.map(f => buildFestCard(f, false)).join('') : '<p class="vide">Aucune fête dans les 4 prochains mois.</p>')
    + (!fetesToutes && visibles.length < liste.length ? `<button class="btn-outline btn-full" onclick="fetesToutes=true;afficherFetes(fetesCache)">Voir toute l'année (${liste.length} fêtes)</button>` : '');
}

function adminEnregistrerCleAgenda() {
  const cle = document.getElementById('gcalKeyInput').value.trim();
  if (!cle) { showToast('⚠️ Collez la clé Google'); return; }
  showToast('⏳ Vérification de la clé…');
  const d = new Date(), f = new Date(); f.setMonth(f.getMonth() + 1);
  lireCalendrier(cle, CALENDRIERS_FETES[0].ids, d, f)
    .then(() => db.ref('config/gcal').set(cle))
    .then(() => { document.getElementById('gcalKeyInput').value = ''; fetesCache = null; showToast('✅ Clé Google enregistrée'); renderFestivals(); })
    .catch(() => showToast('⚠️ Clé refusée par Google. Vérifiez l\'API Calendar et les restrictions.'));
}


function buildFestCard(f, isAdmin) {
  const lien = lienSur(f.lien);
  const d = (f.debut || '').split('-');
  const jour = d.length === 3 ? +d[2] : '';
  const mois = d.length === 3 ? MOIS_LONGS[+d[1]-1].substring(0,3) : '';
  const dates = f.fin && f.fin !== f.debut ? 'Du ' + formatDateFr(f.debut) + ' au ' + formatDateFr(f.fin) : 'Le ' + formatDateFr(f.debut);
  const auj = dateISO(new Date());
  const enCours = f.debut <= auj && (f.fin || f.debut) >= auj;
  return `<div class="fest-card">
    <div class="cal-date"><div class="cal-day">${jour}</div><div class="cal-mo">${mois}</div></div>
    <div class="fest-infos">
      <span class="fest-pays">${PAYS_FESTIVAL[f.pays] || PAYS_FESTIVAL.inde}</span>${f.auto ? ' <span class="fest-auto">Fête</span>' : ''}${enCours ? ' <span class="fest-encours">En ce moment</span>' : ''}
      <div class="fest-titre">${escapeHtml(f.titre || '')}</div>
      <div class="fest-ligne">📅 ${dates}${f.horaires ? ' · ' + escapeHtml(f.horaires) : ''}</div>
      ${f.lieu ? `<div class="fest-ligne">📍 ${escapeHtml(f.lieu)}</div>` : ''}
      ${f.description ? `<div class="fest-desc">${escapeHtml(f.description)}</div>` : ''}
      ${lien ? `<a class="btn-primary film-btn" href="${escapeHtml(lien)}" target="_blank" rel="noopener">🔗 Plus d'infos</a>` : ''}
      ${isAdmin ? `<button class="admin-btn del mt-8" onclick="adminSupprimerFestival('${f.id}')">🗑️ Supprimer</button>` : ''}
    </div>
  </div>`;
}

function adminAjouterFestival() {
  if (!currentUser || currentUser.role !== 'admin' || !db) return;
  const v = id => document.getElementById(id).value.trim();
  const f = { titre: v('festTitre'), pays: v('festPays'), debut: v('festDebut'), fin: v('festFin'),
              horaires: v('festHoraires'), lieu: v('festLieu'), lien: v('festLien'), description: v('festDesc') };
  if (!f.titre || !f.debut) { showToast('⚠️ Nom du festival et date de début obligatoires'); return; }
  if (f.fin && f.fin < f.debut) { showToast('⚠️ La date de fin est avant la date de début'); return; }
  if (f.lien && !lienSur(f.lien)) { showToast('⚠️ Le lien doit commencer par https://'); return; }
  f.titre = f.titre.slice(0,150); f.lieu = f.lieu.slice(0,200); f.description = f.description.slice(0,600);
  f.horaires = f.horaires.slice(0,80); f.ts = Date.now();
  db.ref('festivals').push(f).then(function() {
    ['festTitre','festDebut','festFin','festHoraires','festLieu','festLien','festDesc'].forEach(id => document.getElementById(id).value = '');
    showToast('✅ Festival ajouté'); renderFestivals();
  }).catch(function(e) {
    showToast(/permission/i.test((e && (e.code || e.message)) || '') ? '⚠️ Refusé par Firebase : collez les dernières règles (festivals)' : '⚠️ Ajout impossible');
  });
}
function adminSupprimerFestival(id) {
  if (!confirm('Supprimer ce festival ?')) return;
  db.ref('festivals/' + id).remove().then(() => { showToast('🗑️ Festival supprimé'); renderFestivals(); })
    .catch(() => showToast('⚠️ Suppression impossible'));
}

/* ===================== TIRAGE DES ÉQUIPES ===================== */
// 1) nombre d'équipes  2) poste de chaque présent (1 tireur par équipe)  3) tirage au hasard
const POSTES = [ { id:'tireur', nom:'Tireur' }, { id:'demi', nom:'Demi' }, { id:'pointeur', nom:'Pointeur' } ];
let tirNbEquipes = 4;
let tirJoueurs = [];      // { id, nom, poste: null|'tireur'|'demi'|'pointeur', invite }
let tirEquipes = null;

function melanger(liste) {
  const a = liste.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function renderTirage() {
  const ok = canAccess('tirage');
  document.getElementById('tirageAccessMsg').classList.toggle('hidden', ok);
  document.getElementById('tirageContent').classList.toggle('hidden', !ok);
  if (!ok) return;
  afficherNbEquipes();
  afficherJoueursTirage();
  // Liste des adhérents (on garde les postes déjà choisis et les invités)
  fbList('annuaire', function(list) {
    if (list === null) return;
    const anciens = {}; tirJoueurs.forEach(j => anciens[j.id] = j);
    const membres = list.filter(u => u.actif && (u.prenom || u.nom))
      .map(u => ({ id: u.id, nom: ((u.prenom || '') + ' ' + (u.nom || '')).trim(), poste: anciens[u.id] ? anciens[u.id].poste : null, invite: false }))
      .sort((a,b) => a.nom.localeCompare(b.nom));
    tirJoueurs = membres.concat(tirJoueurs.filter(j => j.invite));
    afficherJoueursTirage();
    // Ceux qui ont dit « Je viens ce soir » passent en tête de liste
    chargerPresences(function(p) {
      if (!p) return;
      tirJoueurs.forEach(j => j.vient = !!p[j.id]);
      tirJoueurs.sort((a,b) => (b.vient ? 1 : 0) - (a.vient ? 1 : 0) || (a.invite ? 1 : 0) - (b.invite ? 1 : 0) || a.nom.localeCompare(b.nom));
      afficherJoueursTirage();
    });
  });
}

function afficherNbEquipes() {
  document.getElementById('tirNb').innerHTML = [2,4,6,8].map(n =>
    `<button class="tir-choix${n === tirNbEquipes ? ' actif' : ''}" aria-pressed="${n === tirNbEquipes}" onclick="tirageNbEquipes(${n})">${n} équipes</button>`).join('');
}
function tirageNbEquipes(n) { tirNbEquipes = n; tirEquipes = null; afficherNbEquipes(); afficherCompteurTirage(); document.getElementById('tirResultat').innerHTML = ''; }

function afficherJoueursTirage() {
  const c = document.getElementById('tirJoueurs');
  c.innerHTML = tirJoueurs.length ? tirJoueurs.map((j, i) => `
    <div class="tir-joueur${j.poste ? ' present' : ''}">
      <div class="tir-nom">${escapeHtml(aff(j.nom))}${j.invite ? ' <span class="tir-invite">invité</span>' : ''}${j.vient ? ' <span class="tir-vient">✋ vient ce soir</span>' : ''}</div>
      <div class="tir-postes">
        ${POSTES.map(p => `<button class="tir-poste ${p.id}${j.poste === p.id ? ' actif' : ''}" aria-pressed="${j.poste === p.id}" onclick="tirageChoisirPoste(${i}, '${p.id}')">${p.nom}</button>`).join('')}
      </div>
    </div>`).join('') : '<p class="vide">⏳ Chargement des adhérents…</p>';
  afficherCompteurTirage();
}
function afficherCompteurTirage() {
  const nb = id => tirJoueurs.filter(j => j.poste === id).length;
  const t = nb('tireur');
  document.getElementById('tirCompteur').innerHTML =
    `<span class="${t === tirNbEquipes ? 'ok' : 'ko'}">Tireurs ${t} / ${tirNbEquipes}</span>` +
    `<span>Demis ${nb('demi')}</span><span>Pointeurs ${nb('pointeur')}</span>`;
}
function tirageChoisirPoste(i, poste) {
  const j = tirJoueurs[i]; if (!j) return;
  j.poste = j.poste === poste ? null : poste;   // toucher à nouveau = absent
  tirEquipes = null;
  afficherJoueursTirage();
}
function tirageAjouterInvite() {
  const champ = document.getElementById('tirInvite');
  const nom = champ.value.trim().slice(0, 40);
  if (!nom) { showToast('✏️ Tapez le prénom de l\'invité'); return; }
  tirJoueurs.push({ id: 'inv' + Date.now(), nom: nom, poste: null, invite: true });
  champ.value = '';
  afficherJoueursTirage();
}
function tirageEffacer() {
  tirJoueurs = tirJoueurs.filter(j => !j.invite);
  tirJoueurs.forEach(j => j.poste = null);
  tirEquipes = null;
  document.getElementById('tirResultat').innerHTML = '';
  afficherJoueursTirage();
}

function tirageLancer() {
  const n = tirNbEquipes;
  const tireurs = tirJoueurs.filter(j => j.poste === 'tireur');
  if (tireurs.length !== n) {
    showToast(`⚠️ Il faut exactement ${n} tireurs (un par équipe) : vous en avez ${tireurs.length}`); return;
  }
  const equipes = melanger(tireurs).map(t => ({ tireur: t, demis: [], pointeurs: [] }));
  // Répartition équilibrée : chaque joueur va dans une des équipes qui en ont le moins
  ['demi', 'pointeur'].forEach(function(poste) {
    const cle = poste === 'demi' ? 'demis' : 'pointeurs';
    melanger(tirJoueurs.filter(j => j.poste === poste)).forEach(function(joueur) {
      const taille = e => 1 + e.demis.length + e.pointeurs.length;
      const min = Math.min(...equipes.map(e => e[cle].length));
      let candidates = equipes.filter(e => e[cle].length === min);
      const minTaille = Math.min(...candidates.map(taille));
      candidates = candidates.filter(e => taille(e) === minTaille);
      candidates[Math.floor(Math.random() * candidates.length)][cle].push(joueur);
    });
  });
  // Les équipes qui jouent ensemble (1 contre 2, 3 contre 4…) ont le même nombre de joueurs quand c'est possible
  const taille = e => 1 + e.demis.length + e.pointeurs.length;
  equipes.sort((a, b) => taille(b) - taille(a));
  tirEquipes = equipes;
  afficherResultatTirage();
}

function texteTirage() {
  const d = new Date().toLocaleDateString('fr-FR', { weekday:'long', day:'numeric', month:'long' });
  return '🎲 Tirage PVK — ' + d + '\n\n' + tirEquipes.map((e, i) =>
    'Équipe ' + (i + 1) + ' : Tireur ' + aff(e.tireur.nom) +
    (e.demis.length ? ' · Demi ' + e.demis.map(j => aff(j.nom)).join(', ') : '') +
    (e.pointeurs.length ? ' · Pointeur ' + e.pointeurs.map(j => aff(j.nom)).join(', ') : '')).join('\n');
}
function afficherResultatTirage() {
  if (!tirEquipes) return;
  const tailles = tirEquipes.map(e => 1 + e.demis.length + e.pointeurs.length);
  const inegal = Math.max(...tailles) !== Math.min(...tailles);
  const ligne = (label, liste, cls) => liste.length ? `<div class="tir-ligne"><span class="tir-poste ${cls} actif">${label}</span><span>${liste.map(j => escapeHtml(aff(j.nom))).join(', ')}</span></div>` : '';
  document.getElementById('tirResultat').innerHTML =
    `<div class="section-title">Résultat du tirage</div>` +
    (inegal ? '<p class="pf-note mb-8">Le nombre de joueurs ne tombe pas juste : certaines équipes ont un joueur de plus.</p>' : '') +
    `<div class="tir-grille">` + tirEquipes.map((e, i) => (i % 2 === 0 && i + 1 < tirEquipes.length ? `<div class="tir-match">⚔️ Partie ${i / 2 + 1} : Équipe ${i + 1} contre Équipe ${i + 2} · ${tailles[i]} contre ${tailles[i + 1]}</div>` : '') + `
      <div class="card tir-equipe">
        <div class="tir-titre">Équipe ${i + 1}</div>
        ${ligne('Tireur', [e.tireur], 'tireur')}${ligne('Demi', e.demis, 'demi')}${ligne('Pointeur', e.pointeurs, 'pointeur')}
      </div>`).join('') + `</div>
    <div class="tir-actions">
      <button class="btn-primary btn-full" onclick="scoreDepuisTirage()">🔴 Score en direct</button>
      <button class="btn-outline btn-full" onclick="tirageLancer()">🔁 Refaire le tirage</button>
      <a class="btn-primary btn-full tir-wa" href="https://wa.me/?text=${encodeURIComponent(texteTirage())}" target="_blank" rel="noopener">📤 Partager sur WhatsApp</a>
    </div>`;
  document.getElementById('tirResultat').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ===================== MÉTÉO À OSNY (Open-Meteo, gratuit, sans clé) ===================== */
const METEO_URL = 'https://api.open-meteo.com/v1/forecast?latitude=49.0617&longitude=2.0631'
  + '&current=temperature_2m,weather_code,wind_speed_10m'
  + '&hourly=precipitation_probability,temperature_2m,weather_code'
  + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset'
  + '&timezone=Europe%2FParis&forecast_days=4';
// Codes météo WMO → libellé + pictogramme
function meteoCode(c) {
  if (c === 0) return ['Ensoleillé', '☀️'];
  if (c <= 2) return ['Éclaircies', '🌤️'];
  if (c === 3) return ['Couvert', '☁️'];
  if (c === 45 || c === 48) return ['Brouillard', '🌫️'];
  if (c >= 51 && c <= 57) return ['Bruine', '🌦️'];
  if (c >= 61 && c <= 67) return ['Pluie', '🌧️'];
  if (c >= 71 && c <= 77) return ['Neige', '🌨️'];
  if (c >= 80 && c <= 82) return ['Averses', '🌦️'];
  if (c === 85 || c === 86) return ['Averses de neige', '🌨️'];
  if (c >= 95) return ['Orage', '⛈️'];
  return ['—', '🌡️'];
}
let meteoCache = null, meteoCacheTs = 0;

function chargerMeteo(callback) {
  if (meteoCache && Date.now() - meteoCacheTs < 30 * 60000) { callback(meteoCache); return; }   // 30 min
  fetch(METEO_URL).then(r => { if (!r.ok) throw new Error('meteo ' + r.status); return r.json(); })
    .then(j => { meteoCache = j; meteoCacheTs = Date.now(); callback(j); })
    .catch(() => callback(null));
}

// Avis pour la soirée (17h–21h) : aujourd'hui, ou demain s'il est déjà plus de 21h
function avisSoiree(j) {
  const maintenant = new Date();
  const jour = new Date(maintenant);
  if (maintenant.getHours() >= 21) jour.setDate(jour.getDate() + 1);
  const iso = dateISO(jour);
  const h = j.hourly || {};
  const idx = (h.time || []).map((t, i) => [t, i]).filter(([t]) => t.slice(0, 10) === iso && +t.slice(11, 13) >= 17 && +t.slice(11, 13) <= 21).map(([, i]) => i);
  if (!idx.length) return null;
  const pluie = Math.max(...idx.map(i => h.precipitation_probability ? (h.precipitation_probability[i] || 0) : 0));
  const temp = Math.round(idx.reduce((s, i) => s + (h.temperature_2m[i] || 0), 0) / idx.length);
  const quand = jour.getDate() === maintenant.getDate() ? 'ce soir' : 'demain soir';
  if (pluie >= 60) return { cls: 'ko', txt: `☔ Pluie probable ${quand} (${pluie} %) — environ ${temp}°C` };
  if (pluie >= 30) return { cls: 'moyen', txt: `🌦️ Averses possibles ${quand} (${pluie} %) — environ ${temp}°C` };
  return { cls: 'ok', txt: `✅ Temps sec ${quand} : bonne partie ! — environ ${temp}°C` };
}

function renderMeteo() {
  const c = document.getElementById('meteoContenu');
  if (!c) return;
  c.innerHTML = '<p class="vide">⏳ Chargement de la météo…</p>';
  chargerMeteo(function(j) {
    if (!j || !j.current) { c.innerHTML = '<p class="vide">Météo indisponible pour le moment.</p>'; return; }
    const [lib, ico] = meteoCode(j.current.weather_code);
    const avis = avisSoiree(j);
    const d = j.daily || {};
    const jours = (d.time || []).slice(1, 4).map((t, k) => {
      const i = k + 1;
      const [l, ic] = meteoCode(d.weather_code[i]);
      const nom = new Date(t + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'short' });
      return `<div class="meteo-jour"><div class="meteo-jnom">${nom}</div><div class="meteo-jico" title="${l}">${ic}</div>
        <div class="meteo-jtemp">${Math.round(d.temperature_2m_min[i])}° / ${Math.round(d.temperature_2m_max[i])}°</div>
        <div class="meteo-jpluie">💧 ${d.precipitation_probability_max ? d.precipitation_probability_max[i] : 0} %</div></div>`;
    }).join('');
    c.innerHTML = `
      <div class="meteo-actuel">
        <div class="meteo-ico">${ico}</div>
        <div><div class="meteo-temp">${Math.round(j.current.temperature_2m)}°C</div>
          <div class="meteo-lib">${lib} · vent ${Math.round(j.current.wind_speed_10m)} km/h</div></div>
      </div>
      ${avis ? `<div class="meteo-avis ${avis.cls}">${avis.txt}</div>` : ''}
      <div class="meteo-jours">${jours}</div>`;
  });
}

/* ===================== COURS DE L'EURO (Frankfurter / BCE, gratuit, sans clé) ===================== */
const DEVISES = [
  { code:'INR', nom:'Roupie indienne',   drapeau:'🇮🇳', sym:'₹',   dec:2 },
  { code:'USD', nom:'Dollar américain',  drapeau:'🇺🇸', sym:'$',   dec:4 },
  { code:'GBP', nom:'Livre sterling',    drapeau:'🇬🇧', sym:'£',   dec:4 },
  { code:'CHF', nom:'Franc suisse',      drapeau:'🇨🇭', sym:'CHF', dec:4 },
  { code:'CAD', nom:'Dollar canadien',   drapeau:'🇨🇦', sym:'CA$', dec:4 }
];
let changeCache = null, changeCacheTs = 0, changeMontant = 1;

function chargerChange(callback) {
  if (changeCache && Date.now() - changeCacheTs < 60 * 60000) { callback(changeCache); return; }   // 1 h
  const debut = new Date(); debut.setDate(debut.getDate() - 10);
  const sym = DEVISES.map(d => d.code).join(',');
  const urls = [
    'https://api.frankfurter.dev/v1/' + dateISO(debut) + '..?base=EUR&symbols=' + sym,
    'https://api.frankfurter.app/' + dateISO(debut) + '..?from=EUR&to=' + sym
  ];
  const essai = i => {
    if (i >= urls.length) { callback(null); return; }
    fetch(urls[i]).then(r => { if (!r.ok) throw new Error('change ' + r.status); return r.json(); })
      .then(j => {
        const dates = Object.keys(j.rates || {}).sort();
        if (!dates.length) throw new Error('vide');
        const der = dates[dates.length - 1], avant = dates.length > 1 ? dates[dates.length - 2] : null;
        changeCache = { date: der, taux: j.rates[der], prec: avant ? j.rates[avant] : null };
        changeCacheTs = Date.now(); callback(changeCache);
      })
      .catch(() => essai(i + 1));
  };
  essai(0);
}

function fmtNombre(n, dec) { return n.toLocaleString('fr-FR', { minimumFractionDigits: dec, maximumFractionDigits: dec }); }

function renderChange() {
  const c = document.getElementById('changeContenu');
  if (!c) return;
  c.innerHTML = '<p class="vide">⏳ Chargement des cours…</p>';
  chargerChange(function(x) {
    if (!x) { c.innerHTML = '<p class="vide">Cours indisponibles pour le moment.</p>'; return; }
    c.innerHTML = `
      <div class="change-conv">Pour <input type="number" id="changeMontant" min="0" step="any" inputmode="decimal" value="${changeMontant}" oninput="majChange()"/> €</div>
      <div id="changeLignes"></div>`;
    majChange();
    document.getElementById('changeSource').textContent = 'Taux de référence BCE du ' + formatDateFr(x.date) + ' · Frankfurter';
  });
}

function majChange() {
  const x = changeCache, el = document.getElementById('changeLignes');
  if (!x || !el) return;
  const v = parseFloat(String(document.getElementById('changeMontant').value).replace(',', '.'));
  changeMontant = isNaN(v) || v < 0 ? 0 : v;
  el.innerHTML = DEVISES.filter(d => x.taux[d.code]).map(d => {
    const t = x.taux[d.code], p = x.prec ? x.prec[d.code] : null;
    const fl = !p || t === p ? '<span class="change-eg">=</span>' : t > p ? '<span class="change-up">▲</span>' : '<span class="change-down">▼</span>';
    return `<div class="change-ligne"><span class="change-drap">${d.drapeau}</span>
      <span class="change-nom">${d.nom}</span>
      <span class="change-val">${fmtNombre(t * changeMontant, changeMontant >= 10 ? 2 : d.dec)} ${d.sym}</span>${fl}</div>`;
  }).join('');
}

/* ===================== CARBURANTS (données officielles, gratuites, sans clé) ===================== */
const CARBU_API = 'https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/records';
let carbuChoix = 'gazole';
const carbuCache = {};

function chargerCarburant(f, callback) {
  const c = carbuCache[f];
  if (c && Date.now() - c.ts < 15 * 60000) { callback(c.liste); return; }
  const champs = ['adresse','ville','cp',f + '_prix',f + '_maj'];
  const avecId = 'select=' + encodeURIComponent(['id'].concat(champs).join(',')) + '&order_by=' + f + '_prix&limit=50';
  const sansId = 'select=' + encodeURIComponent(champs.join(',')) + '&order_by=' + f + '_prix&limit=50';
  // Cergy (95000, 95800) et Osny (95520) ; on essaie d'abord avec l'identifiant de la station (pour retrouver son nom)
  const essais = [avecId, sansId].flatMap(base => [
    base + '&where=' + encodeURIComponent('(cp="95000" or cp="95800" or cp="95520") and ' + f + '_prix is not null'),
    base + '&where=' + encodeURIComponent('code_departement="95" and ' + f + '_prix is not null'),
    base + '&refine=' + encodeURIComponent('code_departement:95')
  ]);
  const essai = i => {
    if (i >= essais.length) { callback(null); return; }
    fetch(CARBU_API + '?' + essais[i]).then(r => { if (!r.ok) throw new Error('carbu ' + r.status); return r.json(); })
      .then(j => {
        const limite = Date.now() - 8 * 86400000;   // on ignore les prix de plus de 8 jours
        const recents = (j.results || []).filter(x => x[f + '_prix'] && ['95000','95800','95520'].includes(String(x.cp || ''))
            && (!x[f + '_maj'] || new Date(x[f + '_maj']).getTime() >= limite));
        // Le code postal 95000 est partagé avec Pontoise : on garde Cergy et Osny par leur nom quand il est connu
        const parNom = recents.filter(x => /cergy|osny/i.test(String(x.ville || '')));
        const liste = (parNom.length >= 3 ? parNom : recents)
          .sort((a, b) => (+a[f + '_prix']) - (+b[f + '_prix']))
          .slice(0, 5).map(x => ({ id: x.id != null ? String(x.id) : '', adresse: x.adresse || '', ville: x.ville || '', cp: x.cp || '', prix: +x[f + '_prix'], maj: x[f + '_maj'] || '' }));
        if (!j.results) throw new Error('vide');
        carbuCache[f] = { ts: Date.now(), liste: liste }; callback(liste);
      })
      .catch(() => essai(i + 1));
  };
  essai(0);
}

// Les données officielles ne contiennent pas le nom des stations : on le cherche dans OpenStreetMap,
// où chaque station porte l'identifiant officiel (ref:FR:prix-carburants). Gardé 7 jours sur le téléphone.
let nomsStations = null;
function chargerNomsStations(callback) {
  if (nomsStations) { callback(nomsStations); return; }
  try { const c = JSON.parse(localStorage.getItem('pvk_noms_stations') || 'null'); if (c && Date.now() - c.ts < 7 * 86400000) { nomsStations = c.noms; callback(nomsStations); return; } } catch (e) {}
  const q = '[out:json][timeout:20];nwr["amenity"="fuel"]["ref:FR:prix-carburants"](48.99,1.96,49.09,2.14);out tags;';
  fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
    .then(r => { if (!r.ok) throw new Error('osm ' + r.status); return r.json(); })
    .then(j => {
      const noms = {};
      (j.elements || []).forEach(e => { const t = e.tags || {}; const n = t.brand || t.name || t.operator; if (n) String(t['ref:FR:prix-carburants']).split(';').forEach(id => { noms[id.trim()] = n; }); });
      nomsStations = noms;
      try { localStorage.setItem('pvk_noms_stations', JSON.stringify({ ts: Date.now(), noms: noms })); } catch (e) {}
      callback(noms);
    })
    .catch(() => callback({}));
}
// Noms connus des stations de Cergy et Osny, retrouvés à partir de l'adresse (si OpenStreetMap n'a pas le nom)
const STATIONS_CONNUES = [
  [/hayettes/i, 'E.Leclerc'],
  [/poirier charles gu[eé]rin|oseraie/i, 'Auchan'],
  [/jules c[eé]sar/i, 'Total (Garage Rousseau)'],
  [/champ pourri/i, 'Esso'],
  [/(boulevard|bd|blvd)\.?\s+d.?\s?osny/i, 'Esso'],
  [/grouettes|hautil/i, 'Esso']
];
function nomParAdresse(adr) { const t = STATIONS_CONNUES.find(x => x[0].test(String(adr || ''))); return t ? t[1] : ''; }
function villeJolie(v) { v = String(v || '').toLowerCase(); return v.replace(/(^|[\s-])\S/g, c => c.toUpperCase()); }

function choisirCarburant(f) { carbuChoix = f; renderCarburants(); }

function majDepuis(iso) {
  if (!iso) return '';
  const h = Math.floor((Date.now() - new Date(iso).getTime()) / 3600000);
  if (isNaN(h)) return '';
  return h < 1 ? 'mis à jour il y a moins d\'1 h' : h < 24 ? 'mis à jour il y a ' + h + ' h' : 'mis à jour il y a ' + Math.floor(h / 24) + ' j';
}

function renderCarburants() {
  document.querySelectorAll('.carbu-onglet').forEach(b => b.classList.toggle('actif', b.dataset.c === carbuChoix));
  const c = document.getElementById('carbuListe');
  if (!c) return;
  c.innerHTML = '<p class="vide">⏳ Recherche des stations…</p>';
  const f = carbuChoix;
  chargerCarburant(f, function(l) {
    if (f !== carbuChoix) return;
    if (!l) { c.innerHTML = '<p class="vide">Prix indisponibles pour le moment.</p>'; return; }
    if (!l.length) { c.innerHTML = '<p class="vide">Aucun prix récent trouvé.</p>'; return; }
    c.innerHTML = l.map((s, i) => {
      const q = encodeURIComponent((s.adresse + ' ' + s.cp + ' ' + s.ville).trim());
      return `<div class="carbu-ligne">
        <div class="carbu-rang">${i + 1}</div>
        <div class="carbu-info"><div class="carbu-ville"><span class="carbu-nom" data-id="${escapeHtml(s.id || '')}">⛽ ${escapeHtml(nomParAdresse(s.adresse) || 'Station')}</span> <span class="carbu-lieu">· ${escapeHtml(villeJolie(s.ville))}</span></div>
          <div class="carbu-adr">${escapeHtml(s.adresse)}</div>
          <div class="carbu-maj">${majDepuis(s.maj)}</div></div>
        <div class="carbu-droite"><div class="carbu-prix">${fmtNombre(s.prix, 3)} €</div>
          <a class="link-red carbu-iti" href="https://www.google.com/maps/search/?api=1&query=${q}" target="_blank" rel="noopener">📍 Itinéraire</a></div>
      </div>`;
    }).join('');
    chargerNomsStations(function(noms) {
      c.querySelectorAll('.carbu-nom').forEach(el => { const n = noms[el.dataset.id]; if (n) el.textContent = '⛽ ' + n; });
    });
  });
}

/* ===================== VOLS PARIS ⇄ CHENNAI ===================== */
function initVols() {
  const a = document.getElementById('volAller'), r = document.getElementById('volRetour');
  if (!a || a.value) return;
  const d1 = new Date(); d1.setDate(d1.getDate() + 30);
  const d2 = new Date(d1); d2.setDate(d2.getDate() + 21);
  a.value = dateISO(d1); r.value = dateISO(d2);
}

function ouvrirVols() {
  const a = document.getElementById('volAller').value, r = document.getElementById('volRetour').value;
  if (!a || !r) { showToast('⚠️ Choisissez les dates aller et retour'); return; }
  if (r <= a) { showToast('⚠️ Le retour doit être après l\'aller'); return; }
  window.open('https://www.kayak.fr/flights/PAR-MAA/' + a + '/' + r + '?sort=price_a&fs=airlines=EK,AI', '_blank', 'noopener');
}

function renderPromos() { renderCarburants(); initVols(); }

/* ===================== KURAL DU JOUR (texte de Thiruvalluvar, explication tamoule de Mu. Varadarasanar) ===================== */
let kuralsListe = null;
function renderKural() {
  const c = document.getElementById('kuralContenu');
  if (!c) return;
  const afficher = () => {
    if (!kuralsListe || !kuralsListe.length) { c.innerHTML = '<p class="vide">Kural indisponible pour le moment.</p>'; return; }
    const auj = new Date(); auj.setHours(12, 0, 0, 0);
    const jour = Math.floor((auj - new Date(2026, 10, 10, 12)) / 86400000);
    const k = kuralsListe[((jour % kuralsListe.length) + kuralsListe.length) % kuralsListe.length];
    c.innerHTML = `
      <div class="kural-meta">குறள் ${k.n} · ${escapeHtml(k.adh)} <span>(${escapeHtml(k.adhFr)})</span></div>
      <div class="kural-texte">${escapeHtml(k.l1)}<br>${escapeHtml(k.l2)}</div>
      <div class="kural-expl"><span class="kural-lang">தமிழ்</span>${escapeHtml(k.mv)}</div>
      <div class="kural-expl"><span class="kural-lang">FR</span>${escapeHtml(k.fr)}</div>
      <div class="kural-src">Thiruvalluvar · explication tamoule : Mu. Varadarasanar</div>`;
  };
  if (kuralsListe) { afficher(); return; }
  fetch('kurals.json?v=1').then(r => { if (!r.ok) throw new Error('kural ' + r.status); return r.json(); })
    .then(l => { kuralsListe = l; afficher(); })
    .catch(() => afficher());
}

/* ===================== RASI PALAN + RAHU KALAM (Osny) ===================== */
const RASIS = [
  ['மேஷம்','Bélier','♈'],['ரிஷபம்','Taureau','♉'],['மிதுனம்','Gémeaux','♊'],['கடகம்','Cancer','♋'],
  ['சிம்மம்','Lion','♌'],['கன்னி','Vierge','♍'],['துலாம்','Balance','♎'],['விருச்சிகம்','Scorpion','♏'],
  ['தனுசு','Sagittaire','♐'],['மகரம்','Capricorne','♑'],['கும்பம்','Verseau','♒'],['மீனம்','Poissons','♓']
];
const PALAN = {
  pothu: [
    ['இன்று உங்கள் முயற்சிகளுக்கு நல்ல பலன் கிடைக்கும்.','Vos efforts porteront leurs fruits aujourd\'hui.'],
    ['மனதில் இருந்த கவலைகள் நீங்கி நிம்மதி பிறக்கும்.','Vos soucis s\'éloignent, la sérénité revient.'],
    ['எதிர்பாராத ஒரு நல்ல செய்தி உங்களைத் தேடி வரும்.','Une bonne nouvelle inattendue vous attend.'],
    ['பொறுமையுடன் செயல்பட்டால் வெற்றி நிச்சயம்.','Avec de la patience, le succès est assuré.'],
    ['நண்பர்களின் ஆதரவு உங்களுக்குப் பெரிதும் உதவும்.','Le soutien de vos amis vous sera précieux.'],
    ['புதிய முயற்சிகளைத் தொடங்க ஏற்ற நாள்.','Journée idéale pour lancer de nouveaux projets.'],
    ['வார்த்தைகளில் கவனம் தேவை; பேசும் முன் யோசியுங்கள்.','Attention à vos paroles : réfléchissez avant de parler.'],
    ['நீண்ட நாள் காத்திருந்த ஒரு விஷயம் நிறைவேறும்.','Une chose attendue depuis longtemps se réalise.'],
    ['இன்று உங்கள் தன்னம்பிக்கை அதிகரிக்கும்.','Votre confiance en vous grandit aujourd\'hui.'],
    ['சிறிய தடைகள் வந்தாலும் விரைவில் விலகும்.','De petits obstacles, vite surmontés.'],
    ['பெரியவர்களின் ஆலோசனை நல்ல வழி காட்டும்.','Les conseils des aînés vous montreront le bon chemin.'],
    ['அமைதியாக இருந்தால் பல பிரச்சினைகள் தானாகத் தீரும்.','En restant calme, bien des problèmes se règlent d\'eux-mêmes.'],
    ['உங்கள் திறமைக்கு இன்று பாராட்டு கிடைக்கும்.','Votre talent sera reconnu aujourd\'hui.'],
    ['அவசர முடிவுகளைத் தவிர்ப்பது நல்லது.','Mieux vaut éviter les décisions hâtives.'],
    ['மகிழ்ச்சியான தருணங்கள் நிறைந்த நாள்.','Une journée pleine de moments joyeux.'],
    ['பழைய நண்பர் ஒருவரைச் சந்திக்கும் வாய்ப்பு உண்டு.','Vous pourriez retrouver un vieil ami.'],
    ['இன்று செய்யும் நற்செயல் பின்னர் பெரிய பலன் தரும்.','Une bonne action aujourd\'hui portera ses fruits plus tard.'],
    ['திட்டமிட்டுச் செயல்பட்டால் நாள் சிறப்பாக அமையும்.','Avec un peu d\'organisation, la journée sera excellente.'],
    ['மாலை நேரம் உற்சாகமாக இருக்கும்.','La soirée s\'annonce pleine d\'entrain.'],
    ['இறைவன் அருளால் காரியங்கள் சுமுகமாக நடக்கும்.','Par la grâce divine, tout se déroule sans accroc.']
  ],
  kudumbam: [
    ['குடும்பத்தில் மகிழ்ச்சி நிலவும்.','La joie règne dans la famille.'],
    ['வாழ்க்கைத் துணையுடன் இனிமையான நேரம் செலவிடுவீர்கள்.','Vous passerez un doux moment avec votre conjoint.'],
    ['உறவினர்களிடமிருந்து நல்ல செய்தி வரும்.','De bonnes nouvelles arrivent de la famille.'],
    ['சிறிய கருத்து வேறுபாடுகளைப் பெரிதாக்க வேண்டாம்.','Ne grossissez pas les petits désaccords.'],
    ['பிள்ளைகளால் பெருமை சேரும்.','Vos enfants vous rendront fier.'],
    ['வீட்டில் சுப நிகழ்ச்சி பற்றிய பேச்சு எழும்.','On parlera d\'un heureux événement à la maison.'],
    ['அன்பானவர்களுடன் பேசி மனம் லேசாகும்.','Parler avec vos proches vous allégera le cœur.'],
    ['பெற்றோரின் ஆசி உங்களுக்குக் கிடைக்கும்.','Vous recevrez la bénédiction de vos parents.'],
    ['குடும்பத்தினருக்கு நேரம் ஒதுக்குங்கள்.','Accordez du temps à votre famille.'],
    ['விருந்தினர் வருகையால் வீடு கலகலப்பாகும்.','Une visite animera la maison.'],
    ['துணையின் ஆலோசனை பயனுள்ளதாக இருக்கும்.','Les conseils de votre conjoint seront utiles.'],
    ['பழைய மனக்கசப்புகள் மறையும்.','Les vieilles rancœurs s\'effacent.'],
    ['நண்பர்களுடன் மகிழ்ச்சியான சந்திப்பு உண்டு.','Une rencontre joyeuse avec des amis.'],
    ['அன்பான வார்த்தைகள் உறவை வலுப்படுத்தும்.','Des mots tendres renforceront vos liens.']
  ],
  thozhil: [
    ['பண வரவு திருப்திகரமாக இருக்கும்.','Rentrées d\'argent satisfaisantes.'],
    ['வேலையில் உங்கள் உழைப்புக்கு அங்கீகாரம் கிடைக்கும்.','Votre travail sera reconnu.'],
    ['தேவையற்ற செலவுகளைக் குறைப்பது நல்லது.','Mieux vaut limiter les dépenses inutiles.'],
    ['புதிய வாய்ப்பு ஒன்று உங்களைத் தேடி வரும்.','Une nouvelle opportunité se présente.'],
    ['சக ஊழியர்களின் ஒத்துழைப்பு கிடைக்கும்.','Vos collègues vous apporteront leur aide.'],
    ['பெரிய முதலீடுகளுக்கு இன்று காத்திருப்பது நல்லது.','Pour les gros investissements, mieux vaut attendre.'],
    ['நிலுவையில் இருந்த பணம் கைக்கு வரும்.','Un argent attendu arrive enfin.'],
    ['வேலையில் கூடுதல் பொறுப்புகள் வரலாம்.','De nouvelles responsabilités au travail.'],
    ['வியாபாரத்தில் லாபம் அதிகரிக்கும்.','Les affaires deviennent plus rentables.'],
    ['கடன் கொடுப்பதையும் வாங்குவதையும் தவிர்க்கவும்.','Évitez de prêter ou d\'emprunter.'],
    ['திட்டமிட்ட வேலைகள் நேரத்தில் முடியும்.','Les tâches prévues seront finies à temps.'],
    ['மேலதிகாரிகளின் பாராட்டு கிடைக்கும்.','Vos supérieurs vous félicitent.'],
    ['சேமிப்பைப் பற்றி யோசிக்க நல்ல நாள்.','Bonne journée pour penser à l\'épargne.'],
    ['பணியில் கவனம் சிதறாமல் இருக்கட்டும்.','Restez concentré sur votre travail.']
  ],
  udal: [
    ['உடல் நலம் சீராக இருக்கும்.','Bonne santé.'],
    ['போதுமான ஓய்வு எடுத்துக்கொள்ளுங்கள்.','Prenez assez de repos.'],
    ['நடைப்பயிற்சி உற்சாகம் தரும்.','Une marche vous redonnera de l\'énergie.'],
    ['உணவில் கவனம் தேவை.','Faites attention à votre alimentation.'],
    ['போதுமான தண்ணீர் குடியுங்கள்.','Buvez suffisamment d\'eau.'],
    ['மன அழுத்தத்தைத் தவிர்க்க தியானம் உதவும்.','La méditation vous aidera à éviter le stress.'],
    ['சுறுசுறுப்பாக இருப்பீர்கள்.','Vous serez plein d\'énergie.'],
    ['இன்று இரவு சீக்கிரம் தூங்குவது நல்லது.','Couchez-vous tôt ce soir.'],
    ['சிறு உடல் சோர்வு வந்து போகும்.','Une petite fatigue passagère.'],
    ['பெத்தாங்க் விளையாட்டு உடலுக்கும் மனதுக்கும் நல்லது!','Une partie de pétanque fera du bien au corps et à l\'esprit !']
  ],
  niram: [['சிவப்பு','rouge'],['வெள்ளை','blanc'],['மஞ்சள்','jaune'],['பச்சை','vert'],['நீலம்','bleu'],['ஆரஞ்சு','orange'],['இளஞ்சிவப்பு','rose'],['ஊதா','violet'],['தங்க நிறம்','doré'],['கருநீலம்','bleu marine']]
};
let rasiChoix = 0;
try { const v = parseInt(localStorage.getItem('pvk_rasi'), 10); if (v >= 0 && v < 12) rasiChoix = v; } catch (e) {}

function hachage(t) { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

function choisirRasi(i) { rasiChoix = i; try { localStorage.setItem('pvk_rasi', String(i)); } catch (e) {} afficherRasi(); }

function afficherRasi() {
  const g = document.getElementById('rasiGrille'), c = document.getElementById('rasiPalan');
  if (!g || !c) return;
  g.innerHTML = RASIS.map((r, i) => `<button class="rasi-btn${i === rasiChoix ? ' actif' : ''}" onclick="choisirRasi(${i})"><span class="rasi-ico">${r[2]}</span><span class="rasi-ta">${r[0]}</span><span class="rasi-fr">${r[1]}</span></button>`).join('');
  const jour = dateISO(new Date()), r = RASIS[rasiChoix];
  const pick = (cat) => PALAN[cat][hachage(jour + '|' + rasiChoix + '|' + cat) % PALAN[cat].length];
  const ligne = (ico, lib, p) => `<div class="palan-ligne"><div class="palan-lib">${ico} ${lib}</div><div class="palan-ta">${p[0]}</div><div class="palan-fr">${p[1]}</div></div>`;
  const n = pick('niram'), num = hachage(jour + '|' + rasiChoix + '|num') % 9 + 1;
  c.innerHTML = `<div class="section-title mb-8">${r[2]} ${r[0]} · ${r[1]} — ${formatDateFr(jour)}</div>
    ${ligne('✨', 'பொது · Général', pick('pothu'))}
    ${ligne('❤️', 'குடும்பம் · Famille', pick('kudumbam'))}
    ${ligne('💼', 'தொழில் & பணம் · Travail & argent', pick('thozhil'))}
    ${ligne('💪', 'ஆரோக்கியம் · Santé', pick('udal'))}
    <div class="palan-chance">🍀 அதிர்ஷ்ட எண் · chiffre : <b>${num}</b> &nbsp;·&nbsp; 🎨 அதிர்ஷ்ட நிறம் · couleur : <b>${n[0]} (${n[1]})</b></div>`;
}

// Rahu kalam, Yamagandam, Kuligai : journée (lever → coucher) découpée en 8 parts ; part selon le jour (0 = dimanche)
const KALAMS = [
  ['ராகு காலம்', 'Rahu kalam', [8, 2, 7, 5, 6, 4, 3]],
  ['எமகண்டம்', 'Yamagandam', [5, 4, 3, 2, 1, 7, 6]],
  ['குளிகை', 'Kuligai', [7, 6, 5, 4, 3, 2, 1]]
];
function hhmm(d) { return String(d.getHours()).padStart(2, '0') + 'h' + String(d.getMinutes()).padStart(2, '0'); }

function renderKalam() {
  const c = document.getElementById('kalamContenu');
  if (!c) return;
  c.innerHTML = '<p class="vide">⏳ Calcul des horaires…</p>';
  chargerMeteo(function(j) {
    const d = j && j.daily;
    if (!d || !d.sunrise || !d.sunset || !d.sunrise[0]) { c.innerHTML = '<p class="vide">Horaires indisponibles pour le moment.</p>'; return; }
    const lever = new Date(d.sunrise[0]), coucher = new Date(d.sunset[0]);
    const part = (coucher - lever) / 8, wd = lever.getDay(), now = new Date();
    c.innerHTML = `<div class="kalam-soleil">🌅 Lever ${hhmm(lever)} · 🌇 Coucher ${hhmm(coucher)}</div>` + KALAMS.map(k => {
      const debut = new Date(lever.getTime() + (k[2][wd] - 1) * part), fin = new Date(debut.getTime() + part);
      const enCours = now >= debut && now < fin;
      return `<div class="kalam-ligne${enCours ? ' en-cours' : ''}"><div><div class="kalam-ta">${k[0]}</div><div class="kalam-fr">${k[1]}</div></div>
        <div class="kalam-h">${hhmm(debut)} – ${hhmm(fin)}${enCours ? '<span class="kalam-now">en ce moment</span>' : ''}</div></div>`;
    }).join('');
  });
}

function renderRasi() { renderKalam(); afficherRasi(); }

/* ===================== THÈME FESTIF AUTOMATIQUE ===================== */
// Les dates viennent des agendas (vérifiés) ; le décor s'affiche quelques jours autour de la fête.
const FETES = [
  { id:'deepavali', motif:/Deepavali/i, avant:2, apres:2, deco:['🪔','✨','🪔','🎆','✨','🪔'], voeux:'🪔 தீபாவளி நல்வாழ்த்துக்கள் · Joyeux Deepavali' },
  { id:'pongal', motif:/Pongal/i, avant:1, apres:2, deco:['🌾','☀️','🍚','🐄','🌾','🎋'], voeux:'🌾 பொங்கலோ பொங்கல் ! · Joyeux Pongal' },
  { id:'holi', motif:/^Holi/i, avant:1, apres:1, deco:['🎨','💜','💛','💚','💙','🧡'], voeux:'🎨 Happy Holi · Joyeuse fête des couleurs' },
  { id:'puthandu', motif:/Puthandu/i, avant:0, apres:1, deco:['🎊','🌸','🥭','🎉','🌸','🎊'], voeux:'🎊 இனிய தமிழ்ப் புத்தாண்டு நல்வாழ்த்துக்கள்' }
];
function feteDuJour() {
  const test = (location.search.match(/[?&]fete=([a-z]+)/) || [])[1];
  const auj = new Date(); auj.setHours(12, 0, 0, 0);
  if (test === 'noel' || (auj.getMonth() === 11 && auj.getDate() >= 20 && auj.getDate() <= 26))
    return { id:'noel', deco:['🎄','⭐','❄️','🎁','❄️','⭐'], voeux:'🎄 Joyeux Noël · இனிய கிறிஸ்துமஸ் வாழ்த்துக்கள்' };
  if (test === 'nouvelan' || (auj.getMonth() === 11 && auj.getDate() === 31) || (auj.getMonth() === 0 && auj.getDate() <= 2))
    return { id:'nouvelan', deco:['🎆','🥂','✨','🎇','🎉','✨'], voeux:'🎆 Bonne année · இனிய புத்தாண்டு நல்வாழ்த்துக்கள்' };
  const forcee = FETES.find(f => f.id === test);
  if (forcee) return forcee;
  for (const f of FETES) {
    for (const ev of AGENDA_INDE) {
      if (!f.motif.test(ev.name || '')) continue;
      const d = dateEvenement(ev); d.setHours(12, 0, 0, 0);
      const ecart = Math.round((auj - d) / 86400000);
      if (ecart >= -f.avant && ecart <= f.apres) return f;
    }
  }
  return null;
}
function appliquerFete() {
  const f = feteDuJour();
  document.body.className = document.body.className.replace(/\bfete-\S+/g, '').trim();
  const deco = document.getElementById('feteDeco'), voeux = document.getElementById('feteVoeux');
  if (!deco || !voeux) return;
  if (!f) { deco.innerHTML = ''; voeux.classList.add('hidden'); return; }
  document.body.classList.add('fete-' + f.id);
  deco.innerHTML = f.deco.map((e, i) => `<span style="left:${8 + i * 15}%;animation-delay:${(i * 0.7) % 3}s">${e}</span>`).join('');
  voeux.textContent = f.voeux; voeux.classList.remove('hidden');
}

/* ===================== PETITES ANIMATIONS ===================== */
function celebrer(el) {
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = (el || document.body).getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  ['🎯','🎉','✋','⭐','🎯','🎉','✨','⭐'].forEach((e, i) => {
    const s = document.createElement('span');
    s.className = 'burst'; s.textContent = e;
    const a = (i / 8) * 2 * Math.PI, d = 70 + Math.random() * 40;
    s.style.left = x + 'px'; s.style.top = y + 'px';
    s.style.setProperty('--dx', Math.cos(a) * d + 'px'); s.style.setProperty('--dy', Math.sin(a) * d - 30 + 'px');
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 1100);
  });
}

/* ===================== SCORE EN DIRECT ===================== */
// matchs/<AAAA-MM-JJ>/<id> = { eqA:{nom,joueurs}, eqB:{nom,joueurs}, ts, par, menes:{ <id>:{eq:'A'|'B', pts, ts} } }
const SCORE_GAGNANT = 13;
let matchsCache = null, matchsSig = '', scoreTimer = null;
function cheminMatchs() { return 'matchs/' + dateISO(new Date()); }
function peutScorer() { return currentUser && (currentUser.role === 'admin' || isAbonnementActif(currentUser)); }

function chargerMatchs(callback) {
  if (!db || !peutScorer()) { callback(null); return; }
  db.ref(cheminMatchs()).once('value')
    .then(s => { const v = s.val() || {}; matchsCache = Object.keys(v).map(k => Object.assign({ id: k }, v[k])).sort((a, b) => (a.ts || 0) - (b.ts || 0)); callback(matchsCache); })
    .catch(() => callback(null));
}
function etatMatch(m) {
  const menes = Object.keys(m.menes || {}).map(k => Object.assign({ id: k }, m.menes[k])).sort((a, b) => (a.ts || 0) - (b.ts || 0));
  let A = 0, B = 0; menes.forEach(x => { if (x.eq === 'A') A += +x.pts || 0; else B += +x.pts || 0; });
  const but = +m.but || SCORE_GAGNANT;
  const fini = A >= but || B >= but;
  return { A: A, B: B, but: but, menes: menes, fini: fini, gagnant: fini ? (A > B ? 'A' : 'B') : null };
}
function joueursTxt(eq) { return (eq && Array.isArray(eq.joueurs) && eq.joueurs.length) ? eq.joueurs.map(n => escapeHtml(aff(n))).join(', ') : ''; }

// ⏱️ Chrono : depuis le lancement de la partie ; figé à la dernière mène quand la partie est finie
function dureeTxt(ms) {
  const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), mn = Math.floor(t % 3600 / 60), sec = t % 60;
  return h ? h + ' h ' + String(mn).padStart(2, '0') : mn + ':' + String(sec).padStart(2, '0');
}
function chronoHtml(m, e) {
  if (!m.ts || m.ts < 1e12) return '';
  if (e.fini) { const fin = e.menes.length ? (e.menes[e.menes.length - 1].ts || m.ts) : m.ts; return `<span class="sc-chrono fini">⏱️ ${dureeTxt(fin - m.ts)}</span>`; }
  return `<span class="sc-chrono" data-debut="${m.ts}">⏱️ ${dureeTxt(Date.now() - m.ts)}</span>`;
}
setInterval(function() {
  if (document.hidden) return;
  document.querySelectorAll('.sc-chrono[data-debut]').forEach(el => { el.textContent = '⏱️ ' + dureeTxt(Date.now() - +el.dataset.debut); });
}, 1000);
function carteMatch(m) {
  const e = etatMatch(m), nA = escapeHtml((m.eqA || {}).nom || 'Équipe 1'), nB = escapeHtml((m.eqB || {}).nom || 'Équipe 2');
  const boutons = eq => e.fini ? '' : `<div class="sc-btns">${[1,2,3,4,5,6].map(p => `<button onclick="marquerPoints('${m.id}','${eq}',${p})">+${p}</button>`).join('')}</div>`;
  const cote = (eq, nom, pts, jt) => `<div class="sc-eq${e.gagnant === eq ? ' gagne' : ''}">
      <div class="sc-nom">${e.gagnant === eq ? '🏆 ' : ''}${nom}</div>${jt ? `<div class="sc-joueurs">${jt}</div>` : ''}
      <div class="sc-pts">${pts}</div>${boutons(eq)}</div>`;
  const wa = `🔴 Score PVK — ${(m.eqA || {}).nom || 'Équipe 1'} ${e.A} – ${e.B} ${(m.eqB || {}).nom || 'Équipe 2'}` + (e.fini ? ` 🏆 Victoire de ${e.gagnant === 'A' ? (m.eqA || {}).nom : (m.eqB || {}).nom} !` : ` (mène ${e.menes.length})`);
  return `<div class="card match-card${e.fini ? ' fini' : ''}">
    <div class="sc-statut">${e.fini ? '✅ Partie terminée' : `<span class="live-dot"></span> En cours · mène ${e.menes.length + 1} · en ${e.but} points`}${chronoHtml(m, e)}</div>
    <div class="sc-duel">${cote('A', nA, e.A, joueursTxt(m.eqA))}<div class="sc-vs">–</div>${cote('B', nB, e.B, joueursTxt(m.eqB))}</div>
    ${e.fini ? `<button class="btn-primary btn-full sc-rejouer" onclick="rejouerPartie('${m.id}')">🔁 Rejouer avec les mêmes équipes</button>`
      : (ajoutOuvert === m.id ? panneauAjoutJoueur(m) : `<button class="btn-outline btn-full sc-ajout-btn" onclick="ouvrirAjoutJoueur('${m.id}')">👥 Ajouter / retirer un joueur</button>`)}
    <div class="sc-actions">
      ${e.menes.length ? `<button class="btn-outline" onclick="annulerMene('${m.id}')">↩️ Annuler la dernière mène</button>` : ''}
      <a class="btn-primary" href="https://wa.me/?text=${encodeURIComponent(wa)}" target="_blank" rel="noopener">📤 WhatsApp</a>
      ${currentUser && currentUser.role === 'admin' ? `<button class="admin-btn del" onclick="supprimerPartie('${m.id}')">🗑️</button>` : ''}
    </div></div>`;
}

function renderScore() {
  const ok = peutScorer();
  document.getElementById('scoreAccessMsg').classList.toggle('hidden', ok);
  document.getElementById('scoreContenu').classList.toggle('hidden', !ok);
  if (!ok) return;
  const c = document.getElementById('scoreListe');
  if (!matchsCache) c.innerHTML = '<p class="vide">⏳ Chargement…</p>';
  chargerMatchs(function(l) {
    if (l === null) { c.innerHTML = '<p class="vide">Score indisponible (connexion ?).</p>'; return; }
    const sig = JSON.stringify(l); if (sig === matchsSig && c.innerHTML.indexOf('⏳') < 0) return; matchsSig = sig;
    c.innerHTML = l.length ? l.slice().reverse().map(carteMatch).join('') : '<p class="vide">Aucune partie ce soir pour le moment. Lancez-en une ci-dessous 👇</p>';
  });
  demarrerScoreTimer();
  chargerJoueursScore();
}
// Mise à jour toutes les 5 s quand la page Score ou l'accueil est affiché
function demarrerScoreTimer() {
  if (scoreTimer) return;
  scoreTimer = setInterval(function() {
    if (document.hidden) return;
    if (currentPage === 'score') renderScore(); else if (currentPage === 'accueil') renderLive();
  }, 5000);
}

function renderLive() {
  const carte = document.getElementById('liveCard');
  if (!carte) return;
  if (!peutScorer()) { carte.classList.add('hidden'); return; }
  chargerMatchs(function(l) {
    const enCours = (l || []).filter(m => !etatMatch(m).fini), finis = (l || []).filter(m => etatMatch(m).fini);
    const aff = enCours.length ? enCours : finis.slice(-1);
    carte.classList.toggle('hidden', !aff.length);
    document.getElementById('liveContenu').innerHTML = aff.map(m => { const e = etatMatch(m);
      return `<div class="live-ligne"><span>${escapeHtml((m.eqA || {}).nom || '')}</span><b>${e.A} – ${e.B}</b><span>${escapeHtml((m.eqB || {}).nom || '')}</span></div>`; }).join('')
      + '<div class="live-voir">Voir le score →</div>';
  });
  demarrerScoreTimer();
}

function creerPartie(eqA, eqB, but) {
  return db.ref(cheminMatchs()).push({ eqA: eqA, eqB: eqB, but: but === 15 ? 15 : 13, ts: Date.now(),
    par: ((currentUser.prenom || '') + ' ' + (currentUser.nom || '')).trim().slice(0, 79) || 'Adhérent' });
}
// Joueurs choisis pour une nouvelle partie : { id, nom, eq: null|'A'|'B', invite, vient }
let scJoueurs = [], scJoueursCharges = false;
function chargerJoueursScore() {
  if (scJoueursCharges) { afficherJoueursScore(); return; }
  fbList('annuaire', function(list) {
    if (list === null) return;
    scJoueursCharges = true;
    scJoueurs = list.filter(u => u.actif && (u.prenom || u.nom))
      .map(u => ({ id: u.id, nom: ((u.prenom || '') + ' ' + (u.nom || '')).trim(), eq: null, invite: false }))
      .sort((a, b) => a.nom.localeCompare(b.nom)).concat(scJoueurs.filter(j => j.invite));
    afficherJoueursScore();
    chargerPresences(function(p) {
      if (!p) return;
      scJoueurs.forEach(j => j.vient = !!p[j.id]);
      scJoueurs.sort((a, b) => (b.vient ? 1 : 0) - (a.vient ? 1 : 0) || (a.invite ? 1 : 0) - (b.invite ? 1 : 0) || a.nom.localeCompare(b.nom));
      afficherJoueursScore();
    });
  });
}
function premierScore(eq) { return scJoueurs.filter(j => j.eq === eq).sort((a, b) => (a.ordre || 0) - (b.ordre || 0))[0]; }
function afficherJoueursScore() {
  const c = document.getElementById('scJoueurs'); if (!c) return;
  c.innerHTML = scJoueurs.length ? scJoueurs.map((j, i) => `
    <div class="tir-joueur${j.eq ? ' present' : ''}">
      <div class="tir-nom">${escapeHtml(aff(j.nom))}${j.invite ? ' <span class="tir-invite">invité</span>' : ''}${j.vient ? ' <span class="tir-vient">✋ vient ce soir</span>' : ''}${j.eq && j === premierScore(j.eq) ? ' <span class="sc-tireur">🎯 tireur</span>' : ''}</div>
      <div class="tir-postes">
        <button class="tir-poste sc-eqA${j.eq === 'A' ? ' actif' : ''}" onclick="scChoisirEquipe(${i},'A')">Éq. 1</button>
        <button class="tir-poste sc-eqB${j.eq === 'B' ? ' actif' : ''}" onclick="scChoisirEquipe(${i},'B')">Éq. 2</button>
      </div>
    </div>`).join('') : '<p class="vide">⏳ Chargement des adhérents…</p>';
  const nA = scJoueurs.filter(j => j.eq === 'A').length, nB = scJoueurs.filter(j => j.eq === 'B').length;
  const inegal = nA && nB && nA !== nB;
  document.getElementById('scCompte').innerHTML = `<span class="${nA ? (inegal ? 'ko' : 'ok') : ''}">Équipe 1 : ${nA}</span><span class="${nB ? (inegal ? 'ko' : 'ok') : ''}">Équipe 2 : ${nB}</span>` +
    (inegal ? `<span class="ko">⚠️ Équipes inégales : ${nA} contre ${nB}</span>` : '');
}
function scChoisirEquipe(i, eq) {
  const j = scJoueurs[i]; if (!j) return;
  j.eq = j.eq === eq ? null : eq; j.ordre = Date.now() + Math.random(); afficherJoueursScore();
  // Plus de 3 joueurs dans une équipe → partie en 15 points
  const nA = scJoueurs.filter(x => x.eq === 'A').length, nB = scJoueurs.filter(x => x.eq === 'B').length;
  document.getElementById('scBut').value = Math.max(nA, nB) > 3 ? '15' : '13';
}
function scAjouterInvite() {
  const champ = document.getElementById('scInvite'), nom = champ.value.trim().slice(0, 40);
  if (!nom) { showToast('✏️ Tapez le prénom de l\'invité'); return; }
  scJoueurs.push({ id: 'inv' + Date.now(), nom: nom, eq: null, invite: true });
  champ.value = ''; afficherJoueursScore();
}
function nouvellePartie() {
  if (!db || !peutScorer()) return;
  const parOrdre = (a, b) => (a.ordre || 0) - (b.ordre || 0);   // le premier choisi = le tireur
  const A = scJoueurs.filter(j => j.eq === 'A').sort(parOrdre), B = scJoueurs.filter(j => j.eq === 'B').sort(parOrdre);
  if (!A.length || !B.length) { showToast('⚠️ Choisissez au moins un joueur dans chaque équipe'); return; }
  if (A.length !== B.length && !confirm(`Les équipes n'ont pas le même nombre de joueurs (${A.length} contre ${B.length}).\nLancer la partie quand même ?`)) return;
  const eq = l => ({ nom: 'Équipe ' + prenomEquipe(l[0].nom), joueurs: l.map(j => String(j.nom).slice(0, 60)) });
  creerPartie(eq(A), eq(B), +document.getElementById('scBut').value).then(function() {
    scJoueurs = scJoueurs.filter(j => !j.invite); scJoueurs.forEach(j => j.eq = null); afficherJoueursScore();
    showToast('🔴 Partie lancée !'); matchsSig = ''; renderScore(); window.scrollTo({ top: 0, behavior: 'smooth' });
  }).catch(() => showToast('⚠️ Refusé par Firebase : les règles doivent être mises à jour (matchs)'));
}
// Ajouter un joueur en cours de partie
let ajoutOuvert = null;
function ouvrirAjoutJoueur(id) { ajoutOuvert = id; matchsSig = ''; chargerJoueursScore(); renderScore(); }
function fermerAjoutJoueur() { ajoutOuvert = null; matchsSig = ''; renderScore(); }
function panneauAjoutJoueur(m) {
  const dedans = new Set([].concat((m.eqA || {}).joueurs || [], (m.eqB || {}).joueurs || []).map(n => String(n).toLowerCase()));
  const dispo = scJoueurs.filter(j => !j.invite && !dedans.has(String(j.nom).toLowerCase()));
  const nA = escapeHtml((m.eqA || {}).nom || 'Équipe 1'), nB = escapeHtml((m.eqB || {}).nom || 'Équipe 2');
  return `<div class="sc-ajout">
    <div class="sc-ajout-titre">➖ Retirer un joueur</div>
    <div class="sc-retrait">${['A','B'].map(q => { const e = m[q === 'A' ? 'eqA' : 'eqB'] || {}; const l = e.joueurs || [];
      return `<div class="sc-retrait-eq"><b>${escapeHtml(e.nom || ('Équipe ' + (q === 'A' ? 1 : 2)))}</b>${l.map((n, k) =>
        `<button class="sc-retrait-j" onclick="retirerJoueurPartie('${m.id}','${q}',${k})">${escapeHtml(aff(n))} <span>✕</span></button>`).join('')}</div>`; }).join('')}</div>
    <div class="sc-ajout-titre">➕ Ajouter un joueur</div>
    <select id="ajSel-${m.id}" class="fin-search"><option value="">— Choisir un membre —</option>${dispo.map(j => `<option value="${escapeHtml(j.nom)}">${escapeHtml(aff(j.nom))}</option>`).join('')}</select>
    <input type="text" id="ajInv-${m.id}" class="fin-search" maxlength="40" placeholder="… ou un invité (prénom)"/>
    <div class="sc-ajout-btns">
      <button class="btn-primary" onclick="ajouterJoueurPartie('${m.id}','A')">→ ${nA}</button>
      <button class="btn-primary sc-b" onclick="ajouterJoueurPartie('${m.id}','B')">→ ${nB}</button>
    </div>
    <button class="btn-outline btn-full" onclick="fermerAjoutJoueur()">Fermer</button>
  </div>`;
}
function ajouterJoueurPartie(id, eq) {
  const m = (matchsCache || []).find(x => x.id === id); if (!m || !db || !peutScorer()) return;
  const sel = document.getElementById('ajSel-' + id), inv = document.getElementById('ajInv-' + id);
  const nom = ((inv && inv.value.trim()) || (sel && sel.value) || '').slice(0, 60);
  if (!nom) { showToast('✏️ Choisissez un membre ou tapez le prénom d\'un invité'); return; }
  const cle = eq === 'A' ? 'eqA' : 'eqB';
  const joueurs = ((m[cle] || {}).joueurs || []).slice();
  if ([].concat((m.eqA || {}).joueurs || [], (m.eqB || {}).joueurs || []).some(n => String(n).toLowerCase() === nom.toLowerCase())) { showToast('⚠️ Ce joueur est déjà dans la partie'); return; }
  joueurs.push(nom);
  const maj = {}; const base = cheminMatchs() + '/' + id + '/';
  maj[base + cle + '/joueurs'] = joueurs;
  const autre = ((m[eq === 'A' ? 'eqB' : 'eqA'] || {}).joueurs || []).length;
  if ((+m.but || SCORE_GAGNANT) === 13 && Math.max(joueurs.length, autre) > 3 && confirm('Plus de 3 joueurs dans une équipe : passer la partie en 15 points ?')) maj[base + 'but'] = 15;
  db.ref().update(maj).then(function() {
    showToast('✅ ' + nom + ' ajouté à ' + ((m[cle] || {}).nom || 'l\'équipe')); ajoutOuvert = null; matchsSig = ''; renderScore();
  }).catch(() => showToast('⚠️ Ajout impossible'));
}
function retirerJoueurPartie(id, eq, k) {
  const m = (matchsCache || []).find(x => x.id === id); if (!m || !db || !peutScorer()) return;
  const cle = eq === 'A' ? 'eqA' : 'eqB', joueurs = ((m[cle] || {}).joueurs || []).slice(), nom = joueurs[k];
  if (nom === undefined) return;
  if (joueurs.length <= 1) { showToast('⚠️ Une équipe doit garder au moins un joueur'); return; }
  if (!confirm('Retirer ' + aff(nom) + ' de la partie ?\nIl ne recevra pas de points pour cette partie.')) return;
  joueurs.splice(k, 1);
  const maj = {}, base = cheminMatchs() + '/' + id + '/';
  maj[base + cle + '/joueurs'] = joueurs;
  // Si le tireur (premier joueur) part, l'équipe prend le prénom du suivant
  if (k === 0 && /^Équipe /.test((m[cle] || {}).nom || '')) maj[base + cle + '/nom'] = 'Équipe ' + prenomEquipe(joueurs[0]);
  const autre = ((m[eq === 'A' ? 'eqB' : 'eqA'] || {}).joueurs || []).length;
  if ((+m.but || SCORE_GAGNANT) === 15 && Math.max(joueurs.length, autre) <= 3 && confirm('Plus personne au-delà de 3 joueurs : repasser la partie en 13 points ?')) maj[base + 'but'] = 13;
  db.ref().update(maj).then(function() {
    showToast('➖ ' + aff(nom) + ' retiré de la partie'); matchsSig = ''; renderScore();
  }).catch(() => showToast('⚠️ Retrait impossible'));
}
function rejouerPartie(id) {
  const m = (matchsCache || []).find(x => x.id === id); if (!m || !db || !peutScorer()) return;
  const copie = eq => ({ nom: (eq && eq.nom) || 'Équipe', joueurs: (eq && Array.isArray(eq.joueurs)) ? eq.joueurs.slice() : [] });
  creerPartie(copie(m.eqA), copie(m.eqB), +m.but || SCORE_GAGNANT).then(function() {
    showToast('🔁 Nouvelle partie, mêmes équipes !'); matchsSig = ''; renderScore(); window.scrollTo({ top: 0, behavior: 'smooth' });
  }).catch(() => showToast('⚠️ Refusé par Firebase : les règles doivent être mises à jour (matchs)'));
}
function scoreDepuisTirage() {
  if (!tirEquipes || tirEquipes.length < 2 || !db) return;
  const eq = (e, i) => ({ nom: 'Équipe ' + (prenomEquipe(e.tireur.nom) || (i + 1)), joueurs: [e.tireur].concat(e.demis, e.pointeurs).map(j => String(j.nom || '').slice(0, 60)) });
  const parties = [];
  const taille = e => 1 + e.demis.length + e.pointeurs.length;   // plus de 3 joueurs par équipe → partie en 15 points
  for (let i = 0; i + 1 < tirEquipes.length; i += 2) parties.push(creerPartie(eq(tirEquipes[i], i), eq(tirEquipes[i + 1], i + 1), Math.max(taille(tirEquipes[i]), taille(tirEquipes[i + 1])) > 3 ? 15 : 13));
  Promise.all(parties).then(function() { showToast('🔴 ' + parties.length + ' partie' + (parties.length > 1 ? 's lancées' : ' lancée') + ' !'); matchsSig = ''; showPage('score'); })
    .catch(() => showToast('⚠️ Refusé par Firebase : les règles doivent être mises à jour (matchs)'));
}
function marquerPoints(id, eq, pts) {
  db.ref(cheminMatchs() + '/' + id + '/menes').push({ eq: eq, pts: pts, ts: Date.now() }).then(function() {
    matchsSig = ''; renderScore();
    const m = (matchsCache || []).find(x => x.id === id);
    if (m) { const e = etatMatch(m); const tot = (eq === 'A' ? e.A : e.B) + pts; if (tot >= e.but) celebrer(document.querySelector('.match-card')); }
  }).catch(() => showToast('⚠️ Enregistrement impossible'));
}
function annulerMene(id) {
  const m = (matchsCache || []).find(x => x.id === id); if (!m) return;
  const e = etatMatch(m), der = e.menes[e.menes.length - 1]; if (!der) return;
  if (!confirm('Annuler la dernière mène (+' + der.pts + ') ?')) return;
  db.ref(cheminMatchs() + '/' + id + '/menes/' + der.id).remove().then(function() { matchsSig = ''; renderScore(); })
    .catch(() => showToast('⚠️ Annulation impossible'));
}
function supprimerPartie(id) {
  if (!confirm('Supprimer cette partie ?')) return;
  db.ref(cheminMatchs() + '/' + id).remove().then(function() { matchsSig = ''; renderScore(); }).catch(() => showToast('⚠️ Suppression impossible'));
}
// L'admin fait le ménage : on efface les parties de plus de 30 jours
function nettoyerMatchs() {
  if (!db || !currentUser || currentUser.role !== 'admin') return;
  const lim = new Date(); lim.setDate(lim.getDate() - 62); const l = dateISO(lim);   // 2 mois, pour le classement
  db.ref('matchs').once('value').then(function(s) {
    const maj = {}; s.forEach(function(c) { if (c.key < l) maj['matchs/' + c.key] = null; });
    if (Object.keys(maj).length) db.ref().update(maj).catch(function(){});
  }).catch(function(){});
}

/* ===================== 🏆 CLASSEMENT DU MOIS ===================== */
// Calculé à partir des parties terminées (matchs/<date>) : victoire 3 pts, défaite 1 pt, pour chaque joueur de l'équipe.
// L'admin garde un résumé par mois dans config/classement/<AAAA-MM> (les parties sont effacées après 62 jours).
const PTS_VICTOIRE = 3, PTS_DEFAITE = 1;
function cleJoueur(n) { return String(n || '').trim().replace(/\s+/g, ' ').toLowerCase(); }
function moisISO(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
function nomMois(iso) { const p = iso.split('-'); return MOIS_LONGS[+p[1] - 1] + ' ' + p[0]; }

function calculerClassement(matchsParJour, mois) {
  const t = {};
  Object.keys(matchsParJour || {}).filter(j => j.slice(0, 7) === mois).forEach(j => {
    const jour = matchsParJour[j] || {};
    Object.keys(jour).forEach(id => {
      const m = jour[id] || {}, e = etatMatch(m);
      if (!e.fini) return;
      [['A', m.eqA, e.A, e.B], ['B', m.eqB, e.B, e.A]].forEach(x => {
        const joueurs = (x[1] && Array.isArray(x[1].joueurs)) ? x[1].joueurs : [];
        const gagne = e.gagnant === x[0];
        joueurs.forEach(nom => {
          const k = cleJoueur(nom); if (!k) return;
          const s = t[k] || (t[k] = { nom: String(nom).trim().replace(/\s+/g, ' '), j: 0, v: 0, d: 0, pts: 0, diff: 0 });
          s.j++; if (gagne) { s.v++; s.pts += PTS_VICTOIRE; } else { s.d++; s.pts += PTS_DEFAITE; }
          s.diff += x[2] - x[3];
        });
      });
    });
  });
  return Object.values(t).sort((a, b) => b.pts - a.pts || b.v - a.v || b.diff - a.diff || a.nom.localeCompare(b.nom));
}

function renderClassement() {
  if (!Object.keys(ALIAS.nom).length && !renderClassement.alias) { renderClassement.alias = 1; chargerAlias(renderClassement); return; }
  const ok = peutScorer();
  document.getElementById('classementAccessMsg').classList.toggle('hidden', ok);
  document.getElementById('classementContenu').classList.toggle('hidden', !ok);
  if (!ok || !db) return;
  const mois = moisISO(new Date()), dp = new Date(); dp.setDate(1); dp.setMonth(dp.getMonth() - 1);
  const moisPrec = moisISO(dp);
  document.getElementById('classMois').textContent = 'Classement de ' + nomMois(mois);
  document.getElementById('classTableau').innerHTML = '<p class="vide">⏳ Calcul…</p>';
  document.getElementById('classPodium').innerHTML = ''; document.getElementById('classPrecedent').innerHTML = '';
  Promise.all([db.ref('matchs').once('value'), db.ref('config/classement').once('value').catch(() => null)]).then(function(r) {
    const tous = r[0].val() || {}, archives = (r[1] && r[1].val()) || {};
    const liste = calculerClassement(tous, mois);
    afficherClassement(liste);
    if (currentUser.role === 'admin') archiverClassement(tous, archives, mois, moisPrec);
    // Podium du mois précédent : résumé archivé, sinon recalcul s'il reste des parties
    const prec = (archives[moisPrec] && archives[moisPrec].top) || calculerClassement(tous, moisPrec).slice(0, 3);
    if (prec && prec.length) {
      const med = ['🥇','🥈','🥉'];
      document.getElementById('classPrecedent').innerHTML = `<div class="card mt-16"><div class="section-title mb-8">📅 Podium de ${nomMois(moisPrec)}</div>` +
        prec.slice(0, 3).map((p, i) => `<div class="class-prec"><span>${med[i]} ${escapeHtml(aff(p.nom))}</span><b>${p.pts} pts</b></div>`).join('') + '</div>';
    }
  }).catch(function() { document.getElementById('classTableau').innerHTML = '<p class="vide">Classement indisponible (connexion ?).</p>'; });
}

// Admin : fusionner deux noms du classement (le premier est remplacé par le second dans toutes les parties)
function afficherFusion(liste) {
  const c = document.getElementById('classFusion'); if (!c) return;
  if (!currentUser || currentUser.role !== 'admin' || liste.length < 2) { c.innerHTML = ''; return; }
  const opts = liste.map(p => `<option value="${escapeHtml(p.nom)}">${escapeHtml(aff(p.nom))}${aff(p.nom) !== p.nom ? ' (' + escapeHtml(p.nom) + ')' : ''} · ${p.pts} pts</option>`).join('');
  c.innerHTML = `<details class="card mt-16 fusion"><summary>🔗 Même joueur sous deux noms ? (admin)</summary>
    <p class="pf-note mt-8">Choisissez le nom à remplacer, puis le bon nom. Toutes les parties enregistrées sont corrigées et les points sont additionnés.</p>
    <label class="fusion-l">Nom à remplacer<select id="fusDe" class="fin-search">${opts}</select></label>
    <label class="fusion-l">Remplacer par<select id="fusVers" class="fin-search">${opts}</select></label>
    <button class="btn-primary btn-full" onclick="fusionnerJoueurs()">🔗 Fusionner</button></details>`;
  document.getElementById('fusVers').selectedIndex = 1;
}
function fusionnerJoueurs() {
  if (!db || !currentUser || currentUser.role !== 'admin') return;
  const de = document.getElementById('fusDe').value, vers = document.getElementById('fusVers').value;
  if (!de || !vers || cleJoueur(de) === cleJoueur(vers)) { showToast('⚠️ Choisissez deux noms différents'); return; }
  if (!confirm('Remplacer « ' + aff(de) + ' » par « ' + aff(vers) + ' » dans toutes les parties ?')) return;
  db.ref('matchs').once('value').then(function(s) {
    const tout = s.val() || {}, maj = {}; let n = 0;
    Object.keys(tout).forEach(j => Object.keys(tout[j] || {}).forEach(id => ['eqA', 'eqB'].forEach(cle => {
      const l = ((tout[j][id] || {})[cle] || {}).joueurs; if (!Array.isArray(l)) return;
      if (!l.some(x => cleJoueur(x) === cleJoueur(de))) return;
      const nl = []; l.forEach(x => { const v = cleJoueur(x) === cleJoueur(de) ? vers : x; if (!nl.some(y => cleJoueur(y) === cleJoueur(v))) nl.push(v); });
      maj['matchs/' + j + '/' + id + '/' + cle + '/joueurs'] = nl; n++;
    })));
    if (!n) { showToast('Aucune partie à corriger'); return; }
    return db.ref().update(maj).then(function() { showToast('🔗 ' + n + ' équipe' + (n > 1 ? 's corrigées' : ' corrigée')); renderClassement(); });
  }).catch(() => showToast('⚠️ Fusion impossible'));
}
function afficherClassement(liste) {
  afficherFusion(liste);
  const moi = cleJoueur((currentUser.prenom || '') + ' ' + (currentUser.nom || ''));
  if (!liste.length) {
    document.getElementById('classTableau').innerHTML = '<p class="vide">Aucune partie terminée ce mois-ci.<br/>Lancez une partie dans 🔴 Score en direct (depuis le 🎲 Tirage, les noms des joueurs sont ajoutés automatiquement).</p>';
    return;
  }
  const med = ['🥇','🥈','🥉'], ordre = [1, 0, 2];
  document.getElementById('classPodium').innerHTML = '<div class="podium">' + ordre.filter(i => liste[i]).map(i =>
    `<div class="podium-place p${i + 1}"><div class="podium-med">${med[i]}</div><div class="podium-nom">${escapeHtml(aff(liste[i].nom))}</div><div class="podium-pts">${liste[i].pts} pts</div><div class="podium-socle">${i + 1}</div></div>`).join('') + '</div>';
  let rang = 0, prec = null;
  document.getElementById('classTableau').innerHTML = `<div class="card class-card"><table class="class-table">
    <thead><tr><th>#</th><th class="g">Joueur</th><th>Points</th><th>Joués</th><th>Gagnés</th><th>Perdus</th><th>Écart</th></tr></thead><tbody>` +
    liste.map((p, i) => {
      if (!prec || p.pts !== prec.pts || p.v !== prec.v || p.diff !== prec.diff) rang = i + 1; prec = p;
      return `<tr class="${cleJoueur(p.nom) === moi ? 'moi' : ''}"><td>${rang <= 3 ? med[rang - 1] : rang}</td><td class="g">${escapeHtml(aff(p.nom))}</td><td class="pts">${p.pts}</td><td>${p.j}</td><td>${p.v}</td><td>${p.d}</td><td>${p.diff > 0 ? '+' : ''}${p.diff}</td></tr>`;
    }).join('') + `</tbody></table><p class="class-legende">Écart = points marqués moins points encaissés (sert à départager les égalités)</p></div>`;
}

// L'admin enregistre le podium (top 10) du mois en cours et du mois précédent
function archiverClassement(tous, archives, mois, moisPrec) {
  const maj = {};
  [mois, moisPrec].forEach(mo => {
    const top = calculerClassement(tous, mo).slice(0, 10).map(p => ({ nom: p.nom, pts: p.pts, v: p.v, j: p.j }));
    if (top.length && JSON.stringify((archives[mo] || {}).top || []) !== JSON.stringify(top)) maj['config/classement/' + mo] = { top: top, maj: Date.now() };
  });
  if (Object.keys(maj).length) db.ref().update(maj).catch(function(){});
}

/* ===================== COURS DE L'OR (XAUS, gratuit, sans clé) ===================== */
let orCache = null, orCacheTs = 0;
function chargerOr(callback) {
  if (orCache && Date.now() - orCacheTs < 10 * 60000) { callback(orCache); return; }   // 10 min
  const url = c => 'https://xaus.com/api/v1/spot?currency=' + c + '&unit=gram&compact=1';
  const prix = j => (j && j.xau && +j.xau.price) || (j && j.per_gram_usd && j.fx_rate ? j.per_gram_usd * j.fx_rate : 0);
  Promise.all(['EUR', 'INR'].map(c => fetch(url(c)).then(r => { if (!r.ok) throw new Error('or ' + r.status); return r.json(); })))
    .then(function(r) {
      const eur = prix(r[0]), inr = prix(r[1]);
      if (!eur || !inr) throw new Error('vide');
      orCache = { eur: eur, inr: inr, maj: r[0].updated_at || '' }; orCacheTs = Date.now(); callback(orCache);
    })
    .catch(() => callback(null));
}
// Prix de l'or à Chennai : l'appli de l'admin interroge MetalpriceAPI au plus toutes les 12 h (offre gratuite : 100 requêtes/mois)
// et publie le résultat dans config/orInde ; les membres lisent seulement ce résultat.
const METALPRICE_CLE = '6a9fa5fc4b5cc97bf79594667dc49d7c';
const ONCE_TROY = 31.1034768;
const DROITS_OR_INDE = 0.15;   // droits de douane indiens sur l'or depuis mai 2026 (BCD + AIDC), hors GST
function lireRatesChennai(j) {
  const r = (j && j.rates) || {};
  if (r['INRXAU-CHEN']) return +r['INRXAU-CHEN'];
  if (j && j.base === 'INR' && r['XAU-CHEN']) return 1 / +r['XAU-CHEN'];
  if (r['USDXAU-CHEN'] && r.INR) return +r['USDXAU-CHEN'] * +r.INR;
  if (r['XAU-CHEN'] && r.INR) return (1 / +r['XAU-CHEN']) * +r.INR;   // base USD
  return 0;
}
function majOrInde(existant) {
  if (!db || !currentUser || currentUser.role !== 'admin') return Promise.resolve(existant);
  if (existant && existant.g24 && Date.now() - (existant.maj || 0) < 12 * 3600 * 1000) return Promise.resolve(existant);
  if (existant && existant.erreurTs && Date.now() - existant.erreurTs < 12 * 3600 * 1000) return Promise.resolve(existant);   // pas de nouvel essai avant 12 h
  const url = b => 'https://api.metalpriceapi.com/v1/latest?api_key=' + METALPRICE_CLE + '&base=' + b + '&currencies=' + (b === 'INR' ? 'XAU-CHEN,XAU' : 'INR,XAU-CHEN,XAU');
  const essai = b => fetch(url(b)).then(r => r.json()).then(j => { const oz = lireRatesChennai(j); if (!oz) throw new Error((j && j.error && (j.error.info || j.error.message || j.error.code)) || 'XAU-CHEN absent'); return { oz: oz, j: j }; });
  return essai('INR').catch(() => essai('USD')).then(function(x) {
    const v = { g24: Math.round(x.oz / ONCE_TROY * 100) / 100, maj: Date.now(), ts: (x.j.timestamp || 0) * 1000 };
    return db.ref('config/orInde').set(v).then(() => v);
  }).catch(function(e) {
    console.warn('or Chennai :', e.message);
    db.ref('config/orInde').update({ erreur: String(e.message || e).slice(0, 200), erreurTs: Date.now() }).catch(function(){});
    return existant;
  });
}
function chargerOrInde(cb) {
  if (!db) { cb(null); return; }
  db.ref('config/orInde').once('value').then(s => majOrInde(s.val())).then(v => cb(v && v.g24 ? v : null)).catch(() => cb(null));
}
// Prix de l'or chez les bijoutiers de Chennai (page publique Angel One) : une tâche GitHub l'enregistre 3 fois par jour dans or-inde.json
const OR_INDE_URL = 'https://raw.githubusercontent.com/rameshflore-a11y/pvk-petanque/main/or-inde.json';
function chargerOrIBJA(cb) {
  fetch(OR_INDE_URL + '?t=' + Math.floor(Date.now() / 600000)).then(r => { if (!r.ok) throw 0; return r.json(); })
    .then(j => cb(j && +j.g24 && +j.g22 ? j : null)).catch(() => cb(null));
}
function renderOr() {
  const c = document.getElementById('orContenu');
  if (!c) return;
  c.innerHTML = '<p class="vide">⏳ Chargement du cours…</p>';
  Promise.all([new Promise(r => chargerOr(r)), new Promise(r => chargerOrIBJA(r))]).then(function(res) {
    const o = res[0], ind = res[1];
    if (!o && !ind) { c.innerHTML = '<p class="vide">Cours indisponible pour le moment.</p>'; return; }
    const k22 = 22 / 24, eur = o ? o.eur : 0;
    const e = v => eur ? fmtNombre(v, v >= 1000 ? 0 : 2) + ' €' : '—';
    const i = v => ind ? fmtNombre(v, 0) + ' ₹' : '—';
    c.innerHTML = `<table class="or-table">
        <tr><th></th><th>🇫🇷 France</th><th>🇮🇳 Inde</th></tr>
        <tr><td><b>24 carats</b><br><small>le gramme</small></td><td>${e(eur)}</td><td>${i(ind && +ind.g24)}</td></tr>
        <tr><td><b>22 carats</b><br><small>le gramme</small></td><td>${e(eur * k22)}</td><td>${i(ind && +ind.g22)}</td></tr>
        <tr class="or-pavan"><td><b>1 சவரன்</b><br><small>8 g · 22 carats</small></td><td>${eur ? fmtNombre(eur * k22 * 8, 0) + ' €' : '—'}</td><td>${i(ind && +ind.g22 * 8)}</td></tr>
      </table>
      <p class="pf-note">🇫🇷 Cours mondial de l'or. ${ind ? '🇮🇳 <b>' + (/angel/i.test(ind.source || '') ? 'Prix des bijoutiers de Chennai' : 'Prix officiel IBJA') + '</b>' + (ind.date ? ' du ' + escapeHtml(ind.date) : '') + '.' : '🇮🇳 Prix indien indisponible pour le moment.'} Hors GST (3 %) et hors façon.</p>
      <a class="btn-outline btn-full or-inde" href="https://www.angelone.in/gold-rates-today/gold-rate-in-chennai" target="_blank" rel="noopener">🇮🇳 Voir le détail à Chennai (Angel One) →</a>`;
    if (o && o.maj) { const dd = new Date(o.maj); if (!isNaN(dd)) document.getElementById('orSource').textContent = '🇫🇷 Cours international (spot) du ' + dd.toLocaleDateString('fr-FR') + ' à ' + dd.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) + ' · XAUS · 🇮🇳 Angel One'; }
  });
}

/* ===================== PASTILLES « NOUVEAU » (comme WhatsApp) ===================== */
// Chaque membre a sa date de dernière visite (sur son téléphone) pour les Actus et l'Agenda du club.
function lireVu(cle) { try { const v = parseInt(localStorage.getItem('pvk_vu_' + cle), 10); return isNaN(v) ? null : v; } catch (e) { return null; } }
function marquerVu(cle) { try { localStorage.setItem('pvk_vu_' + cle, String(Date.now())); } catch (e) {} majBadges(); }
function poserBadge(id, n) {
  const el = document.getElementById(id); if (!el) return;
  el.textContent = n > 9 ? '9+' : String(n); el.classList.toggle('hidden', !n);
}
let badgeTimer = null;
function majBadges() {
  if (!db || !currentUser) return;
  compterChat();
  ['news', 'agenda'].forEach(cle => { if (lireVu(cle) === null) { try { localStorage.setItem('pvk_vu_' + cle, String(Date.now())); } catch (e) {} } });
  Promise.all([fbListP('news'), fbListP('agenda')]).then(function(r) {
    const nouveaux = (l, cle) => (l || []).filter(x => (x.ts || 0) > (lireVu(cle) || Date.now())).length;
    const nN = currentPage === 'actualites' ? 0 : nouveaux(r[0], 'news');
    const nA = currentPage === 'agenda' ? 0 : nouveaux(r[1], 'agenda');
    poserBadge('badgeActus', nN); poserBadge('badgeAgenda', nA); poserBadge('badgeCloche', nN + nA);
    try {   // pastille sur l'icône de l'appli (téléphones qui le permettent)
      if (navigator.setAppBadge) { if (nN + nA) navigator.setAppBadge(nN + nA).catch(function(){}); else navigator.clearAppBadge().catch(function(){}); }
    } catch (e) {}
  });
  if (!badgeTimer) {
    badgeTimer = setInterval(function() { if (!document.hidden) majBadges(); }, 60000);
    document.addEventListener('visibilitychange', function() { if (!document.hidden) majBadges(); });
  }
}

/* ===================== 💬 DISCUSSION DU CLUB (messages éphémères 24 h) ===================== */
// chat/<id> = { uid, nom, texte, ts } — lu et écrit par les membres actifs ; effacé au bout de 24 h (règles Firebase).
const CHAT_DUREE = 24 * 3600 * 1000;
let chatMessages = [], chatRef = null, chatPoll = null, chatNettoye = 0, chatEdition = null;

function nomCourt(u) { return ((u.prenom || '') + (u.nom ? ' ' + u.nom.charAt(0).toUpperCase() + '.' : '')).trim() || 'Membre'; }

function renderChat() {
  const ok = canAccess('chat');
  document.getElementById('chatAccessMsg').classList.toggle('hidden', ok);
  document.getElementById('chatSaisie').classList.toggle('hidden', !ok);
  const l = document.getElementById('chatListe');
  if (!ok || !db) { l.innerHTML = ''; return; }
  l.innerHTML = '<p class="vide">⏳ Chargement…</p>';
  ecouterChat();
  nettoyerChat();
}
function ecouterChat() {
  arreterChat();
  const recevoir = function(v) {
    const lim = Date.now() - CHAT_DUREE;
    chatMessages = Object.keys(v || {}).map(k => Object.assign({ id: k }, v[k])).filter(m => (m.ts || 0) > lim).sort((a, b) => a.ts - b.ts);
    afficherChat();
    if (currentPage === 'chat') marquerVu('chat');
  };
  const ref = db.ref('chat');
  if (typeof ref.on === 'function') {   // temps réel (Firebase)
    chatRef = ref; ref.on('value', s => recevoir(s.val()), () => { document.getElementById('chatListe').innerHTML = '<p class="vide">Discussion indisponible (connexion ?).</p>'; });
  } else {                              // mode démo : on relit toutes les 3 s
    const lire = () => ref.once('value').then(s => recevoir(s.val())).catch(function(){});
    lire(); chatPoll = setInterval(lire, 3000);
  }
}
function arreterChat() {
  if (chatRef) { try { chatRef.off('value'); } catch (e) {} chatRef = null; }
  if (chatPoll) { clearInterval(chatPoll); chatPoll = null; }
}
function heureChat(ts) {
  const d = new Date(ts), auj = new Date();
  const h = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === auj.toDateString() ? h : 'hier ' + h;
}
function afficherChat() {
  const l = document.getElementById('chatListe'); if (!l) return;
  const moi = currentUser && currentUser.id, isAdmin = currentUser && currentUser.role === 'admin';
  const enBas = l.scrollHeight - l.scrollTop - l.clientHeight < 80 || !l.dataset.init;
  if (!chatMessages.length) { l.innerHTML = '<p class="vide chat-vide">Aucun message pour le moment.<br/>Lancez la discussion ! 👋</p>'; l.dataset.init = '1'; return; }
  let precedent = null;
  l.innerHTML = chatMessages.map(m => {
    const mien = m.uid === moi, suite = precedent && precedent.uid === m.uid && m.ts - precedent.ts < 5 * 60000;
    precedent = m;
    const texte = escapeHtml(m.texte || '').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
    return `<div class="chat-msg${mien ? ' mien' : ''}${suite ? ' suite' : ''}">
      ${!mien && !suite ? `<div class="chat-nom">${escapeHtml(m.nom || 'Membre')}</div>` : ''}
      <div class="chat-bulle">${texte}<span class="chat-heure">${m.modif ? '<i>modifié</i> · ' : ''}${heureChat(m.ts)}${mien ? ` <button class="chat-suppr" onclick="modifierMessage('${m.id}')" aria-label="Modifier">✏️</button>` : ''}${mien || isAdmin ? ` <button class="chat-suppr" onclick="supprimerMessage('${m.id}')" aria-label="Supprimer">🗑️</button>` : ''}</span></div>
    </div>`;
  }).join('');
  l.dataset.init = '1';
  if (enBas) setTimeout(() => window.scrollTo(0, document.body.scrollHeight), 30);
}
function ajusterChat(t) { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 120) + 'px'; }
function toucheChat(e) { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer:fine)').matches) { e.preventDefault(); envoyerMessage(); } }
function envoyerMessage() {
  if (!db || !currentUser || !canAccess('chat')) return;
  const t = document.getElementById('chatTexte'), texte = (t.value || '').trim().slice(0, 500);
  if (!texte) return;
  if (chatEdition) {   // modification d'un message existant
    const id = chatEdition; annulerModifMessage();
    db.ref('chat/' + id).update({ texte: texte, modif: Date.now() }).then(function() { if (chatPoll) ecouterChat(); })
      .catch(function() { showToast('⚠️ Modification impossible'); });
    return;
  }
  const msg = { uid: currentUser.id, nom: nomCourt(currentUser), texte: texte, ts: Date.now() };
  t.value = ''; ajusterChat(t);
  db.ref('chat').push(msg).then(function() { if (chatPoll) ecouterChat(); })
    .catch(function() { t.value = texte; showToast('⚠️ Message non envoyé'); });
}
function modifierMessage(id) {
  const m = chatMessages.find(x => x.id === id); if (!m || m.uid !== currentUser.id) return;
  chatEdition = id;
  const t = document.getElementById('chatTexte'); t.value = m.texte || ''; ajusterChat(t); t.focus();
  document.getElementById('chatEdition').classList.remove('hidden');
}
function annulerModifMessage() {
  chatEdition = null;
  const t = document.getElementById('chatTexte'); t.value = ''; ajusterChat(t);
  document.getElementById('chatEdition').classList.add('hidden');
}
function supprimerMessage(id) {
  if (!confirm('Supprimer ce message ?')) return;
  db.ref('chat/' + id).remove().then(function() { if (chatPoll) ecouterChat(); }).catch(() => showToast('⚠️ Suppression impossible'));
}
// Efface les messages de plus de 24 h (au plus une fois toutes les 10 minutes)
function nettoyerChat() {
  if (!db || Date.now() - chatNettoye < 600000) return;
  chatNettoye = Date.now();
  db.ref('chat').once('value').then(function(s) {
    const lim = Date.now() - CHAT_DUREE;
    s.forEach(c => { const v = c.val() || {}; if ((v.ts || 0) < lim) db.ref('chat/' + c.key).remove().catch(function(){}); });
  }).catch(function(){});
}
// Pastille : messages des autres depuis la dernière visite
function compterChat() {
  if (!db || !currentUser || !canAccess('chat')) { poserBadge('badgeChat', 0); return; }
  if (lireVu('chat') === null) { try { localStorage.setItem('pvk_vu_chat', String(Date.now())); } catch (e) {} }
  db.ref('chat').once('value').then(function(s) {
    const vu = lireVu('chat') || Date.now(), lim = Date.now() - CHAT_DUREE; let n = 0;
    s.forEach(c => { const v = c.val() || {}; if (v.uid !== currentUser.id && (v.ts || 0) > vu && v.ts > lim) n++; });
    poserBadge('badgeChat', currentPage === 'chat' ? 0 : n);
  }).catch(function(){});
  nettoyerChat();
}

/* ===================== « JE VIENS CE SOIR » ===================== */
// presences/<AAAA-MM-JJ>/<uid> = { nom, ts } — chacun ne peut écrire que sa propre ligne (règles Firebase)
let presencesCache = {};   // { uid: {nom, ts} } pour aujourd'hui

function chargerPresences(callback) {
  if (!db) { callback(null); return; }
  db.ref('presences/' + dateISO(new Date())).once('value')
    .then(s => { presencesCache = s.val() || {}; callback(presencesCache); })
    .catch(() => callback(null));
}

function renderPresence() {
  const carte = document.getElementById('presenceCard');
  if (!carte) return;
  const adherent = currentUser && (currentUser.role === 'admin' || isAbonnementActif(currentUser));
  carte.classList.toggle('hidden', !adherent);
  if (!adherent) return;
  const c = document.getElementById('presenceContenu');
  c.innerHTML = '<p class="vide">⏳ Chargement…</p>';
  chargerPresences(function(p) {
    if (p === null) { c.innerHTML = '<p class="vide">Indisponible pour le moment.</p>'; return; }
    const liste = Object.keys(p).map(uid => Object.assign({ uid: uid }, p[uid])).sort((a,b) => (a.ts||0) - (b.ts||0));
    const moi = !!p[currentUser.id];
    c.innerHTML = `
      <div class="pres-compte"><span class="pres-nb">${liste.length}</span> joueur${liste.length > 1 ? 's' : ''} ${liste.length > 1 ? 'viennent' : 'vient'} ce soir</div>
      ${liste.length ? `<div class="pres-noms">${liste.map(x => `<span class="pres-nom${x.uid === currentUser.id ? ' moi' : ''}">${escapeHtml(ALIAS.uid[x.uid] || x.nom || '')}</span>`).join('')}</div>`
                     : '<p class="pf-note">Personne pour l\'instant. Soyez le premier !</p>'}
      <button class="${moi ? 'btn-outline' : 'btn-primary'} btn-full mt-8" onclick="basculerPresence()">${moi ? 'Finalement, je ne viens pas' : '✋ Je viens ce soir'}</button>`;
  });
}

function basculerPresence() {
  if (!currentUser || !db) return;
  const ref = db.ref('presences/' + dateISO(new Date()) + '/' + currentUser.id);
  const vient = !presencesCache[currentUser.id];
  const action = vient
    ? ref.set({ nom: ((currentUser.prenom || '') + ' ' + (currentUser.nom || '')).trim().slice(0, 79) || 'Adhérent', ts: Date.now() })
    : ref.remove();
  action.then(function() {
    if (vient) celebrer(document.querySelector('#presenceContenu .btn-primary, #presenceContenu .btn-outline'));
    showToast(vient ? '✋ C\'est noté, à ce soir !' : 'C\'est noté, vous ne venez pas ce soir');
    renderPresence();
  }).catch(function(e) {
    showToast(/permission/i.test((e && (e.code || e.message)) || '') ? '⚠️ Refusé par Firebase : les règles doivent être mises à jour (presences)' : '⚠️ Enregistrement impossible');
  });
}

// L'admin fait le ménage : on efface les présences de plus de 7 jours
function nettoyerPresences() {
  if (!db || !currentUser || currentUser.role !== 'admin') return;
  const limite = new Date(); limite.setDate(limite.getDate() - 7);
  const lim = dateISO(limite);
  db.ref('presences').once('value').then(function(s) {
    const maj = {};
    s.forEach(function(j) { if (j.key < lim) maj['presences/' + j.key] = null; });
    if (Object.keys(maj).length) db.ref().update(maj).catch(function(){});
  }).catch(function(){});
}

/* ===================== MON PROFIL ===================== */
function renderProfil() {
  if (!currentUser) return;
  document.getElementById('pfPrenom').value    = currentUser.prenom || '';
  document.getElementById('pfNom').value       = currentUser.nom || '';
  document.getElementById('pfTel').value       = currentUser.tel || '';
  document.getElementById('pfNaissance').value = currentUser.naissance || '';
  document.getElementById('pfAdresse').value   = currentUser.adresse || '';
  document.getElementById('pfEmail').value     = currentUser.email || '';
}
function enregistrerProfil(e) {
  e.preventDefault();
  if (!currentUser) return;
  const maj = {
    prenom:    document.getElementById('pfPrenom').value.trim(),
    nom:       document.getElementById('pfNom').value.trim(),
    naissance: document.getElementById('pfNaissance').value,
    adresse:   document.getElementById('pfAdresse').value.trim(),
    email:     document.getElementById('pfEmail').value.trim().toLowerCase()
  };
  if (!maj.prenom || !maj.nom || !maj.adresse || !maj.naissance) { showToast('⚠️ Nom, prénom, adresse et date de naissance obligatoires'); return; }
  const dn = new Date(maj.naissance);
  if (isNaN(dn.getTime()) || dn > new Date() || dn.getFullYear() < 1900) { showToast('⚠️ Date de naissance invalide'); return; }
  const nouveau = Object.assign({}, currentUser, maj);
  fbSaveProfil(nouveau).then(function() {
    currentUser = nouveau; saveCurrentUser(nouveau);
    const users = getUsers(), i = users.findIndex(u => u.id === nouveau.id);
    if (i >= 0) { users[i] = Object.assign(users[i], maj); saveUsers(users); }
    updateSidebar();
    showToast('✅ Profil enregistré');
  }).catch(function() { showToast('⚠️ Enregistrement impossible (connexion ?)'); });
}

/* ===================== CARTE MEMBRE ===================== */
function renderCarte() {
  const actif = canAccess('carte');
  document.getElementById('carteAccessMsg').classList.toggle('hidden', actif);
  document.getElementById('carteContent').classList.toggle('hidden', !actif);
  if (!actif || !currentUser) return;
  document.getElementById('mcAvatar').textContent  = initials(currentUser.prenom, currentUser.nom);
  document.getElementById('mcName').textContent    = `${currentUser.prenom} ${currentUser.nom}`;
  document.getElementById('mcNum').textContent     = `#${currentUser.id}`;
  const ok = isAbonnementActif(currentUser);
  document.getElementById('mcStatus').innerHTML   = ok ? '<span class="badge-active">✓ ACTIF</span>' : '<span class="badge-active badge-expired">✗ INACTIF</span>';
  document.getElementById('mcValidity').textContent = ok ? 'Valide — sans date de fin' : 'En attente de validation';
  document.getElementById('cardEmail').textContent   = currentUser.email;
  document.getElementById('cardTel').textContent     = currentUser.tel || 'Non renseigné';
  document.getElementById('cardInscrit').textContent = `Inscrit le ${currentUser.inscritLe}`;
  renderQR();
}

function renderQR() {
  const qrDiv = document.getElementById('mcQr');
  const size = 40, cells = 7, cell = size/cells;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle='#fff'; ctx.fillRect(0,0,size,size);
  const seed = (currentUser?.id||'U000001').split('').reduce((a,c)=>a+c.charCodeAt(0),0);
  const rng = i => ((seed*1664525+i*22695477)&0x7fffffff)%2;
  ctx.fillStyle = '#C41E3A';
  for (let r=0;r<cells;r++) for (let c=0;c<cells;c++) if (rng(r*cells+c)) ctx.fillRect(c*cell,r*cell,cell-.5,cell-.5);
  [[0,0],[0,4],[4,0]].forEach(([cr,cc])=>{
    ctx.fillStyle='#C41E3A'; ctx.fillRect(cc*cell,cr*cell,3*cell,3*cell);
    ctx.fillStyle='#fff';    ctx.fillRect(cc*cell+cell*.4,cr*cell+cell*.4,cell*1.2,cell*1.2);
    ctx.fillStyle='#C41E3A'; ctx.fillRect(cc*cell+cell,cr*cell+cell,cell,cell);
  });
  qrDiv.innerHTML=''; qrDiv.appendChild(canvas);
}

/* ===================== ABONNEMENT ===================== */
function renderAbonnement() {
  if (!currentUser) return;
  const actif = isAbonnementActif(currentUser);
  const abo   = currentUser.abonnement;
  document.getElementById('aboStatut').textContent = actif ? '✅ Actif' : '❌ Inactif';
  document.getElementById('aboStatut').style.color = actif ? '#22c55e' : '#ef4444';
  document.getElementById('aboSaison').textContent  = PERIODE_COTISATION;
  document.getElementById('aboPaiement').textContent= abo?.paiement || '—';
  document.getElementById('aboExpire').textContent  = 'Sans date de fin';
  document.getElementById('renewSection').classList.toggle('hidden', actif);
  renderMesPaiements(currentUser.paiements);
  // Rafraîchir depuis Firebase (l'admin a pu cocher des mois depuis un autre appareil)
  fbLoadPaiements(currentUser.id, function(p) {
    if (p === null || !currentUser) return;
    currentUser.paiements = p; saveCurrentUser(currentUser);
    var users = getUsers(), idx = users.findIndex(function(u){ return u.id === currentUser.id; });
    if (idx >= 0) { users[idx].paiements = p; saveUsers(users); }
    if (currentPage === 'abonnement') renderMesPaiements(p);
  });
}

function renderMesPaiements(p) {
  var card = document.getElementById('mesPaiementsCard');
  if (!card) return;
  // L'admin est aussi adhérent : il voit ses propres paiements comme tout le monde
  document.getElementById('mesPaiements').innerHTML = buildGrilleMois(p, null, false);
}

function renewSubscription() {
  var users=getUsers(), idx=users.findIndex(function(u){return u.id===currentUser.id;}); if(idx<0)return;
  var saison=getSaison(new Date());
  users[idx].abonnement={saison:saison,paiement:getPaiementDate(),expire:getExpiry(saison),statut:'actif'};
  saveUsers(users); currentUser=users[idx]; saveCurrentUser(currentUser);
  showToast('✅ Abonnement renouvelé !'); renderAbonnement();
}

/* ===================== MEMBRES (annuaire Firebase) ===================== */
let membreFilter = 'tous';
let annuaireCache = [];

function renderMembres() {
  const actif = canAccess('membres');
  document.getElementById('membresAccessMsg').classList.toggle('hidden', actif);
  document.getElementById('membresContent').classList.toggle('hidden', !actif);
  if (!actif) return;
  document.getElementById('membresContainer').innerHTML = '<div class="membres-empty">⏳ Chargement…</div>';
  lireNbHorsAppli().then(function() { fbList('annuaire', function(list) {
    if (list === null) { document.getElementById('membresContainer').innerHTML = '<div class="membres-empty">Annuaire indisponible (connexion ?).</div>'; return; }
    annuaireCache = list.filter(u => u.actif);
    renderMembreStats();
    filterMembres();
  }); });
}

function renderMembreStats() {
  const bureau = annuaireCache.filter(u => BUREAU_FONCTIONS.includes(u.fonction||'')).length;
  // Tant que personne n'a de fonction au bureau, on n'affiche ni le compteur ni le filtre « Bureau »
  document.getElementById('filterBureau')?.classList.toggle('hidden', !bureau);
  if (!bureau && membreFilter === 'bureau') membreFilter = 'tous';
  document.getElementById('membreStats').innerHTML = `
    <div class="mstat actif"><span class="mstat-val">${annuaireCache.length + nbHorsAppli}</span><span class="mstat-lbl">Adhérents</span></div>
    ${bureau ? `<div class="mstat bureau"><span class="mstat-val">${bureau}</span><span class="mstat-lbl">Bureau</span></div>` : ''}
  `;
}

function setMembreFilter(f) {
  membreFilter = f;
  ['tous','bureau'].forEach(x => {
    document.getElementById('filter'+x.charAt(0).toUpperCase()+x.slice(1))?.classList.toggle('active', x===f);
  });
  filterMembres();
}

function filterMembres() {
  const q = (document.getElementById('membreSearch')?.value||'').toLowerCase();
  let users = annuaireCache.slice();
  if (membreFilter === 'bureau') users = users.filter(u => BUREAU_FONCTIONS.includes(u.fonction||''));
  if (q) users = users.filter(u => `${u.prenom} ${u.nom} ${u.alias||''} ${u.fonction||''}`.toLowerCase().includes(q));
  users.sort((a,b) => {
    const ai = BUREAU_FONCTIONS.indexOf(a.fonction||''), bi = BUREAU_FONCTIONS.indexOf(b.fonction||'');
    if (ai !== -1 && bi === -1) return -1;
    if (ai === -1 && bi !== -1) return 1;
    if (ai !== -1 && bi !== -1) return ai - bi;
    return `${a.nom}${a.prenom}`.localeCompare(`${b.nom}${b.prenom}`);
  });
  const c = document.getElementById('membresContainer');
  c.innerHTML = users.length ? users.map(buildMembreCard).join('') : '<div class="membres-empty">Aucun membre trouvé.</div>';
}

function buildMembreCard(u) {
  const isBureau = BUREAU_FONCTIONS.includes(u.fonction||'');
  const tel = escapeHtml(u.tel || '');
  return `
  <div class="membre-detail-card">
    <div class="mdc-header">
      <div class="mdc-avatar ${isBureau?'gold':''}">${initials(u.prenom, u.nom)}</div>
      <div class="mdc-identity">
        <div class="mdc-name">${u.alias ? `${escapeHtml(u.alias)} <span class="mdc-vrai-nom">${escapeHtml(u.prenom||'')} ${escapeHtml(u.nom||'')}</span>` : `${escapeHtml(u.prenom||'')} ${escapeHtml(u.nom||'')}`}</div>
      </div>
    </div>
    ${tel ? `<div class="mdc-contacts">
      <a href="tel:${tel}" class="mdc-contact-row">
        <div class="mdc-contact-icon tel">📞</div>
        <div class="mdc-contact-info"><div class="mdc-contact-label">Portable</div><div class="mdc-contact-val masque">Numéro masqué</div></div>
        <div class="mdc-contact-action">Appeler</div>
      </a></div>` : ''}
  </div>`;
}

/* ===================== ADMIN ===================== */
function renderAdmin() {
  if (!currentUser || currentUser.role !== 'admin') return;
  // Charger depuis Firebase pour voir TOUS les membres
  document.getElementById('adminMembersContainer').innerHTML = '<p style="text-align:center;color:var(--text-muted);padding:16px">⏳ Chargement des membres…</p>';
  fbLoadAllUsers(function(fbUsers) {
    if (fbUsers === null) {
      showToast('⚠️ Impossible de charger les membres (droits ou connexion)');
      renderAdminWithUsers(getUsers());
      return;
    }
    saveUsers(fbUsers);
    renderAdminWithUsers(fbUsers);
    synchroniserAnnuaire(fbUsers);
  });
}

// Garder l'annuaire aligné sur les profils et les statuts (écriture admin)
function synchroniserAnnuaire(users) {
  if (!db) return;
  var maj = {};
  users.forEach(function(u) {
    if (!u.prenom && !u.nom) return;
    var f = ficheAnnuaire(u);
    Object.keys(f).forEach(function(k){ maj['annuaire/' + u.id + '/' + k] = f[k]; });
    maj['annuaire/' + u.id + '/actif'] = isAbonnementActif(u);
    if (u.inscritLe) maj['annuaire/' + u.id + '/inscritLe'] = u.inscritLe;   // pour l'actualité « Bienvenue »
    var an = jourAnniv(u.naissance); if (an) maj['annuaire/' + u.id + '/anniv'] = an;   // MM-JJ, sans l'année
  });
  if (Object.keys(maj).length) db.ref().update(maj).catch(function(e){ console.warn('annuaire:', e.message); });
}


/* ===================== ARGENT RÉCOLTÉ ===================== */
// Les cotisations payées sans compte dans l'appli sont saisies par l'admin.
// Le détail (noms, montants) reste privé : users/<admin>/horsAppli. Seul le total est publié dans config/caisse.
let caisseUsers = [], horsAppli = [];
function refHorsAppli() { return db.ref('users/' + currentUser.id + '/horsAppli'); }
function chargerHorsAppli() {
  if (!db || !currentUser || currentUser.role !== 'admin') return;
  fbList('users/' + currentUser.id + '/horsAppli', function(list) {
    horsAppli = (list || []).sort((a,b) => (b.date || '').localeCompare(a.date || '') || (b.ts||0) - (a.ts||0));
    afficherHorsAppli();
  });
}
function totauxCaisse() {
  const appliPayeurs = caisseUsers.filter(u => paiementsResume(u.paiements).montant > 0);
  const appli = appliPayeurs.reduce((t, u) => t + paiementsResume(u.paiements).montant, 0);
  const hors = horsAppli.reduce((t, h) => t + (+h.montant || 0), 0);
  const nomsHors = new Set(horsAppli.map(h => String(h.nom || '').trim().toLowerCase()));
  // Récolté par mois : cotisations cochées (mois payé) + cotisations hors appli (mois de la date saisie)
  const parMois = {};
  caisseUsers.forEach(u => MOIS_COTISATION.forEach(m => { if ((u.paiements || {})[m]) parMois[m] = (parMois[m] || 0) + COTISATION_MOIS; }));
  horsAppli.forEach(h => { const m = String(h.date || '').slice(0, 7); if (/^\d{4}-\d{2}$/.test(m)) parMois[m] = Math.round(((parMois[m] || 0) + (+h.montant || 0)) * 100) / 100; });
  return { appli: appli, hors: hors, total: Math.round((appli + hors) * 100) / 100, nb: appliPayeurs.length + nbHorsAppliSansCompte(), parMois: parMois };
}
function afficherHorsAppli() {
  const t = totauxCaisse();
  const st = document.getElementById('statCA'); if (st) st.textContent = fmtEuro(t.total) + '€';
  const h = nbHorsAppliSansCompte();
  const sT = document.getElementById('statTotal'), sA = document.getElementById('statActifs');
  if (sT) sT.textContent = caisseUsers.length + h;
  if (sA) sA.textContent = caisseUsers.filter(u => isAbonnementActif(u)).length + h;
  const r = document.getElementById('horsAppliResume');
  if (r) r.innerHTML = `Appli : <b>${fmtEuro(t.appli)} €</b> · Hors appli : <b>${fmtEuro(t.hors)} €</b> · <span class="ha-total">Total : ${fmtEuro(t.total)} €</span>`;
  const l = document.getElementById('horsAppliListe');
  if (l) l.innerHTML = horsAppli.length ? horsAppli.map(h => `<div class="ha-ligne">
      <div><b>${escapeHtml(h.nom || '')}</b><span>${h.date ? new Date(h.date).toLocaleDateString('fr-FR') : ''}${h.note ? ' · ' + escapeHtml(h.note) : ''}</span></div>
      <div class="ha-montant">${fmtEuro(+h.montant || 0)} €</div>
      <button class="ha-del" onclick="adminSupprimerHorsAppli('${h.id}')" aria-label="Supprimer">🗑️</button></div>`).join('')
    : '<p class="vide">Aucune cotisation hors appli pour le moment.</p>';
  publierCaisse(t);
}
let nbHorsAppli = 0;
function nbHorsAppliSansCompte() {
  const norm = x => String(x || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const connus = new Set();
  caisseUsers.forEach(u => { [u.prenom + ' ' + u.nom, u.nom + ' ' + u.prenom].forEach(n => connus.add(norm(n))); });
  const noms = new Set(horsAppli.map(h => norm(h.nom)).filter(n => n && !connus.has(n)));
  return noms.size;
}
// Nombre publié par l'admin (lisible par tous les membres)
function lireNbHorsAppli() {
  if (!db) return Promise.resolve(0);
  return db.ref('config/caisse/horsAppliNb').once('value').then(s => { nbHorsAppli = +s.val() || 0; return nbHorsAppli; }).catch(() => 0);
}
function publierCaisse(t) {
  if (!db || !currentUser || currentUser.role !== 'admin') return;
  db.ref('config/caisse').update({ encaisse: t.total, nb: t.nb, horsAppliNb: nbHorsAppliSansCompte(), parMois: t.parMois || null, maj: Date.now() }).catch(function(){});
  nbHorsAppli = nbHorsAppliSansCompte();
}
function adminAjouterHorsAppli() {
  if (!db || !currentUser || currentUser.role !== 'admin') return;
  const nom = (document.getElementById('haNom').value || '').trim();
  const montant = Math.round((parseFloat((document.getElementById('haMontant').value || '').replace(',', '.')) || 0) * 100) / 100;
  const date = document.getElementById('haDate').value || dateISO(new Date());
  const note = (document.getElementById('haNote').value || '').trim();
  if (!nom || montant <= 0) { showToast('⚠️ Indiquez le nom et le montant'); return; }
  refHorsAppli().push({ nom: nom.slice(0, 60), montant: montant, date: date, note: note.slice(0, 80), ts: Date.now() })
    .then(function() { ['haNom','haNote'].forEach(id => document.getElementById(id).value = ''); document.getElementById('haMontant').value = '5';
      showToast('💰 Cotisation ajoutée'); chargerHorsAppli(); })
    .catch(function() { showToast('⚠️ Ajout impossible'); });
}
function adminSupprimerHorsAppli(id) {
  if (!confirm('Supprimer cette cotisation ?')) return;
  refHorsAppli().child(id).remove().then(function(){ showToast('🗑️ Cotisation supprimée'); chargerHorsAppli(); })
    .catch(function(){ showToast('⚠️ Suppression impossible'); });
}
// Carte visible par tous les membres actifs (page « Le Club »)
/* ===================== COMPTES + MATÉRIEL DU CLUB (page « Le Club ») ===================== */
// config/caisse (total récolté, publié par l'admin) et config/materiel (achats) : lus par les membres, écrits par l'admin.
const CATS_MATERIEL = { cercle:['⭕','Cercles'], cochonnet:['🟡','Cochonnets'], lampe:['💡','Éclairage'], mesure:['📏','Mesure'], boules:['⚫','Boules'], rangement:['🧳','Rangement'], autre:['📦','Autre'] };
const ETATS_MATERIEL = { bon:['✅','Bon état'], use:['🟠','Usé'], remplacer:['🔴','À remplacer'] };
let materielCache = [], matEdition = null;

function renderCaisseMembres() {
  const carte = document.getElementById('caisseCard'), sect = document.getElementById('materielSection');
  if (!carte || !sect) return;
  carte.classList.add('hidden'); sect.classList.add('hidden');
  if (!db || !canAccess('membres')) return;
  const isAdmin = currentUser && currentUser.role === 'admin';
  Promise.all([db.ref('config/caisse').once('value'), fbListP('config/materiel')]).then(function(r) {
    const c = r[0].val() || {}, list = r[1] || [];
    materielCache = list;
    const recolte = +c.encaisse || 0, depense = list.reduce((t, m) => t + (+m.prix || 0), 0), reste = Math.round((recolte - depense) * 100) / 100;
    if (recolte > 0 || list.length) {
      document.getElementById('matCaisse').innerHTML = `<div class="recolte"><span>${fmtEuro(recolte)} €</span>récoltés</div>
        <div><span>${fmtEuro(depense)} €</span>dépensés</div>
        <div class="reste${reste < 0 ? ' neg' : ''}"><span>${fmtEuro(reste)} €</span>restant</div>`;
      document.getElementById('caisseDetail').textContent = (c.nb ? c.nb + ' cotisant' + (c.nb > 1 ? 's' : '') + ' · ' : '') + (c.maj ? 'mis à jour le ' + new Date(c.maj).toLocaleDateString('fr-FR') : '');
      // Détail par mois
      const rec = c.parMois || {}, dep = {};
      list.forEach(m => { const k = String(m.date || '').slice(0, 7); if (/^\d{4}-\d{2}$/.test(k)) dep[k] = Math.round(((dep[k] || 0) + (+m.prix || 0)) * 100) / 100; });
      const mois = Array.from(new Set(Object.keys(rec).concat(Object.keys(dep)))).filter(k => (rec[k] || 0) || (dep[k] || 0)).sort().reverse();
      const pm = document.getElementById('caisseParMois');
      if (pm) pm.innerHTML = mois.length ? `<table class="caisse-mois"><thead><tr><th>Mois</th><th>Récolté</th><th>Dépensé</th></tr></thead><tbody>` +
        mois.map(k => `<tr><td>${nomMois(k)}</td><td class="r">${rec[k] ? '+' + fmtEuro(rec[k]) + ' €' : '—'}</td><td class="d">${dep[k] ? '−' + fmtEuro(dep[k]) + ' €' : '—'}</td></tr>`).join('') +
        `</tbody></table>` : '';
      carte.classList.remove('hidden');
    }
    if (list.length || isAdmin) { sect.classList.remove('hidden'); afficherMateriel(list, isAdmin); }
  }).catch(function(){});
}

function afficherMateriel(list, isAdmin) {
  document.getElementById('matOuvrir').classList.toggle('hidden', !isAdmin);
  const sel = document.getElementById('matCat');
  if (!sel.options.length) sel.innerHTML = Object.keys(CATS_MATERIEL).map(k => `<option value="${k}">${CATS_MATERIEL[k][0]} ${CATS_MATERIEL[k][1]}</option>`).join('');
  const l = document.getElementById('materielListe');
  if (!list.length) { l.innerHTML = '<p class="vide">Aucun matériel enregistré pour le moment.</p>'; return; }
  const nb = list.reduce((t, m) => t + (+m.qte || 1), 0), aRemplacer = list.filter(m => m.etat === 'remplacer').length;
  l.innerHTML = `<p class="mat-sous">${nb} objet${nb > 1 ? 's' : ''}${aRemplacer ? ` · 🔴 ${aRemplacer} à remplacer` : ''}</p>` +
    list.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(m => {
      const e = ETATS_MATERIEL[m.etat] || ETATS_MATERIEL.bon, cat = CATS_MATERIEL[m.cat] || CATS_MATERIEL.autre;
      return `<div class="mat-item">
        <div class="mat-haut"><div class="mat-nom">${cat[0]} ${escapeHtml(m.nom || '')} <span class="mat-qte">× ${+m.qte || 1}</span></div><span class="mat-etat ${ETATS_MATERIEL[m.etat] ? m.etat : 'bon'}">${e[0]} ${e[1]}</span></div>
        <div class="mat-info">${m.prix ? '💶 ' + fmtEuro(+m.prix) + ' €' : ''}${m.date ? ' · 🗓️ ' + formatDateFr(m.date) : ''}${m.garde ? ' · 👤 ' + escapeHtml(m.garde) : ''}</div>
        ${m.note ? `<div class="mat-note">${escapeHtml(m.note)}</div>` : ''}
        ${isAdmin ? `<div class="mat-admin"><button class="admin-btn" onclick="editerMateriel('${m.id}')">✏️ Modifier</button><button class="admin-btn del" onclick="supprimerMateriel('${m.id}')">🗑️</button></div>` : ''}
      </div>`;
    }).join('');
}
function ouvrirFormMateriel() {
  annulerEditionMateriel();
  document.getElementById('materielAdmin').classList.remove('hidden');
  document.getElementById('matNom').focus();
}
function viderFormMateriel() {
  ['matNom','matPrix','matDate','matGarde','matNote'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('matQte').value = 1; document.getElementById('matEtat').value = 'bon'; document.getElementById('matCat').selectedIndex = 0;
}
function adminEnregistrerMateriel() {
  if (!db || !currentUser || currentUser.role !== 'admin') return;
  const v = id => (document.getElementById(id).value || '').trim();
  const nom = v('matNom'); if (!nom) { showToast('⚠️ Indiquez le nom du matériel'); return; }
  const m = { nom: nom.slice(0, 80), cat: CATS_MATERIEL[v('matCat')] ? v('matCat') : 'autre', qte: Math.max(1, parseInt(v('matQte'), 10) || 1),
              prix: Math.max(0, Math.round((parseFloat(v('matPrix').replace(',', '.')) || 0) * 100) / 100), date: v('matDate') || dateISO(new Date()),
              etat: ETATS_MATERIEL[v('matEtat')] ? v('matEtat') : 'bon', garde: v('matGarde').slice(0, 60), note: v('matNote').slice(0, 150), ts: Date.now() };
  const modif = !!matEdition;
  const action = modif ? db.ref('config/materiel/' + matEdition).set(m) : db.ref('config/materiel').push(m);
  action.then(function() { showToast(modif ? '💾 Matériel modifié' : '📦 Matériel ajouté'); annulerEditionMateriel(); renderCaisseMembres(); })
    .catch(() => showToast('⚠️ Enregistrement impossible'));
}
function editerMateriel(id) {
  const m = materielCache.find(x => x.id === id); if (!m) return;
  matEdition = id;
  document.getElementById('matNom').value = m.nom || ''; document.getElementById('matCat').value = CATS_MATERIEL[m.cat] ? m.cat : 'autre';
  document.getElementById('matQte').value = m.qte || 1; document.getElementById('matPrix').value = m.prix || '';
  document.getElementById('matDate').value = m.date || ''; document.getElementById('matEtat').value = m.etat || 'bon';
  document.getElementById('matGarde').value = m.garde || ''; document.getElementById('matNote').value = m.note || '';
  document.getElementById('matFormTitre').textContent = '✏️ Modifier : ' + (m.nom || '');
  document.getElementById('materielAdmin').classList.remove('hidden');
  document.getElementById('materielAdmin').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function annulerEditionMateriel() {
  matEdition = null; viderFormMateriel();
  document.getElementById('matFormTitre').textContent = '➕ Ajouter du matériel';
  document.getElementById('materielAdmin').classList.add('hidden');
}
function supprimerMateriel(id) {
  if (!confirm('Supprimer ce matériel de l\'inventaire ?')) return;
  db.ref('config/materiel/' + id).remove().then(() => { showToast('🗑️ Matériel supprimé'); renderCaisseMembres(); })
    .catch(() => showToast('⚠️ Suppression impossible'));
}

function renderAdminWithUsers(users) {
  if (!renderAdminWithUsers.alias) { renderAdminWithUsers.alias = 1; chargerAlias(function() { renderAdminWithUsers(users); }); }
  renderStatsConnexions();
  var actifs  = users.filter(function(u){ return isAbonnementActif(u); });
  var expires = users.filter(function(u){ return !isAbonnementActif(u); });
  document.getElementById('statTotal').textContent   = users.length;
  document.getElementById('statActifs').textContent  = actifs.length;
  document.getElementById('statExpires').textContent = expires.length;
  var encaisse = users.reduce(function(s, u){ return s + paiementsResume(u.paiements).montant; }, 0);
  document.getElementById('statCA').textContent      = encaisse + '€';
  caisseUsers = users; chargerHorsAppli();
  renderAdminFinance(users);
  document.getElementById('adminMembersContainer').innerHTML = users.map(function(u) {
    var ok = isAbonnementActif(u);
    return '<div class="admin-member">' +
      '<div class="admin-avatar">' + initials(u.prenom, u.nom) + '</div>' +
      '<div class="admin-member-info">' +
        '<div class="admin-member-name">' + escapeHtml(u.prenom + ' ' + u.nom) + (ALIAS.uid[u.id] ? ' <span class="alias-tag">🏷️ ' + escapeHtml(ALIAS.uid[u.id]) + '</span>' : '') + '</div>' +
        '<div class="admin-member-email">' + (u.tel ? '📞 ' + u.tel : '') + (u.email ? (u.tel ? ' · ' : '') + u.email : '') + '</div>' +
      '</div>' +
      '<span class="admin-badge ' + (ok?'actif':'expire') + '">' + (ok?'Actif':'Inactif') + '</span>' +
      '<div class="admin-actions">' +
        '<button class="admin-btn" title="Alias" onclick="adminAlias(\'' + u.id + '\', \'' + escapeHtml((u.prenom + ' ' + u.nom).replace(/'/g, '’')) + '\')">🏷️</button>' +
        (!ok ? '<button class="admin-btn valid" title="Valider" onclick="adminValidate(\'' + u.id + '\')">✓</button>'
             : (u.role !== 'admin' ? '<button class="admin-btn pause" title="Désactiver" onclick="adminDesactiver(\'' + u.id + '\')">⏸</button>' : '')) +
        (u.role !== 'admin' ? '<button class="admin-btn del" onclick="adminDelete(\'' + u.id + '\')">✕</button>' : '') +
      '</div></div>';
  }).join('');
}
/* ----- Suivi des cotisations (admin uniquement) ----- */
function renderAdminFinance(users) {
  var c = document.getElementById('adminFinanceContainer');
  if (!c) return;
  var q = (document.getElementById('financeSearch')?.value || '').toLowerCase();
  // Tous les adhérents, y compris l'admin (il paie aussi sa cotisation)
  var list = users.filter(function(u){ return u.prenom || u.nom; })
    .filter(function(u){ return !q || (u.prenom + ' ' + u.nom).toLowerCase().includes(q); })
    .sort(function(a, b){ return (a.nom + a.prenom).localeCompare(b.nom + b.prenom); });
  if (!list.length) { c.innerHTML = '<p class="fin-vide">Aucun adhérent.</p>'; return; }
  c.innerHTML = list.map(function(u) {
    return '<div class="card fin-card" id="fin-' + u.id + '">' +
      '<div class="fin-head"><div class="admin-avatar">' + initials(u.prenom, u.nom) + '</div>' +
      '<div class="fin-ident"><div class="admin-member-name">' + u.prenom + ' ' + u.nom + '</div>' +
      '<div class="fin-meta">📞 ' + (u.tel || '—') + ' · 🎂 ' + formatDateFr(u.naissance) + '</div>' +
      '<div class="fin-meta">📍 ' + (u.adresse || '—') + '</div>' +
      '</div></div>' +
      buildGrilleMois(u.paiements, u.id, true) +
      '</div>';
  }).join('');
}
function filterFinance() { renderAdminFinance(getUsers()); }

// Seul l'admin attribue les fonctions (Président, Trésorier…) : elles apparaissent dans « Le Club » et l'annuaire
function adminChangerFonction(id, fonction) {
  if (!currentUser || currentUser.role !== 'admin' || !db) return;
  var users = getUsers(), idx = users.findIndex(function(u){ return u.id === id; });
  Promise.all([db.ref('users/' + id + '/fonction').set(fonction), db.ref('annuaire/' + id + '/fonction').set(fonction)])
    .then(function() {
      if (idx >= 0) { users[idx].fonction = fonction; saveUsers(users); }
      if (currentUser.id === id) { currentUser.fonction = fonction; saveCurrentUser(currentUser); }
      showToast('✅ Fonction : ' + fonction);
    })
    .catch(function() { showToast('⚠️ Modification impossible'); renderAdminFinance(getUsers()); });
}

function adminTogglePaiement(userId, mois, paye) {
  if (!currentUser || currentUser.role !== 'admin') return;
  var users = getUsers(), idx = users.findIndex(function(u){ return u.id === userId; });
  if (idx < 0) return;
  var p = Object.assign({}, users[idx].paiements || {});
  if (paye) p[mois] = true; else delete p[mois];
  fbSetPaiement(userId, mois, paye).then(function() {
    users[idx].paiements = p; saveUsers(users);
    var nom = MOIS_NOMS[parseInt(mois.split('-')[1], 10) - 1] + ' ' + mois.split('-')[0];
    showToast(paye ? '✅ ' + nom + ' payé' : '↩️ ' + nom + ' décoché');
    renderAdminWithUsers(users);
  }).catch(function() {
    showToast('⚠️ Enregistrement impossible (connexion ?)');
    renderAdminWithUsers(getUsers());
  });
}

function adminValidate(id){
  var users=getUsers(), idx=users.findIndex(function(u){return u.id===id;}); if(idx<0)return;
  var saison=getSaison(new Date());
  users[idx].abonnement={saison:saison,paiement:getPaiementDate(),expire:getExpiry(saison),statut:'actif'};
  saveUsers(users);
  fbSyncUser(users[idx]); // Sync Firebase
  if (currentUser && currentUser.id === id) { currentUser.abonnement = users[idx].abonnement; saveCurrentUser(currentUser); updateSidebar(); }
  if (db) db.ref('annuaire/' + id).update(Object.assign(ficheAnnuaire(users[idx]), { actif: true }, users[idx].inscritLe ? { inscritLe: users[idx].inscritLe } : {}, jourAnniv(users[idx].naissance) ? { anniv: jourAnniv(users[idx].naissance) } : {})).catch(function(){});
  showToast('✅ Adhésion validée'); renderAdmin();
}
function adminDesactiver(id){
  var users=getUsers(), idx=users.findIndex(function(u){return u.id===id;}); if(idx<0)return;
  if(!confirm('Désactiver ' + users[idx].prenom + ' ' + users[idx].nom + ' ? Il garde son compte et ses paiements, mais n\'a plus accès aux rubriques adhérents.'))return;
  users[idx].abonnement = Object.assign({}, users[idx].abonnement || {}, { statut:'inactif' });
  saveUsers(users);
  fbSyncUser(users[idx]);
  if (db) db.ref('annuaire/' + id + '/actif').set(false).catch(function(){});
  showToast('⏸ Adhérent désactivé'); renderAdmin();
}

function adminDelete(id){
  if(!confirm('Supprimer ce membre ? (son profil et ses paiements seront effacés)'))return;
  saveUsers(getUsers().filter(function(u){return u.id!==id;}));
  if(db) try { db.ref('users/'+id).remove(); db.ref('annuaire/'+id).remove(); } catch(e) {} // Supprimer Firebase
  showToast('🗑️ Membre supprimé'); renderAdmin();
}

/* ===================== UTILITAIRES ===================== */
function shareCard(){
  if(navigator.share) navigator.share({title:'Carte membre PVK',text:`${currentUser.prenom} ${currentUser.nom} — Pétanque Vetri Kazhagam`});
  else showToast('📋 Partagez votre carte membre !');
}
function scrollToSubmit() {
  var btn = document.getElementById('submitRegBtn');
  if (btn) btn.scrollIntoView({ behavior:'smooth', block:'center' });
}

function toggleSidebar(){document.getElementById('sidebar').classList.toggle('open');document.getElementById('sidebar-overlay').classList.toggle('active');}
function closeSidebar(){document.getElementById('sidebar').classList.remove('open');document.getElementById('sidebar-overlay').classList.remove('active');}
let toastTimer;
function showToast(msg){const t=document.getElementById('toast');t.textContent=msg;t.classList.remove('hidden');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.add('hidden'),3000);}
function openModal(title,body){document.getElementById('modalTitle').textContent=title;document.getElementById('modalBody').innerHTML=body;document.getElementById('modal').classList.remove('hidden');}
function closeModal(){document.getElementById('modal').classList.add('hidden');}

function refreshCurrentPage() {
  if (!currentPage || currentPage === 'login') return;
  switch(currentPage) {
    case 'accueil':    renderAccueil(); break;
    case 'club':       renderClub(); break;
    case 'membres':    renderMembres(); break;
    case 'admin':      renderAdmin(); break;
  }
}

/* ===================== INIT ===================== */
window.addEventListener('DOMContentLoaded', function() {
  nettoyerAnciennesDonnees();
  if (!fbAuth) return;
  // Firebase garde la session : reconnexion automatique si le membre ne s'est pas déconnecté
  fbAuth.onAuthStateChanged(function(authUser) {
    if (authUser && !currentUser && !authEnCours) {
      ouvrirSession(authUser).catch(function(e){ console.warn(e); });
    }
  });
});

function fmtEuro(n) { n = Number(n || 0); return n.toLocaleString('fr-FR', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }); }
