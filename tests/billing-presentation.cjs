const { test } = require("node:test"),
  assert = require("node:assert/strict");
const {
  presentProduct,
} = require("../.local/billing-core/product-presentation.js");
const subscription = {
  id: "1",
  name: "月度会员",
  kind: "SUBSCRIPTION",
  credits: 0,
  storeProductId: "vip",
  basePlanId: "monthly",
  available: true,
};
const credits = {
  ...subscription,
  id: "2",
  name: "100积分",
  kind: "CREDITS",
  credits: 100,
  storeProductId: "coins",
};
const phase = (overrides = {}) => ({
  billingCycleCount: 0,
  billingPeriod: "P1M",
  formattedPrice: "US$9.90",
  priceAmountMicros: "9900000",
  priceCurrencyCode: "USD",
  recurrenceMode: 1,
  ...overrides,
});
const offer = (overrides = {}) => ({
  id: "base",
  basePlanIdAndroid: "monthly",
  offerTokenAndroid: "base-token",
  price: 9.9,
  displayPrice: "US$9.90",
  pricingPhasesAndroid: { pricingPhaseList: [phase()] },
  ...overrides,
});
const apple = (overrides = {}) => ({
  id: "vip",
  platform: "ios",
  type: "subs",
  typeIOS: "auto-renewable-subscription",
  title: "月会员",
  displayPrice: "US$9.90",
  subscriptionPeriodUnitIOS: "month",
  subscriptionPeriodNumberIOS: "1",
  ...overrides,
});
test("Apple uses full localized renewal price and actual period, with no invented monthly equivalent", () => {
  const m = presentProduct(subscription, apple(), "ios");
  assert.equal(m.price, "US$9.90");
  assert.equal(m.period, "1 个月");
  assert.equal(m.purchasable, true);
  const y = presentProduct(
    subscription,
    apple({ displayPrice: "€99,00", subscriptionPeriodUnitIOS: "year" }),
    "ios",
  );
  assert.equal(y.price, "€99,00");
  assert.equal(y.period, "1 年");
});
test("Android displays and purchases the same exact recurring phase, skipping trials/installments/mismatched plans", () => {
  const item = {
    id: "vip",
    platform: "android",
    type: "subs",
    displayPrice: "FREE",
    subscriptionOffers: [
      offer({
        offerTokenAndroid: "trial",
        pricingPhasesAndroid: {
          pricingPhaseList: [
            phase({
              formattedPrice: "Free",
              recurrenceMode: 2,
              priceAmountMicros: "0",
            }),
            phase(),
          ],
        },
      }),
      offer({ basePlanIdAndroid: "annual", offerTokenAndroid: "wrong" }),
      offer({
        installmentPlanDetailsAndroid: { commitmentPaymentsCount: 12 },
        offerTokenAndroid: "commitment",
      }),
      offer(),
    ],
  };
  const result = presentProduct(subscription, item, "android");
  assert.equal(result.offerToken, "base-token");
  assert.equal(result.price, "US$9.90");
  assert.equal(result.period, "1 个月");
  assert.equal(result.purchasable, true);
  item.subscriptionOffers.pop();
  assert.equal(
    presentProduct(subscription, item, "android").purchasable,
    false,
  );
});
test("unresolved, mismatched and disabled products never become chargeable using a reference price", () => {
  for (const item of [
    undefined,
    apple({ id: "different" }),
    apple({ type: "in-app" }),
    apple({ subscriptionPeriodUnitIOS: "empty" }),
    apple({ displayPrice: "" }),
  ])
    assert.equal(presentProduct(subscription, item, "ios").purchasable, false);
  assert.equal(
    presentProduct({ ...subscription, available: false }, apple(), "ios")
      .purchasable,
    false,
  );
  assert.equal(presentProduct(subscription, apple(), "web").price, null);
  assert.equal(
    presentProduct(subscription, apple(), "android").purchasable,
    false,
  );
});
test("one-time credit purchase rejects non-consumables, rental/preorder offers and passes the displayed offer token", () => {
  const native = {
    id: "coins",
    platform: "ios",
    type: "in-app",
    typeIOS: "consumable",
    displayPrice: "US$1.00",
  };
  const result = presentProduct(credits, native, "ios");
  assert.equal(result.purchasable, true);
  assert.equal(result.period, null);
  assert.equal(result.intro, null);
  assert.equal(
    presentProduct(credits, { ...native, typeIOS: "non-consumable" }, "ios")
      .purchasable,
    false,
  );
  const google = {
    id: "coins",
    platform: "android",
    type: "in-app",
    displayPrice: "not selected",
    discountOffers: [
      {
        price: 1,
        displayPrice: "¥7.00",
        offerTokenAndroid: "coin-token",
        type: "one-time",
      },
    ],
  };
  const g = presentProduct(credits, google, "android");
  assert.equal(g.price, "¥7.00");
  assert.equal(g.offerToken, "coin-token");
  google.discountOffers[0].rentalDetailsAndroid = { rentalPeriod: "P1D" };
  assert.equal(presentProduct(credits, google, "android").purchasable, false);
});
test("Apple intro terms include qualifying condition, duration and post-offer full renewal price", () => {
  const intro = {
    type: "introductory",
    period: { unit: "week", value: 1 },
    periodCount: 1,
    paymentMode: "free-trial",
    displayPrice: "US$0.00",
    price: 0,
  };
  const result = presentProduct(
    subscription,
    apple({ subscriptionOffers: [intro] }),
    "ios",
  );
  assert.equal(result.purchasable, true);
  assert.match(result.intro, /如符合/);
  assert.match(result.intro, /1 周/);
  assert.match(result.intro, /US\$9.90/);
  assert.equal(
    presentProduct(
      subscription,
      apple({ subscriptionOffers: [{ ...intro, period: null }] }),
      "ios",
    ).purchasable,
    false,
  );
});
test("Apple commitment installment plans cannot be presented as cancellable monthly subscriptions", () => {
  const monthly = {
    billingPlanType: "monthly",
    billingDisplayPrice: "US$9.90",
    billingPeriod: { unit: "month", value: 1 },
    commitmentInfo: {
      period: { unit: "year", value: 1 },
      displayPrice: "US$118.80",
      price: 118.8,
    },
  };
  assert.equal(
    presentProduct(subscription, apple({ pricingTermsIOS: [monthly] }), "ios")
      .purchasable,
    false,
  );
  const upfront = {
    ...monthly,
    billingPlanType: "up-front",
    billingDisplayPrice: "US$118.80",
    billingPeriod: { unit: "year", value: 1 },
  };
  const result = presentProduct(
    subscription,
    apple({ pricingTermsIOS: [monthly, upfront] }),
    "ios",
  );
  assert.equal(result.price, "US$118.80");
  assert.equal(result.period, "1 年");
  assert.equal(result.billingPlanType, "up-front");
});
