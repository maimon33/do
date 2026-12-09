// Rough USD list prices per million tokens, for cost estimates in the admin. Not fetched: update by hand.
// Same table as maimon33/cookbook (web/js/shared/prices.js, checked 2026-12-01).
const PER_MTOK = { 'claude-haiku-5-5': [0.1, 0.5], 'claude-sonnet-5-5': [2, 10] };

export const tokenCost = (model, tokensIn, tokensOut) => (PER_MTOK[model] ? (PER_MTOK[model][0] * tokensIn + PER_MTOK[model][1] * tokensOut) / 1e6 : null);
