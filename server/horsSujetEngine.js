import { HORS_SUJET_TOPICS, pickRandom, normalizeWord } from "./words.js";

function generateBotCanvasSvg(label, isImposter) {
  const palette = ["#ff6b6b", "#4ecdc4", "#facc15", "#a855f7", "#3b82f6", "#22c55e"];
  const c1 = pickRandom(palette);
  const c2 = pickRandom(palette);
  const safe = String(label || "???").slice(0, 18).replace(/[<>&"]/g, "");
  const shapes = isImposter
    ? `<circle cx="400" cy="240" r="95" fill="${c1}" opacity="0.35"/>
       <rect x="290" y="180" width="220" height="120" rx="24" stroke="${c2}" stroke-width="10" fill="none"/>
       <text x="400" y="250" font-family="sans-serif" font-size="38" font-weight="bold" fill="#222" text-anchor="middle">? ? ?</text>`
    : `<rect x="180" y="130" width="440" height="240" rx="26" fill="${c1}" opacity="0.22"/>
       <circle cx="310" cy="230" r="55" fill="${c2}" opacity="0.5"/>
       <polygon points="480,175 550,295 410,295" fill="${c1}" opacity="0.65"/>
       <text x="400" y="425" font-family="sans-serif" font-size="24" font-weight="bold" fill="#333" text-anchor="middle">Dessin Bot (${safe})</text>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">
    <rect width="800" height="500" fill="#ffffff"/>
    ${shapes}
  </svg>`;
  return "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
}

export class HorsSujetEngine {
  constructor(room, broadcast) {
    this.room = room;
    this.broadcast = broadcast;
    this.phase = "idle"; // draw | discuss | imposter_guess | game_over
    this.subject = "";
    this.imposterId = null;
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
      drawTime: 75
    };
  }

  start(settings = {}) {
    this.clearTimer();
    this.settings = {
      drawTime: Number(settings.drawTime) || 75
    };

    const players = this.room.players;
    this.subject = pickRandom(HORS_SUJET_TOPICS);
    this.imposterId = pickRandom(players).id;
    this.drawings.clear();
    this.votes.clear();
    this.voteResult = null;
    this.winner = null;
    this.winReason = "";
    this.imposterGuess = "";
    this.proposedSubjects = [];

    this.phase = "draw";
    this.endsAt = Date.now() + this.settings.drawTime * 1000;

    // Les bots dessinent automatiquement après un court délai
    players.forEach((p) => {
      if (!p.isBot) return;
      setTimeout(() => {
        if (this.phase !== "draw") return;
        const isImp = p.id === this.imposterId;
        this.submitDrawing(p.id, generateBotCanvasSvg(isImp ? "Bluff" : this.subject, isImp));
      }, 1400 + Math.random() * 1800);
    });

    this.timer = setTimeout(() => {
      this.forceFinishDrawing();
    }, this.settings.drawTime * 1000);

    this.broadcast();
  }

  submitDrawing(playerId, dataUrl) {
    if (this.phase !== "draw") return;
    if (!this.room.players.some((p) => p.id === playerId)) return;

    const finalImg =
      typeof dataUrl === "string" && dataUrl.startsWith("data:image/")
        ? dataUrl
        : generateBotCanvasSvg("Dessin vide", false);

    this.drawings.set(playerId, finalImg);

    if (this.drawings.size >= this.room.players.length) {
      this.startDiscussPhase();
    } else {
      this.broadcast();
    }
  }

  forceFinishDrawing() {
    this.room.players.forEach((p) => {
      if (!this.drawings.has(p.id)) {
        this.drawings.set(p.id, generateBotCanvasSvg("Temps écoulé", false));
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
    const caughtImposter = accusedId === this.imposterId;

    this.voteResult = {
      tie: !accusedId,
      accusedId,
      accusedName: accused?.name || null,
      accusedAvatar: accused?.avatar || null,
      caughtImposter,
      tally: Object.fromEntries(tally)
    };

    if (caughtImposter) {
      // L'imposteur est révélé, mais pas le sujet : on lui propose 6 sujets au choix !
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

      const impPlayer = this.room.players.find((p) => p.id === this.imposterId);
      if (impPlayer?.isBot) {
        setTimeout(() => {
          if (this.phase === "imposter_guess") {
            this.submitImposterGuess(this.imposterId, pickRandom(this.proposedSubjects));
          }
        }, 2000);
      }
    } else {
      const impPlayer = this.room.players.find((p) => p.id === this.imposterId);
      this.winner = "imposter";
      this.winReason = accused
        ? `Vous avez accusé ${accused.name} à tort ! L'imposteur était ${impPlayer?.name} !`
        : `Égalité dans les votes ! ${impPlayer?.name} (l'imposteur) s'échappe !`;
      this.phase = "game_over";
      this.broadcast();
    }
  }

  submitImposterGuess(playerId, guess) {
    if (this.phase !== "imposter_guess") return;
    if (playerId !== this.imposterId) return;

    this.imposterGuess = String(guess || "").trim();
    const impPlayer = this.room.players.find((p) => p.id === this.imposterId);

    const normGuess = normalizeWord(this.imposterGuess);
    const normSubject = normalizeWord(this.subject);
    // Tolère l'article manquant (ex: "ecole" pour "L'école" ou "plage" pour "La plage")
    const strippedSubject = normSubject.replace(/^(l|le|la|les|un|une|des)\s+/, "");
    const strippedGuess = normGuess.replace(/^(l|le|la|les|un|une|des)\s+/, "");

    const isMatch =
      normGuess.length >= 2 &&
      (normGuess === normSubject ||
        strippedGuess === strippedSubject ||
        (strippedGuess.length >= 4 && strippedSubject.includes(strippedGuess)));

    if (isMatch) {
      this.winner = "imposter";
      this.winReason = `${impPlayer?.name} a été démasqué, mais il a réussi à deviner le sujet ("${this.subject}") !`;
    } else {
      this.winner = "artists";
      this.winReason = `${impPlayer?.name} a été démasqué et n'a pas trouvé le sujet ("${this.imposterGuess || "rien"}") !`;
    }

    this.phase = "game_over";
    this.broadcast();
  }

  getStateForPlayer(playerId) {
    const isImposter = playerId === this.imposterId;
    const revealGallery = this.phase !== "draw";

    return {
      gameType: "hors_sujet",
      phase: this.phase,
      endsAt: this.endsAt,
      settings: this.settings,
      me: {
        isImposter,
        subject: isImposter ? null : this.subject,
        hasDrawn: this.drawings.has(playerId),
        hasVoted: this.votes.has(playerId),
        myVote: this.votes.get(playerId) || null
      },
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
        isImposter: this.phase === "game_over" || (this.phase === "imposter_guess" && p.id === this.imposterId)
          ? p.id === this.imposterId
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
