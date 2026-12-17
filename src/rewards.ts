const rewardImageModules = import.meta.glob<string>("./assets/rewards/*.{png,jpg,jpeg,webp,gif}", {
  eager: true,
  import: "default",
});

export const REWARD_IMAGES: readonly string[] = Object.values(rewardImageModules);

export const WORDS_PER_REWARD = 5;

function shuffle(items: readonly string[]): string[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

let deck: string[] = [];
let lastShown: string | null = null;

export function getNextRewardImage(): string | null {
  if (REWARD_IMAGES.length === 0) return null;
  if (REWARD_IMAGES.length === 1) return REWARD_IMAGES[0];

  if (deck.length === 0) {
    deck = shuffle(REWARD_IMAGES);
    if (deck[0] === lastShown) {
      const swapIndex = 1 + Math.floor(Math.random() * (deck.length - 1));
      [deck[0], deck[swapIndex]] = [deck[swapIndex], deck[0]];
    }
  }

  const next = deck.shift() ?? null;
  lastShown = next;
  return next;
}
