const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  ts = require("typescript");
const helpers = require("../.local/billing-core/product-presentation.js");
const source = ts.transpileModule(
  fs.readFileSync("apps/mobile/src/commerce/BillingProvider.tsx", "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
  },
).outputText;
const product = {
  id: "1",
  name: "后台月度会员",
  kind: "SUBSCRIPTION",
  credits: 0,
  referencePriceUsd: 9.9,
  storeProductId: "vip",
  basePlanId: "monthly",
  available: true,
};
const tick = () => new Promise((resolve) => setImmediate(resolve));
function harness({
  platform = "ios",
  loggedIn = false,
  failStore = false,
  failCatalog = false,
  catalog = [product],
  creditItems = [],
} = {}) {
  const slots = [],
    effects = [],
    calls = [];
  let cursor = 0,
    value;
  let catalogFails = failCatalog;
  let onAppState = () => {};
  const session = loggedIn ? { user: { id: "5" } } : null;
  const wallet = {
    balance: 100,
    accountToken: "wallet-uuid",
    isMember: false,
    memberExpiresAt: null,
  };
  const item = {
    id: "vip",
    platform: "android",
    type: "subs",
    displayPrice: "FREE",
    subscriptionOffers: [
      {
        id: "trial",
        basePlanIdAndroid: "monthly",
        offerTokenAndroid: "trial-token",
        pricingPhasesAndroid: {
          pricingPhaseList: [
            {
              recurrenceMode: 2,
              priceAmountMicros: "0",
              billingPeriod: "P1W",
              formattedPrice: "FREE",
            },
            {
              recurrenceMode: 1,
              priceAmountMicros: "9900000",
              billingPeriod: "P1M",
              formattedPrice: "US$9.90",
            },
          ],
        },
      },
      {
        id: "base",
        basePlanIdAndroid: "monthly",
        offerTokenAndroid: "base-token",
        pricingPhasesAndroid: {
          pricingPhaseList: [
            {
              recurrenceMode: 1,
              priceAmountMicros: "9900000",
              billingPeriod: "P1M",
              formattedPrice: "US$9.90",
            },
          ],
        },
      },
    ],
  };
  const react = {
    createContext: () => ({ Provider: "provider" }),
    useContext: () => null,
    useRef: (x) => {
      const n = cursor++;
      return slots[n] ?? (slots[n] = { current: x });
    },
    useState: (x) => {
      const n = cursor++;
      if (!slots[n]) slots[n] = { state: x };
      return [
        slots[n].state,
        (v) => {
          slots[n].state = typeof v === "function" ? v(slots[n].state) : v;
        },
      ];
    },
    useCallback: (fn, deps) => {
      const n = cursor++;
      if (!slots[n] || deps.some((d, i) => slots[n].deps[i] !== d))
        slots[n] = { fn, deps };
      return slots[n].fn;
    },
    useEffect: (fn, deps) => {
      const n = cursor++;
      if (!slots[n] || deps?.some((d, i) => slots[n].deps?.[i] !== d)) {
        const previous = slots[n];
        slots[n] = { deps };
        effects.push(() => {
          previous?.cleanup?.();
          slots[n].cleanup = fn();
        });
      }
    },
    createElement: (type, props) => {
      if (type === "provider") value = props.value;
      return null;
    },
  };
  const iap = {
    initConnection: async () => {
      calls.push("connect");
      if (failStore) throw Error("store offline");
      return true;
    },
    fetchProducts: async (q) =>
      q.type === "subs"
        ? [item]
        : creditItems.filter((item) => q.skus.includes(item.id)),
    purchaseUpdatedListener: () => ({ remove() {} }),
    purchaseErrorListener: () => ({ remove() {} }),
    getAvailablePurchases: async () => [],
    getPendingTransactionsIOS: async () => [],
    requestPurchase: async (q) => {
      calls.push(q);
    },
    finishTransaction: async () => {},
  };
  const api = async (path) => {
    calls.push(path);
    if (path.startsWith("/store/products")) {
      if (catalogFails) throw Error("offline");
      return catalog;
    }
    return { ...wallet };
  };
  const context = {
    module: { exports: {} },
    exports: {},
    console,
    setTimeout,
    clearTimeout,
    Promise,
    require: (name) =>
      name === "react"
        ? react
        : name === "react-native"
          ? {
              Platform: { OS: platform },
              AppState: {
                currentState: "active",
                addEventListener: (name, listener) => {
                  if (name === "change") onAppState = listener;
                  return { remove() {} };
                },
              },
            }
          : name === "../sharing/rewards"
            ? { retryShareRewards: async () => false }
            : name === "../session"
              ? { useSession: () => ({ session, ready: true }) }
              : name === "../api"
                ? {
                    api,
                    post: async () => ({ wallet }),
                    currentSession: () => session,
                  }
                : name === "expo-iap"
                  ? iap
                  : name === "./product-presentation"
                    ? helpers
                    : (() => {
                        throw Error("unexpected module " + name);
                      })(),
  };
  context.exports = context.module.exports;
  vm.runInNewContext(source, context);
  const render = () => {
    cursor = 0;
    context.module.exports.BillingProvider({ children: null });
    return value;
  };
  const mount = async () => {
    render();
    while (effects.length) effects.shift()();
    await value.reloadProducts();
    await tick();
    return render();
  };
  return {
    mount,
    render,
    calls,
    session,
    product,
    changeState: (state) => onAppState(state),
    wallet,
    recover: () => {
      catalogFails = false;
    },
  };
}
test("published backend catalog remains visible when native store initialization fails, before login", async () => {
  const h = harness({ failStore: true });
  const view = await h.mount();
  assert.equal(view.products.length, 1);
  assert.equal(view.products[0].name, product.name);
  assert.equal(view.catalogError, "");
  assert.ok(view.storeError);
  assert.equal(view.catalogLoading, false);
  assert.equal(view.storeLoading, false);
  assert.ok(
    h.calls.findIndex(
      (x) => typeof x === "string" && x.startsWith("/store/products"),
    ) < h.calls.indexOf("connect"),
  );
});
test("web and anonymous users can browse backend products without opening native billing", async () => {
  const h = harness({ platform: "web" });
  const view = await h.mount();
  assert.equal(view.products.length, 1);
  assert.ok(!h.calls.includes("connect"));
  assert.ok(!h.calls.includes("/me/wallet"));
});
test("a failed backend catalog read stops loading and can be explicitly retried", async () => {
  const h = harness({ platform: "web", failCatalog: true });
  let view = await h.mount();
  assert.ok(view.catalogError);
  assert.equal(view.catalogLoading, false);
  h.recover();
  await view.reloadProducts();
  view = h.render();
  assert.equal(view.catalogError, "");
  assert.equal(view.products.length, 1);
});
test("Android checkout uses the exact standard offer whose price is displayed", async () => {
  const h = harness({ platform: "android", loggedIn: true });
  const view = await h.mount();
  assert.equal(view.wallet.balance, 100);
  await view.buy(h.product);
  const request = h.calls.find(
    (x) => typeof x === "object" && x.type === "subs",
  );
  assert.equal(
    request.request.google.subscriptionOffers[0].offerToken,
    "base-token",
  );
  assert.equal(request.request.google.obfuscatedAccountId, "wallet-uuid");
});

for (const platform of ["ios", "android"])
  test(
    platform +
      " credit purchase uses only the selected SKU and never a preview",
    async () => {
      const catalog = [100, 300, 500, 1000].map((credits, i) => ({
        ...product,
        id: String(i + 2),
        kind: "CREDITS",
        credits,
        storeProductId: "tier_" + credits,
        preview: i === 3,
      }));
      const creditItems = catalog.map((p) => ({
        id: p.storeProductId,
        platform,
        type: "in-app",
        typeIOS: "consumable",
        displayPrice: "$" + p.credits / 100,
      }));
      const h = harness({ platform, loggedIn: true, catalog, creditItems });
      const view = await h.mount();
      assert.equal(view.items.length, 3);
      await assert.rejects(view.buy(catalog[3]), /预览/);
      await view.buy(catalog[2]);
      const requests = h.calls.filter((x) => typeof x === "object");
      assert.equal(requests.length, 1);
      assert.equal(requests[0].type, "in-app");
      assert.equal(
        platform === "ios"
          ? requests[0].request.apple.sku
          : requests[0].request.google.skus[0],
        "tier_500",
      );
    },
  );

test("returning to the app reloads reviewer-adjusted credits and VIP status from the server", async () => {
  const h = harness({ loggedIn: true });
  const initial = await h.mount();
  assert.equal(initial.wallet.balance, 100);
  assert.equal(initial.wallet.isMember, false);
  h.changeState("background");
  Object.assign(h.wallet, {
    balance: 125,
    isMember: true,
    memberExpiresAt: "2030-01-01T00:00:00Z",
  });
  assert.equal(h.render().wallet.balance, 100);
  h.changeState("active");
  await tick();
  const refreshed = h.render();
  assert.equal(refreshed.wallet.balance, 125);
  assert.equal(refreshed.wallet.isMember, true);
  assert.equal(refreshed.wallet.memberExpiresAt, h.wallet.memberExpiresAt);
});
