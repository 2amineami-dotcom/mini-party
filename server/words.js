// Paires de mots pour Undercover (Civil, Undercover)
export const UNDERCOVER_PAIRS = [
  ["Chat", "Tigre"],
  ["Pizza", "Tarte flambée"],
  ["Netflix", "YouTube"],
  ["Vampire", "Loup-garou"],
  ["Plage", "Piscine"],
  ["Batman", "Spider-Man"],
  ["Croissant", "Pain au chocolat"],
  ["Café", "Thé"],
  ["Guitare", "Violon"],
  ["Avion", "Hélicoptère"],
  ["Pomme", "Poire"],
  ["Chocolat", "Caramel"],
  ["Football", "Rugby"],
  ["Roi", "Empereur"],
  ["Soleil", "Lune"],
  ["Montagne", "Volcan"],
  ["Cinéma", "Théâtre"],
  ["Bateau", "Sous-marin"],
  ["Pirate", "Viking"],
  ["Magicien", "Sorcier"],
  ["Glace", "Sorbet"],
  ["Burger", "Kebab"],
  ["Chien", "Loup"],
  ["Abeille", "Guêpe"],
  ["Piano", "Accordéon"],
  ["Mariage", "Anniversaire"],
  ["Désert", "Jungle"],
  ["Fantôme", "Zombie"],
  ["Skateboard", "Trottinette"],
  ["Boulangerie", "Pâtisserie"],
  ["Hiver", "Automne"],
  ["Train", "Métro"],
  ["Chevalier", "Samouraï"],
  ["Crayon", "Stylo"],
  ["Canapé", "Fauteuil"],
  ["Lunettes", "Jumelles"],
  ["Fromage", "Beurre"],
  ["Dauphin", "Requin"],
  ["Robot", "Extraterrestre"],
  ["Château", "Manoir"],
  ["Soda", "Jus d'orange"],
  ["Tennis", "Badminton"],
  ["Cirque", "Fête foraine"],
  ["Dentiste", "Médecin"],
  ["Pyjama", "Peignoir"],
  ["Miroir", "Fenêtre"],
  ["Parapluie", "Parasol"],
  ["Diamant", "Or"],
  ["Clown", "Mime"],
  ["Astronaute", "Pilote"],
  ["Sushi", "Maki"],
  ["Crêpe", "Gaufre"],
  ["Lait", "Yaourt"],
  ["Serpent", "Lézard"],
  ["Aigle", "Hibou"],
  ["Instagram", "TikTok"],
  ["Harry Potter", "Le Seigneur des Anneaux"],
  ["Mario", "Sonic"],
  ["Tour Eiffel", "Statue de la Liberté"],
  ["Camping", "Hôtel"]
];

// Idées de phrases drôles pour Téléphone Dessiné (style Gartic Phone)
export const GARTIC_PROMPTS = [
  "Un chat astronaute qui mange une pizza",
  "Un dinosaure qui fait du skateboard",
  "La Tour Eiffel qui prend des vacances à la plage",
  "Un pingouin qui conduit une voiture de course",
  "Un robot amoureux d'un grille-pain",
  "Une grand-mère ninja sur un toit",
  "Un éléphant qui essaie de se cacher derrière un arbre",
  "Un vampire qui a peur du noir",
  "Un chien qui passe son permis de conduire",
  "Un bonhomme de neige qui bronze au soleil",
  "Une banane qui fait du karaté",
  "Un pirate qui cherche ses lunettes",
  "Un requin qui va chez le dentiste",
  "Un dragon qui fait cuire des marshmallows",
  "Une vache qui saute par-dessus la Lune",
  "Un escargot avec un turbo",
  "Un fantôme qui fait la lessive",
  "Un poulpe qui joue de la batterie",
  "Une licorne qui travaille dans un bureau",
  "Un ours polaire qui boit un chocolat chaud",
  "Un chevalier qui combat une araignée géante",
  "Un fromage qui fait du yoga",
  "Un extraterrestre qui commande un kebab",
  "Un super-héros qui a oublié sa cape"
];

export const BOT_NAMES = [
  "Bot Léo",
  "Bot Maya",
  "Bot Pixel",
  "Bot Zéphyr",
  "Bot Nova",
  "Bot Koko"
];

export const BOT_CLUES = [
  "Classique",
  "Populaire",
  "Intéressant",
  "Souvent dehors",
  "Assez connu",
  "Un peu spécial",
  "Sympa",
  "Original",
  "On en parle souvent",
  "Facile à reconnaître"
];

// Sujets pour le jeu "Hors Sujet" (dessin + imposteur)
export const HORS_SUJET_TOPICS = [
  "L'école",
  "La plage",
  "L'espace",
  "Le zoo",
  "Un restaurant",
  "Noël",
  "Halloween",
  "La cuisine",
  "Un hôpital",
  "Le camping",
  "Un cirque",
  "La montagne",
  "Les pirates",
  "Un supermarché",
  "Les super-héros",
  "Un mariage",
  "Le cinéma",
  "La ferme",
  "Le sport",
  "La musique",
  "Les jeux vidéo",
  "Un aéroport",
  "Un château médiéval",
  "La jungle",
  "L'océan",
  "Un parc d'attractions",
  "L'anniversaire",
  "La boulangerie",
  "Les dinosaures",
  "La magie"
];

export function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function normalizeWord(str) {
  return (str || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ");
}
