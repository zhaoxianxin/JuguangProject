import React, {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { AppState, Platform } from "react-native";
import type * as IAP from "expo-iap";
import { api, post, currentSession } from "../api";
import { retryShareRewards } from "../sharing/rewards";
import { useSession } from "../session";
import { presentProduct, type CatalogProduct } from "./product-presentation";
export type { CatalogProduct } from "./product-presentation";

export type Wallet = {
  balance: number;
  accountToken: string;
  isMember: boolean;
  memberExpiresAt: string | null;
};
export type StoreItem = IAP.ProductOrSubscription;
type Billing = {
  wallet: Wallet | null;
  products: CatalogProduct[];
  items: StoreItem[];
  catalogLoading: boolean;
  catalogError: string;
  storeLoading: boolean;
  storeError: string;
  reloadProducts: () => Promise<void>;
  busy: boolean;
  message: string;
  refresh: () => Promise<void>;
  buy: (p: CatalogProduct) => Promise<void>;
  restore: () => Promise<void>;
  manage: () => Promise<void>;
};
const Context = createContext<Billing>({
  wallet: null,
  products: [],
  items: [],
  catalogLoading: true,
  catalogError: "",
  storeLoading: false,
  storeError: "",
  reloadProducts: async () => {},
  busy: false,
  message: "",
  refresh: async () => {},
  buy: async () => {},
  restore: async () => {},
  manage: async () => {},
});
export const useBilling = () => useContext(Context);
let connection: Promise<typeof IAP> | null = null;
async function connect() {
  if (!connection)
    connection = import("expo-iap")
      .then(async (m) => {
        const ready = await m.initConnection();
        if (!ready) throw new Error("系统商店连接不可用，请检查商店账号后重试");
        return m;
      })
      .catch((e) => {
        connection = null;
        throw e;
      });
  return connection;
}
const platform = Platform.OS === "ios" ? "APPLE" : "GOOGLE";
export function BillingProvider({ children }: { children: React.ReactNode }) {
  const { session, ready } = useSession();
  const [wallet, setWallet] = useState<Wallet | null>(null),
    [products, setProducts] = useState<CatalogProduct[]>([]),
    [items, setItems] = useState<StoreItem[]>([]),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [catalogLoading, setCatalogLoading] = useState(true),
    [catalogError, setCatalogError] = useState("");
  const [storeLoading, setStoreLoading] = useState(false),
    [storeError, setStoreError] = useState("");
  const catalogFlight = useRef<Promise<void> | null>(null);
  const mounted = useRef(true),
    processing = useRef(new Map<string, Promise<void>>()),
    purchasing = useRef(false);
  const owner = useRef(session?.user.id);
  owner.current = session?.user.id;
  const refresh = useCallback(async () => {
    const uid = currentSession()?.user.id;
    if (!uid) return;
    const w = await api<Wallet>("/me/wallet");
    if (mounted.current && owner.current === uid) setWallet(w);
  }, []);
  const reloadProducts = useCallback((): Promise<void> => {
    if (catalogFlight.current) return catalogFlight.current;
    const work = (async () => {
      setCatalogLoading(true);
      setCatalogError("");
      setStoreError("");
      let list: CatalogProduct[];
      try {
        list = await api<CatalogProduct[]>(
          "/store/products?platform=" + platform + "&previewCredits=true",
        );
        if (!Array.isArray(list)) throw new Error("商品目录暂不可用");
        if (!mounted.current) return;
        setProducts(list);
        setItems([]);
      } catch (e) {
        if (mounted.current) setCatalogError("商品暂时加载失败，请重试");
        return;
      } finally {
        if (mounted.current) setCatalogLoading(false);
      }
      if (Platform.OS === "web" || !list.some((p) => p.available)) return;
      setStoreLoading(true);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const nativeWork = (async () => {
          const m = await connect();
          const queries = (["SUBSCRIPTION", "CREDITS"] as const).map(
            async (kind) => {
              const skus = list
                .filter(
                  (x) =>
                    x.kind === kind &&
                    x.available &&
                    !x.preview &&
                    !!x.storeProductId,
                )
                .map((x) => x.storeProductId);
              return skus.length
                ? ((await m.fetchProducts({
                    skus,
                    type: kind === "SUBSCRIPTION" ? "subs" : "in-app",
                  })) ?? [])
                : [];
            },
          );
          const results = await Promise.allSettled(queries);
          const found: StoreItem[] = [],
            failed = results.some((x) => x.status === "rejected");
          for (const result of results)
            if (result.status === "fulfilled") found.push(...result.value);
          return { found, failed };
        })();
        const { found, failed } = await Promise.race([
          nativeWork,
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("Store timeout")), 15000);
          }),
        ]);
        if (mounted.current) {
          setItems(found);
          if (failed) setStoreError("部分商店价格暂未获取，请刷新重试");
        }
      } catch (e) {
        if (mounted.current)
          setStoreError("暂时无法连接系统商店，商品仍可浏览，请稍后重试");
      } finally {
        if (timer) clearTimeout(timer);
        if (mounted.current) setStoreLoading(false);
      }
    })().finally(() => {
      if (catalogFlight.current === work) catalogFlight.current = null;
    });
    catalogFlight.current = work;
    return work;
  }, []);
  useEffect(() => {
    if (ready) void reloadProducts();
  }, [ready, reloadProducts]);
  const complete = async (p: IAP.Purchase) => {
    if (p.purchaseState !== "purchased") {
      setBusy(false);
      purchasing.current = false;
      setMessage("付款尚在处理中，商店确认后将自动到账");
      return;
    }
    const uid = currentSession()?.user.id;
    if (!uid) return;
    const key =
      uid +
      ":" +
      platform +
      ":" +
      (Platform.OS === "ios" ? p.id : p.purchaseToken || p.id);
    const active = processing.current.get(key);
    if (active) return active;
    const run = (async () => {
      try {
        if (!p.purchaseToken)
          throw new Error("商店未返回购买凭证，请稍后恢复购买");
        const result = await post<{ wallet: Wallet; kind: string }>(
          "/store/purchases/verify",
          { platform, productId: p.productId, proof: p.purchaseToken },
        );
        // Google acknowledgement/consumption happens on the server, including retry after app exit.
        if (Platform.OS === "ios") {
          const m = await connect();
          await m.finishTransaction({
            purchase: p,
            isConsumable: result.kind === "CREDITS",
          });
        }
        if (mounted.current && owner.current === uid) {
          setWallet(result.wallet);
          setMessage("购买已核验，权益已到账");
        }
      } catch (e) {
        if (mounted.current && owner.current === uid)
          setMessage(
            (e as Error).message + "；可点击“恢复购买”重试，不会重复发放或扣款",
          );
        throw e;
      } finally {
        if (mounted.current) {
          setBusy(false);
          purchasing.current = false;
        }
      }
    })().finally(() => processing.current.delete(key));
    processing.current.set(key, run);
    return run;
  };
  const restore = async () => {
    if (!currentSession()) throw new Error("请先登录");
    if (Platform.OS === "web") throw new Error("请在苹果或安卓 App 中恢复购买");
    const m = await connect();
    setBusy(true);
    setMessage("正在恢复购买…");
    try {
      if (Platform.OS === "ios") await m.syncIOS();
      const pending = await m.getAvailablePurchases();
      const all =
        Platform.OS === "ios"
          ? [...pending, ...(await m.getPendingTransactionsIOS())]
          : pending;
      const unique = new Map(
        all.map((x) => [
          Platform.OS === "ios" ? x.id : x.purchaseToken || x.id,
          x,
        ]),
      );
      await Promise.all([...unique.values()].map(complete));
      await refresh();
      setMessage("恢复购买完成，已同步当前会员和积分");
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let alive = true;
    let stop: () => void = () => {};
    setWallet(null);
    setMessage("");
    if (!ready || !session) return;
    void refresh().catch((e) => {
      if (alive) setMessage(e.message);
    });
    if (Platform.OS === "web") return;
    const reconcile = () =>
      void retryShareRewards(session.user.id)
        .then((changed) => {
          if (changed && alive) return refresh();
        })
        .catch(() => {});
    reconcile();
    void (async () => {
      // Register listeners before opening the native billing connection to receive unfinished transactions.
      const m = await import("expo-iap");
      if (!alive) return;
      const success = m.purchaseUpdatedListener((p) => {
        if (alive) void complete(p).catch(() => {});
      });
      const failure = m.purchaseErrorListener((e) => {
        if (alive) {
          setBusy(false);
          purchasing.current = false;
          setMessage(e.code === "user-cancelled" ? "已取消购买" : e.message);
        }
      });
      stop = () => {
        success.remove();
        failure.remove();
      };
      await connect();
      if (!alive) return;
      // Native unfinished purchases are retained until server verification succeeds.
      const pending = await m.getAvailablePurchases();
      for (const p of pending) {
        if (!alive) break;
        await complete(p).catch(() => {});
      }
      if (Platform.OS === "ios")
        for (const p of await m.getPendingTransactionsIOS()) {
          if (!alive) break;
          await complete(p).catch(() => {});
        }
    })().catch((e) => {
      if (alive) setMessage("商店连接未就绪：" + e.message);
    });
    let previous = AppState.currentState;
    const foreground = AppState.addEventListener("change", (state) => {
      const resumed = previous === "background" && state === "active";
      if (state !== "inactive") previous = state;
      if (resumed && alive) {
        reconcile();
        if (!purchasing.current) void reloadProducts();
        void refresh().catch(() => {});
        void connect()
          .then((m) => m.getAvailablePurchases())
          .then((ps) => Promise.all(ps.map(complete)))
          .catch(() => {});
      }
    });
    return () => {
      alive = false;
      stop();
      foreground.remove();
    };
  }, [ready, session?.user.id, reloadProducts]);
  async function buy(product: CatalogProduct) {
    if (purchasing.current) return;
    if (Platform.OS === "web") throw new Error("请使用苹果或安卓 App 购买");
    if (!wallet || !session) throw new Error("请先登录并加载钱包");
    if (catalogLoading || storeLoading || catalogError)
      throw new Error("请等待商品和商店价格加载完成");
    const current = products.find(
      (x) =>
        x.id === product.id &&
        x.storeProductId === product.storeProductId &&
        x.kind === product.kind,
    );
    if (!current) throw new Error("商品已更新，请刷新后重试");
    const item = items.find((x) => x.id === current.storeProductId);
    const quote = presentProduct(
      current,
      item,
      Platform.OS === "ios" ? "ios" : "android",
    );
    if (!quote.purchasable || !item)
      throw new Error(quote.reason || "此商品暂不可购买");
    if (product.kind === "SUBSCRIPTION" && wallet.isMember)
      throw new Error("会员已生效，可在订阅管理中查看续费");
    const m = await connect();
    purchasing.current = true;
    setBusy(true);
    setMessage("请在系统商店确认购买");
    try {
      const apple = {
        sku: item.id,
        appAccountToken: wallet.accountToken,
        andDangerouslyFinishTransactionAutomatically: false,
      };
      if (product.kind === "SUBSCRIPTION") {
        await m.requestPurchase({
          type: "subs",
          request: {
            apple: { ...apple, billingPlanType: quote.billingPlanType },
            google: {
              skus: [item.id],
              obfuscatedAccountId: wallet.accountToken,
              subscriptionOffers: quote.offerToken
                ? [{ sku: item.id, offerToken: quote.offerToken }]
                : [],
            },
          },
        });
      } else
        await m.requestPurchase({
          type: "in-app",
          request: {
            apple,
            google: {
              skus: [item.id],
              obfuscatedAccountId: wallet.accountToken,
              offerToken: quote.offerToken,
            },
          },
        });
    } catch (e) {
      purchasing.current = false;
      setBusy(false);
      throw e;
    }
  }
  async function manage() {
    const m = await connect();
    await m.deepLinkToSubscriptions(
      Platform.OS === "android"
        ? { packageNameAndroid: "com.juguang.drama.app" }
        : undefined,
    );
  }
  return (
    <Context.Provider
      value={{
        wallet,
        products,
        items,
        catalogLoading,
        catalogError,
        storeLoading,
        storeError,
        reloadProducts,
        busy,
        message,
        refresh,
        buy,
        restore,
        manage,
      }}
    >
      {children}
    </Context.Provider>
  );
}
