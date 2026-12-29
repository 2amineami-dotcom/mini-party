import { HORS_SUJET_TOPICS, pickRandom, normalizeWord } from "./words.js";

// Dessin mignon style croquis au crayon pour les Bots uniquement (jamais utilisé pour un humain)
function generateBotSketchSvg(isImposter) {
  const colors = ["#ff5c8a", "#2ec4b6", "#ff9f1c", "#7c3aed", "#3b82f6"];
  const c = pickRandom(colors);
  const svg = isImposter
    ? `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">
        <rect width="800" height="500" fill="#fffdf7"/>
        <path d="M 330 200 Q 400 120 470 200 Q 490 250 410 280 L 405 320" stroke="${c}" stroke-width="14" fill="none" stroke-linecap="round"/>
        <circle cx="405" cy="365" r="10" fill="${c}"/>
        <path d="M 220 390 Q 400 430 580 390" stroke="#94a3b8" stroke-width="6" fill="none" stroke-linecap="round" stroke-dasharray="12 10"/>
      </svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">
        <rect width="800" height="500" fill="#fffdf7"/>
        <circle cx="400" cy="240" r="95" stroke="${c}" stroke-width="10" fill="none"/>
        <circle cx="368" cy="220" r="10" fill="#1e293b"/>
        <circle cx="432" cy="220" r="10" fill="#1e293b"/>
        <path d="M 365 270 Q 400 305 435 270" stroke="#1e293b" stroke-width="8" fill="none" stroke-linecap="round"/>
        <path d="M 210 380 Q 400 340 590 380" stroke="${c}" stroke-width="8" fill="none" stroke-linecap="round"/>
      </svg>`;
  return "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
}

function generateBlankTimeoutSvg() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">
    <rect width="800" height="500" fill="#fffdf7"/>
    <text x="400" y="260" font-family="sans-serif" font-size="30" font-weight="bold" fill="#94a3b8" text-anchor="middle">Feuille blanche (temps écoulé)</text>
  </svg>`;
  return "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
}

export class HorsSujetEngine {
  constructor(room, broadcast) {
    this.room = room;
    this.broadcast = broadcast;
    // theme_reveal -> draw -> discuss -> imposter_guess -> game_over
    this.phase = "idle";
    this.subject = "";
    this.imposterIds = new Set();
    this.caughtImposterId = null;
    this.readyForDraw = new Set();
    this.drawings = new Map(); // playerId -> dataUrl
    this.votes = new Map(); // voterId -> targetId
    this.endsAt = 0;
    this.timer = null;
    this.voteResult = null;
    this.winner = null; // 'artists' | 'imposter'
    this.winReason = "";
    this.imposterGuess = "";
    this.proposedSubjects = [];
    this.settings = {
      drawTime: 75,
      imposterCount: 1
    };
  }

  start(settings = {}) {
    this.clearTimer();
    const players = this.room.players;
    const rawDraw = Number(settings.drawTime);
    const drawTime = rawDraw === 0 ? 0 : Math.min(600, Math.max(30, rawDraw || 75));
    const maxAllowedImposters = Math.min(3, Math.max(1, players.length - 1));
    const imposterCount = Math.min(maxAllowedImposters, Math.max(1, Number(settings.imposterCount) || 1));
    this.settings = { drawTime, imposterCount };

    this.subject = pickRandom(HORS_SUJET_TOPICS);

    // Choisit aléatoirement 1 à 3 Crayons Fantômes
    const shuffled = [...players];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    this.imposterIds = new Set(shuffled.slice(0, imposterCount).map((p) => p.id));
    this.caughtImposterId = null;
    this.readyForDraw.clear();
    this.drawings.clear();
    this.votes.clear();
    this.voteResult = null;
    this.winner = null;
    this.winReason = "";
    this.imposterGuess = "";
    this.proposedSubjects = [];

    // Phase 1 : Écran dédié de découverte du thème (différent de l'écran de dessin !)
    this.phase = "theme_reveal";
    const revealSeconds = 10;
    this.endsAt = Date.now() + revealSeconds * 1000;

    // Les bots sont immédiatement prêts
    players.forEach((p) => {
      if (p.isBot) this.readyForDraw.add(p.id);
    });

    this.timer = setTimeout(() => {
      if (this.phase === "theme_reveal") {
        this.startDrawPhase();
      }
    }, revealSeconds * 1000);

    this.broadcast();
  }

  confirmTheme(playerId) {
    if (this.phase !== "theme_reveal") return;
    if (!this.room.players.some((p) => p.id === playerId)) return;
    this.readyForDraw.add(playerId);

    if (this.readyForDraw.size >= this.room.players.length) {
      this.startDrawPhase();
    } else {
      this.broadcast();
    }
  }

  startDrawPhase() {
    this.clearTimer();
    this.phase = "draw";

    // Les bots dessinent automatiquement après quelques secondes
    this.room.players.forEach((p) => {
      if (!p.isBot) return;
      setTimeout(() => {
        if (this.phase !== "draw") return;
        const isImp = this.imposterIds.has(p.id);
        this.submitDrawing(p.id, generateBotSketchSvg(isImp), true);
      }, 2000 + Math.random() * 2500);
    });

    if (this.settings.drawTime > 0) {
      this.endsAt = Date.now() + this.settings.drawTime * 1000;
      // +3.5 secondes de marge côté serveur pour laisser l'auto-envoi des téléphones arriver sans jamais écraser un vrai dessin !
      this.timer = setTimeout(() => {
        this.forceFinishDrawing();
      }, (this.settings.drawTime + 3.5) * 1000);
    } else {
      // Temps illimité !
      this.endsAt = 0;
    }

    this.broadcast();
  }

  submitDrawing(playerId, dataUrl, isBotCall = false) {
    if (this.phase !== "draw") return;
    if (!this.room.players.some((p) => p.id === playerId)) return;

    if (typeof dataUrl !== "string" || (!isBotCall && !dataUrl.startsWith("data:image/"))) {
      return;
    }

    this.drawings.set(playerId, dataUrl);

    if (this.drawings.size >= this.room.players.length) {
      this.startDiscussPhase();
    } else {
      this.broadcast();
    }
  }

  forceFinishDrawing() {
    this.room.players.forEach((p) => {
      if (!this.drawings.has(p.id)) {
        this.drawings.set(p.id, generateBlankTimeoutSvg());
      }
    });
    this.startDiscussPhase();
  }

  startDiscussPhase() {
    this.clearTimer();
    this.phase = "discuss";
    this.votes.clear();
    this.broadcast();

    // Les bots votent après quelques secondes
    const players = this.room.players;
    players.forEach((bot) => {
      if (!bot.isBot) return;
      setTimeout(() => {
        if (this.phase !== "discuss") return;
        const candidates = players.filter((p) => p.id !== bot.id);
        if (candidates.length > 0) {
          this.submitVote(bot.id, pickRandom(candidates).id);
        }
      }, 2500 + Math.random() * 2500);
    });
  }

  submitVote(voterId, targetId) {
    if (this.phase !== "discuss") return;
    if (voterId === targetId) return;
    if (!this.room.players.some((p) => p.id === voterId)) return;
    if (!this.room.players.some((p) => p.id === targetId)) return;

    this.votes.set(voterId, targetId);

    if (this.votes.size >= this.room.players.length) {
      this.resolveVotes();
    } else {
      this.broadcast();
    }
  }

  resolveVotes() {
    const tally = new Map();
    for (const targetId of this.votes.values()) {
      tally.set(targetId, (tally.get(targetId) || 0) + 1);
    }

    let maxVotes = 0;
    let top = [];
    for (const [id, count] of tally.entries()) {
      if (count > maxVotes) {
        maxVotes = count;
        top = [id];
      } else if (count === maxVotes) {
        top.push(id);
      }
    }

    const accusedId = top.length === 1 ? top[0] : null;
    const accused = accusedId ? this.room.players.find((p) => p.id === accusedId) : null;
    const caughtImposter = Boolean(accusedId && this.imposterIds.has(accusedId));

    this.voteResult = {
      tie: !accusedId,
      accusedId,
      accusedName: accused?.name || null,
      accusedAvatar: accused?.avatar || null,
      caughtImposter,
      tally: Object.fromEntries(tally)
    };

    if (caughtImposter) {
      this.caughtImposterId = accusedId;
      // L'imposteur démasqué est révélé, mais pas le thème : 6 thèmes proposés au choix !
      const distractors = HORS_SUJET_TOPICS.filter((t) => t !== this.subject);
      for (let i = distractors.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [distractors[i], distractors[j]] = [distractors[j], distractors[i]];
      }
      const choices = [this.subject, ...distractors.slice(0, 5)];
      for (let i = choices.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [choices[i], choices[j]] = [choices[j], choices[i]];
      }
      this.proposedSubjects = choices;

      this.phase = "imposter_guess";
      this.broadcast();

      const impPlayer = this.room.players.find((p) => p.id === this.caughtImposterId);
      if (impPlayer?.isBot) {
        setTimeout(() => {
          if (this.phase === "imposter_guess") {
            this.submitImposterGuess(this.caughtImposterId, pickRandom(this.proposedSubjects));
          }
        }, 2000);
      }
    } else {
      const impNames = this.room.players
        .filter((p) => this.imposterIds.has(p.id))
        .map((p) => p.name)
        .join(", ");
      const plural = this.imposterIds.size > 1;
      this.winner = "imposter";
      this.winReason = accused
        ? `Vous avez accusé ${accused.name} à tort ! ${
            plural ? `Les Crayons Fantômes étaient ${impNames}` : `Le Crayon Fantôme était ${impNames}`
          } !`
        : `Égalité dans les votes ! ${
            plural ? `Les Crayons Fantômes (${impNames}) s'échappent` : `${impNames} (le Crayon Fantôme) s'échappe`
          } !`;
      this.phase = "game_over";
      this.broadcast();
    }
  }

  submitImposterGuess(playerId, guess) {
    if (this.phase !== "imposter_guess") return;
    if (playerId !== this.caughtImposterId) return;

    this.imposterGuess = String(guess || "").trim();
    const impPlayer = this.room.players.find((p) => p.id === this.caughtImposterId);

    const normGuess = normalizeWord(this.imposterGuess);
    const normSubject = normalizeWord(this.subject);
    const strippedSubject = normSubject.replace(/^(l|le|la|les|un|une|des)\s+/, "");
    const strippedGuess = normGuess.replace(/^(l|le|la|les|un|une|des)\s+/, "");

    const isMatch =
      normGuess.length >= 2 &&
      (normGuess === normSubject ||
        strippedGuess === strippedSubject ||
        (strippedGuess.length >= 4 && strippedSubject.includes(strippedGuess)));

    if (isMatch) {
      this.winner = "imposter";
      this.winReason = `${impPlayer?.name} a été démasqué, mais a trouvé le bon thème (« ${this.subject} ») !`;
    } else {
      this.winner = "artists";
      this.winReason = `${impPlayer?.name} a été démasqué et s'est trompé (« ${this.imposterGuess || "rien"} ») !`;
    }

    this.phase = "game_over";
    this.broadcast();
  }

  getStateForPlayer(playerId) {
    const isImposter = this.imposterIds.has(playerId);
    const revealGallery = ["discuss", "imposter_guess", "game_over"].includes(this.phase);

    return {
      gameType: "hors_sujet",
      phase: this.phase,
      endsAt: this.endsAt,
      settings: this.settings,
      imposterCount: this.imposterIds.size,
      me: {
        isImposter,
        isCaughtImposter: playerId === this.caughtImposterId,
        subject: isImposter ? null : this.subject,
        isReadyForDraw: this.readyForDraw.has(playerId),
        hasDrawn: this.drawings.has(playerId),
        hasVoted: this.votes.has(playerId),
        myVote: this.votes.get(playerId) || null
      },
      readyCount: this.readyForDraw.size,
      drawnCount: this.drawings.size,
      votedCount: this.votes.size,
      totalPlayers: this.room.players.length,
      players: this.room.players.map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        isBot: p.isBot,
        hasDrawn: this.drawings.has(p.id),
        hasVoted: this.votes.has(p.id),
        drawing: revealGallery ? this.drawings.get(p.id) || null : null,
        isImposter:
          this.phase === "game_over"
            ? this.imposterIds.has(p.id)
            : this.phase === "imposter_guess" && p.id === this.caughtImposterId
            ? true
            : null
      })),
      voteResult: this.voteResult,
      proposedSubjects:
        this.phase === "imposter_guess" || this.phase === "game_over" ? this.proposedSubjects : [],
      imposterGuess: this.imposterGuess,
      subjectReveal: this.phase === "game_over" ? this.subject : null,
      winner: this.winner,
      winReason: this.winReason
    };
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
