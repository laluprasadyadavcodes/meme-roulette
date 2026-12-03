const spinBtn = document.getElementById("spin-btn");
const statusText = document.getElementById("status");
const memeTitle = document.getElementById("meme-title");
const memeImg = document.getElementById("meme-img");
const copyBtn = document.getElementById("copy-btn");

async function getMeme() {
  statusText.textContent = "Spinning...";
  spinBtn.disabled = true;

  try {
    const response = await fetch("https://api.imgflip.com/get_memes");

    if (!response.ok) {
      throw new Error("Server said: " + response.status);
    }

    const result = await response.json();
    const memes = result.data.memes;

    const randomIndex = Math.floor(Math.random() * memes.length);
    const meme = memes[randomIndex];

    memeTitle.textContent = meme.name;
    memeImg.src = meme.url;
    memeImg.alt = meme.name;
    memeImg.hidden = false;
    copyBtn.hidden = false;
    statusText.textContent = "";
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