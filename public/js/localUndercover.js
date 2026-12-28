// Mode Undercover Local (1 seul écran — Passe le téléphone)

const FALLBACK_PAIRS = [
  ["Chat", "Tigre"],
  ["Pizza", "Tarte flambée"],
  ["Netflix", "YouTube"],
  ["Plage", "Piscine"],
  ["Croissant", "Pain au chocolat"],
  ["Batman", "Spider-Man"],
  ["Café", "Thé"]
];

function normalize(s) {
  return (s || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ");
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class LocalUndercover {
  constructor(rootEl, toastFn) {
    this.root = rootEl;
    this.toast = toastFn;
    this.pairs = FALLBACK_PAIRS;
    this.playerNames = ["Joueur 1", "Joueur 2", "Joueur 3", "Joueur 4"];
    this.undercoverCount = 1;
    this.includeMrWhite = true;

    this.state = null;
    this.loadWords();
  }

  async loadWords() {
    try {
      const res = await fetch("/api/undercover-words");
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.pairs) && data.pairs.length > 0) {
          this.pairs = data.pairs;
        }
      }
    } catch {
      // Fallback déjà chargé
    }
  }

  open() {
    this.state = { step: "setup" };
    this.render();
  }

  startGame() {
    const cleanNames = this.playerNames
      .map((n, i) => n.trim() || `Joueur ${i + 1}`)
      .slice(0, 12);

    if (cleanNames.length < 3) {
      this.toast("Il faut au moins 3 joueurs !", "error");
      return;
    }

    const n = cleanNames.length;
    const maxImp = Math.max(1, Math.floor((n - 1) / 2));
    let mrWhite = this.includeMrWhite && n >= 4 ? 1 : 0;
    let uc = Math.max(1, this.undercoverCount);
    if (uc + mrWhite > maxImp) uc = Math.max(1, maxImp - mrWhite);

    const pair = this.pairs[Math.floor(Math.random() * this.pairs.length)];
    const swap = Math.random() < 0.5;
    const civilWord = swap ? pair[1] : pair[0];
    const undercoverWord = swap ? pair[0] : pair[1];

    const roles = [];
    for (let i = 0; i < uc; i++) roles.push("undercover");
    for (let i = 0; i < mrWhite; i++) roles.push("mr_white");
    while (roles.length < n) roles.push("civil");
    for (let i = roles.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [roles[i], roles[j]] = [roles[j], roles[i]];
    }

    const players = cleanNames.map((name, idx) => ({
      id: idx,
      name,
      role: roles[idx],
      word: roles[idx] === "civil" ? civilWord : roles[idx] === "undercover" ? undercoverWord : null,
      alive: true
    }));

    this.state = {
      step: "pass", // pass | reveal | discuss | mr_white_guess | gameover
      civilWord,
      undercoverWord,
      players,
      passIndex: 0,
      round: 1,
      starterIndex: this.pickStarter(players, 1),
      eliminatedPlayer: null,
      winner: null,
      winReason: ""
    };
    this.render();
  }

  pickStarter(players, round) {
    const alive = players.filter((p) => p.alive);
    const eligible = round === 1 ? alive.filter((p) => p.role !== "mr_white") : alive;
    const list = eligible.length > 0 ? eligible : alive;
    return list[Math.floor(Math.random() * list.length)].id;
  }

  eliminatePlayer(playerId) {
    const p = this.state.players.find((x) => x.id === playerId);
    if (!p || !p.alive) return;
    p.alive = false;
    this.state.eliminatedPlayer = p;

    if (p.role === "mr_white") {
      this.state.step = "mr_white_guess";
      this.render();
      return;
    }

    if (!this.checkVictory()) {
      this.state.step = "elim_result";
      this.render();
    }
  }

  submitMrWhiteGuess(guess) {
    if (normalize(guess) === normalize(this.state.civilWord)) {
      this.state.winner = "mr_white";
      this.state.winReason = `${this.state.eliminatedPlayer.name} (Mr. White) a deviné le mot des Civils ("${this.state.civilWord}") !`;
      this.state.step = "gameover";
      this.render();
      return;
    }

    if (!this.checkVictory()) {
      this.state.step = "elim_result";
      this.render();
    }
  }

  checkVictory() {
    const alive = this.state.players.filter((p) => p.alive);
    const civils = alive.filter((p) => p.role === "civil").length;
    const ucs = alive.filter((p) => p.role === "undercover").length;
    const whites = alive.filter((p) => p.role === "mr_white").length;

    if (ucs === 0 && whites === 0) {
      this.state.winner = "civils";
      this.state.winReason = "Tous les imposteurs ont été éliminés !";
      this.state.step = "gameover";
      this.render();
      return true;
    }

    if (civils <= 1 && (ucs > 0 || whites > 0)) {
      this.state.winner = ucs > 0 ? "undercover" : "mr_white";
      this.state.winReason =
        ucs > 0 ? "Les Undercovers dominent la table !" : "Mr. White a survécu jusqu'au bout !";
      this.state.step = "gameover";
      this.render();
      return true;
    }
    return false;
  }

  render() {
    const s = this.state;
    if (!s) return;

    if (s.step === "setup") {
      this.root.innerHTML = `
        <div class="local-step">
          <p class="muted-center">Passez-vous l'écran pour découvrir vos mots secrets en privé, puis débattez à voix haute !</p>
          <div class="local-players-setup" id="localNamesList">
            ${this.playerNames
              .map(
                (name, i) => `
              <div class="local-player-row">
                <input type="text" data-idx="${i}" value="${escapeHtml(name)}" maxlength="18" placeholder="Prénom du joueur ${i + 1}" />
                ${
                  this.playerNames.length > 3
                    ? `<button type="button" class="btn btn-sm btn-danger-ghost" data-del="${i}">✕</button>`
                    : ""
                }
              </div>
            `
              )
              .join("")}
          </div>
          <div class="game-actions">
            ${
              this.playerNames.length < 12
                ? `<button type="button" class="btn btn-secondary" id="btnLocalAddPlayer">+ Ajouter un joueur</button>`
                : ""
            }
            <label style="display:flex;align-items:center;gap:8px;font-weight:700;cursor:pointer;">
              <input type="checkbox" id="chkLocalMrWhite" ${this.includeMrWhite ? "checked" : ""} />
              Inclure Mr. White (4+ joueurs)
            </label>
          </div>
          <button type="button" class="btn btn-cyan btn-xl" id="btnLocalStart">🕵️ Distribuer les mots secrets</button>
        </div>
      `;

      this.root.querySelectorAll("input[data-idx]").forEach((inp) => {
        inp.addEventListener("input", () => {
          this.playerNames[Number(inp.dataset.idx)] = inp.value;
        });
      });
      this.root.querySelectorAll("button[data-del]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.playerNames.splice(Number(btn.dataset.del), 1);
          this.render();
        });
      });
      this.root.querySelector("#btnLocalAddPlayer")?.addEventListener("click", () => {
        this.playerNames.push(`Joueur ${this.playerNames.length + 1}`);
        this.render();
      });
      this.root.querySelector("#chkLocalMrWhite")?.addEventListener("change", (e) => {
        this.includeMrWhite = e.target.checked;
      });
      this.root.querySelector("#btnLocalStart").addEventListener("click", () => this.startGame());
      return;
    }

    if (s.step === "pass") {
      const p = s.players[s.passIndex];
      this.root.innerHTML = `
        <div class="local-step">
          <div class="big-emoji">🙈</div>
          <span class="pill pill-cyan">Joueur ${s.passIndex + 1} / ${s.players.length}</span>
          <h2>Passe l'écran à ${escapeHtml(p.name)} !</h2>
          <p class="muted-center">Assure-toi que personne d'autre ne regarde l'écran.</p>
          <button class="btn btn-cyan btn-xl" id="btnRevealLocalWord">👁️ Voir mon mot secret</button>
        </div>
      `;
      this.root.querySelector("#btnRevealLocalWord").addEventListener("click", () => {
        s.step = "reveal";
        this.render();
      });
      return;
    }

    if (s.step === "reveal") {
      const p = s.players[s.passIndex];
      const isWhite = p.role === "mr_white";
      this.root.innerHTML = `
        <div class="local-step">
          <div class="big-emoji">${isWhite ? "👻" : "🤫"}</div>
          <h3>${escapeHtml(p.name)}, voici ton secret :</h3>
          <div class="secret-word-big">${isWhite ? "TU ES MR. WHITE !" : escapeHtml(p.word)}</div>
          <p class="muted-center">${
            isWhite
              ? "Tu n'as aucun mot. Écoute bien les indices des autres pour bluffer !"
              : "Mémorise ce mot. Tu ne sais pas encore si tu es Civil ou Undercover !"
          }</p>
          <button class="btn btn-primary btn-xl" id="btnHideLocalWord">✅ J'ai mémorisé, cacher</button>
        </div>
      `;
      this.root.querySelector("#btnHideLocalWord").addEventListener("click", () => {
        s.passIndex += 1;
        s.step = s.passIndex < s.players.length ? "pass" : "discuss";
        this.render();
      });
      return;
    }

    if (s.step === "discuss") {
      const starter = s.players.find((p) => p.id === s.starterIndex);
      const alive = s.players.filter((p) => p.alive);
      this.root.innerHTML = `
        <div class="local-step">
          <span class="pill pill-pink">Tour ${s.round}</span>
          <h2>🗣️ À vous de parler !</h2>
          <p class="muted-center">
            <strong>${escapeHtml(starter?.name)}</strong> commence à donner un indice, puis tournez autour de la table.<br/>
            Une fois le débat terminé, cliquez sur le joueur que vous éliminez :
          </p>
          <div class="vote-grid" style="width:100%;">
            ${alive
              .map(
                (p) => `
              <button class="vote-card" data-elim="${p.id}">
                <span class="big-av">🕵️</span>
                <strong>${escapeHtml(p.name)}</strong>
                <div class="muted-small">Éliminer</div>
              </button>
            `
              )
              .join("")}
          </div>
        </div>
      `;
      this.root.querySelectorAll("button[data-elim]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.eliminatePlayer(Number(btn.dataset.elim));
        });
      });
      return;
    }

    if (s.step === "mr_white_guess") {
      const p = s.eliminatedPlayer;
      this.root.innerHTML = `
        <div class="local-step">
          <div class="big-emoji">👻</div>
          <h2>${escapeHtml(p.name)} était Mr. White !</h2>
          <p class="muted-center">Dernière chance : s'il devine le mot des Civils, il remporte la partie !</p>
          <form id="localMrWhiteForm" class="join-row" style="width:100%;max-width:440px;">
            <input type="text" id="localMrWhiteInput" placeholder="Mot des Civils..." autocomplete="off" />
            <button type="submit" class="btn btn-primary">Valider</button>
          </form>
        </div>
      `;
      this.root.querySelector("#localMrWhiteForm").addEventListener("submit", (e) => {
        e.preventDefault();
        const val = this.root.querySelector("#localMrWhiteInput").value;
        this.submitMrWhiteGuess(val);
      });
      return;
    }

    if (s.step === "elim_result") {
      const p = s.eliminatedPlayer;
      const roleLabel =
        p.role === "civil" ? "Civil 😇" : p.role === "undercover" ? "Undercover 🕵️" : "Mr. White 👻";
      this.root.innerHTML = `
        <div class="local-step">
          <div class="big-emoji">${p.role === "civil" ? "😱" : "🎯"}</div>
          <h2>${escapeHtml(p.name)} est éliminé !</h2>
          <p style="font-size:1.25rem;font-weight:800;">Son rôle était : <span class="role-badge role-${p.role}">${roleLabel}</span></p>
          <p class="muted-center">La partie continue…</p>
          <button class="btn btn-cyan btn-lg" id="btnLocalNextRound">Tour suivant ➡️</button>
        </div>
      `;
      this.root.querySelector("#btnLocalNextRound").addEventListener("click", () => {
        s.round += 1;
        s.starterIndex = this.pickStarter(s.players, s.round);
        s.step = "discuss";
        this.render();
      });
      return;
    }

    if (s.step === "gameover") {
      const winTitle =
        s.winner === "civils"
          ? "🏆 Victoire des Civils !"
          : s.winner === "undercover"
          ? "🕵️ Victoire des Undercovers !"
          : "👻 Victoire de Mr. White !";

      this.root.innerHTML = `
        <div class="local-step">
          <div class="big-emoji">🎉</div>
          <h2>${winTitle}</h2>
          <p class="muted-center">${escapeHtml(s.winReason)}</p>
          <div class="words-reveal-box">
            <div class="word-pill-card">
              <span class="muted-label">MOT DES CIVILS</span>
              <strong style="color:var(--green)">${escapeHtml(s.civilWord)}</strong>
            </div>
            <div class="word-pill-card">
              <span class="muted-label">MOT UNDERCOVER</span>
              <strong style="color:var(--red)">${escapeHtml(s.undercoverWord)}</strong>
            </div>
          </div>
          <div class="roles-reveal-list">
            ${s.players
              .map(
                (p) => `
              <div class="player-chip">
                <div class="player-chip-info">
                  <div class="player-chip-name">${escapeHtml(p.name)}</div>
                  <span class="role-badge role-${p.role}">${
                    p.role === "civil" ? "Civil" : p.role === "undercover" ? "Undercover" : "Mr. White"
                  }</span>
                </div>
              </div>
            `
              )
              .join("")}
          </div>
          <div class="game-actions">
            <button class="btn btn-cyan btn-lg" id="btnLocalReplay">🔄 Rejouer avec les mêmes joueurs</button>
            <button class="btn btn-secondary btn-lg" id="btnLocalEdit">⚙️ Modifier les joueurs</button>
          </div>
        </div>
      `;
      this.root.querySelector("#btnLocalReplay").addEventListener("click", () => this.startGame());
      this.root.querySelector("#btnLocalEdit").addEventListener("click", () => this.open());
    }
  }
}
