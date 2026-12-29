import { GARTIC_PROMPTS, pickRandom } from "./words.js";

// Génère un petit dessin SVG en data URL pour les bots
function generateBotDrawingDataUrl(prompt) {
  const colors = ["#ff6b6b", "#4ecdc4", "#ffe66d", "#a29bfe", "#ff9ff3", "#54a0ff"];
  const c1 = pickRandom(colors);
  const c2 = pickRandom(colors);
  const c3 = pickRandom(colors);
  const safeText = (prompt || "???").slice(0, 22).replace(/[<>&"]/g, "");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">
    <rect width="800" height="500" fill="#ffffff"/>
    <circle cx="400" cy="230" r="110" fill="${c1}" opacity="0.25"/>
    <circle cx="360" cy="200" r="18" fill="#222"/>
    <circle cx="440" cy="200" r="18" fill="#222"/>
    <path d="M 350 265 Q 400 315 450 265" stroke="#222" stroke-width="10" fill="none" stroke-linecap="round"/>
    <rect x="220" y="340" width="360" height="70" rx="20" fill="${c2}" opacity="0.35"/>
    <path d="M 120 120 Q 180 60 240 120 T 360 120" stroke="${c3}" stroke-width="12" fill="none" stroke-linecap="round"/>
    <text x="400" y="385" font-family="sans-serif" font-size="24" font-weight="bold" fill="#333" text-anchor="middle">Dessin de Bot (${safeText})</text>
  </svg>`;
  return "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
}

export class GarticEngine {
  constructor(room, broadcast) {
    this.room = room;
    this.broadcast = broadcast;
    this.phase = "idle"; // write | draw | guess | reveal | finished
    this.round = 0;
    this.totalRounds = 0;
    this.books = []; // [{ ownerId, ownerName, ownerAvatar, entries: [{ type, authorId, authorName, authorAvatar, content }] }]
    this.submitted = new Set();
    this.timer = null;
    this.endsAt = 0;
    this.revealBookIndex = 0;
    this.revealStepIndex = 0;
    this.settings = {
      writeTime: 45,
      drawTime: 75
    };
  }

  start(settings = {}) {
    this.clearTimer();
    const rawDraw = Number(settings.drawTime);
    const drawTime = rawDraw === 0 ? 0 : Math.min(600, Math.max(30, rawDraw || 75));
    this.settings = {
      writeTime: Math.min(180, Math.max(20, Number(settings.writeTime) || 45)),
      drawTime
    };

    const players = this.room.players;
    const n = players.length;
    // Si 2 joueurs : 4 manches (écrire -> dessiner -> deviner -> dessiner) pour que ça reste drôle
    // Sinon : n manches (max 8)
    this.totalRounds = n === 2 ? 4 : Math.min(n, 8);
    this.round = 0;
    this.books = players.map((p) => ({
      ownerId: p.id,
      ownerName: p.name,
      ownerAvatar: p.avatar,
      entries: []
    }));

    this.startRound();
  }

  getBookIndexForPlayer(playerIndex, round = this.round) {
    const n = this.room.players.length;
    return (playerIndex + round) % n;
  }

  getPhaseForRound(round = this.round) {
    if (round === 0) return "write";
    return round % 2 === 1 ? "draw" : "guess";
  }

  startRound() {
    this.clearTimer();
    this.submitted.clear();
    this.phase = this.getPhaseForRound(this.round);
    const duration = this.phase === "draw" ? this.settings.drawTime : this.settings.writeTime;

    // Les bots soumettent automatiquement après 1.5s
    this.scheduleBotSubmissions();

    if (duration > 0) {
      this.endsAt = Date.now() + duration * 1000;
      // +3s de marge pour laisser l'auto-envoi des téléphones arriver avant de clôturer
      this.timer = setTimeout(() => {
        this.forceFinishRound();
      }, (duration + 3) * 1000);
    } else {
      // Temps illimité pour le dessin !
      this.endsAt = 0;
    }

    this.broadcast();
  }

  scheduleBotSubmissions() {
    const currentRound = this.round;
    this.room.players.forEach((p, idx) => {
      if (!p.isBot) return;
      setTimeout(() => {
        if (this.round !== currentRound || this.phase === "reveal" || this.phase === "finished") return;
        const bookIdx = this.getBookIndexForPlayer(idx, currentRound);
        const book = this.books[bookIdx];
        const prev = book.entries[book.entries.length - 1];
        if (this.phase === "write") {
          this.submit(p.id, pickRandom(GARTIC_PROMPTS));
        } else if (this.phase === "draw") {
          this.submit(p.id, generateBotDrawingDataUrl(prev?.content || "Mystère"));
        } else if (this.phase === "guess") {
          const guesses = [
            "Un animal très bizarre qui fait du sport",
            "Quelqu'un qui a oublié ses clés",
            "Un personnage de dessin animé en vacances",
            "Une créature magique un peu perdue",
            pickRandom(GARTIC_PROMPTS)
          ];
          this.submit(p.id, pickRandom(guesses));
        }
      }, 1200 + Math.random() * 1500);
    });
  }

  submit(playerId, content) {
    if (!["write", "draw", "guess"].includes(this.phase)) return;
    const playerIndex = this.room.players.findIndex((p) => p.id === playerId);
    if (playerIndex === -1) return;

    const player = this.room.players[playerIndex];
    const bookIndex = this.getBookIndexForPlayer(playerIndex);
    const book = this.books[bookIndex];

    const entryType = this.phase === "draw" ? "drawing" : "text";
    let finalContent = content;
    if (entryType === "text") {
      finalContent = String(content || "").trim().slice(0, 120) || pickRandom(GARTIC_PROMPTS);
    } else if (!finalContent || typeof finalContent !== "string") {
      finalContent = generateBotDrawingDataUrl("Dessin vide");
    }

    // Remplace si le joueur resoumet avant la fin de la manche
    const existingIdx = book.entries.findIndex((_, i) => i === this.round);
    const entry = {
      type: entryType,
      authorId: player.id,
      authorName: player.name,
      authorAvatar: player.avatar,
      content: finalContent
    };

    if (existingIdx !== -1) {
      book.entries[existingIdx] = entry;
    } else {
      book.entries.push(entry);
    }

    this.submitted.add(playerId);

    if (this.submitted.size >= this.room.players.length) {
      this.advanceRound();
    } else {
      this.broadcast();
    }
  }

  forceFinishRound() {
    this.room.players.forEach((p, idx) => {
      if (!this.submitted.has(p.id)) {
        const book = this.books[this.getBookIndexForPlayer(idx)];
        const entryType = this.phase === "draw" ? "drawing" : "text";
        book.entries.push({
          type: entryType,
          authorId: p.id,
          authorName: p.name,
          authorAvatar: p.avatar,
          content: entryType === "text" ? "(Temps écoulé !)" : generateBotDrawingDataUrl("Temps écoulé")
        });
        this.submitted.add(p.id);
      }
    });
    this.advanceRound();
  }

  advanceRound() {
    this.clearTimer();
    this.round += 1;
    if (this.round >= this.totalRounds) {
      this.phase = "reveal";
      this.revealBookIndex = 0;
      this.revealStepIndex = 0;
      this.broadcast();
    } else {
      this.startRound();
    }
  }

  nextReveal() {
    if (this.phase !== "reveal") return;
    const currentBook = this.books[this.revealBookIndex];
    if (!currentBook) return;

    if (this.revealStepIndex < currentBook.entries.length - 1) {
      this.revealStepIndex += 1;
    } else if (this.revealBookIndex < this.books.length - 1) {
      this.revealBookIndex += 1;
      this.revealStepIndex = 0;
    } else {
      this.phase = "finished";
    }
    this.broadcast();
  }

  selectBook(bookIndex) {
    if (this.phase !== "reveal" && this.phase !== "finished") return;
    if (bookIndex >= 0 && bookIndex < this.books.length) {
      this.revealBookIndex = bookIndex;
      this.revealStepIndex = this.books[bookIndex].entries.length - 1;
      this.broadcast();
    }
  }

  getStateForPlayer(playerId) {
    const playerIndex = this.room.players.findIndex((p) => p.id === playerId);
    let promptToShow = null;

    if (playerIndex !== -1 && ["draw", "guess"].includes(this.phase)) {
      const book = this.books[this.getBookIndexForPlayer(playerIndex)];
      if (book && book.entries.length > 0) {
        const prev = book.entries[this.round - 1];
        if (prev) {
          promptToShow = {
            type: prev.type,
            content: prev.content,
            authorName: prev.authorName
          };
        }
      }
    }

    const state = {
      gameType: "gartic",
      phase: this.phase,
      round: this.round,
      totalRounds: this.totalRounds,
      endsAt: this.endsAt,
      hasSubmitted: this.submitted.has(playerId),
      submittedCount: this.submitted.size,
      totalPlayers: this.room.players.length,
      prompt: promptToShow,
      settings: this.settings
    };

    if (this.phase === "reveal" || this.phase === "finished") {
      state.revealBookIndex = this.revealBookIndex;
      state.revealStepIndex = this.revealStepIndex;
      state.booksSummary = this.books.map((b, i) => ({
        index: i,
        ownerName: b.ownerName,
        ownerAvatar: b.ownerAvatar,
        initialPrompt: b.entries[0]?.content || ""
      }));
      const activeBook = this.books[this.revealBookIndex];
      state.activeBook = activeBook
        ? {
            ...activeBook,
            entries:
              this.phase === "finished"
                ? activeBook.entries
                : activeBook.entries.slice(0, this.revealStepIndex + 1),
            totalEntries: activeBook.entries.length
          }
        : null;
    }

    return state;
  }

  clearTimer() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  destroy() {
    this.clearTimer();
  }
}
