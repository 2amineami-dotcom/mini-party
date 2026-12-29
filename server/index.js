import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import path from "path";
import os from "os";
import { fileURLToPath } from "url";
import { GarticEngine } from "./garticEngine.js";
import { UndercoverEngine } from "./undercoverEngine.js";
import { HorsSujetEngine } from "./horsSujetEngine.js";
import { TopCroquisEngine } from "./topCroquisEngine.js";
import { BOT_NAMES, GARTIC_PROMPTS, HORS_SUJET_TOPICS, pickRandom } from "./words.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

// Redirection automatique HTTP -> HTTPS en production (ex: Render)
app.use((req, res, next) => {
  if (process.env.NODE_ENV === "production" && req.headers["x-forwarded-proto"] !== "https") {
    return res.redirect(301, `https://${req.headers.host}${req.url}`);
  }
  next();
});

// En-têtes de sécurité HTTP stricts (protection XSS, clickjacking, MIME sniffing, isolation)
app.use((_req, res, next) => {
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data:",
      "connect-src 'self' ws: wss:",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'"
    ].join("; ")
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-Download-Options", "noopen");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=(), interest-cohort=()"
  );
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  }
  next();
});

// Rate limiter anti-spam par IP (avec nettoyage automatique de la mémoire)
const httpHits = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of httpHits.entries()) {
    if (now > entry.resetAt) httpHits.delete(ip);
  }
}, 120_000).unref();

app.use((req, res, next) => {
  const ip = req.ip || "unknown";
  const now = Date.now();
  let entry = httpHits.get(ip);
  if (!entry || now > entry.resetAt) {
    entry = { count: 0, resetAt: now + 60_000 };
    httpHits.set(ip, entry);
  }
  entry.count += 1;
  if (entry.count > 200) {
    return res.status(429).send("Trop de requêtes, réessaie dans un instant.");
  }
  next();
});

const httpServer = createServer(app);
const io = new Server(httpServer, {
  maxHttpBufferSize: 3e6, // 3MB max pour les dessins canvas
  pingTimeout: 30000,
  pingInterval: 15000
});

app.use(express.static(path.join(__dirname, "..", "public")));

const AVATARS = ["🦊", "🐱", "🐸", "🐼", "🦄", "🐙", "🦁", "🐵", "🐧", "🦖", "🐝", "🦉", "👾", "🤖", "👻", "🧙"];

const rooms = new Map();
const MAX_ROOMS = 200;
const socketsPerIp = new Map();
const MAX_SOCKETS_PER_IP = 15;

// Nettoyage strict des chaînes utilisateur (supprime balises HTML, caractères de contrôle et bidi)
function sanitizeText(str, maxLen = 120) {
  return String(str || "")
    .replace(/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/[<>]/g, "")
    .trim()
    .slice(0, maxLen);
}

// Anti-spam sur les événements Socket.IO (max 60 événements / 10 secondes par connexion)
function isRateLimited(socket) {
  const now = Date.now();
  if (!socket.data.rl || now > socket.data.rl.resetAt) {
    socket.data.rl = { count: 0, resetAt: now + 10_000 };
  }
  socket.data.rl.count += 1;
  return socket.data.rl.count > 60;
}

// Validation stricte par en-têtes binaires (magic bytes) : accepte uniquement PNG, JPEG ou WebP (jamais de SVG/HTML malveillant !)
function isValidDrawing(dataUrl) {
  if (typeof dataUrl !== "string" || dataUrl.length < 32 || dataUrl.length > 2_500_000) {
    return false;
  }
  const match = dataUrl.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return false;
  const [, fmt, b64] = match;
  if (fmt === "png") return b64.startsWith("iVBORw0KGgo");
  if (fmt === "jpeg") return b64.startsWith("/9j/");
  if (fmt === "webp") return b64.startsWith("UklGR");
  return false;
}

function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  let code = "";
  do {
    code = "";
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
  } while (rooms.has(code));
  return code;
}

function broadcastRoom(room) {
  for (const player of room.players) {
    if (player.isBot) continue;
    const socket = io.sockets.sockets.get(player.id);
    if (!socket) continue;

    socket.emit("room:state", {
      code: room.code,
      hostId: room.hostId,
      selectedGame: room.selectedGame,
      inGame: Boolean(room.engine),
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        isBot: p.isBot,
        isHost: p.id === room.hostId
      })),
      chat: room.chat.slice(-40),
      game: room.engine ? room.engine.getStateForPlayer(player.id) : null
    });
  }
}

function leaveCurrentRoom(socket) {
  const code = socket.data.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  socket.leave(code);
  socket.data.roomCode = null;
  if (!room) return;

  room.players = room.players.filter((p) => p.id !== socket.id);
  const humanPlayers = room.players.filter((p) => !p.isBot);

  if (humanPlayers.length === 0) {
    room.engine?.destroy();
    rooms.delete(code);
    return;
  }

  if (room.hostId === socket.id) {
    room.hostId = humanPlayers[0].id;
  }

  // Si un joueur quitte en pleine partie, on remet au lobby proprement si moins de 2 joueurs
  if (room.engine && room.players.length < 2) {
    room.engine.destroy();
    room.engine = null;
    room.chat.push({
      id: Date.now(),
      system: true,
      text: "Partie interrompue : pas assez de joueurs."
    });
  }

  broadcastRoom(room);
}

io.on("connection", (socket) => {
  const clientIp = socket.handshake.headers["x-forwarded-for"]?.split(",")[0]?.trim() || socket.handshake.address || "unknown";
  const currentCount = socketsPerIp.get(clientIp) || 0;
  if (currentCount >= MAX_SOCKETS_PER_IP) {
    socket.disconnect(true);
    return;
  }
  socketsPerIp.set(clientIp, currentCount + 1);
  socket.on("disconnect", () => {
    const c = (socketsPerIp.get(clientIp) || 1) - 1;
    if (c <= 0) socketsPerIp.delete(clientIp);
    else socketsPerIp.set(clientIp, c);
  });

  socket.use((_packet, next) => {
    if (isRateLimited(socket)) {
      return next(new Error("Trop d'actions trop rapidement."));
    }
    next();
  });

  socket.on("room:create", ({ name, avatar, game }, cb) => {
    if (rooms.size >= MAX_ROOMS) {
      return cb?.({ ok: false, error: "Trop de salons actifs pour le moment." });
    }
    leaveCurrentRoom(socket);
    const code = generateRoomCode();
    const cleanName = sanitizeText(name, 18) || "Joueur";
    const chosenAvatar = AVATARS.includes(avatar) ? avatar : pickRandom(AVATARS);
    const selectedGame = ["gartic", "undercover", "hors_sujet", "top_croquis"].includes(game) ? game : "gartic";

    const room = {
      code,
      hostId: socket.id,
      selectedGame,
      players: [
        {
          id: socket.id,
          name: cleanName,
          avatar: chosenAvatar,
          isBot: false
        }
      ],
      chat: [
        {
          id: Date.now(),
          system: true,
          text: `${cleanName} a créé le salon ${code} !`
        }
      ],
      engine: null
    };

    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    broadcastRoom(room);
    cb?.({ ok: true, code });
  });

  socket.on("room:join", ({ code, name, avatar }, cb) => {
    const cleanCode = String(code || "").trim().toUpperCase();
    const room = rooms.get(cleanCode);
    if (!room) {
      return cb?.({ ok: false, error: "Salon introuvable. Vérifie le code à 4 lettres !" });
    }
    if (room.engine) {
      return cb?.({ ok: false, error: "Une partie est déjà en cours dans ce salon." });
    }
    if (room.players.length >= 12) {
      return cb?.({ ok: false, error: "Le salon est complet (12 joueurs max)." });
    }

    leaveCurrentRoom(socket);
    const cleanName = sanitizeText(name, 18) || "Joueur";
    const chosenAvatar = AVATARS.includes(avatar) ? avatar : pickRandom(AVATARS);

    room.players.push({
      id: socket.id,
      name: cleanName,
      avatar: chosenAvatar,
      isBot: false
    });
    room.chat.push({
      id: Date.now(),
      system: true,
      text: `${cleanName} a rejoint le salon !`
    });

    socket.join(cleanCode);
    socket.data.roomCode = cleanCode;
    broadcastRoom(room);
    cb?.({ ok: true, code: cleanCode });
  });

  socket.on("room:leave", () => {
    leaveCurrentRoom(socket);
  });

  socket.on("room:selectGame", ({ game }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id || room.engine) return;
    if (["gartic", "undercover", "hors_sujet", "top_croquis"].includes(game)) {
      room.selectedGame = game;
      broadcastRoom(room);
    }
  });

  socket.on("room:addBot", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id || room.engine) return;
    if (room.players.length >= 10) return;

    const usedNames = new Set(room.players.map((p) => p.name));
    const botName = BOT_NAMES.find((n) => !usedNames.has(n)) || `Bot ${room.players.length + 1}`;
    room.players.push({
      id: "bot-" + Math.random().toString(36).slice(2, 9),
      name: botName,
      avatar: "🤖",
      isBot: true
    });
    broadcastRoom(room);
  });

  socket.on("room:removeBot", ({ botId }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id || room.engine) return;
    room.players = room.players.filter((p) => !(p.id === botId && p.isBot));
    broadcastRoom(room);
  });

  socket.on("room:chat", ({ text }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room) return;
    const player = room.players.find((p) => p.id === socket.id);
    if (!player) return;
    const cleaned = sanitizeText(text, 160);
    if (!cleaned) return;

    room.chat.push({
      id: Date.now() + Math.random(),
      authorName: player.name,
      authorAvatar: player.avatar,
      text: cleaned
    });
    broadcastRoom(room);
  });

  socket.on("game:start", ({ settings } = {}, cb) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id) return;

    const minPlayers = room.selectedGame === "gartic" || room.selectedGame === "top_croquis" ? 2 : 3;
    if (room.players.length < minPlayers) {
      const gameLabel =
        room.selectedGame === "undercover"
          ? "Undercover"
          : room.selectedGame === "hors_sujet"
          ? "Crayon Fantôme"
          : room.selectedGame === "top_croquis"
          ? "Top Croquis"
          : "Téléphone Dessiné";
      return cb?.({
        ok: false,
        error: `Il faut au moins ${minPlayers} joueurs pour lancer ${gameLabel} (ajoute des bots ou invite des amis !).`
      });
    }

    room.engine?.destroy();
    const triggerBroadcast = () => broadcastRoom(room);

    if (room.selectedGame === "gartic") {
      room.engine = new GarticEngine(room, triggerBroadcast);
    } else if (room.selectedGame === "undercover") {
      room.engine = new UndercoverEngine(room, triggerBroadcast);
    } else if (room.selectedGame === "hors_sujet") {
      room.engine = new HorsSujetEngine(room, triggerBroadcast);
    } else {
      room.engine = new TopCroquisEngine(room, triggerBroadcast);
    }

    room.engine.start(settings);
    cb?.({ ok: true });
  });

  socket.on("game:returnToLobby", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id) return;
    room.engine?.destroy();
    room.engine = null;
    broadcastRoom(room);
  });

  // --- Actions Téléphone Dessiné (Gartic Phone) ---
  socket.on("gartic:randomPrompt", (cb) => {
    cb?.(pickRandom(GARTIC_PROMPTS));
  });

  socket.on("gartic:submit", ({ content }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !(room.engine instanceof GarticEngine)) return;
    if (room.engine.phase === "draw" && !isValidDrawing(content)) return;
    room.engine.submit(socket.id, content);
  });

  socket.on("gartic:nextReveal", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id || !(room.engine instanceof GarticEngine)) return;
    room.engine.nextReveal();
  });

  socket.on("gartic:selectBook", ({ bookIndex }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id || !(room.engine instanceof GarticEngine)) return;
    room.engine.selectBook(bookIndex);
  });

  // --- Actions Undercover ---
  socket.on("undercover:confirmWord", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !(room.engine instanceof UndercoverEngine)) return;
    room.engine.confirmWord(socket.id);
  });

  socket.on("undercover:submitClue", ({ text }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !(room.engine instanceof UndercoverEngine)) return;
    room.engine.submitClue(socket.id, text);
  });

  socket.on("undercover:vote", ({ targetId }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !(room.engine instanceof UndercoverEngine)) return;
    room.engine.submitVote(socket.id, targetId);
  });

  socket.on("undercover:mrWhiteGuess", ({ guess }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !(room.engine instanceof UndercoverEngine)) return;
    room.engine.submitMrWhiteGuess(socket.id, guess);
  });

  socket.on("undercover:nextRound", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id || !(room.engine instanceof UndercoverEngine)) return;
    room.engine.nextRound();
  });

  // --- Actions Hors-Jeu ---
  socket.on("horsSujet:confirmTheme", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !(room.engine instanceof HorsSujetEngine)) return;
    room.engine.confirmTheme(socket.id);
  });

  socket.on("horsSujet:submitDrawing", ({ content }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !(room.engine instanceof HorsSujetEngine)) return;
    if (!isValidDrawing(content)) return;
    room.engine.submitDrawing(socket.id, content);
  });

  socket.on("horsSujet:vote", ({ targetId }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !(room.engine instanceof HorsSujetEngine)) return;
    room.engine.submitVote(socket.id, targetId);
  });

  socket.on("horsSujet:imposterGuess", ({ guess }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !(room.engine instanceof HorsSujetEngine)) return;
    room.engine.submitImposterGuess(socket.id, guess);
  });

  // --- Actions Top Croquis ---
  socket.on("topCroquis:randomTheme", (cb) => {
    cb?.(pickRandom(HORS_SUJET_TOPICS));
  });

  socket.on("topCroquis:submitTheme", ({ text }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !(room.engine instanceof TopCroquisEngine)) return;
    room.engine.submitTheme(socket.id, sanitizeText(text, 80));
  });

  socket.on("topCroquis:submitDrawing", ({ content }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !(room.engine instanceof TopCroquisEngine)) return;
    if (!isValidDrawing(content)) return;
    room.engine.submitDrawing(socket.id, content);
  });

  socket.on("topCroquis:rate", ({ stars }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !(room.engine instanceof TopCroquisEngine)) return;
    room.engine.submitRating(socket.id, stars);
  });

  socket.on("disconnect", () => {
    leaveCurrentRoom(socket);
  });
});

// Route API simple pour le mode Undercover Local (1 seul appareil)
app.get("/api/undercover-words", (_req, res) => {
  import("./words.js").then(({ UNDERCOVER_PAIRS }) => {
    res.json({ pairs: UNDERCOVER_PAIRS });
  });
});

// Sitemap XML dynamique pour le référencement Google (SEO)
app.get("/sitemap.xml", (req, res) => {
  const proto = req.headers["x-forwarded-proto"] || req.protocol || "https";
  const baseUrl = `${proto}://${req.headers.host}`;
  res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${baseUrl}/</loc>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>`);
});

const PORT = process.env.PORT || 3000;
httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`🎮 Mimi Party Games lancé sur http://localhost:${PORT}`);
  for (const ifaces of Object.values(os.networkInterfaces())) {
    for (const info of ifaces || []) {
      if (info.family === "IPv4" && !info.internal) {
        console.log(`📱 Accès téléphone (même Wi-Fi) : http://${info.address}:${PORT}`);
      }
    }
  }
});
