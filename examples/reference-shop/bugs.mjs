// Planted defects for the detection benchmark (BUGS=name,name node server.mjs).
/** Planted defects. Each is a realistic class of bug a happy-path script tends to miss. */
export const BUGS = {
  discount: 'pricing: SAVE20 takes $10 off the total instead of 20% (the discount line still says 20%)',
  overflow: 'layout: the cart table has min-width 700px, so it overflows a phone screen',
  persist: 'persistence: quantity changes show "Saved" but the server keeps the old quantity',
  multistep: 'multi-step: changing a quantity after applying a coupon silently drops the discount',
  crash: 'crash: removing the last item in the cart throws a TypeError in the page',
  escape: 'injection: the gift message on the review page is rendered as HTML',
};
