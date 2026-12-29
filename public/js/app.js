import { CanvasDrawer } from "./canvasDrawer.js";
import { LocalUndercover } from "./localUndercover.js";

const AVATARS = ["🦊", "🐱", "🐸", "🐼", "🦄", "🐙", "🦁", "🐵", "🐧", "🦖", "🐝", "🦉", "👾", "🤖", "👻", "🧙"];

const socket = io();

// État local client
let selectedAvatar = localStorage.getItem("mimi_avatar") || "🦊";
let roomState = null;
let lastGarticRoundKey = "";
let lastHsGameStarted = false;
let lastTcGameStarted = false;
let garticTimerInterval = null;
let hsTimerInterval = null;
let tcTimerInterval = null;
let ucSecretVisible = false;
let lastTransitionKey = "";
let transitionRunId = 0;

// --- Système de transitions animées (3-2-1 Dessinez, Roulement de tambour, changements de phase) ---
function setTransitionContent(emoji, title, sub, tone = "tone-pink") {
  const overlay = $("transitionOverlay");
  overlay.classList.remove("hidden", "closing", "tone-draw", "tone-gold", "tone-pink", "tone-cyan");
  overlay.classList.add(tone);

  const emojiEl = $("transitionEmoji");
  const titleEl = $("transitionTitle");
  const subEl = $("transitionSub");
  emojiEl.textContent = emoji;
  titleEl.textContent = title;
  subEl.textContent = sub || "";

  // Relance proprement l'animation CSS à chaque étape du décompte
  titleEl.style.animation = "none";
  void titleEl.offsetWidth;
  titleEl.style.animation = "";
}

function closeTransition(runId) {
  if (runId !== transitionRunId) return;
  const overlay = $("transitionOverlay");
  overlay.classList.add("closing");
  setTimeout(() => {
    if (runId === transitionRunId) {
      overlay.classList.add("hidden");
      overlay.classList.remove("closing");
    }
  }, 260);
}

function playSplashTransition(key, { emoji, title, sub, tone = "tone-pink", duration = 1450 }) {
  if (lastTransitionKey === key) return;
  lastTransitionKey = key;
  const runId = ++transitionRunId;
  setTransitionContent(emoji, title, sub, tone);
  setTimeout(() => closeTransition(runId), duration);
}

function playDrawCountdownTransition(key, subtitle = "À vos carnets !") {
  if (lastTransitionKey === key) return;
  lastTransitionKey = key;
  const runId = ++transitionRunId;

  const steps = [
    { emoji: "🖍️", title: "3", sub: subtitle, tone: "tone-draw", wait: 680 },
    { emoji: "🎨", title: "2", sub: subtitle, tone: "tone-draw", wait: 680 },
    { emoji: "⚡", title: "1", sub: subtitle, tone: "tone-gold", wait: 680 },
    { emoji: "🚀", title: "DESSINEZ !", sub: "C'est parti !", tone: "tone-pink", wait: 720 }
  ];

  let elapsed = 0;
  steps.forEach((step) => {
    setTimeout(() => {
      if (runId !== transitionRunId) return;
      setTransitionContent(step.emoji, step.title, step.sub, step.tone);
    }, elapsed);
    elapsed += step.wait;
  });

  setTimeout(() => closeTransition(runId), elapsed);
}

function handlePhaseTransition(state) {
  if (!state.inGame || !state.game) {
    lastTransitionKey = "";
    return;
  }

  const g = state.game;

  if (g.gameType === "gartic") {
    const key = `gartic-${g.phase}-${g.round}`;
    if (g.phase === "write") {
      playSplashTransition(key, {
        emoji: "✍️",
        title: "À vos claviers !",
        sub: "Invente une phrase drôle à faire dessiner",
        tone: "tone-pink"
      });
    } else if (g.phase === "draw" && !g.hasSubmitted) {
      playDrawCountdownTransition(key, "Dessine la phrase sur ton carnet !");
    } else if (g.phase === "guess") {
      playSplashTransition(key, {
        emoji: "🤔",
        title: "Devine le dessin !",
        sub: "Qu'est-ce que ton voisin a bien pu dessiner ?!",
        tone: "tone-gold"
      });
    } else if (g.phase === "reveal") {
      playSplashTransition("gartic-reveal", {
        emoji: "🥁",
        title: "Roulement de tambour…",
        sub: "Place à la révélation des albums !",
        tone: "tone-pink",
        duration: 1700
      });
    }
    return;
  }

  if (g.gameType === "hors_sujet") {
    const key = `cf-${g.phase}`;
    if (g.phase === "theme_reveal") {
      playSplashTransition(key, {
        emoji: "🎯",
        title: "Chut…",
        sub: "Découvre ton thème secret !",
        tone: "tone-gold"
      });
    } else if (g.phase === "draw" && !g.me?.hasDrawn) {
      playDrawCountdownTransition(key, "Dessine sur ton carnet sans te faire repérer !");
    } else if (g.phase === "discuss") {
      playSplashTransition(key, {
        emoji: "🖼️",
        title: "Révélation des carnets !",
        sub: "Observe bien… Qui est le Crayon Fantôme ?",
        tone: "tone-pink",
        duration: 1650
      });
    } else if (g.phase === "imposter_guess") {
      playSplashTransition(key, {
        emoji: "👻",
        title: "Fantôme démasqué !",
        sub: "Dernière chance pour deviner le thème !",
        tone: "tone-gold",
        duration: 1650
      });
    } else if (g.phase === "game_over") {
      playSplashTransition(key, {
        emoji: "🥁",
        title: "Résultats finaux !",
        sub: "Découvrons qui remporte la manche…",
        tone: "tone-gold",
        duration: 1550
      });
    }
    return;
  }

  if (g.gameType === "top_croquis") {
    const key = g.phase === "rate" ? `tc-rate-${g.rateIndex}` : `tc-${g.phase}`;
    if (g.phase === "choose_theme") {
      playSplashTransition(key, {
        emoji: "🎲",
        title: "Tirage au sort !",
        sub: `${g.chooserName} choisit le thème du concours !`,
        tone: "tone-gold",
        duration: 1600
      });
    } else if (g.phase === "draw" && !g.hasDrawn) {
      playDrawCountdownTransition(key, `Thème : ${g.theme}`);
    } else if (g.phase === "rate") {
      if (g.rateIndex === 0) {
        playSplashTransition(key, {
          emoji: "⭐",
          title: "Place au jury !",
          sub: "Notez chaque dessin sur 5 étoiles !",
          tone: "tone-pink",
          duration: 1500
        });
      } else {
        playSplashTransition(key, {
          emoji: "🖼️",
          title: `Dessin ${g.rateIndex + 1} / ${g.rateTotal}`,
          sub: "À vos étoiles !",
          tone: "tone-pink",
          duration: 850
        });
      }
    } else if (g.phase === "podium") {
      playSplashTransition(key, {
        emoji: "🥁",
        title: "Roulement de tambour…",
        sub: "Place au GRAND PODIUM ! 🏆",
        tone: "tone-gold",
        duration: 1850
      });
    }
    return;
  }

  if (g.gameType === "undercover") {
    const key = `uc-${g.phase}-${g.round}`;
    if (g.phase === "reveal_word") {
      playSplashTransition(key, {
        emoji: "🤫",
        title: "Mots secrets !",
        sub: "Regarde ton mot sans le montrer à personne",
        tone: "tone-cyan"
      });
    } else if (g.phase === "clues") {
      playSplashTransition(key, {
        emoji: "🗣️",
        title: `Tour ${g.round} — Indices !`,
        sub: "Donne un indice subtil…",
        tone: "tone-cyan",
        duration: 1300
      });
    } else if (g.phase === "vote") {
      playSplashTransition(key, {
        emoji: "🗳️",
        title: "À vos votes !",
        sub: "Qui est l'imposteur ?",
        tone: "tone-pink",
        duration: 1350
      });
    } else if (g.phase === "game_over") {
      playSplashTransition("uc-gameover", {
        emoji: "🥁",
        title: "Fin de partie !",
        sub: "Révélation des rôles et des mots secrets…",
        tone: "tone-gold",
        duration: 1650
      });
    }
  }
}

const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showToast(message, type = "info") {
  const container = $("toastContainer");
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

function showView(viewId, themeName) {
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  $(viewId).classList.add("active");
  if (themeName) {
    document.body.dataset.theme = themeName;
  }
}

// Initialisation des Canvas de dessin
const drawer = new CanvasDrawer($("drawCanvas"), $("colorPalette"), $("garticToolbar"));
const hsDrawer = new CanvasDrawer($("hsDrawCanvas"), $("hsColorPalette"), $("hsToolbar"));
const tcDrawer = new CanvasDrawer($("tcDrawCanvas"), $("tcColorPalette"), $("tcToolbar"));
const localUc = new LocalUndercover($("localUcRoot"), showToast);

let pendingInviteCode = null;

function joinRoomByCode(code, customName) {
  const cleanCode = String(code || "").trim().toUpperCase();
  if (cleanCode.length !== 4) {
    showToast("Code de salon invalide !", "error");
    return;
  }
  const name = (customName ?? $("playerNameInput").value).trim() || "Joueur";
  localStorage.setItem("mimi_name", name);
  $("playerNameInput").value = name;
  socket.emit("room:join", { code: cleanCode, name, avatar: selectedAvatar }, (res) => {
    if (!res?.ok) {
      showToast(res?.error || "Impossible de rejoindre ce salon", "error");
      // Si le salon n'existe plus, on ferme la bannière d'invitation
      $("inviteBanner").classList.add("hidden");
      pendingInviteCode = null;
      window.history.replaceState({}, "", "/");
    } else {
      $("inviteBanner").classList.add("hidden");
      pendingInviteCode = null;
    }
  });
}

// --- Initialisation Profil & Accueil ---
function initProfile() {
  const savedName = localStorage.getItem("mimi_name") || "";
  $("playerNameInput").value = savedName;
  $("selectedAvatarDisplay").textContent = selectedAvatar;

  const grid = $("avatarGrid");
  grid.innerHTML = "";
  AVATARS.forEach((emoji) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "avatar-opt" + (emoji === selectedAvatar ? " selected" : "");
    btn.textContent = emoji;
    btn.addEventListener("click", () => {
      selectedAvatar = emoji;
      localStorage.setItem("mimi_avatar", emoji);
      $("selectedAvatarDisplay").textContent = emoji;
      grid.querySelectorAll(".avatar-opt").forEach((b) => b.classList.remove("selected"));
      btn.classList.add("selected");
    });
    grid.appendChild(btn);
  });

  // Lien d'invitation directe (?room=ABCD) : entrée automatique ou en 1 clic !
  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get("room");
  if (urlRoom) {
    const cleanCode = urlRoom.trim().toUpperCase().slice(0, 4);
    $("roomCodeInput").value = cleanCode;
    if (cleanCode.length === 4) {
      if (savedName.trim().length > 0) {
        // Joueur déjà connu : entre DIRECTEMENT dans la partie dès la connexion !
        const doAutoJoin = () => joinRoomByCode(cleanCode, savedName);
        if (socket.connected) doAutoJoin();
        else socket.once("connect", doAutoJoin);
      } else {
        // Nouveau joueur : affiche la bannière d'invitation directe (pas besoin de taper le code !)
        pendingInviteCode = cleanCode;
        $("inviteBannerCode").textContent = cleanCode;
        $("inviteNameInput").value = "";
        $("inviteBanner").classList.remove("hidden");
      }
    }
  }
}

$("btnDirectJoin").addEventListener("click", () => {
  if (!pendingInviteCode) return;
  const chosenName = $("inviteNameInput").value.trim() || $("playerNameInput").value.trim() || "Joueur";
  joinRoomByCode(pendingInviteCode, chosenName);
});

$("inviteNameInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    $("btnDirectJoin").click();
  }
});

$("btnCancelInvite").addEventListener("click", () => {
  $("inviteBanner").classList.add("hidden");
  pendingInviteCode = null;
  window.history.replaceState({}, "", "/");
});

function getPlayerProfile() {
  const name = $("playerNameInput").value.trim() || "Joueur";
  localStorage.setItem("mimi_name", name);
  return { name, avatar: selectedAvatar };
}

// --- Actions Accueil ---
$("btnCreateGartic").addEventListener("click", () => {
  const { name, avatar } = getPlayerProfile();
  socket.emit("room:create", { name, avatar, game: "gartic" }, (res) => {
    if (!res?.ok) showToast(res?.error || "Erreur création salon", "error");
  });
});

$("btnCreateUndercover").addEventListener("click", () => {
  const { name, avatar } = getPlayerProfile();
  socket.emit("room:create", { name, avatar, game: "undercover" }, (res) => {
    if (!res?.ok) showToast(res?.error || "Erreur création salon", "error");
  });
});

$("btnCreateHorsSujet").addEventListener("click", () => {
  const { name, avatar } = getPlayerProfile();
  socket.emit("room:create", { name, avatar, game: "hors_sujet" }, (res) => {
    if (!res?.ok) showToast(res?.error || "Erreur création salon", "error");
  });
});

$("btnCreateTopCroquis").addEventListener("click", () => {
  const { name, avatar } = getPlayerProfile();
  socket.emit("room:create", { name, avatar, game: "top_croquis" }, (res) => {
    if (!res?.ok) showToast(res?.error || "Erreur création salon", "error");
  });
});

$("btnStartLocalUndercover").addEventListener("click", () => {
  showView("viewLocalUndercover", "undercover");
  localUc.open();
});

$("btnExitLocalUc").addEventListener("click", () => {
  showView("viewHome", "home");
});

$("joinRoomForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const code = $("roomCodeInput").value.trim().toUpperCase();
  if (code.length !== 4) {
    showToast("Entre un code de salon à 4 lettres !", "error");
    return;
  }
  const { name, avatar } = getPlayerProfile();
  socket.emit("room:join", { code, name, avatar }, (res) => {
    if (!res?.ok) showToast(res?.error || "Impossible de rejoindre", "error");
  });
});

$("brandHome").addEventListener("click", () => {
  if (roomState) {
    if (confirm("Quitter le salon actuel et revenir à l'accueil ?")) {
      socket.emit("room:leave");
      roomState = null;
      stopGarticTimer();
      showView("viewHome", "home");
      updateTopbar();
    }
  } else {
    showView("viewHome", "home");
  }
});

// --- Actions Lobby ---
$("btnLeaveRoom").addEventListener("click", () => {
  socket.emit("room:leave");
  roomState = null;
  stopGarticTimer();
  stopHsTimer();
  showView("viewHome", "home");
  updateTopbar();
});

function getInviteUrl() {
  return roomState ? `${window.location.origin}/?room=${roomState.code}` : window.location.origin;
}

$("btnShareInvite").addEventListener("click", async () => {
  if (!roomState) return;
  const url = getInviteUrl();
  const text = `Viens jouer avec moi sur MimiParty ! Clique sur le lien pour entrer directement dans ma partie (code : ${roomState.code}) :`;
  if (navigator.share) {
    try {
      await navigator.share({ title: "Invitation MimiParty 🎨", text, url });
      return;
    } catch {
      // L'utilisateur a annulé ou partage indisponible -> fallback copie
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    showToast("Lien d'invitation directe copié ! Envoie-le à tes amis 🎉", "success");
  } catch {
    showToast(`Lien : ${url}`, "info");
  }
});

$("btnCopyLink").addEventListener("click", async () => {
  if (!roomState) return;
  const url = getInviteUrl();
  try {
    await navigator.clipboard.writeText(url);
    showToast("Lien d'invitation directe copié ! 🎉", "success");
  } catch {
    showToast(`Code du salon : ${roomState.code}`, "info");
  }
});

$("switchGartic").addEventListener("click", () => {
  socket.emit("room:selectGame", { game: "gartic" });
});
$("switchUndercover").addEventListener("click", () => {
  socket.emit("room:selectGame", { game: "undercover" });
});
$("switchHorsSujet").addEventListener("click", () => {
  socket.emit("room:selectGame", { game: "hors_sujet" });
});
$("switchTopCroquis").addEventListener("click", () => {
  socket.emit("room:selectGame", { game: "top_croquis" });
});

$("btnAddBot").addEventListener("click", () => {
  socket.emit("room:addBot");
});

$("btnStartGame").addEventListener("click", () => {
  if (!roomState) return;
  const settings =
    roomState.selectedGame === "gartic"
      ? {
          writeTime: Number($("garticWriteTime").value),
          drawTime: Number($("garticDrawTime").value)
        }
      : roomState.selectedGame === "hors_sujet"
      ? {
          drawTime: Number($("hsDrawTime").value),
          imposterCount: Number($("hsImposterCount").value)
        }
      : roomState.selectedGame === "top_croquis"
      ? {
          drawTime: Number($("tcDrawTime").value),
          rateTime: Number($("tcRateTime").value)
        }
      : {
          undercoverCount: Number($("ucCount").value),
          mrWhiteCount: Number($("ucMrWhite").value)
        };

  socket.emit("game:start", { settings }, (res) => {
    if (!res?.ok) showToast(res?.error || "Impossible de lancer", "error");
  });
});

function bindChatForm(formId, inputId) {
  $(formId).addEventListener("submit", (e) => {
    e.preventDefault();
    const inp = $(inputId);
    const text = inp.value.trim();
    if (!text) return;
    socket.emit("room:chat", { text });
    inp.value = "";
  });
}
bindChatForm("lobbyChatForm", "lobbyChatInput");
bindChatForm("ucChatForm", "ucChatInput");

// --- Actions Outils Dessin (Téléphone Dessiné) ---
$("garticToolbar").querySelectorAll(".tool-btn[data-tool]").forEach((btn) => {
  btn.addEventListener("click", () => drawer.setTool(btn.dataset.tool));
});
$("garticToolbar").querySelectorAll(".size-btn[data-size]").forEach((btn) => {
  btn.addEventListener("click", () => drawer.setSize(btn.dataset.size));
});
$("btnUndo").addEventListener("click", () => drawer.undo());
$("btnRedo").addEventListener("click", () => drawer.redo());
$("btnClearCanvas").addEventListener("click", () => drawer.clear(true));

// --- Actions Outils Dessin & Jeu (Crayon Fantôme) ---
$("hsToolbar").querySelectorAll(".tool-btn[data-tool]").forEach((btn) => {
  btn.addEventListener("click", () => hsDrawer.setTool(btn.dataset.tool));
});
$("hsToolbar").querySelectorAll(".size-btn[data-size]").forEach((btn) => {
  btn.addEventListener("click", () => hsDrawer.setSize(btn.dataset.size));
});
$("btnHsUndo").addEventListener("click", () => hsDrawer.undo());
$("btnHsRedo").addEventListener("click", () => hsDrawer.redo());
$("btnHsClearCanvas").addEventListener("click", () => hsDrawer.clear(true));

$("btnHsReadyDraw").addEventListener("click", () => {
  socket.emit("horsSujet:confirmTheme");
});

$("btnHsSubmitDrawing").addEventListener("click", () => {
  socket.emit("horsSujet:submitDrawing", { content: hsDrawer.exportDataUrl() });
});

$("btnHsPlayAgain").addEventListener("click", () => {
  socket.emit("game:returnToLobby");
});
$("btnHsBackLobby").addEventListener("click", () => {
  socket.emit("game:returnToLobby");
});

// --- Actions Top Croquis ---
$("tcToolbar").querySelectorAll(".tool-btn[data-tool]").forEach((btn) => {
  btn.addEventListener("click", () => tcDrawer.setTool(btn.dataset.tool));
});
$("tcToolbar").querySelectorAll(".size-btn[data-size]").forEach((btn) => {
  btn.addEventListener("click", () => tcDrawer.setSize(btn.dataset.size));
});
$("btnTcUndo").addEventListener("click", () => tcDrawer.undo());
$("btnTcRedo").addEventListener("click", () => tcDrawer.redo());
$("btnTcClearCanvas").addEventListener("click", () => tcDrawer.clear(true));

$("btnTcRandomTheme").addEventListener("click", () => {
  socket.emit("topCroquis:randomTheme", (theme) => {
    if (theme) $("tcThemeInput").value = theme;
  });
});

$("btnTcSubmitTheme").addEventListener("click", () => {
  const txt = $("tcThemeInput").value.trim();
  if (!txt) {
    showToast("Écris un thème ou clique sur 🎲 Idée !", "error");
    return;
  }
  socket.emit("topCroquis:submitTheme", { text: txt });
});

$("tcThemeInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    $("btnTcSubmitTheme").click();
  }
});

$("btnTcSubmitDrawing").addEventListener("click", () => {
  socket.emit("topCroquis:submitDrawing", { content: tcDrawer.exportDataUrl() });
});

$("tcStarPicker").querySelectorAll(".star-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const stars = Number(btn.dataset.star);
    if (!stars) return;
    socket.emit("topCroquis:rate", { stars });
  });
});

$("btnTcPlayAgain").addEventListener("click", () => {
  socket.emit("game:returnToLobby");
});
$("btnTcBackLobby").addEventListener("click", () => {
  socket.emit("game:returnToLobby");
});

$("btnRandomPrompt").addEventListener("click", () => {
  socket.emit("gartic:randomPrompt", (prompt) => {
    if (prompt) $("garticTextInput").value = prompt;
  });
});

$("btnSubmitText").addEventListener("click", () => {
  const val = $("garticTextInput").value.trim();
  if (!val) {
    showToast("Écris une phrase ou clique sur 🎲 Idée !", "error");
    return;
  }
  socket.emit("gartic:submit", { content: val });
});

$("garticTextInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    $("btnSubmitText").click();
  }
});

$("btnSubmitDrawing").addEventListener("click", () => {
  const dataUrl = drawer.exportDataUrl();
  socket.emit("gartic:submit", { content: dataUrl });
});

$("btnNextReveal").addEventListener("click", () => {
  socket.emit("gartic:nextReveal");
});

$("btnGarticPlayAgain").addEventListener("click", () => {
  socket.emit("game:returnToLobby");
});
$("btnGarticBackLobby").addEventListener("click", () => {
  socket.emit("game:returnToLobby");
});

// --- Actions Undercover Online ---
$("btnToggleMyWord").addEventListener("click", () => {
  ucSecretVisible = !ucSecretVisible;
  $("ucSecretBanner").classList.toggle("hidden", !ucSecretVisible);
});

$("btnConfirmWord").addEventListener("click", () => {
  socket.emit("undercover:confirmWord");
});

$("ucClueForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("ucClueInput").value.trim();
  if (!text) return;
  socket.emit("undercover:submitClue", { text });
  $("ucClueInput").value = "";
});

$("ucMrWhiteForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const guess = $("ucMrWhiteInput").value.trim();
  if (!guess) return;
  socket.emit("undercover:mrWhiteGuess", { guess });
  $("ucMrWhiteInput").value = "";
});

$("btnUcNextRound").addEventListener("click", () => {
  socket.emit("undercover:nextRound");
});

$("btnUcPlayAgain").addEventListener("click", () => {
  socket.emit("game:returnToLobby");
});
$("btnUcBackLobby").addEventListener("click", () => {
  socket.emit("game:returnToLobby");
});

// --- Réception de l'état temps réel ---
socket.on("room:state", (state) => {
  roomState = state;
  updateTopbar();
  renderChat($("lobbyChatMessages"), state.chat);
  renderChat($("ucChatMessages"), state.chat);

  if (!state.inGame || !state.game) {
    stopGarticTimer();
    stopHsTimer();
    stopTcTimer();
    lastGarticRoundKey = "";
    lastHsGameStarted = false;
    lastTcGameStarted = false;
    lastTransitionKey = "";
    showView("viewLobby", "lobby");
    renderLobby(state);
    return;
  }

  handlePhaseTransition(state);

  if (state.game.gameType === "gartic") {
    stopHsTimer();
    stopTcTimer();
    showView("viewGartic", "gartic");
    renderGartic(state);
  } else if (state.game.gameType === "undercover") {
    stopGarticTimer();
    stopHsTimer();
    stopTcTimer();
    showView("viewUndercover", "undercover");
    renderUndercover(state);
  } else if (state.game.gameType === "hors_sujet") {
    stopGarticTimer();
    stopTcTimer();
    const hsTheme =
      state.game.phase === "theme_reveal"
        ? "cf-theme"
        : state.game.phase === "draw"
        ? "cf-draw"
        : "cf-gallery";
    showView("viewHorsSujet", hsTheme);
    renderHorsSujet(state);
  } else if (state.game.gameType === "top_croquis") {
    stopGarticTimer();
    stopHsTimer();
    const tcTheme =
      state.game.phase === "choose_theme"
        ? "tc-theme"
        : state.game.phase === "draw"
        ? "tc-draw"
        : state.game.phase === "rate"
        ? "tc-rate"
        : "tc-podium";
    showView("viewTopCroquis", tcTheme);
    renderTopCroquis(state);
  }
});

function updateTopbar() {
  const el = $("topbarInfo");
  if (!roomState) {
    el.innerHTML = `<span>🎮 Prêt à jouer</span>`;
  } else {
    el.innerHTML = `<span class="pill pill-cyan">Salon ${escapeHtml(roomState.code)}</span>`;
  }
}

function renderChat(container, messages) {
  if (!container) return;
  container.innerHTML = messages
    .map((m) =>
      m.system
        ? `<div class="chat-msg system">${escapeHtml(m.text)}</div>`
        : `<div class="chat-msg"><strong>${escapeHtml(m.authorAvatar)} ${escapeHtml(m.authorName)} :</strong> ${escapeHtml(m.text)}</div>`
    )
    .join("");
  container.scrollTop = container.scrollHeight;
}

function renderLobby(state) {
  const isHost = state.hostId === socket.id;
  $("lobbyCode").textContent = state.code;
  $("lobbyPlayerCount").textContent = state.players.length;
  $("hostBadgeInfo").textContent = isHost ? "👑 Tu es l'hôte" : "Seul l'hôte peut changer les options";

  $("switchGartic").classList.toggle("active", state.selectedGame === "gartic");
  $("switchUndercover").classList.toggle("active", state.selectedGame === "undercover");
  $("switchHorsSujet").classList.toggle("active", state.selectedGame === "hors_sujet");
  $("switchTopCroquis").classList.toggle("active", state.selectedGame === "top_croquis");
  $("switchGartic").disabled = !isHost;
  $("switchUndercover").disabled = !isHost;
  $("switchHorsSujet").disabled = !isHost;
  $("switchTopCroquis").disabled = !isHost;

  $("settingsGartic").classList.toggle("hidden", state.selectedGame !== "gartic");
  $("settingsUndercover").classList.toggle("hidden", state.selectedGame !== "undercover");
  $("settingsHorsSujet").classList.toggle("hidden", state.selectedGame !== "hors_sujet");
  $("settingsTopCroquis").classList.toggle("hidden", state.selectedGame !== "top_croquis");
  $("btnAddBot").classList.toggle("hidden", !isHost);
  $("btnStartGame").classList.toggle("hidden", !isHost);
  $("waitingHostMsg").classList.toggle("hidden", isHost);

  const list = $("lobbyPlayersList");
  list.innerHTML = state.players
    .map(
      (p) => `
      <div class="player-chip">
        <span class="player-chip-avatar">${escapeHtml(p.avatar)}</span>
        <div class="player-chip-info">
          <div class="player-chip-name">${escapeHtml(p.name)} ${p.id === socket.id ? "(Toi)" : ""}</div>
          <div class="player-chip-sub">${p.isHost ? "👑 Hôte" : p.isBot ? "🤖 Bot IA" : "Joueur"}</div>
        </div>
        ${
          isHost && p.isBot
            ? `<button class="chip-remove" data-remove-bot="${p.id}" title="Retirer ce bot">✕</button>`
            : ""
        }
      </div>
    `
    )
    .join("");

  list.querySelectorAll("[data-remove-bot]").forEach((btn) => {
    btn.addEventListener("click", () => {
      socket.emit("room:removeBot", { botId: btn.dataset.removeBot });
    });
  });
}

// --- Rendu Téléphone Dessiné ---
function stopGarticTimer() {
  if (garticTimerInterval) {
    clearInterval(garticTimerInterval);
    garticTimerInterval = null;
  }
}

let garticAutoSubmittedKey = "";

function updateGarticTimer(endsAt, phase, hasSubmitted) {
  stopGarticTimer();
  const timerEl = $("garticTimer");

  if (!["write", "draw", "guess"].includes(phase)) {
    timerEl.classList.add("hidden");
    return;
  }
  timerEl.classList.remove("hidden");
  if (!endsAt) {
    timerEl.textContent = "∞ Illimité";
    timerEl.classList.remove("urgent");
    return;
  }

  const tick = () => {
    const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    timerEl.textContent = `⏱️ ${left}s`;
    timerEl.classList.toggle("urgent", left <= 10);

    // Auto-envoi propre 1 seconde avant la fin pour que ton VRAI dessin arrive toujours avant le timeout serveur
    const key = `${phase}-${endsAt}`;
    if (left <= 1 && !hasSubmitted && garticAutoSubmittedKey !== key) {
      garticAutoSubmittedKey = key;
      stopGarticTimer();
      if (phase === "draw") {
        socket.emit("gartic:submit", { content: drawer.exportDataUrl() });
      } else {
        const txt = $("garticTextInput").value.trim();
        if (txt) socket.emit("gartic:submit", { content: txt });
      }
    }
  };
  tick();
  garticTimerInterval = setInterval(tick, 500);
}

function renderGartic(state) {
  const g = state.game;
  const isHost = state.hostId === socket.id;

  $("btnGarticBackLobby").classList.toggle("hidden", !isHost);
  $("garticRoundBadge").textContent =
    g.phase === "reveal" || g.phase === "finished"
      ? "📚 Album Final"
      : `Manche ${g.round + 1}/${g.totalRounds}`;

  $("garticProgress").textContent = `${g.submittedCount}/${g.totalPlayers} prêts`;
  $("garticProgress").classList.toggle("hidden", g.phase === "reveal" || g.phase === "finished");

  updateGarticTimer(g.endsAt, g.phase, g.hasSubmitted);

  // Cache toutes les sous-vues
  $("garticWritePhase").classList.add("hidden");
  $("garticDrawPhase").classList.add("hidden");
  $("garticWaitingPhase").classList.add("hidden");
  $("garticRevealPhase").classList.add("hidden");

  const roundKey = `${g.phase}-${g.round}`;
  const isNewRound = roundKey !== lastGarticRoundKey;

  if (["write", "draw", "guess"].includes(g.phase)) {
    if (g.hasSubmitted) {
      $("garticStatusText").textContent = "En attente des autres joueurs…";
      $("garticWaitingPhase").classList.remove("hidden");
      $("garticWaitingSub").textContent = `${g.submittedCount} sur ${g.totalPlayers} joueurs ont terminé.`;
      return;
    }

    if (g.phase === "write" || g.phase === "guess") {
      $("garticWritePhase").classList.remove("hidden");
      if (isNewRound) {
        $("garticTextInput").value = "";
        lastGarticRoundKey = roundKey;
      }

      if (g.phase === "write") {
        $("garticStatusText").textContent = "Invente une phrase drôle !";
        $("garticWriteTitle").textContent = "✍️ Invente une phrase absurde à faire dessiner !";
        $("garticDrawingToGuessWrap").classList.add("hidden");
        $("btnRandomPrompt").classList.remove("hidden");
      } else {
        $("garticStatusText").textContent = "Devine ce dessin !";
        $("garticWriteTitle").textContent = "🤔 Que représente ce dessin ?";
        $("garticDrawingToGuessWrap").classList.remove("hidden");
        $("garticDrawingToGuess").src = g.prompt?.content || "";
        $("btnRandomPrompt").classList.add("hidden");
      }
      return;
    }

    if (g.phase === "draw") {
      $("garticStatusText").textContent = "À tes pinceaux !";
      $("garticDrawPhase").classList.remove("hidden");
      $("garticPromptToDraw").textContent = g.prompt?.content || "Dessine quelque chose !";
      if (isNewRound) {
        drawer.clear(false);
        drawer.setTool("brush");
        lastGarticRoundKey = roundKey;
      }
      return;
    }
  }

  // Phase Révélation / Fin
  if (g.phase === "reveal" || g.phase === "finished") {
    $("garticStatusText").textContent =
      g.phase === "finished" ? "🎉 Tous les albums ont été révélés !" : "😂 Découverte des albums !";
    $("garticRevealPhase").classList.remove("hidden");
    $("btnGarticPlayAgain").classList.toggle("hidden", !isHost);
    $("btnNextReveal").classList.toggle("hidden", !isHost || g.phase === "finished");

    // Liste des albums à gauche
    const booksList = $("revealBooksList");
    booksList.innerHTML = (g.booksSummary || [])
      .map(
        (b) => `
        <button class="book-item ${b.index === g.revealBookIndex ? "active" : ""}" data-book="${b.index}" ${
          !isHost ? "disabled" : ""
        }>
          <span>${escapeHtml(b.ownerAvatar)}</span>
          <strong>Album de ${escapeHtml(b.ownerName)}</strong>
        </button>
      `
      )
      .join("");

    if (isHost) {
      booksList.querySelectorAll("[data-book]").forEach((btn) => {
        btn.addEventListener("click", () => {
          socket.emit("gartic:selectBook", { bookIndex: Number(btn.dataset.book) });
        });
      });
    }

    // Timeline de l'album actif
    const activeBook = g.activeBook;
    if (activeBook) {
      $("revealBookTitle").textContent = `${activeBook.ownerAvatar} Album de ${activeBook.ownerName}`;
      $("revealTimeline").innerHTML = activeBook.entries
        .map((entry, idx) => {
          const label =
            idx === 0
              ? "Phrase de départ"
              : entry.type === "drawing"
              ? "A dessiné"
              : "A deviné";
          return `
            <div class="reveal-entry">
              <div class="reveal-entry-author">${escapeHtml(entry.authorAvatar)} ${escapeHtml(
            entry.authorName
          )} — ${label}</div>
              ${
                entry.type === "drawing"
                  ? `<img src="${entry.content}" alt="Dessin" />`
                  : `<div class="reveal-entry-text">« ${escapeHtml(entry.content)} »</div>`
              }
            </div>
          `;
        })
        .join("");
    }
  }
}

// --- Rendu Undercover Online ---
function renderUndercover(state) {
  const g = state.game;
  const isHost = state.hostId === socket.id;

  $("btnUcBackLobby").classList.toggle("hidden", !isHost);
  $("ucRoundBadge").textContent = `Tour ${g.round}`;

  // Mot secret dans la bannière dépliable
  if (g.me) {
    $("ucMyWordDisplay").textContent = g.me.isMrWhite ? "TU ES MR. WHITE 👻" : g.me.word || "???";
    $("ucMyWordHint").textContent = g.me.isMrWhite
      ? "Tu n'as aucun mot secret. Bluffe et écoute les autres !"
      : "Tu ne sais pas si tu es Civil ou Undercover. Donne des indices subtils !";
  }

  // Cache toutes les phases
  [
    "ucRevealPhase",
    "ucCluesPhase",
    "ucVotePhase",
    "ucEliminationPhase",
    "ucMrWhitePhase",
    "ucGameOverPhase"
  ].forEach((id) => $(id).classList.add("hidden"));

  // Liste des joueurs autour de la table
  $("ucPlayersStrip").innerHTML = g.players
    .map((p) => {
      const isTurn = g.phase === "clues" && g.currentTurnPlayerId === p.id;
      const roleTag = p.role
        ? `<span class="role-badge role-${p.role}">${
            p.role === "civil" ? "Civil" : p.role === "undercover" ? "Undercover" : "Mr. White"
          }</span>`
        : p.alive
        ? `<span class="player-chip-sub">${
            g.phase === "vote" && p.hasVoted ? "✅ A voté" : isTurn ? "🗣️ Parle..." : "En jeu"
          }</span>`
        : `<span class="player-chip-sub">Éliminé</span>`;

      return `
        <div class="player-chip ${!p.alive ? "dead" : ""} ${isTurn ? "active-turn" : ""}">
          <span class="player-chip-avatar">${escapeHtml(p.avatar)}</span>
          <div class="player-chip-info">
            <div class="player-chip-name">${escapeHtml(p.name)}</div>
            ${roleTag}
          </div>
        </div>
      `;
    })
    .join("");

  if (g.phase === "reveal_word") {
    $("ucPhaseText").textContent = "Découvre ton mot secret";
    $("ucRevealPhase").classList.remove("hidden");
    $("ucRevealWordValue").textContent = g.me?.isMrWhite ? "TU ES MR. WHITE 👻" : g.me?.word || "...";
    $("ucRevealWordDesc").textContent = g.me?.isMrWhite
      ? "Tu n'as pas de mot ! Écoute bien les indices des autres pour passer inaperçu."
      : "Chut ! Ne dis jamais ce mot directement. Clique quand tu l'as mémorisé.";

    $("btnConfirmWord").disabled = Boolean(g.me?.seenWord);
    $("btnConfirmWord").textContent = g.me?.seenWord ? "✅ Prêt ! En attente…" : "✅ J'ai vu mon mot";
    const seenCount = g.players.filter((p) => p.seenWord).length;
    $("ucSeenProgress").textContent = `${seenCount}/${g.players.length} joueurs prêts`;
    return;
  }

  if (g.phase === "clues") {
    $("ucPhaseText").textContent = "Tour des indices";
    $("ucCluesPhase").classList.remove("hidden");

    const turnPlayer = g.players.find((p) => p.id === g.currentTurnPlayerId);
    const isMyTurn = g.currentTurnPlayerId === socket.id;
    $("ucTurnIndicator").textContent = isMyTurn
      ? "🔥 À TOI DE JOUER !"
      : `Tour de ${turnPlayer?.name || "..."}`;

    $("ucClueInputBox").classList.toggle("hidden", !isMyTurn);

    const board = $("ucCluesBoard");
    if (g.clues.length === 0) {
      board.innerHTML = `<p class="muted-center">Aucun indice donné pour le moment…</p>`;
    } else {
      board.innerHTML = g.clues
        .slice()
        .reverse()
        .map(
          (c) => `
          <div class="clue-row">
            <div><strong>${escapeHtml(c.playerAvatar)} ${escapeHtml(c.playerName)}</strong> <span class="muted-small">(Tour ${c.round})</span></div>
            <div class="clue-word">« ${escapeHtml(c.text)} »</div>
          </div>
        `
        )
        .join("");
    }
    return;
  }

  if (g.phase === "vote") {
    $("ucPhaseText").textContent = "Phase de vote !";
    $("ucVotePhase").classList.remove("hidden");

    const alive = g.players.filter((p) => p.alive);
    const grid = $("ucVoteGrid");
    grid.innerHTML = alive
      .map((p) => {
        const isSelf = p.id === socket.id;
        const selected = g.me?.myVote === p.id;
        const disabled = !g.me?.alive || isSelf;
        return `
          <button class="vote-card ${selected ? "selected" : ""}" data-vote="${p.id}" ${disabled ? "disabled" : ""}>
            <span class="big-av">${escapeHtml(p.avatar)}</span>
            <strong>${escapeHtml(p.name)}</strong>
            <div class="muted-small">${isSelf ? "(Toi)" : selected ? "✅ Ton vote" : "Voter"}</div>
          </button>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-vote]").forEach((btn) => {
      btn.addEventListener("click", () => {
        socket.emit("undercover:vote", { targetId: btn.dataset.vote });
      });
    });
    return;
  }

  if (g.phase === "mr_white_guess") {
    $("ucPhaseText").textContent = "Dernière chance de Mr. White !";
    $("ucMrWhitePhase").classList.remove("hidden");
    const isMeWhite = g.lastEliminated?.playerId === socket.id;
    $("ucMrWhiteDesc").textContent = isMeWhite
      ? "Tu as été démasqué ! Devine le mot exact des Civils pour voler la victoire :"
      : `${g.lastEliminated?.playerName} était Mr. White ! Il tente de deviner le mot des Civils…`;
    $("ucMrWhiteForm").classList.toggle("hidden", !isMeWhite);
    return;
  }

  if (g.phase === "elimination") {
    $("ucPhaseText").textContent = "Résultat du vote";
    $("ucEliminationPhase").classList.remove("hidden");
    $("btnUcNextRound").classList.toggle("hidden", !isHost);

    const elim = g.lastEliminated;
    if (elim?.tie) {
      $("ucElimEmoji").textContent = "⚖️";
      $("ucElimTitle").textContent = "Égalité dans les votes !";
      $("ucElimSubtitle").textContent = "Personne n'est éliminé ce tour-ci. La partie continue !";
    } else if (elim) {
      const roleLabel =
        elim.role === "civil" ? "Civil 😇" : elim.role === "undercover" ? "Undercover 🕵️" : "Mr. White 👻";
      $("ucElimEmoji").textContent = elim.role === "civil" ? "😱" : "🎯";
      $("ucElimTitle").textContent = `${elim.playerName} a été éliminé !`;
      $("ucElimSubtitle").textContent = `Son véritable rôle était : ${roleLabel}${
        elim.mrWhiteGuess ? ` (Sa tentative "${elim.mrWhiteGuess}" était fausse !)` : ""
      }`;
    }
    return;
  }

  if (g.phase === "game_over") {
    $("ucPhaseText").textContent = "Partie terminée !";
    $("ucGameOverPhase").classList.remove("hidden");
    $("btnUcPlayAgain").classList.toggle("hidden", !isHost);

    $("ucWinnerTitle").textContent =
      g.winner === "civils"
        ? "🏆 Victoire des Civils !"
        : g.winner === "undercover"
        ? "🕵️ Victoire des Undercovers !"
        : "👻 Victoire de Mr. White !";
    $("ucWinnerReason").textContent = g.winReason || "";

    if (g.wordsReveal) {
      $("ucWordsReveal").innerHTML = `
        <div class="word-pill-card">
          <span class="muted-label">MOT DES CIVILS</span>
          <strong style="color:var(--green)">${escapeHtml(g.wordsReveal.civilWord)}</strong>
        </div>
        <div class="word-pill-card">
          <span class="muted-label">MOT UNDERCOVER</span>
          <strong style="color:var(--red)">${escapeHtml(g.wordsReveal.undercoverWord)}</strong>
        </div>
      `;
    }

    $("ucRolesReveal").innerHTML = g.players
      .map(
        (p) => `
        <div class="player-chip">
          <span class="player-chip-avatar">${escapeHtml(p.avatar)}</span>
          <div class="player-chip-info">
            <div class="player-chip-name">${escapeHtml(p.name)}</div>
            <span class="role-badge role-${p.role}">${
          p.role === "civil" ? "Civil" : p.role === "undercover" ? "Undercover" : "Mr. White"
        }</span>
          </div>
        </div>
      `
      )
      .join("");
  }
}

// --- Rendu Crayon Fantôme ---
let hsAutoSubmitted = false;

function stopHsTimer() {
  if (hsTimerInterval) {
    clearInterval(hsTimerInterval);
    hsTimerInterval = null;
  }
}

function updateHsTimer(endsAt, phase, hasDrawn) {
  stopHsTimer();
  const timerEl = $("hsTimer");
  if (phase !== "draw" && phase !== "theme_reveal") {
    timerEl.classList.add("hidden");
    return;
  }
  timerEl.classList.remove("hidden");
  if (!endsAt) {
    timerEl.textContent = "∞ Illimité";
    timerEl.classList.remove("urgent");
    return;
  }

  const tick = () => {
    const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    timerEl.textContent = `⏱️ ${left}s`;
    timerEl.classList.toggle("urgent", left <= 10);
    // Auto-envoi propre 1 seconde avant la fin pour que ton VRAI dessin arrive toujours avant le timeout serveur !
    if (phase === "draw" && left <= 1 && !hasDrawn && !hsAutoSubmitted) {
      hsAutoSubmitted = true;
      stopHsTimer();
      socket.emit("horsSujet:submitDrawing", { content: hsDrawer.exportDataUrl() });
    }
  };
  tick();
  hsTimerInterval = setInterval(tick, 500);
}

function renderHorsSujet(state) {
  const g = state.game;
  const isHost = state.hostId === socket.id;

  $("btnHsBackLobby").classList.toggle("hidden", !isHost);
  updateHsTimer(g.endsAt, g.phase, g.me?.hasDrawn);

  $("hsThemeRevealPhase").classList.add("hidden");
  $("hsDrawPhase").classList.add("hidden");
  $("hsWaitingPhase").classList.add("hidden");
  $("hsGalleryLayout").classList.add("hidden");
  $("hsImposterGuessCard").classList.add("hidden");
  $("hsGameOverCard").classList.add("hidden");

  // ÉCRAN 1 : DÉCOUVERTE DU THÈME (écran dédié avec sa propre couleur dorée)
  if (g.phase === "theme_reveal") {
    lastHsGameStarted = false;
    hsAutoSubmitted = false;
    $("hsThemeRevealPhase").classList.remove("hidden");
    $("hsProgress").classList.remove("hidden");
    $("hsProgress").textContent = `${g.readyCount}/${g.totalPlayers} prêts`;
    $("hsStatusText").textContent = "Découvre ton rôle et ton thème !";

    const impNote = g.imposterCount > 1 ? ` (${g.imposterCount} Fantômes dans cette manche !)` : "";
    if (g.me?.isImposter) {
      $("hsThemeEmoji").textContent = "👻";
      $("hsThemeRoleBadge").textContent = "RÔLE SECRET";
      $("hsThemeRevealWord").textContent = "TU ES UN CRAYON FANTÔME !";
      $("hsThemeRevealDesc").textContent =
        `Tu ne reçois aucun thème ! Sur l'écran suivant, improvise un dessin pour passer inaperçu.${impNote}`;
    } else {
      $("hsThemeEmoji").textContent = "🎯";
      $("hsThemeRoleBadge").textContent = "TON THÈME SECRET";
      $("hsThemeRevealWord").textContent = g.me?.subject || "...";
      $("hsThemeRevealDesc").textContent =
        `Mémorise bien ce thème ! Sur l'écran suivant, dessine un élément en rapport sur ton carnet.${impNote}`;
    }

    $("btnHsReadyDraw").disabled = Boolean(g.me?.isReadyForDraw);
    $("btnHsReadyDraw").textContent = g.me?.isReadyForDraw
      ? "✅ Prêt ! Ouverture du carnet…"
      : "🖍️ Je suis prêt à dessiner !";
    $("hsThemeReadyCount").textContent = `${g.readyCount}/${g.totalPlayers} joueurs prêts`;
    return;
  }

  // ÉCRAN 2 : CARNET DE DESSIN
  if (g.phase === "draw") {
    $("hsProgress").classList.remove("hidden");
    $("hsProgress").textContent = `${g.drawnCount}/${g.totalPlayers} dessins`;

    if (g.me?.hasDrawn) {
      $("hsStatusText").textContent = "En attente des autres artistes…";
      $("hsWaitingPhase").classList.remove("hidden");
      $("hsWaitingSub").textContent = `${g.drawnCount} sur ${g.totalPlayers} joueurs ont terminé leur dessin.`;
      return;
    }

    $("hsDrawPhase").classList.remove("hidden");
    if (!lastHsGameStarted) {
      hsDrawer.clear(false);
      hsDrawer.setTool("brush");
      hsAutoSubmitted = false;
      lastHsGameStarted = true;
    }

    const banner = $("hsPromptBanner");
    if (g.me?.isImposter) {
      banner.classList.add("imposter");
      $("hsStatusText").textContent = "Tu es le Crayon Fantôme ! Bluffe avec ton dessin !";
      $("hsPromptLabel").textContent = "👻 RÔLE SECRET :";
      $("hsSubjectText").textContent = "TU ES LE CRAYON FANTÔME !";
      $("hsPromptHint").textContent =
        "Tu n'as aucun thème ! Dessine quelque chose d'astucieux sur ton carnet pour bluffer.";
    } else {
      banner.classList.remove("imposter");
      $("hsStatusText").textContent = "À ton carnet ! Dessine un élément du thème.";
      $("hsPromptLabel").textContent = "🎨 TON THÈME SECRET :";
      $("hsSubjectText").textContent = g.me?.subject || "...";
      $("hsPromptHint").textContent =
        "Dessine un élément lié à ce thème, sans être trop évident pour ne pas aider le Crayon Fantôme !";
    }
    return;
  }

  // ÉCRAN 3 & 4 : Galerie des carnets + Panneau de Vote
  $("hsGalleryLayout").classList.remove("hidden");
  $("hsProgress").classList.toggle("hidden", g.phase !== "discuss");
  $("hsVoteCountPill").textContent = `${g.votedCount}/${g.totalPlayers}`;

  if (g.phase === "discuss") {
    $("hsProgress").textContent = `${g.votedCount}/${g.totalPlayers} votes`;
    $("hsStatusText").textContent = "Révélation des carnets ! Votez pour le Crayon Fantôme.";
    $("hsGalleryHint").textContent = "Observe tous les dessins puis vote dans le panneau !";
    $("hsVotePanelHint").textContent = "Clique sur le joueur dont le dessin semble hors thème :";
  }

  if (g.phase === "imposter_guess") {
    $("hsStatusText").textContent = "Le Crayon Fantôme est révélé ! Il doit deviner le thème…";
    $("hsGalleryHint").textContent = "Le thème reste caché pendant qu'il observe vos dessins !";
    $("hsVotePanelHint").textContent = "Résultat des votes :";
    $("hsImposterGuessCard").classList.remove("hidden");
    const isMeCaught = Boolean(g.me?.isCaughtImposter);
    $("hsImposterCaughtTitle").textContent = `${g.voteResult?.accusedName || "Un Crayon Fantôme"} était un imposteur !`;
    $("hsImposterGuessDesc").textContent = isMeCaught
      ? "Tu as été démasqué, mais le thème est encore caché ! Regarde les dessins et choisis le bon thème pour gagner :"
      : "Il a été démasqué, mais le thème reste secret ! Il doit choisir le bon thème parmi ces propositions :";

    const choicesEl = $("hsSubjectChoices");
    choicesEl.innerHTML = (g.proposedSubjects || [])
      .map(
        (subj) => `
        <button class="hs-choice-btn" data-hs-subject="${escapeHtml(subj)}" ${!isMeCaught ? "disabled" : ""}>
          ${escapeHtml(subj)}
        </button>
      `
      )
      .join("");

    if (isMeCaught) {
      choicesEl.querySelectorAll("[data-hs-subject]").forEach((btn) => {
        btn.addEventListener("click", () => {
          socket.emit("horsSujet:imposterGuess", { guess: btn.dataset.hsSubject });
        });
      });
    }
  }

  if (g.phase === "game_over") {
    $("hsStatusText").textContent = "Partie terminée !";
    $("hsGalleryHint").textContent = "Voici tous les carnets de la manche :";
    $("hsVotePanelHint").textContent = "Résultat des votes :";
    $("hsGameOverCard").classList.remove("hidden");
    $("btnHsPlayAgain").classList.toggle("hidden", !isHost);
    $("hsWinnerTitle").textContent =
      g.winner === "artists" ? "🏆 Victoire des Artistes !" : "👻 Victoire du Crayon Fantôme !";
    $("hsWinnerReason").textContent = g.winReason || "";
    $("hsSubjectReveal").textContent = g.subjectReveal || "...";
  }

  // Rendu de la galerie des carnets
  const gallery = $("hsDrawingsGallery");
  gallery.innerHTML = g.players
    .map((p) => {
      const showImposterTag = p.isImposter === true;
      return `
        <div class="hs-drawing-card ${showImposterTag ? "imposter-reveal" : ""}">
          <img src="${p.drawing || ""}" alt="Dessin de ${escapeHtml(p.name)}" />
          <div class="hs-drawing-footer">
            <div class="hs-drawing-author">
              <span>${escapeHtml(p.avatar)} ${escapeHtml(p.name)}</span>
              ${showImposterTag ? `<span class="role-badge role-undercover">👻 FANTÔME</span>` : ""}
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  // Rendu du panneau de vote
  const voteList = $("hsVoteList");
  const tally = g.voteResult?.tally || {};
  voteList.innerHTML = g.players
    .map((p) => {
      const isSelf = p.id === socket.id;
      const isMyVote = g.me?.myVote === p.id;
      const showImposterTag = p.isImposter === true;
      const voteCount = tally[p.id] || 0;

      if (g.phase === "discuss") {
        return `
          <button class="hs-vote-item ${isMyVote ? "selected" : ""}" data-hs-vote="${p.id}" ${
          isSelf ? "disabled" : ""
        }>
            <div class="hs-vote-left">
              <span class="av">${escapeHtml(p.avatar)}</span>
              <span>${escapeHtml(p.name)} ${isSelf ? "(Toi)" : ""}</span>
            </div>
            <span class="muted-small">${
              isMyVote ? "✅ Ton vote" : isSelf ? "—" : "Voter 🕵️"
            }</span>
          </button>
        `;
      }

      return `
        <div class="hs-vote-item ${showImposterTag ? "selected" : ""}" style="cursor:default;">
          <div class="hs-vote-left">
            <span class="av">${escapeHtml(p.avatar)}</span>
            <div>
              <div>${escapeHtml(p.name)}</div>
              ${showImposterTag ? `<span class="role-badge role-undercover">👻 FANTÔME</span>` : ""}
            </div>
          </div>
          <span class="pill pill-cyan">${voteCount} vote${voteCount > 1 ? "s" : ""}</span>
        </div>
      `;
    })
    .join("");

  if (g.phase === "discuss") {
    voteList.querySelectorAll("[data-hs-vote]").forEach((btn) => {
      btn.addEventListener("click", () => {
        socket.emit("horsSujet:vote", { targetId: btn.dataset.hsVote });
      });
    });
  }
}

// --- Rendu Top Croquis ---
let tcAutoSubmitted = false;

function stopTcTimer() {
  if (tcTimerInterval) {
    clearInterval(tcTimerInterval);
    tcTimerInterval = null;
  }
}

function updateTcTimer(endsAt, phase, hasDrawn) {
  stopTcTimer();
  const timerEl = $("tcTimer");
  if (phase !== "draw" && phase !== "rate") {
    timerEl.classList.add("hidden");
    return;
  }
  timerEl.classList.remove("hidden");

  if (!endsAt) {
    timerEl.textContent = "∞ Illimité";
    timerEl.classList.remove("urgent");
    return;
  }

  const tick = () => {
    const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    timerEl.textContent = `⏱️ ${left}s`;
    timerEl.classList.toggle("urgent", left <= 5);
    if (phase === "draw" && left <= 1 && !hasDrawn && !tcAutoSubmitted) {
      tcAutoSubmitted = true;
      stopTcTimer();
      socket.emit("topCroquis:submitDrawing", { content: tcDrawer.exportDataUrl() });
    }
  };
  tick();
  tcTimerInterval = setInterval(tick, 400);
}

function renderTopCroquis(state) {
  const g = state.game;
  const isHost = state.hostId === socket.id;

  $("btnTcBackLobby").classList.toggle("hidden", !isHost);
  updateTcTimer(g.endsAt, g.phase, g.hasDrawn);

  $("tcChooseThemePhase").classList.add("hidden");
  $("tcDrawPhase").classList.add("hidden");
  $("tcWaitingPhase").classList.add("hidden");
  $("tcRatePhase").classList.add("hidden");
  $("tcPodiumPhase").classList.add("hidden");

  // ÉCRAN 1 : Un joueur aléatoire choisit le thème
  if (g.phase === "choose_theme") {
    lastTcGameStarted = false;
    tcAutoSubmitted = false;
    $("tcChooseThemePhase").classList.remove("hidden");
    $("tcProgress").classList.add("hidden");
    $("tcStatusText").textContent = `${g.chooserName} choisit le thème !`;

    $("tcChooserEmoji").textContent = g.chooserAvatar || "🎨";
    if (g.isChooser) {
      $("tcChooserTitle").textContent = "C'est toi qui choisis le thème ! 🎯";
      $("tcChooserSub").textContent = "Invente n'importe quel thème (ou clique sur 🎲 Idée), puis tout le monde va le dessiner !";
      $("tcChooserFormWrap").classList.remove("hidden");
    } else {
      $("tcChooserTitle").textContent = `${g.chooserName} choisit le thème…`;
      $("tcChooserSub").textContent = "Prépare tes crayons, le concours démarre dès qu'il valide !";
      $("tcChooserFormWrap").classList.add("hidden");
    }
    return;
  }

  // ÉCRAN 2 : Dessin sur le carnet
  if (g.phase === "draw") {
    $("tcProgress").classList.remove("hidden");
    $("tcProgress").textContent = `${g.drawnCount}/${g.totalPlayers} dessins`;

    if (g.hasDrawn) {
      $("tcStatusText").textContent = "En attente des autres artistes…";
      $("tcWaitingPhase").classList.remove("hidden");
      $("tcWaitingSub").textContent = `${g.drawnCount} sur ${g.totalPlayers} joueurs ont terminé leur chef-d'œuvre.`;
      return;
    }

    $("tcDrawPhase").classList.remove("hidden");
    $("tcStatusText").textContent = "À vos carnets ! Fais le plus beau dessin !";
    $("tcThemeToDraw").textContent = g.theme || "...";
    if (!lastTcGameStarted) {
      tcDrawer.clear(false);
      tcDrawer.setTool("brush");
      tcAutoSubmitted = false;
      lastTcGameStarted = true;
    }
    return;
  }

  // ÉCRAN 3 : Notation 1 par 1 sur 5 étoiles (10s)
  if (g.phase === "rate" && g.currentDrawing) {
    const cur = g.currentDrawing;
    $("tcRatePhase").classList.remove("hidden");
    $("tcProgress").classList.remove("hidden");
    $("tcProgress").textContent = `${cur.ratedCount}/${cur.eligibleCount} notes`;
    $("tcStatusText").textContent = `Notation en cours (${g.rateIndex + 1}/${g.rateTotal})`;
    $("tcRateCounter").textContent = `Dessin ${g.rateIndex + 1} / ${g.rateTotal} • Thème : ${g.theme}`;
    $("tcRateAuthorTitle").textContent = `${cur.avatar} Dessin de ${cur.name}`;
    $("tcRateImage").src = cur.drawing || "";

    const starBtns = $("tcStarPicker").querySelectorAll(".star-btn");
    if (cur.isMine) {
      $("tcRateHint").textContent = "✨ C'est ton dessin ! Les autres joueurs sont en train de le noter…";
      starBtns.forEach((b) => {
        b.disabled = true;
        b.classList.remove("lit");
      });
    } else {
      $("tcRateHint").textContent = cur.myRating
        ? `Tu as donné ${cur.myRating} / 5 étoiles ! (Tu peux encore changer avant la fin du chrono)`
        : "Note ce dessin de 1 à 5 étoiles !";
      starBtns.forEach((b) => {
        b.disabled = false;
        b.classList.toggle("lit", Number(b.dataset.star) <= cur.myRating);
      });
    }
    $("tcRateProgress").textContent = `${cur.ratedCount} / ${cur.eligibleCount} joueurs ont noté`;
    return;
  }

  // ÉCRAN 4 : Grand Podium 🥇 🥈 🥉
  if (g.phase === "podium") {
    $("tcPodiumPhase").classList.remove("hidden");
    $("tcProgress").classList.add("hidden");
    $("tcStatusText").textContent = "🏆 Voici les gagnants de Top Croquis !";
    $("tcPodiumTheme").textContent = g.theme || "...";
    $("btnTcPlayAgain").classList.toggle("hidden", !isHost);

    const list = g.podium || [];
    const top3 = list.slice(0, 3);
    const medals = ["🥇 1er", "🥈 2e", "🥉 3e"];

    $("tcPodiumStage").innerHTML = top3
      .map(
        (item, idx) => `
        <div class="podium-col place-${idx + 1}">
          <div class="podium-art-card">
            <img src="${item.drawing || ""}" alt="Dessin de ${escapeHtml(item.name)}" />
            <div class="podium-player-bar">
              <span>${escapeHtml(item.avatar)} ${escapeHtml(item.name)}</span>
              <span class="podium-score">${item.average.toFixed(1)} ⭐</span>
            </div>
          </div>
          <div class="podium-step">${medals[idx]}</div>
        </div>
      `
      )
      .join("");

    const others = list.slice(3);
    $("tcOthersCard").classList.toggle("hidden", others.length === 0);
    if (others.length > 0) {
      $("tcOthersGrid").innerHTML = others
        .map(
          (item, i) => `
          <div class="hs-drawing-card">
            <img src="${item.drawing || ""}" alt="Dessin de ${escapeHtml(item.name)}" />
            <div class="hs-drawing-footer">
              <div class="hs-drawing-author">
                <span>#${i + 4} ${escapeHtml(item.avatar)} ${escapeHtml(item.name)}</span>
                <span class="podium-score">${item.average.toFixed(1)} ⭐</span>
              </div>
            </div>
          </div>
        `
        )
        .join("");
    }
  }
}

initProfile();
