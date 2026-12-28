import { UNDERCOVER_PAIRS, BOT_CLUES, pickRandom, normalizeWord } from "./words.js";

export class UndercoverEngine {
  constructor(room, broadcast) {
    this.room = room;
    this.broadcast = broadcast;
    this.phase = "idle"; // reveal_word | clues | vote | elimination | mr_white_guess | game_over
    this.round = 1;
    this.civilWord = "";
    this.undercoverWord = "";
    this.roles = new Map(); // playerId -> { role: 'civil'|'undercover'|'mr_white', word, alive, seenWord }
    this.turnOrder = [];
    this.currentTurnIndex = 0;
    this.clues = []; // [{ round, playerId, playerName, playerAvatar, text }]
    this.votes = new Map(); // voterId -> targetId
    this.lastEliminated = null;
    this.winner = null; // 'civils' | 'undercover' | 'mr_white'
    this.winReason = "";
    this.botTimeout = null;
    this.settings = {
      undercoverCount: 1,
      mrWhiteCount: 1
    };
  }

  start(settings = {}) {
    this.clearBotTimeout();
    const players = this.room.players;
    const n = players.length;

    const maxImpostors = Math.max(1, Math.floor((n - 1) / 2));
    let mrWhiteCount = settings.mrWhiteCount ? 1 : 0;
    let undercoverCount = Math.max(1, Number(settings.undercoverCount) || 1);
    if (n <= 3) {
      undercoverCount = 1;
      mrWhiteCount = 0;
    } else if (undercoverCount + mrWhiteCount > maxImpostors) {
      undercoverCount = Math.max(1, maxImpostors - mrWhiteCount);
    }

    this.settings = { undercoverCount, mrWhiteCount };
    const pair = pickRandom(UNDERCOVER_PAIRS);
    const swap = Math.random() < 0.5;
    this.civilWord = swap ? pair[1] : pair[0];
    this.undercoverWord = swap ? pair[0] : pair[1];

    // Attribution aléatoire des rôles
    const rolePool = [];
    for (let i = 0; i < undercoverCount; i++) rolePool.push("undercover");
    for (let i = 0; i < mrWhiteCount; i++) rolePool.push("mr_white");
    while (rolePool.length < n) rolePool.push("civil");

    for (let i = rolePool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rolePool[i], rolePool[j]] = [rolePool[j], rolePool[i]];
    }

    this.roles.clear();
    players.forEach((p, idx) => {
      const role = rolePool[idx];
      this.roles.set(p.id, {
        role,
        word: role === "civil" ? this.civilWord : role === "undercover" ? this.undercoverWord : null,
        alive: true,
        seenWord: p.isBot // les bots sont déjà prêts
      });
    });

    this.round = 1;
    this.clues = [];
    this.votes.clear();
    this.lastEliminated = null;
    this.winner = null;
    this.winReason = "";
    this.phase = "reveal_word";

    this.broadcast();
    this.checkAllSeen();
  }

  confirmWord(playerId) {
    if (this.phase !== "reveal_word") return;
    const info = this.roles.get(playerId);
    if (!info) return;
    info.seenWord = true;
    this.checkAllSeen();
  }

  checkAllSeen() {
    const allSeen = this.room.players.every((p) => this.roles.get(p.id)?.seenWord);
    if (allSeen) {
      this.startClueRound();
    } else {
      this.broadcast();
    }
  }

  startClueRound() {
    this.phase = "clues";
    this.votes.clear();
    this.lastEliminated = null;

    const aliveIds = this.room.players
      .filter((p) => this.roles.get(p.id)?.alive)
      .map((p) => p.id);

    // Mélange l'ordre de passage
    for (let i = aliveIds.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [aliveIds[i], aliveIds[j]] = [aliveIds[j], aliveIds[i]];
    }

    // Mr. White ne commence jamais au tour 1
    if (this.round === 1 && aliveIds.length > 1) {
      const firstRole = this.roles.get(aliveIds[0])?.role;
      if (firstRole === "mr_white") {
        const nonWhiteIdx = aliveIds.findIndex((id) => this.roles.get(id)?.role !== "mr_white");
        if (nonWhiteIdx > 0) {
          [aliveIds[0], aliveIds[nonWhiteIdx]] = [aliveIds[nonWhiteIdx], aliveIds[0]];
        }
      }
    }

    this.turnOrder = aliveIds;
    this.currentTurnIndex = 0;
    this.broadcast();
    this.maybeRunBotClue();
  }

  maybeRunBotClue() {
    this.clearBotTimeout();
    if (this.phase !== "clues") return;
    const currentId = this.turnOrder[this.currentTurnIndex];
    const player = this.room.players.find((p) => p.id === currentId);
    if (!player || !player.isBot) return;

    this.botTimeout = setTimeout(() => {
      if (this.phase !== "clues" || this.turnOrder[this.currentTurnIndex] !== currentId) return;
      this.submitClue(currentId, pickRandom(BOT_CLUES));
    }, 1100);
  }

  submitClue(playerId, text) {
    if (this.phase !== "clues") return;
    if (this.turnOrder[this.currentTurnIndex] !== playerId) return;
    const cleaned = String(text || "").trim().slice(0, 40);
    if (!cleaned) return;

    const player = this.room.players.find((p) => p.id === playerId);
    this.clues.push({
      round: this.round,
      playerId,
      playerName: player?.name || "Joueur",
      playerAvatar: player?.avatar || "🎭",
      text: cleaned
    });

    this.currentTurnIndex += 1;
    if (this.currentTurnIndex >= this.turnOrder.length) {
      this.startVotePhase();
    } else {
      this.broadcast();
      this.maybeRunBotClue();
    }
  }

  startVotePhase() {
    this.clearBotTimeout();
    this.phase = "vote";
    this.votes.clear();
    this.broadcast();

    // Les bots votent après un court délai
    const alivePlayers = this.room.players.filter((p) => this.roles.get(p.id)?.alive);
    alivePlayers.forEach((bot) => {
      if (!bot.isBot) return;
      setTimeout(() => {
        if (this.phase !== "vote") return;
        const targets = alivePlayers.filter((t) => t.id !== bot.id);
        if (targets.length > 0) {
          this.submitVote(bot.id, pickRandom(targets).id);
        }
      }, 1500 + Math.random() * 1500);
    });
  }

  submitVote(voterId, targetId) {
    if (this.phase !== "vote") return;
    const voterInfo = this.roles.get(voterId);
    const targetInfo = this.roles.get(targetId);
    if (!voterInfo?.alive || !targetInfo?.alive || voterId === targetId) return;

    this.votes.set(voterId, targetId);

    const aliveCount = this.room.players.filter((p) => this.roles.get(p.id)?.alive).length;
    if (this.votes.size >= aliveCount) {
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
    let topCandidates = [];
    for (const [id, count] of tally.entries()) {
      if (count > maxVotes) {
        maxVotes = count;
        topCandidates = [id];
      } else if (count === maxVotes) {
        topCandidates.push(id);
      }
    }

    // Égalité -> personne n'est éliminé ce tour-ci
    if (topCandidates.length !== 1) {
      this.lastEliminated = {
        tie: true,
        voteBreakdown: Object.fromEntries(tally)
      };
      this.phase = "elimination";
      this.broadcast();
      return;
    }

    const eliminatedId = topCandidates[0];
    const elimPlayer = this.room.players.find((p) => p.id === eliminatedId);
    const elimInfo = this.roles.get(eliminatedId);
    elimInfo.alive = false;

    this.lastEliminated = {
      tie: false,
      playerId: eliminatedId,
      playerName: elimPlayer?.name || "Joueur",
      playerAvatar: elimPlayer?.avatar || "🎭",
      role: elimInfo.role,
      votes: maxVotes,
      voteBreakdown: Object.fromEntries(tally)
    };

    if (elimInfo.role === "mr_white") {
      this.phase = "mr_white_guess";
      this.broadcast();
      if (elimPlayer?.isBot) {
        setTimeout(() => {
          if (this.phase === "mr_white_guess") {
            this.submitMrWhiteGuess(eliminatedId, "je ne sais pas");
          }
        }, 1800);
      }
      return;
    }

    if (!this.checkVictory()) {
      this.phase = "elimination";
      this.broadcast();
    }
  }

  submitMrWhiteGuess(playerId, guess) {
    if (this.phase !== "mr_white_guess") return;
    if (this.lastEliminated?.playerId !== playerId) return;

    const ok = normalizeWord(guess) === normalizeWord(this.civilWord);
    this.lastEliminated.mrWhiteGuess = String(guess || "").trim();

    if (ok) {
      this.winner = "mr_white";
      this.winReason = `${this.lastEliminated.playerName} (Mr. White) a deviné le mot des Civils : "${this.civilWord}" !`;
      this.phase = "game_over";
      this.broadcast();
      return;
    }

    if (!this.checkVictory()) {
      this.phase = "elimination";
      this.broadcast();
    }
  }

  checkVictory() {
    const alive = this.room.players
      .map((p) => ({ player: p, info: this.roles.get(p.id) }))
      .filter((x) => x.info?.alive);

    const aliveCivils = alive.filter((x) => x.info.role === "civil").length;
    const aliveUndercovers = alive.filter((x) => x.info.role === "undercover").length;
    const aliveMrWhite = alive.filter((x) => x.info.role === "mr_white").length;

    if (aliveUndercovers === 0 && aliveMrWhite === 0) {
      this.winner = "civils";
      this.winReason = "Tous les imposteurs ont été démasqués !";
      this.phase = "game_over";
      this.broadcast();
      return true;
    }

    if (aliveCivils <= 1 && (aliveUndercovers > 0 || aliveMrWhite > 0)) {
      this.winner = aliveUndercovers > 0 ? "undercover" : "mr_white";
      this.winReason =
        aliveUndercovers > 0
          ? "Les Undercovers ont survécu jusqu'à la fin !"
          : "Mr. White a survécu jusqu'à la fin !";
      this.phase = "game_over";
      this.broadcast();
      return true;
    }

    return false;
  }

  nextRound() {
    if (this.phase !== "elimination") return;
    this.round += 1;
    this.startClueRound();
  }

  getStateForPlayer(playerId) {
    const myInfo = this.roles.get(playerId);
    const playersState = this.room.players.map((p) => {
      const info = this.roles.get(p.id);
      return {
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        isBot: p.isBot,
        alive: info?.alive ?? false,
        seenWord: info?.seenWord ?? false,
        hasVoted: this.votes.has(p.id),
        role: this.phase === "game_over" || !info?.alive ? info?.role : null
      };
    });

    return {
      gameType: "undercover",
      phase: this.phase,
      round: this.round,
      settings: this.settings,
      me: myInfo
        ? {
            alive: myInfo.alive,
            seenWord: myInfo.seenWord,
            isMrWhite: myInfo.role === "mr_white",
            word: myInfo.word, // Les Civils et Undercovers ne voient QUE leur mot, pas leur rôle !
            hasVoted: this.votes.has(playerId),
            myVote: this.votes.get(playerId) || null
          }
        : null,
      players: playersState,
      currentTurnPlayerId: this.phase === "clues" ? this.turnOrder[this.currentTurnIndex] : null,
      clues: this.clues,
      lastEliminated: this.lastEliminated,
      winner: this.winner,
      winReason: this.winReason,
      wordsReveal:
        this.phase === "game_over"
          ? { civilWord: this.civilWord, undercoverWord: this.undercoverWord }
          : null
    };
  }

  clearBotTimeout() {
    if (this.botTimeout) {
      clearTimeout(this.botTimeout);
      this.botTimeout = null;
    }
  }

  destroy() {
    this.clearBotTimeout();
  }
}
