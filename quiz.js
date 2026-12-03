// =============================================================
// HUMOUR HEXAGON
// Rate 10 live Lemmy memes → get scored on 6 humour axes
// =============================================================


// ---------- 1. CONFIG: every knob in one place ----------

const API_BASE = "https://lemmy.world/api/v3/post/list";
const POSTS_PER_COMMUNITY = 50;  // Lemmy's max per request
const QUIZ_LENGTH = 10;
const SMOOTHING_K = 1;           // one "imaginary 50/50 meme" per axis
const MAX_WEIGHT_PER_AXIS = 2;   // so "dog dog dog" isn't triple wholesome
const MIN_TOTAL_WEIGHT = 1;      // memes weaker than this are untaggable → skipped
const LOW_DATA_THRESHOLD = 1;    // axes with less evidence get a "low data" note
const STORAGE_KEY = "humourHexagonLast";

const AXES = ["edgy", "absurd", "wholesome", "nerdy", "desi", "relatable"];

const AXIS_LABELS = {
  edgy: "Edgy", absurd: "Absurd", wholesome: "Wholesome",
  nerdy: "Nerdy", desi: "Desi", relatable: "Relatable",
};

// Title when one axis clearly wins
const AXIS_TITLES = {
  edgy: "Certified Edgelord 😈",
  absurd: "Brainrot Philosopher 🌀",
  wholesome: "Golden Retriever Energy 🐶",
  nerdy: "Stack Overflow Comedian 🤓",
  desi: "WhatsApp Forward Uncle 📱",
  relatable: "Main Character of Mondays ☕",
};

const AXIS_BLURBS = {
  edgy: "If it's too soon, it's just right for you.",
  absurd: "The less sense it makes, the harder you laugh.",
  wholesome: "You want the meme to give you a hug.",
  nerdy: "You laugh at semicolons. We're worried.",
  desi: "Chai, cricket and aunty jokes run in your blood.",
  relatable: "Every meme is a documentary about your life.",
};

// For combo titles: "<adjective of 2nd axis> <noun of top axis>"
const AXIS_ADJECTIVES = {
  edgy: "Unhinged", absurd: "Chaotic", wholesome: "Soft-Hearted",
  nerdy: "Nerdy", desi: "Desi", relatable: "Sleep-Deprived",
};
const AXIS_NOUNS = {
  edgy: "Edgelord", absurd: "Gremlin", wholesome: "Golden Retriever",
  nerdy: "Nerd", desi: "Uncle", relatable: "Office Goblin",
};

// Where memes come from + the starting weights each community gives.
// If a community doesn't exist / is down, it's skipped (see buildPool).
const COMMUNITIES = [
  { name: "memes", weights: { relatable: 0.5 } },
  { name: "dankmemes", weights: { edgy: 0.5, absurd: 0.5 } },
  { name: "lemmyshitpost", weights: { absurd: 1 } },
  { name: "programmer_humor@programming.dev", weights: { nerdy: 1.5 } },
  { name: "wholesomememes", weights: { wholesome: 1.5 } },
];

// Title keywords. Each match adds +1 to that axis.
const KEYWORDS = {
  edgy: ["dead", "die", "died", "death", "kill", "therapy", "depression", "cursed",
         "war", "dark", "funeral", "trauma", "hell", "crime", "existential"],
  absurd: ["bro", "skibidi", "ohio", "sigma", "rizz", "brainrot", "goblin", "chaos",
           "weird", "cursed", "bread", "goose", "frog", "huh", "wtf"],
  wholesome: ["dog", "doggo", "cat", "kitty", "puppy", "mom", "dad", "love", "friend",
              "wholesome", "cute", "hug", "grandma", "baby", "kind"],
  nerdy: ["code", "coding", "bug", "python", "javascript", "java", "linux", "math",
          "science", "physics", "git", "programmer", "developer", "compiler", "css", "ai"],
  desi: ["india", "indian", "desi", "chai", "cricket", "bollywood", "aunty", "uncle",
         "hindi", "mumbai", "delhi", "biryani", "curry", "jee"],
  relatable: ["me when", "mfw", "when you", "every time", "monday", "work", "boss",
              "job", "sleep", "3am", "adulting", "weekend", "coffee", "exam", "tired"],
};

// Turn each keyword into a whole-word regex ONCE, so "me" doesn't match inside "meme".
const KEYWORD_REGEX = {};
for (const axis of AXES) {
  KEYWORD_REGEX[axis] = KEYWORDS[axis].map(
    (word) => new RegExp(`\\b${escapeRegex(word)}\\b`, "i")
  );
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}


// ---------- 2. DOM ELEMENTS ----------

const screens = document.querySelectorAll("main > section");
const startBtn = document.getElementById("start-btn");
const lastResultEl = document.getElementById("last-result");
const loadingText = document.getElementById("loading-text");
const progressBar = document.getElementById("progress-bar");
const counterEl = document.getElementById("counter");
const memeTitleEl = document.getElementById("meme-title");
const memeImg = document.getElementById("meme-img");
const likeBtn = document.getElementById("like-btn");
const dislikeBtn = document.getElementById("dislike-btn");
const resultTitleEl = document.getElementById("result-title");
const resultBlurbEl = document.getElementById("result-blurb");
const resultScoreEl = document.getElementById("result-score");
const hexagonSvg = document.getElementById("hexagon");
const axisListEl = document.getElementById("axis-list");
const copyBtn = document.getElementById("copy-btn");
const againBtn = document.getElementById("again-btn");
const errorTextEl = document.getElementById("error-text");
const retryBtn = document.getElementById("retry-btn");


// ---------- 3. STATE ----------

let memePool = [];      // all tagged memes (fetched once, then cached)
let deck = [];          // the 10 memes for this round
let answers = [];       // [{ meme, vote }] where vote is 1 (like) or 0 (dislike)
let currentIndex = 0;   // which meme in the deck we're on
let isLocked = true;    // blocks votes while an image is loading
let lastResultText = "";


// ---------- 4. FETCHING FROM LEMMY ----------

async function fetchCommunity(community) {
  const url = `${API_BASE}?community_name=${encodeURIComponent(community.name)}` +
              `&sort=Hot&limit=${POSTS_PER_COMMUNITY}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const data = await response.json();
  // Remember which of OUR community configs this post came from (for its weights)
  return data.posts.map((item) => ({ ...item, sourceCommunity: community }));
}

function isImageUrl(url) {
  return typeof url === "string" && /\.(jpe?g|png|gif|webp)(\?.*)?$/i.test(url);
}

async function buildPool() {
  // allSettled = wait for ALL fetches, even if some fail
  const results = await Promise.allSettled(COMMUNITIES.map(fetchCommunity));

  const items = [];
  results.forEach((result, i) => {
    if (result.status === "fulfilled") {
      items.push(...result.value);
    } else {
      console.warn(`Skipping community "${COMMUNITIES[i].name}":`, result.reason.message);
    }
  });

  const seenUrls = new Set();
  const pool = [];

  for (const item of items) {
    const post = item.post;
    if (post.nsfw || item.community.nsfw) continue;   // NSFW filter
    if (post.removed || post.deleted) continue;
    if (!isImageUrl(post.url)) continue;              // only real images
    if (seenUrls.has(post.url)) continue;             // no crosspost duplicates
    seenUrls.add(post.url);

    const text = `${post.name} ${post.body || ""}`;
    const tags = tagMeme(text, item.sourceCommunity.weights);
    if (totalWeight(tags) < MIN_TOTAL_WEIGHT) continue; // untaggable → useless

    pool.push({ id: post.id, title: post.name, img: post.url, tags });
  }

  console.log(`Pool ready: ${pool.length} taggable memes out of ${items.length} posts`);
  console.table(pool.map((m) => ({ title: m.title.slice(0, 40), ...m.tags })));
  return pool;
}


// ---------- 5. TAGGING (stage 1 of the algorithm) ----------

function tagMeme(text, communityWeights) {
  const tags = {};
  for (const axis of AXES) {
    let weight = communityWeights[axis] || 0;          // clue 1: community
    for (const regex of KEYWORD_REGEX[axis]) {
      if (regex.test(text)) weight += 1;               // clue 2: keywords
    }
    tags[axis] = Math.min(weight, MAX_WEIGHT_PER_AXIS); // clue 3: cap
  }
  return tags;
}

function totalWeight(tags) {
  let total = 0;
  for (const axis of AXES) total += tags[axis];
  return total;
}


// ---------- 6. PICKING THE DECK (stage 2) ----------

// Fisher–Yates shuffle: fair, unlike sort(() => Math.random() - 0.5)
function shuffle(array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

function axisCoverage(memes) {
  const coverage = {};
  for (const axis of AXES) coverage[axis] = 0;
  for (const meme of memes) {
    for (const axis of AXES) coverage[axis] += meme.tags[axis];
  }
  return coverage;
}

function pickDeck(pool) {
  const remaining = shuffle([...pool]);  // copy, so the cached pool isn't damaged
  const picked = [];

  // Take one random meme that's strong on this axis. Returns true if it found one.
  function takeFor(axis) {
    let candidates = remaining.filter((m) => m.tags[axis] >= 1);
    if (candidates.length === 0) candidates = remaining.filter((m) => m.tags[axis] > 0);
    if (candidates.length === 0) return false;

    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    remaining.splice(remaining.indexOf(chosen), 1);
    picked.push(chosen);
    return true;
  }

  // Round 1: one meme per axis
  for (const axis of AXES) {
    if (picked.length < QUIZ_LENGTH) takeFor(axis);
  }

  // Round 2: keep feeding whichever axis has the least evidence so far
  while (picked.length < QUIZ_LENGTH && remaining.length > 0) {
    const coverage = axisCoverage(picked);
    const weakestFirst = [...AXES].sort((a, b) => coverage[a] - coverage[b]);
    const added = weakestFirst.some((axis) => takeFor(axis));
    if (!added) break;
  }

  return shuffle(picked); // shuffle so the order doesn't reveal the axes
}


// ---------- 7. SCORING (stage 3 + 4) ----------

function calculateResults(answers) {
  const scores = {};
  const evidence = {};

  for (const axis of AXES) {
    let liked = 0;
    let seen = 0;
    for (const { meme, vote } of answers) {
      liked += meme.tags[axis] * vote;
      seen += meme.tags[axis];
    }
    // Weighted like-rate, smoothed toward 50 when there's little evidence
    scores[axis] = Math.round(((liked + SMOOTHING_K * 0.5) / (seen + SMOOTHING_K)) * 100);
    evidence[axis] = seen;
  }

  const likes = answers.filter((a) => a.vote === 1).length;
  const likeRate = likes / answers.length;

  // Only judge axes we actually have data on
  const knownAxes = AXES.filter((axis) => evidence[axis] >= LOW_DATA_THRESHOLD);

  let sum = 0;
  for (const axis of knownAxes) sum += scores[axis];
  const average = knownAxes.length ? sum / knownAxes.length : 50;

  const strongCount = knownAxes.filter((axis) => scores[axis] >= 55).length;
  const rangeBonus = knownAxes.length ? (strongCount / knownAxes.length) * 100 : 0;

  const humourScore = Math.round(0.6 * average + 0.4 * rangeBonus);
  const title = pickTitle(scores, knownAxes, likeRate);

  return { scores, evidence, likes, humourScore, title };
}

function pickTitle(scores, knownAxes, likeRate) {
  if (likeRate <= 0.2) {
    return { name: "Humour Not Found 💀", blurb: "Needs work. Have you tried… laughing?" };
  }
  if (likeRate >= 0.8) {
    return { name: "Meme Connoisseur 🍷", blurb: "You laugh at everything. Honestly, respect." };
  }

  const ranked = [...knownAxes].sort((a, b) => scores[b] - scores[a]);
  if (ranked.length === 0) {
    return { name: "Mystery Humour 🕵️", blurb: "Not enough data. You're unreadable." };
  }

  const [top, second] = ranked;
  if (second && scores[top] - scores[second] <= 10) {
    return {
      name: `${AXIS_ADJECTIVES[second]} ${AXIS_NOUNS[top]}`,
      blurb: `Equal parts ${AXIS_LABELS[top]} and ${AXIS_LABELS[second]}. A rare blend.`,
    };
  }
  return { name: AXIS_TITLES[top], blurb: AXIS_BLURBS[top] };
}


// ---------- 8. THE HEXAGON (hand-drawn SVG) ----------

function drawHexagon(scores, evidence) {
  const cx = 200;
  const cy = 200;
  const radius = 130;

  // Point i (0–5) at a fraction (0–1) of the way out from the centre.
  // Start at -90° so axis 0 is at the TOP (SVG's y-axis points down).
  function point(i, fraction) {
    const angle = ((-90 + i * 60) * Math.PI) / 180;
    return [
      cx + radius * fraction * Math.cos(angle),
      cy + radius * fraction * Math.sin(angle),
    ];
  }

  // [0.5, 0.5, ...] → "x1,y1 x2,y2 ..." for <polygon points="">
  function polygonPoints(fractions) {
    return fractions
      .map((f, i) => point(i, f).map((n) => n.toFixed(1)).join(","))
      .join(" ");
  }

  let svg = "";

  // Layer 1: grid hexagons at 25 / 50 / 75 / 100 %
  for (const level of [0.25, 0.5, 0.75, 1]) {
    svg += `<polygon class="grid" points="${polygonPoints(AXES.map(() => level))}" />`;
  }

  // Layer 2: spokes from centre to each corner
  AXES.forEach((axis, i) => {
    const [x, y] = point(i, 1);
    svg += `<line class="spoke" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" />`;
  });

  // Layer 3: the user's shape + dots
  svg += `<polygon class="user-shape" points="${polygonPoints(AXES.map((a) => scores[a] / 100))}" />`;
  AXES.forEach((axis, i) => {
    const [x, y] = point(i, scores[axis] / 100);
    svg += `<circle class="dot" cx="${x}" cy="${y}" r="5" />`;
  });

  // Layer 4: labels just outside the hexagon
  AXES.forEach((axis, i) => {
    const [x, y] = point(i, 1.22);
    const low = evidence[axis] < LOW_DATA_THRESHOLD ? " low" : "";
    svg += `<text class="axis-label${low}" x="${x}" y="${y - 8}" text-anchor="middle">${AXIS_LABELS[axis]}</text>`;
    svg += `<text class="axis-value" x="${x}" y="${y + 10}" text-anchor="middle">${scores[axis]}</text>`;
  });

  hexagonSvg.innerHTML = svg;
}


// ---------- 9. UI / GAME FLOW ----------

function showScreen(id) {
  screens.forEach((section) => {
    section.hidden = section.id !== id;
  });
}

function showError(message) {
  errorTextEl.textContent = message;
  showScreen("error-screen");
}

async function startQuiz() {
  showScreen("loading-screen");
  loadingText.textContent = "Loading memes… 🚚";

  try {
    if (memePool.length === 0) {
      memePool = await buildPool(); // only fetch once; replays reuse the cache
    }
    deck = pickDeck(memePool);
    if (deck.length < 5) {
      throw new Error(`Only found ${deck.length} usable memes. Lemmy might be slow, try again.`);
    }
  } catch (error) {
    console.error(error);
    memePool = []; // don't cache a broken pool
    showError(error.message);
    return;
  }

  answers = [];
  currentIndex = 0;
  showScreen("play-screen");
  showMeme();
}

function showMeme() {
  const meme = deck[currentIndex];
  isLocked = true; // no voting until the image has loaded
  likeBtn.disabled = true;
  dislikeBtn.disabled = true;

  counterEl.textContent = `Meme ${currentIndex + 1} / ${deck.length}`;
  progressBar.style.width = `${(currentIndex / deck.length) * 100}%`;
  memeTitleEl.textContent = meme.title;
  memeImg.src = meme.img;
}

// Image finished loading → allow voting
memeImg.addEventListener("load", () => {
  isLocked = false;
  likeBtn.disabled = false;
  dislikeBtn.disabled = false;
});

// Image is broken → skip it without recording an answer
memeImg.addEventListener("error", () => {
  if (!deck[currentIndex]) return;
  console.warn("Image failed to load, skipping:", deck[currentIndex].img);
  goToNext();
});

function vote(value) {
  if (isLocked) return;                     // stops double-clicks / spam
  isLocked = true;

  answers.push({ meme: deck[currentIndex], vote: value });

  const card = document.getElementById("play-screen");
  card.classList.remove("flash-yes", "flash-no");
  void card.offsetWidth; // trick: restart the CSS animation
  card.classList.add(value === 1 ? "flash-yes" : "flash-no");

  goToNext();
}

function goToNext() {
  currentIndex++;
  if (currentIndex >= deck.length) {
    finishQuiz();
  } else {
    showMeme();
  }
}

function finishQuiz() {
  progressBar.style.width = "100%";
  if (answers.length < 3) {
    showError("Too many memes failed to load. Try again?");
    return;
  }
  showScreen("loading-screen");
  loadingText.textContent = "Calculating your humour… 🧮";

  setTimeout(() => {
    renderResults(calculateResults(answers));
    showScreen("results-screen");
  }, 1200); // fake suspense, purely for drama
}

function renderResults(result) {
  const { scores, evidence, likes, humourScore, title } = result;

  resultTitleEl.textContent = title.name;
  resultBlurbEl.textContent = title.blurb;
  resultScoreEl.textContent = `Humour Score: ${humourScore} / 100 · liked ${likes} of ${answers.length}`;

  drawHexagon(scores, evidence);

  axisListEl.innerHTML = "";
  for (const axis of AXES) {
    const li = document.createElement("li");
    const note = evidence[axis] < LOW_DATA_THRESHOLD ? " (low data 🤷)" : "";
    li.textContent = `${AXIS_LABELS[axis]}: ${scores[axis]}${note}`;
    axisListEl.appendChild(li);
  }

  const axisLine = AXES.map((a) => `${AXIS_LABELS[a]} ${scores[a]}`).join(" · ");
  lastResultText =
    `My humour type: ${title.name} (${humourScore}/100)\n${axisLine}\n` +
    `Take the Humour Hexagon: ${location.href}`;

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ name: title.name, score: humourScore }));
  } catch (error) {
    console.warn("Couldn't save result:", error);
  }
}

function showLastResult() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved) {
      lastResultEl.textContent = `Last time you were: ${saved.name} (${saved.score}/100)`;
      lastResultEl.hidden = false;
    }
  } catch (error) {
    console.warn("Couldn't read last result:", error);
  }
}

async function copyResult() {
  try {
    await navigator.clipboard.writeText(lastResultText);
    copyBtn.textContent = "✅ Copied!";
  } catch (error) {
    copyBtn.textContent = "❌ Copy failed";
  }
  setTimeout(() => (copyBtn.textContent = "📋 Copy result"), 1500);
}


// ---------- 10. EVENT LISTENERS ----------

startBtn.addEventListener("click", startQuiz);
againBtn.addEventListener("click", startQuiz);
retryBtn.addEventListener("click", startQuiz);
likeBtn.addEventListener("click", () => vote(1));
dislikeBtn.addEventListener("click", () => vote(0));
copyBtn.addEventListener("click", copyResult);

document.addEventListener("keydown", (event) => {
  if (document.getElementById("play-screen").hidden) return; // only during play
  if (event.key === "ArrowRight") vote(1);
  if (event.key === "ArrowLeft") vote(0);
});

showLastResult();