import { rewardIcon } from "./reward-icons.js?v=v1.13.5";

// Artwork layers from 今日重点 v0.7 and 奖励中心 v0.5. Geometry and palettes live in styles.css.
export function earnedArtwork(icon) {
  return `<div class="earned-art" aria-hidden="true">
    <i class="earned-ring wide"></i><i class="earned-ring"></i>
    <span class="earned-star north">✦</span><span class="earned-star east">✦</span><span class="earned-star south">✦</span>
    <span class="earned-emblem">${rewardIcon(icon,36)}</span></div>`;
}

export function walletArtwork(icon) {
  return `<div class="wallet-art" aria-hidden="true">
    <i class="wallet-ridge back"></i><i class="wallet-ridge front"></i>
    <i class="wallet-ring wide"></i><i class="wallet-ring"></i>
    <i class="wallet-star north">✦</i><i class="wallet-star east">✦</i><i class="wallet-star south">✦</i><i class="wallet-star west">·</i>
    <span class="wallet-emblem">${rewardIcon(icon,49)}</span></div>`;
}
