// fz config for the reference shop: a multi-route app with no editor. Shows the pieces that
// matter on a real stateful app: tenant-isolated teleports, state invariants (business rules
// asserted wherever the fuzzer lands), milestones (what coverage must reach), outcome checks
// with prerequisites, and persisted fields for the save + reload round-trip.
//
// In an installed project the import is `from 'fz'`.
import { defineConfig, httpApp } from '../../index.ts';

const cents = (n: number | null) => (n === null ? null : Math.round(n * 100));

export default defineConfig({
  baseURL: process.env.SHOP_URL ?? 'http://localhost:5180',
  app: httpApp({
    name: 'reference-shop',
    isolated: true,
    login: { post: '/api/test/login' },
    reset: { post: '/api/test/reset' },
    start: { url: '/{id}', ready: 'heading' },
    settle: { networkIdle: true },
  }),
  fuzz: {
    doc: 'products',
    steps: 30,
    // A shop is a multi-page workflow: keep exploring wherever the app goes.
    navigation: 'follow',
    avoid: ['button "Log out"'],
    persist: ['spinbutton "Quantity for Widget"', 'spinbutton "Quantity for Gadget"', 'spinbutton "Quantity for Gizmo"'],
    roundTripEvery: 10,
    weights: { click: 6, type: 3, press: 2, select: 0, paste: 0, undo: 0, redo: 0, hover: 1, dismiss: 0, macro: 2 },
    workers: 4,
    viewports: ['desktop', 'mobile'],
    require: ['milestone:cart', 'invariant:totals-add-up'],
  },
  // Who is shopping. `fz fuzz --profile all` runs every seed as each; coverage records which
  // profile reached what, so "a returning customer reached confirmation on mobile" is checkable:
  //   --require '[viewport=mobile,profile=returning]milestone:confirmed+invariant:totals-add-up@review'
  profiles: {
    new: { description: 'first visit, no orders' },
    returning: { description: 'has placed an order before', setup: ['place-past-order'] },
  },
  // App state the controls don't show: a coverage dimension and corpus novelty.
  states: async ({ text }) => {
    const n = await text('status "Past orders"');
    return n === null ? [] : [Number(n) > 0 ? 'customer:returning' : 'customer:new'];
  },
  invariants: {
    'totals-add-up': {
      description: 'Total = subtotal - discount, wherever an order summary is shown',
      when: 'status "Total"',
      assert: async ({ num }) => {
        const [s, d, t] = [cents(await num('status "Subtotal"')), cents(await num('status "Discount"')), cents(await num('status "Total"'))];
        return s !== null && d !== null && t === s - d ? true : `total ${t} != subtotal ${s} - discount ${d} (cents)`;
      },
    },
    'coupon-is-20-percent': {
      description: 'While SAVE20 shows as applied, the discount is 20% of the subtotal',
      when: 'status "Coupon"',
      assert: async ({ num, text }) => {
        if (!/SAVE20/.test((await text('status "Coupon"')) ?? '')) return true;
        const [s, d] = [cents(await num('status "Subtotal"')), cents(await num('status "Discount"'))];
        return s !== null && d === Math.round(s * 0.2) ? true : `discount ${d} != 20% of subtotal ${s} (cents) while SAVE20 is applied`;
      },
    },
  },
  milestones: {
    cart: 'table "Cart"',
    coupon: 'status "Coupon"',
    review: 'heading "Review order"',
    confirmed: 'heading "Order confirmed"',
  },
  macros: {
    'add-widget': { description: 'Add a Widget from the product list', steps: ['goto /products', `click 'button "Add Widget to cart"'`], fuzz: true },
    'add-gadget': { description: 'Add a Gadget from the product list', steps: ['goto /products', `click 'button "Add Gadget to cart"'`], fuzz: true },
    'apply-save20': { description: 'Apply the SAVE20 coupon on the cart page', steps: ['goto /cart', `type 'textbox "Coupon code"' SAVE20`, `click 'button "Apply"'`], fuzz: true },
    'two-widgets': { steps: ['add-widget', 'add-widget'] },
    'place-past-order': { description: 'Buy a gizmo, then return to the products page', steps: ['goto /products', `click 'button "Add Gizmo to cart"'`, `click 'link "Checkout"'`, `click 'button "Place order"'`, 'goto /products'] },
  },
  checks: {
    'checkout-total': {
      description: 'Two widgets with SAVE20 cost $80.00 at review',
      requires: ['two-widgets'],
      steps: ['apply-save20', `click 'link "Checkout"'`, `expect 'status "Total"' text=$80.00`],
      milestone: 'review',
    },
    'quantity-persists': {
      description: 'A changed quantity survives reload',
      requires: ['add-widget'],
      steps: [`click 'spinbutton "Quantity for Widget"'`, 'press Mod+A', 'type 3', 'settle', 'reload', `expect 'spinbutton "Quantity for Widget"' value=3`],
    },
    'order-confirmed': {
      description: 'Placing an order confirms it and charges the reviewed total',
      requires: ['add-widget'],
      steps: [`click 'link "Checkout"'`, `click 'button "Place order"'`, `expect 'heading "Order confirmed"' visible`, `expect 'status "Charged"' text=$50.00`],
      milestone: 'confirmed',
    },
    'returning-customer-history': {
      description: 'A returning customer sees their past order',
      profile: 'returning',
      steps: [`expect 'status "Past orders"' text=1`],
    },
  },
});
