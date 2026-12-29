// Moteur de règles — Barbu / Taffaran, variante maison (32 cartes, 4 joueurs)
// Fonctions pures : chaque action renvoie un nouvel état (JSON simple).
(function (root) {
  'use strict';

  const SUITS = ['S', 'H', 'D', 'C']; // pique, coeur, carreau, trèfle
  const RANKS = ['7', '8', '9', '10', 'J', 'Q', 'K', 'A']; // ordre des suites (réussite, annonces)
  const DECK = [];
  for (const s of SUITS) for (const r of RANKS) DECK.push(r + s);

  const CONTRACTS = {
    roi: { name: 'Roi de cœur', short: 'Roi ♥' },
    dame: { name: 'Dame de pique', short: 'Dame ♠' },
    toutatout: { name: 'Tout atout', short: 'Tout atout' },
    belote: { name: 'Belote', short: 'Belote' },
    salade: { name: 'Salade', short: 'Salade' },
    plis: { name: 'Plis annoncés', short: 'Plis ann.' },
    reussite: { name: 'Réussite (Rio)', short: 'Rio' },
    dernier: { name: 'Dernier pli', short: 'Dernier pli' },
  };
  const CONTRACT_IDS = Object.keys(CONTRACTS);

  const suit = c => c[c.length - 1];
  const rank = c => c.slice(0, -1);
  const seqIdx = c => RANKS.indexOf(rank(c));

  // Force des cartes (plus grand = plus fort)
  const ORDER_NATURAL = ['7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const ORDER_PLAIN_BELOTE = ['7', '8', '9', 'J', 'Q', 'K', '10', 'A'];
  const ORDER_TRUMP = ['7', '8', 'Q', 'K', '10', 'A', '9', 'J'];
  const PTS_TRUMP = { J: 20, '9': 14, A: 11, '10': 10, K: 4, Q: 3, '8': 0, '7': 0 };
  const PTS_PLAIN = { A: 11, '10': 10, K: 4, Q: 3, J: 2, '9': 0, '8': 0, '7': 0 };

  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const clone = o => JSON.parse(JSON.stringify(o));

  function sortHand(h, st) {
    const so = { S: 0, H: 1, C: 2, D: 3 };
    return h.slice().sort((a, b) => so[suit(a)] - so[suit(b)] || seqIdx(a) - seqIdx(b));
  }

  // ---------- Création / partie ----------
  function newGame(contracts) {
    const list = CONTRACT_IDS.filter(id => contracts.includes(id));
    if (!list.length) throw new Error('Choisis au moins un jeu');
    return {
      v: 1,
      phase: 'lobby',
      contracts: list,
      players: [null, null, null, null],
      scores: [0, 0, 0, 0],
      history: [],
      log: [],
    };
  }

  function seat(st0, s, id, name) {
    const st = clone(st0);
    if (st.phase !== 'lobby') throw new Error('Partie déjà commencée');
    if (st.players[s] && st.players[s].id !== id) throw new Error('Place prise');
    st.players = st.players.map(p => (p && p.id === id ? null : p));
    st.players[s] = { id, name: String(name || 'Joueur').slice(0, 20) };
    st.v++;
    return st;
  }

  function leave(st0, id) {
    const st = clone(st0);
    if (st.phase !== 'lobby') throw new Error('Partie déjà commencée');
    st.players = st.players.map(p => (p && p.id === id ? null : p));
    st.v++;
    return st;
  }

  function start(st0, rng = Math.random) {
    const st = clone(st0);
    if (st.players.some(p => !p)) throw new Error('Il faut 4 joueurs');
    st.remaining = [0, 1, 2, 3].map(() => st.contracts.slice());
    st.dealNo = 0;
    st.buyer = Math.floor(rng() * 4);
    st.scores = [0, 0, 0, 0];
    st.history = [];
    st.jokerLeft = 4; st.joker = false;
    dealCards(st, rng);
    st.v++;
    return st;
  }

  function dealCards(st, rng) {
    const d = shuffle(DECK, rng);
    st.hands = [0, 1, 2, 3].map(i => sortHand(d.slice(i * 8, i * 8 + 8)));
    st.phase = 'choose';
    st.contract = null;
    st.trump = null;
    st.trick = [];
    st.leader = null;
    st.toPlay = st.buyer;
    st.won = [[], [], [], []]; // cartes ramassées
    st.tricksWon = [0, 0, 0, 0];
    st.trickNo = 0;
    st.lastTrick = null;
    st.bids = [null, null, null, null];
    st.annonces = [[], [], [], []];
    st.rows = null;
    st.finished = [];
    st.lastWinner = null;
    st.dealResult = null;
    st.broken = false; // cœur cassé (dame de pique)
    st.penalty = null;
    st.claim = null;
    st.rioPen = [0, 0, 0, 0];
    st.lastPlay = null;
    st.cheats = [];
    st.placed = [];
  }

  function choose(st0, s, c, target) {
    const st = clone(st0);
    if (st.joker) {
      if (st.phase !== 'choose' || s !== st.chooser) throw new Error("Ce n'est pas à toi de choisir");
      if (!Number.isInteger(target) || target === s || target < 0 || target > 3) throw new Error('Choisis un autre joueur');
      if (!st.contracts.includes(c)) throw new Error('Jeu non disponible');
      st.buyer = target; st.toPlay = target;
      s = target;
      st.remaining[s].push(c); // retiré juste en dessous
      log(st, `Joker : ${pname(st, st.chooser)} choisit pour ${pname(st, s)}`);
    }
    if (st.phase !== 'choose' || s !== st.buyer) throw new Error("Ce n'est pas à toi de choisir");
    if (!st.remaining[s].includes(c)) throw new Error('Jeu déjà joué');
    st.remaining[s] = st.remaining[s].filter(x => x !== c);
    st.contract = c;
    st.contract = c;
    log(st, `${pname(st, s)} choisit ${CONTRACTS[c].name}`);
    if (c === 'belote') {
      st.phase = 'trump';
    } else if (c === 'plis') {
      st.phase = 'bid';
      st.toPlay = s;
    } else if (c === 'reussite') {
      st.phase = 'play';
      st.rows = { S: null, H: null, D: null, C: null };
      st.toPlay = s;
    } else {
      beginPlay(st);
    }
    st.v++;
    return st;
  }

  function chooseTrump(st0, s, t) {
    const st = clone(st0);
    if (st.phase !== 'trump' || s !== st.buyer) throw new Error("Ce n'est pas à toi");
    if (!SUITS.includes(t)) throw new Error('Couleur invalide');
    st.trump = t;
    st.annonces = st.hands.map(h => findAnnonces(h, t));
    log(st, `Atout : ${SUIT_NAME[t]}`);
    beginPlay(st);
    st.v++;
    return st;
  }

  function bid(st0, s, n) {
    const st = clone(st0);
    if (st.phase !== 'bid' || s !== st.toPlay) throw new Error("Ce n'est pas à toi d'annoncer");
    n = Number(n);
    if (!Number.isInteger(n) || n < 0 || n > 8) throw new Error('Annonce invalide');
    if (forbiddenBid(st) === n) throw new Error(`Interdit : le total ferait 8`);
    st.bids[s] = n;
    log(st, `${pname(st, s)} annonce ${n} pli${n > 1 ? 's' : ''}`);
    if (st.bids.every(b => b !== null)) beginPlay(st);
    else st.toPlay = (s + 1) % 4;
    st.v++;
    return st;
  }

  // Le dernier à annoncer ne peut pas faire tomber le total sur 8
  function forbiddenBid(st) {
    if (st.phase !== 'bid') return null;
    const done = st.bids.filter(b => b !== null);
    if (done.length !== 3) return null;
    const f = 8 - done.reduce((a, b) => a + b, 0);
    return f >= 0 && f <= 8 ? f : null;
  }

  function beginPlay(st) {
    st.phase = 'play';
    let lead = st.buyer;
    if (st.contract === 'dame') lead = st.hands.findIndex(h => h.includes('7C'));
    st.leader = lead;
    st.toPlay = lead;
    st.trick = [];
  }

  // ---------- Cartes jouables ----------
  function legal(st, s) {
    if (st.phase !== 'play' || st.toPlay !== s) return [];
    const hand = st.hands[s];
    const c = st.contract;
    if (c === 'reussite') return hand.filter(x => reussiteOk(st.rows, x));
    const trick = st.trick;
    if (c === 'roi' && st.trickNo === 0) {
      let opts;
      if (!trick.length) {
        const nonH = hand.filter(x => suit(x) !== 'H');
        opts = nonH.length ? nonH : hand;
      } else {
        const led = suit(trick[0].c);
        const f = hand.filter(x => suit(x) === led);
        opts = f.length ? f : hand;
      }
      const noK = opts.filter(x => x !== 'KH');
      return noK.length ? noK : opts;
    }
    if (!trick.length) return hand.slice();
    const led = suit(trick[0].c);
    const follow = hand.filter(x => suit(x) === led);

    if (c === 'toutatout') {
      if (!follow.length) return hand.slice();
      const best = bestOfSuit(trick.map(t => t.c).filter(x => suit(x) === led), ORDER_TRUMP);
      const higher = follow.filter(x => ORDER_TRUMP.indexOf(rank(x)) > ORDER_TRUMP.indexOf(rank(best)));
      return higher.length ? higher : follow;
    }
    if (c === 'belote') {
      const T = st.trump;
      const trumps = hand.filter(x => suit(x) === T);
      const played = trick.map(t => t.c);
      const playedTrumps = played.filter(x => suit(x) === T);
      const overtrumps = () => {
        if (!playedTrumps.length) return trumps;
        const best = bestOfSuit(playedTrumps, ORDER_TRUMP);
        return trumps.filter(x => ORDER_TRUMP.indexOf(rank(x)) > ORDER_TRUMP.indexOf(rank(best)));
      };
      if (led === T) {
        if (!trumps.length) return hand.slice();
        const up = overtrumps();
        return up.length ? up : trumps;
      }
      if (follow.length) return follow;
      if (!trumps.length) return hand.slice();
      const up = overtrumps();
      return up.length ? up : trumps; // couper, monter, sinon pisser
    }
    return follow.length ? follow : hand.slice();
  }

  function bestOfSuit(cards, order) {
    return cards.reduce((b, x) => (order.indexOf(rank(x)) > order.indexOf(rank(b)) ? x : b));
  }

  function trickWinner(st, trick) {
    const led = suit(trick[0].c);
    if (st.contract === 'belote') {
      const tr = trick.filter(t => suit(t.c) === st.trump);
      if (tr.length) return tr.reduce((b, t) => (ORDER_TRUMP.indexOf(rank(t.c)) > ORDER_TRUMP.indexOf(rank(b.c)) ? t : b)).p;
      const f = trick.filter(t => suit(t.c) === led);
      return f.reduce((b, t) => (ORDER_PLAIN_BELOTE.indexOf(rank(t.c)) > ORDER_PLAIN_BELOTE.indexOf(rank(b.c)) ? t : b)).p;
    }
    const order = st.contract === 'toutatout' ? ORDER_TRUMP : ORDER_NATURAL;
    const f = trick.filter(t => suit(t.c) === led);
    return f.reduce((b, t) => (order.indexOf(rank(t.c)) > order.indexOf(rank(b.c)) ? t : b)).p;
  }

  // Réussite : les deux premiers coups sont obligatoirement des valets
  function reussiteOk(rows, c) {
    const started = Object.values(rows).filter(Boolean).length;
    const r = rows[suit(c)];
    if (started < 2) return rank(c) === 'J' && !r;
    const i = seqIdx(c);
    if (!r) return rank(c) === 'J';
    return i === r.hi + 1 || i === r.lo - 1;
  }

  // ---------- Jouer ----------
  function play(st0, s, card) {
    const st = clone(st0);
    if (st.phase !== 'play') throw new Error('Pas le moment de jouer');
    if (st.toPlay !== s) throw new Error("Ce n'est pas ton tour");
    if (!st.hands[s].includes(card)) throw new Error("Tu n'as pas cette carte");
    if (!legal(st, s).includes(card)) {
      st.cheats = (st.cheats || []).concat(s); // triche permise, à repérer
    }
    st.hands[s] = st.hands[s].filter(x => x !== card);

    if (st.contract === 'reussite') {
      const su = suit(card), i = seqIdx(card);
      const ok = reussiteOk(st.rows, card);
      st.placed = (st.placed || []).concat(card);
      if (ok) {
        const r = st.rows[su] || (st.rows[su] = { lo: i, hi: i });
        r.lo = Math.min(r.lo, i); r.hi = Math.max(r.hi, i);
      }
      const r = st.rows[su];
      if (r) { // absorbe les cartes posées en trichant
        while (st.placed.includes(RANKS[r.hi + 1] + su)) r.hi++;
        while (st.placed.includes(RANKS[r.lo - 1] + su)) r.lo--;
      }
      st.lastPlay = { p: s, c: card };
      if (!st.rioPen) st.rioPen = [0, 0, 0, 0]; // partie commencée avec l'ancienne version
      if (st.hands[s].length === 4 && st.hands[s].some(x => rank(x) === 'J')) {
        st.rioPen[s] -= 200;
        log(st, `${pname(st, s)} garde un valet à 4 cartes : −200`);
      }
      if (!st.hands[s].length) {
        st.finished.push(s);
        log(st, `${pname(st, s)} a fini (${st.finished.length}e)`);
      }
      if (st.finished.length >= 3) {
        const last = [0, 1, 2, 3].find(p => !st.finished.includes(p));
        st.finished.push(last);
        endDeal(st);
      } else {
        // après un as, on rejoue
        st.toPlay = rank(card) === 'A' && st.hands[s].length ? s : nextRio(st, s);
      }
      st.v++;
      return st;
    }

    if (st.contract === 'dame') {
      if (!st.trick.length && suit(card) === 'H' && !st.broken && st.hands[s].some(x => suit(x) !== 'H')) {
        // entame cœur interdite : −200, donne annulée, l'acheteur rechoisit
        const next = faute(st, s);
        next.history[next.history.length - 1].note = 'Cœur non ouvert : ' + pname(st, s);
        log(next, `${pname(st, s)} a entamé cœur avant l'ouverture : −200, on redonne`);
        return next;
      }
      if (st.trick.length && suit(card) === 'H' && suit(st.trick[0].c) !== 'H') st.broken = true;
    }
    st.trick.push({ p: s, c: card });
    if (st.trick.length < 4) {
      st.toPlay = (s + 1) % 4;
      st.v++;
      return st;
    }
    // pli complet
    const w = trickWinner(st, st.trick);
    const cards = st.trick.map(t => t.c);
    st.won[w].push(...cards);
    st.tricksWon[w]++;
    st.trickNo++;
    st.lastTrick = { cards: st.trick, winner: w };
    st.trick = [];
    st.leader = w;
    st.toPlay = w;
    st.lastWinner = w;

    const done =
      st.trickNo === 8 ||
      (st.contract === 'roi' && cards.includes('KH')) ||
      (st.contract === 'dame' && dameFinished(st));
    if (done) endDeal(st);
    st.v++;
    return st;
  }

  function dameFinished(st) {
    const all = st.won.flat();
    return all.includes('QS') && all.filter(c => suit(c) === 'H').length === 8;
  }

  function nextRio(st, s) {
    let p = (s + 1) % 4;
    while (st.finished.includes(p)) p = (p + 1) % 4;
    return p;
  }
  // Rio : passer est toujours permis (passer en pouvant jouer = triche)
  function pass(st0, s) {
    const st = clone(st0);
    if (st.phase !== 'play' || st.contract !== 'reussite' || st.toPlay !== s) throw new Error("Tu ne peux pas passer");
    if (legal(st, s).length) st.cheats = (st.cheats || []).concat(s);
    st.toPlay = nextRio(st, s);
    st.v++;
    return st;
  }

  // Passe automatiquement les joueurs qui ne peuvent pas poser (réussite)
  function autoPass(st) {
    for (let k = 0; k < 4; k++) {
      const p = st.toPlay;
      if (!st.finished.includes(p) && st.hands[p].some(x => reussiteOk(st.rows, x))) return;
      st.toPlay = (p + 1) % 4;
    }
    throw new Error('Blocage réussite (ne devrait jamais arriver)');
  }

  // ---------- Annonces (belote) ----------
  const SUIT_NAME = { S: 'Pique', H: 'Cœur', D: 'Carreau', C: 'Trèfle' };
  function findAnnonces(hand, trump) {
    const res = [];
    const used = new Set();
    const CARRE = { J: 200, '9': 150, A: 100, '10': 100, K: 100, Q: 100 };
    for (const r of ['J', '9', 'A', '10', 'K', 'Q']) {
      const cs = SUITS.map(s => r + s);
      if (cs.every(c => hand.includes(c))) {
        res.push({ type: 'Carré de ' + RNAME[r], pts: CARRE[r], cards: cs });
        cs.forEach(c => used.add(c));
      }
    }
    for (const s of SUITS) {
      const idx = hand.filter(c => suit(c) === s && !used.has(c)).map(seqIdx).sort((a, b) => a - b);
      let runStart = 0;
      for (let k = 1; k <= idx.length; k++) {
        if (k === idx.length || idx[k] !== idx[k - 1] + 1) {
          const len = k - runStart;
          if (len >= 3) {
            const pts = len >= 5 ? 100 : len === 4 ? 50 : 20;
            const type = len >= 5 ? 'Cent' : len === 4 ? 'Cinquante' : 'Tierce';
            res.push({ type: `${type} à ${SUIT_NAME[s]}`, pts, cards: idx.slice(runStart, k).map(i => RANKS[i] + s) });
          }
          runStart = k;
        }
      }
    }
    if (hand.includes('K' + trump) && hand.includes('Q' + trump)) res.push({ type: 'Belote-rebelote', pts: 20, cards: ['K' + trump, 'Q' + trump] });
    return res;
  }
  const RNAME = { J: 'valets', '9': 'neuf', A: 'as', '10': 'dix', K: 'rois', Q: 'dames' };

  // ---------- Points ----------
  function cardPts(st, c) {
    if (st.contract === 'toutatout') return PTS_TRUMP[rank(c)];
    if (st.contract === 'belote') return suit(c) === st.trump ? PTS_TRUMP[rank(c)] : PTS_PLAIN[rank(c)];
    return 0;
  }
  // Valeur d'une carte en salade : cœur -10 (sauf roi), dame -20 (dame de pique -100 au total), roi de cœur -80
  function saladeCard(c) {
    if (c === 'QS') return -100;
    if (c === 'KH') return -80;
    let v = 0;
    if (suit(c) === 'H') v -= 10;
    if (rank(c) === 'Q') v -= 20;
    return v;
  }

  function computeDeal(st) {
    const b = st.buyer;
    const raw = [0, 0, 0, 0];
    const detail = ['', '', '', ''];
    const c = st.contract;
    const capotBy = st.tricksWon.findIndex(n => n === 8);

    if (st.penalty) {
      const P = st.penalty;
      raw[P.p] = P.pts;
      detail[P.p] = P.reason;
      const delta = raw.map((v, p) => (p === b && !P.flat ? v * 2 : v));
      return { delta, raw, detail };
    }

    if (c === 'roi') {
      const p = st.won.findIndex(w => w.includes('KH'));
      raw[p] = -80;
      detail[p] = 'Roi de cœur';
    } else if (c === 'dame' && st.won.some(w => w.includes('QS') && w.filter(x => suit(x) === 'H').length === 8)) {
      const p = st.won.findIndex(w => w.includes('QS'));
      raw[b] = p === b ? 170 : -170; // ×2 ensuite
      detail[b] = p === b ? 'Grand chelem réussi' : `${pname(st, p)} a tout pris`;
    } else if (c === 'dame') {
      for (let p = 0; p < 4; p++) {
        const h = st.won[p].filter(x => suit(x) === 'H').length;
        raw[p] = -10 * h + (st.won[p].includes('QS') ? -90 : 0);
        detail[p] = `${h} cœur${h > 1 ? 's' : ''}${st.won[p].includes('QS') ? ' + dame ♠' : ''}`;
      }
    } else if (c === 'dernier') {
      raw[st.lastWinner] = -80;
      detail[st.lastWinner] = 'Dernier pli';
    } else if (c === 'salade') {
      if (capotBy >= 0) {
        raw[capotBy] = capotBy === b ? 460 : -920; // acheteur ×2 => +920 ; autre => -920
        detail[capotBy] = 'Capot !';
      } else {
        for (let p = 0; p < 4; p++) {
          let v = 0;
          const n = st.tricksWon[p] - (st.lastWinner === p ? 1 : 0);
          v -= 10 * n;
          if (st.lastWinner === p) v -= 80;
          for (const x of st.won[p]) v += saladeCard(x);
          raw[p] = v;
          detail[p] = `${st.tricksWon[p]} pli${st.tricksWon[p] > 1 ? 's' : ''}${st.lastWinner === p ? ' dont la der' : ''}`;
        }
      }
    } else if (c === 'toutatout') {
      if (capotBy === b) {
        raw[b] = 130; // ×2 = +260
        detail[b] = 'Capot !';
      } else {
        for (let p = 0; p < 4; p++) {
          let v = st.won[p].reduce((a, x) => a + cardPts(st, x), 0) + (st.lastWinner === p ? 10 : 0);
          raw[p] = -v;
          detail[p] = `${v} pts`;
        }
      }
    } else if (c === 'belote') {
      const pts = [0, 1, 2, 3].map(p => st.won[p].reduce((a, x) => a + cardPts(st, x), 0) + (st.lastWinner === p ? 10 : 0));
      const ann = st.annonces.map(a => a.reduce((s, x) => s + x.pts, 0));
      const ok = pts[b] >= 80;
      for (let p = 0; p < 4; p++) {
        raw[p] = (ok ? pts[p] + (p === b ? 80 : 0) : 0) + ann[p];
        detail[p] = `${pts[p]} pts${ann[p] ? ` + ${ann[p]} annonces` : ''}`;
      }
      if (!ok) {
        raw[b] = -160 + ann[b];
        detail[b] = `${pts[b]} pts : chute${ann[b] ? ` (+${ann[b]} annonces)` : ''}`;
      }
    } else if (c === 'plis') {
      for (let p = 0; p < 4; p++) {
        const d = Math.abs(st.tricksWon[p] - st.bids[p]);
        raw[p] = d === 0 ? (st.bids[p] === 0 ? 40 : 10 * st.bids[p]) : -10 * d;
        detail[p] = `${st.tricksWon[p]}/${st.bids[p]}`;
      }
    } else if (c === 'reussite') {
      const R = [200, 100, 0, -100];
      st.finished.forEach((p, i) => {
        raw[p] = R[i] + (st.rioPen ? st.rioPen[p] : 0);
        detail[p] = `${i + 1}e${st.rioPen && st.rioPen[p] ? ' (valet gardé −200)' : ''}`;
      });
    }
    const delta = raw.map((v, p) => (p === b && c !== 'belote' && c !== 'reussite' ? v * 2 : v));
    return { delta, raw, detail };
  }

  function endDeal(st) {
    const r = computeDeal(st);
    st.scores = st.scores.map((s, i) => s + r.delta[i]);
    st.history.push({ joker: !!st.joker, deal: st.dealNo + 1, buyer: st.buyer, contract: st.contract, trump: st.trump, delta: r.delta });
    st.dealResult = r;
    st.phase = 'dealEnd';
    log(st, `Fin de la donne : ${r.delta.map((d, i) => `${pname(st, i)} ${d >= 0 ? '+' : ''}${d}`).join(', ')}`);
  }

  function nextDeal(st0, rng = Math.random) {
    const st = clone(st0);
    if (st.phase !== 'dealEnd') throw new Error('Donne pas finie');
    if (st.remaining.every(r => !r.length)) {
      if (st.jokerLeft === undefined) st.jokerLeft = 4;
      if (!st.jokerLeft) { st.phase = 'over'; st.v++; return st; }
      st.chooser = ((st.joker ? st.chooser : st.buyer) + 1) % 4;
      st.jokerLeft--; st.joker = true; st.dealNo++;
      st.buyer = st.chooser;
      dealCards(st, rng);
      st.v++;
      return st;
    }
    st.dealNo++;
    let b = (st.buyer + 1) % 4;
    for (let k = 0; k < 4 && !st.remaining[b].length; k++) b = (b + 1) % 4;
    st.buyer = b;
    dealCards(st, rng);
    st.v++;
    return st;
  }

  // ---------- Arrière (je prends tous les plis restants) ----------
  const CLAIMABLE = ['salade', 'belote', 'toutatout', 'plis', 'dame', 'roi', 'dernier'];
  const CLAIM_PEN = { salade: 460, toutatout: 260, belote: 160, dame: 170, roi: 80, dernier: 80, plis: 80 };

  function canClaim(st, s) {
    return st.phase === 'play' && CLAIMABLE.includes(st.contract) && st.toPlay === s && !st.trick.length && st.hands[s].length > 0;
  }

  function claim(st0, s) {
    const st = clone(st0);
    if (!canClaim(st, s)) throw new Error('Arrière possible seulement quand tu entames');
    st.phase = 'claim';
    st.claim = { p: s, ok: [] };
    log(st, `${pname(st, s)} annonce arrière !`);
    st.v++;
    return st;
  }

  function cancelClaim(st0, s) {
    const st = clone(st0);
    if (st.phase !== 'claim' || st.claim.p !== s) throw new Error('Pas ton arrière');
    st.phase = 'play';
    st.claim = null;
    log(st, `${pname(st, s)} retire son arrière`);
    st.v++;
    return st;
  }

  function acceptClaim(st0, s) {
    const st = clone(st0);
    if (st.phase !== 'claim' || s === st.claim.p) throw new Error('Rien à valider');
    if (!st.claim.ok.includes(s)) st.claim.ok.push(s);
    if (st.claim.ok.length >= 3) applyClaim(st);
    st.v++;
    return st;
  }

  // Contestation : la page vérifie si l'arrière tenait, quoi que jouent les autres
  function contestClaim(st0, s) {
    const st = clone(st0);
    if (st.phase !== 'claim' || s === st.claim.p) throw new Error('Rien à contester');
    const c = st.claim.p;
    const ok = claimIsValid(st, c);
    if (ok) {
      log(st, `${pname(st, s)} conteste, mais l'arrière de ${pname(st, c)} est bonne`);
      applyClaim(st);
    } else {
      log(st, `Fausse arrière ! ${pname(st, c)} prend le jeu en moins`);
      st.penalty = { p: c, pts: -CLAIM_PEN[st.contract], flat: false, reason: 'Fausse arrière' };
      if (st.contract === 'belote') st.penalty.flat = true;
      st.claim = null;
      endDeal(st);
    }
    st.v++;
    return st;
  }

  function applyClaim(st) {
    const c = st.claim.p;
    const rest = st.hands.flat();
    const n = rest.length / 4;
    st.won[c].push(...rest);
    st.tricksWon[c] += n;
    st.trickNo += n;
    st.lastWinner = c;
    st.hands = [[], [], [], []];
    st.claim = null;
    log(st, `${pname(st, c)} prend les ${n} derniers plis`);
    endDeal(st);
  }

  function claimIsValid(st, c, limit = 3e6) {
    const sim = { phase: 'play', contract: st.contract, trump: st.trump, trickNo: st.trickNo, hands: st.hands.map(h => h.slice()), trick: [], toPlay: c, broken: st.broken, rows: null };
    const memo = new Map();
    let nodes = 0;
    function lead() {
      if (!sim.hands[c].length) return true;
      const key = sim.hands.map(h => h.join()).join('|') + sim.broken + sim.trickNo;
      if (memo.has(key)) return memo.get(key);
      sim.toPlay = c;
      sim.trick = [];
      let opts = legal(sim, c);
      if (sim.contract === 'dame' && !sim.broken && sim.hands[c].some(x => suit(x) !== 'H')) opts = opts.filter(x => suit(x) !== 'H');
      let res = false;
      for (const card of opts) {
        if (respond(card)) { res = true; break; }
      }
      memo.set(key, res);
      return res;
    }
    function respond(card) {
      // le déclarant entame, les trois autres répondent dans l'ordre : il doit gagner contre toutes les réponses
      const handsBak = sim.hands.map(h => h.slice());
      const brokenBak = sim.broken;
      sim.hands[c] = sim.hands[c].filter(x => x !== card);
      sim.trick = [{ p: c, c: card }];
      const ok = others(1);
      sim.hands = handsBak;
      sim.broken = brokenBak;
      return ok;
    }
    function others(k) {
      if (++nodes > limit) throw new Error('trop long');
      if (k === 4) {
        const w = trickWinner(sim, sim.trick);
        if (w !== c) return false;
        const trickBak = sim.trick;
        sim.trickNo++;
        const r = lead();
        sim.trickNo--;
        sim.trick = trickBak;
        return r;
      }
      const p = (c + k) % 4;
      sim.toPlay = p;
      const opts = legal(sim, p);
      for (const card of opts) {
        const handBak = sim.hands[p];
        const brokenBak = sim.broken;
        const trickBak = sim.trick;
        if (sim.contract === 'dame' && suit(card) === 'H' && suit(sim.trick[0].c) !== 'H') sim.broken = true;
        sim.hands[p] = handBak.filter(x => x !== card);
        sim.trick = trickBak.concat({ p, c: card });
        const ok = others(k + 1);
        sim.hands[p] = handBak;
        sim.trick = trickBak;
        sim.broken = brokenBak;
        sim.toPlay = p;
        if (!ok) return false;
      }
      return true;
    }
    try { return lead(); } catch (e) { return true; } // cas trop long : on donne raison au déclarant
  }

  // ---------- Faute (parler, montrer…) : −200, donne annulée, l'acheteur rechoisit ----------
  function faute(st0, s, rng = Math.random) {
    const st = clone(st0);
    if (!['choose', 'trump', 'bid', 'play', 'claim'].includes(st.phase)) throw new Error('Pas pendant une donne');
    st.scores[s] -= 200;
    const delta = [0, 0, 0, 0];
    delta[s] = -200;
    st.history.push({ faute: true, note: 'Faute de ' + pname(st, s), delta });
    if (st.joker) { st.buyer = st.chooser; } else if (st.contract && !st.remaining[st.buyer].includes(st.contract)) {
      st.remaining[st.buyer].push(st.contract);
      st.remaining[st.buyer] = st.contracts.filter(x => st.remaining[st.buyer].includes(x));
    }
    log(st, `Faute de ${pname(st, s)} : −200, on redonne`);
    const keepLog = st.log;
    dealCards(st, rng);
    st.log = keepLog;
    st.v++;
    return st;
  }

  // Accusation de triche : si c'est vrai, −200 et on redonne
  function accuse(st0, by, s, rng = Math.random) {
    let st = clone(st0);
    if (by === s || !(st.cheats || []).includes(s)) throw new Error('Pas de triche de ce joueur');
    if (st.phase === 'dealEnd') {
      st.scores = st.scores.map((v, i) => v - st.dealResult.delta[i]);
      st.history.pop();
      st.phase = 'play';
    }
    log(st, `${pname(st, by)} a repéré la triche de ${pname(st, s)}`);
    return faute(st, s, rng);
  }

  function adjust(st0, s, pts, note) {
    const st = clone(st0);
    pts = Math.round(Number(pts));
    if (!Number.isFinite(pts) || !pts) throw new Error('Nombre invalide');
    st.scores[s] += pts;
    const delta = [0, 0, 0, 0];
    delta[s] = pts;
    st.history.push({ adjust: true, note: String(note || '').slice(0, 60), delta });
    log(st, `Ajustement : ${pname(st, s)} ${pts > 0 ? '+' : ''}${pts}${note ? ' (' + note + ')' : ''}`);
    st.v++;
    return st;
  }

  function pname(st, s) {
    return (st.players[s] && st.players[s].name) || 'J' + (s + 1);
  }
  function log(st, msg) {
    st.log = (st.log || []).concat(msg).slice(-30);
  }

  const API = {
    SUITS, RANKS, DECK, CONTRACTS, CONTRACT_IDS, SUIT_NAME,
    suit, rank, newGame, seat, leave, start, choose, chooseTrump, bid, forbiddenBid,
    legal, play, nextDeal, adjust, computeDeal, canClaim, claim, cancelClaim, acceptClaim, contestClaim, claimIsValid, faute, accuse, pass, CLAIM_PEN, findAnnonces, saladeCard, cardPts, pname, clone,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.Barbu = API;
})(typeof self !== 'undefined' ? self : this);
