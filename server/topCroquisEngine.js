import { GARTIC_PROMPTS, HORS_SUJET_TOPICS, pickRandom } from "./words.js";

function generateBotArtSvg(theme) {
  const colors = ["#ff3e8a", "#06b6d4", "#f59e0b", "#8b5cf6", "#10b981"];
  const c1 = pickRandom(colors);
  const c2 = pickRandom(colors);
  const safe = String(theme || "Art").slice(0, 20).replace(/[<>&"]/g, "");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">
    <rect width="800" height="500" fill="#fffdf7"/>
    <circle cx="400" cy="230" r="105" stroke="${c1}" stroke-width="10" fill="${c2}" fill-opacity="0.18"/>
    <circle cx="365" cy="205" r="11" fill="#1e293b"/>
    <circle cx="435" cy="205" r="11" fill="#1e293b"/>
    <path d="M 355 265 Q 400 305 445 265" stroke="#1e293b" stroke-width="9" fill="none" stroke-linecap="round"/>
    <text x="400" y="420" font-family="sans-serif" font-size="24" font-weight="bold" fill="#475569" text-anchor="middle">Croquis Bot : ${safe}</text>
  </svg>`;
  return "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
}

function generateBlankSvg() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">
    <rect width="800" height="500" fill="#fffdf7"/>
    <text x="400" y="260" font-family="sans-serif" font-size="28" font-weight="bold" fill="#94a3b8" text-anchor="middle">Feuille blanche</text>
  </svg>`;
  return "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
}

export class TopCroquisEngine {
  constructor(room, broadcast) {
    this.room = room;
    this.broadcast = broadcast;
    // choose_theme -> draw -> rate -> podium
    this.phase = "idle";
    this.chooserId = null;
    this.theme = "";
    this.drawings = new Map(); // playerId -> dataUrl
    this.rateOrder = []; // [playerId, ...]
    this.currentRateIndex = 0;
    this.ratings = new Map(); // targetPlayerId -> Map(raterId -> stars 1..5)
    this.endsAt = 0; // 0 = illimité
    this.timer = null;
    this.podium = []; // sorted [{ playerId, name, avatar, drawing, average, totalStars, voteCount }]
    this.settings = {
      drawTime: 90, // 0 = illimité
      rateTime: 10
    };
  }

  start(settings = {}) {
    this.clearTimer();
    const rawDraw = Number(settings.drawTime);
    const drawTime = rawDraw === 0 ? 0 : Math.min(600, Math.max(30, rawDraw || 90));
    const rateTime = Math.min(30, Math.max(5, Number(settings.rateTime) || 10));
    this.settings = { drawTime, rateTime };

    const players = this.room.players;
    // Choisit un joueur aléatoirement (préférence humaine si disponible, sinon aléatoire pur)
    const humans = players.filter((p) => !p.isBot);
    const pool = humans.length > 0 ? humans : players;
    this.chooserId = pickRandom(pool).id;
    this.theme = "";
    this.drawings.clear();
    this.ratings.clear();
    this.podium = [];

    this.phase = "choose_theme";
    this.endsAt = 0;

    const chooser = players.find((p) => p.id === this.chooserId);
    if (chooser?.isBot) {
      setTimeout(() => {
        if (this.phase === "choose_theme") {
          this.submitTheme(this.chooserId, pickRandom(HORS_SUJET_TOPICS));
        }
      }, 1500);
    }

    this.broadcast();
  }

  submitTheme(playerId, text) {
    if (this.phase !== "choose_theme") return;
    if (playerId !== this.chooserId) return;
    const cleaned = String(text || "").trim().slice(0, 80);
    this.theme = cleaned || pickRandom(HORS_SUJET_TOPICS);
    this.startDrawPhase();
  }

  startDrawPhase() {
    this.clearTimer();
    this.phase = "draw";
    this.drawings.clear();

    if (this.settings.drawTime > 0) {
      this.endsAt = Date.now() + this.settings.drawTime * 1000;
      // +3.5s de marge pour l'auto-envoi des téléphones
      this.timer = setTimeout(() => {
        this.forceFinishDraw();
      }, (this.settings.drawTime + 3.5) * 1000);
    } else {
      // Temps illimité ! On attend que tous les joueurs cliquent sur "Terminer mon dessin"
      this.endsAt = 0;
    }

    // Les bots dessinent automatiquement
    this.room.players.forEach((p) => {
      if (!p.isBot) return;
      setTimeout(() => {
        if (this.phase !== "draw") return;
        this.submitDrawing(p.id, generateBotArtSvg(this.theme), true);
      }, 2200 + Math.random() * 2500);
    });

    this.broadcast();
  }

  submitDrawing(playerId, dataUrl, isBotCall = false) {
    if (this.phase !== "draw") return;
    if (!this.room.players.some((p) => p.id === playerId)) return;
    if (typeof dataUrl !== "string" || (!isBotCall && !dataUrl.startsWith("data:image/"))) return;

    this.drawings.set(playerId, dataUrl);

    if (this.drawings.size >= this.room.players.length) {
      this.startRatingSequence();
    } else {
      this.broadcast();
    }
  }

  forceFinishDraw() {
    this.room.players.forEach((p) => {
      if (!this.drawings.has(p.id)) {
        this.drawings.set(p.id, generateBlankSvg());
      }
    });
    this.startRatingSequence();
  }

  startRatingSequence() {
    this.clearTimer();
    this.phase = "rate";
    this.rateOrder = this.room.players.map((p) => p.id);
    // Mélange l'ordre de passage des dessins
    for (let i = this.rateOrder.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.rateOrder[i], this.rateOrder[j]] = [this.rateOrder[j], this.rateOrder[i]];
    }
    this.currentRateIndex = 0;
    this.startCurrentDrawingRating();
  }

  startCurrentDrawingRating() {
    this.clearTimer();
    if (this.currentRateIndex >= this.rateOrder.length) {
      this.finishPodium();
      return;
    }

    const targetId = this.rateOrder[this.currentRateIndex];
    if (!this.ratings.has(targetId)) {
      this.ratings.set(targetId, new Map());
    }

    const duration = this.settings.rateTime;
    this.endsAt = Date.now() + duration * 1000;

    // Les bots notent entre 2 et 5 étoiles
    const currentIdx = this.currentRateIndex;
    this.room.players.forEach((bot) => {
      if (!bot.isBot || bot.id === targetId) return;
      setTimeout(() => {
        if (this.phase !== "rate" || this.currentRateIndex !== currentIdx) return;
        const stars = 2 + Math.floor(Math.random() * 4);
        this.submitRating(bot.id, stars);
      }, 1200 + Math.random() * 2000);
    });

    this.timer = setTimeout(() => {
      this.advanceRating();
    }, duration * 1000);

    this.broadcast();
  }

  submitRating(raterId, stars) {
    if (this.phase !== "rate") return;
    const targetId = this.rateOrder[this.currentRateIndex];
    if (!targetId || raterId === targetId) return;
    if (!this.room.players.some((p) => p.id === raterId)) return;

    const cleanStars = Math.min(5, Math.max(1, Math.round(Number(stars) || 3)));
    const map = this.ratings.get(targetId);
    map.set(raterId, cleanStars);

    const eligibleRaters = this.room.players.length - 1;
    if (eligibleRaters > 0 && map.size >= eligibleRaters) {
      // Tout le monde a noté ce dessin -> passe au suivant après une micro-pause de 0.7s
      this.clearTimer();
      this.broadcast();
      this.timer = setTimeout(() => this.advanceRating(), 700);
    } else {
      this.broadcast();
    }
  }

  advanceRating() {
    this.clearTimer();
    this.currentRateIndex += 1;
    this.startCurrentDrawingRating();
  }

  finishPodium() {
    this.clearTimer();
    this.phase = "podium";
    this.endsAt = 0;

    this.podium = this.room.players
      .map((p) => {
        const map = this.ratings.get(p.id) || new Map();
        const values = Array.from(map.values());
        const totalStars = values.reduce((a, b) => a + b, 0);
        const average = values.length > 0 ? Number((totalStars / values.length).toFixed(2)) : 0;
        return {
          playerId: p.id,
          name: p.name,
          avatar: p.avatar,
          drawing: this.drawings.get(p.id) || generateBlankSvg(),
          average,
          totalStars,
          voteCount: values.length
        };
      })
      .sort((a, b) => b.average - a.average || b.totalStars - a.totalStars);

    this.broadcast();
  }

  getStateForPlayer(playerId) {
    const chooser = this.room.players.find((p) => p.id === this.chooserId);
    const state = {
      gameType: "top_croquis",
      phase: this.phase,
      endsAt: this.endsAt,
      settings: this.settings,
      chooserId: this.chooserId,
      chooserName: chooser?.name || "Joueur",
      chooserAvatar: chooser?.avatar || "🎨",
      isChooser: playerId === this.chooserId,
      theme: this.theme,
      drawnCount: this.drawings.size,
      totalPlayers: this.room.players.length,
      hasDrawn: this.drawings.has(playerId)
    };

    if (this.phase === "rate") {
      const targetId = this.rateOrder[this.currentRateIndex];
      const targetPlayer = this.room.players.find((p) => p.id === targetId);
      const map = this.ratings.get(targetId) || new Map();
      state.rateIndex = this.currentRateIndex;
      state.rateTotal = this.rateOrder.length;
      state.currentDrawing = {
        playerId: targetId,
        name: targetPlayer?.name || "Artiste",
        avatar: targetPlayer?.avatar || "🎨",
        drawing: this.drawings.get(targetId) || "",
        isMine: targetId === playerId,
        myRating: map.get(playerId) || 0,
        ratedCount: map.size,
        eligibleCount: Math.max(0, this.room.players.length - 1)
      };
    }

    if (this.phase === "podium") {
      state.podium = this.podium;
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
