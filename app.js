const spinBtn = document.getElementById("spin-btn");
const statusText = document.getElementById("status");
const memeTitle = document.getElementById("meme-title");
const memeImg = document.getElementById("meme-img");
const copyBtn = document.getElementById("copy-btn");

const COMMUNITIES = ["dankmemes", "memes", "lemmyshitpost"];
const IMAGE_ENDINGS = [".jpg", ".jpeg", ".png", ".gif", ".webp"];

let memePile = [];

function isImage(url) {
  return IMAGE_ENDINGS.some((ending) => url.toLowerCase().endsWith(ending));
}

function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

async function loadMemes() {
  const community = pickRandom(COMMUNITIES);
  const apiUrl = `https://lemmy.world/api/v3/post/list?community_name=${community}&sort=Hot&limit=50`;

  const response = await fetch(apiUrl);

  if (!response.ok) {
    throw new Error("Lemmy said: " + response.status);
  }

  const result = await response.json();

  memePile = result.posts
    .filter((item) => item.post.url && isImage(item.post.url) && !item.post.nsfw)
    .map((item) => ({
      title: item.post.name,
      url: item.post.url,
      community: item.community.name,
    }));
}

async function getMeme() {
  statusText.textContent = "Spinning...";
  spinBtn.disabled = true;

  try {
    if (memePile.length === 0) {
      await loadMemes();
    }

    if (memePile.length === 0) {
      throw new Error("No image memes found in this batch");
    }

    const randomIndex = Math.floor(Math.random() * memePile.length);
    const meme = memePile.splice(randomIndex, 1)[0];

    memeTitle.textContent = meme.title;
    memeImg.src = meme.url;
    memeImg.alt = meme.title;
    memeImg.hidden = false;
    copyBtn.hidden = false;
    statusText.textContent = "from c/" + meme.community;
  } catch (error) {
    statusText.textContent = "Couldn't load a meme. Try again!";
    console.error(error);
  } finally {
    spinBtn.disabled = false;
  }
}

async function copyLink() {
  await navigator.clipboard.writeText(memeImg.src);
  copyBtn.textContent = "Copied! ✅";

  setTimeout(() => {
    copyBtn.textContent = "Copy link";
  }, 1500);
}

spinBtn.addEventListener("click", getMeme);
copyBtn.addEventListener("click", copyLink);