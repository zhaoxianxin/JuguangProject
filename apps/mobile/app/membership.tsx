import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "../src/ui";
import { useSession } from "../src/session";
import { useBilling } from "../src/commerce/BillingProvider";
import {
  presentProduct,
  type CatalogProduct,
} from "../src/commerce/product-presentation";
import CreditPicker from "../src/commerce/CreditPicker";
import LegalDocument from "../src/startup/LegalDocument";

type Tab = "SUBSCRIPTION" | "CREDITS";
const storePlatform =
  Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web";
const storeName =
  Platform.OS === "ios"
    ? "App Store"
    : Platform.OS === "android"
      ? "Google Play"
      : "系统商店";

function Action({
  title,
  onPress,
  disabled,
  secondary = false,
  loading = false,
  label,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
  loading?: boolean;
  label?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      accessibilityState={{ disabled: !!disabled, busy: loading }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        secondary && styles.actionSecondary,
        disabled && styles.actionDisabled,
        pressed && !disabled && { opacity: 0.8 },
      ]}
    >
      {loading && (
        <ActivityIndicator
          size="small"
          color={secondary ? colors.accent : "#20182B"}
        />
      )}
      <Text
        style={[
          styles.actionText,
          secondary && { color: colors.text },
          disabled && { color: "#9B96A6" },
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}
function Benefit({
  mark,
  title,
  description,
}: {
  mark: string;
  title: string;
  description: string;
}) {
  return (
    <View style={styles.benefit}>
      <View style={styles.benefitIcon}>
        <Text accessible={false} style={{ color: colors.accent, fontSize: 17 }}>
          {mark}
        </Text>
      </View>
      <View style={{ flex: 1, gap: 5 }}>
        <Text style={styles.bodyStrong}>{title}</Text>
        <Text style={styles.caption}>{description}</Text>
      </View>
    </View>
  );
}
export default function Membership() {
  const { session } = useSession(),
    billing = useBilling(),
    insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>("SUBSCRIPTION"),
    [selectedId, setSelectedId] = useState<string | null>(null),
    [error, setError] = useState(""),
    [document, setDocument] = useState<string | null>(null),
    [actionBusy, setActionBusy] = useState(false);
  const pageScroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const tabsTop = React.useRef(0);
  useFocusEffect(
    useCallback(() => {
      void billing.reloadProducts();
      void billing.refresh().catch(() => {});
    }, [billing.reloadProducts, billing.refresh]),
  );
  async function run(work: () => Promise<void>) {
    if (actionBusy || billing.busy) return;
    setError("");
    setActionBusy(true);
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setActionBusy(false);
    }
  }
  const subscriptions = billing.products.filter(
      (p) => p.kind === "SUBSCRIPTION",
    ),
    credits = billing.products
      .filter((p) => p.kind === "CREDITS")
      .sort((a, b) => a.credits - b.credits);
  const options = credits.map((product) => ({
    product,
    quote: presentProduct(
      product,
      billing.items.find((x) => x.id === product.storeProductId),
      storePlatform,
    ),
  }));
  const selectedIndex = Math.max(
    0,
    credits.findIndex((p) => p.id === selectedId),
  );
  const selected = options[selectedIndex];
  React.useEffect(() => {
    if (
      selectedId &&
      !billing.catalogLoading &&
      !billing.products.some((p) => p.kind === "CREDITS" && p.id === selectedId)
    )
      setSelectedId(null);
  }, [selectedId, billing.products, billing.catalogLoading]);
  const products = tab === "SUBSCRIPTION" ? subscriptions : credits;
  const busy = billing.busy || actionBusy;
  const member = billing.wallet?.isMember;
  const expiry = billing.wallet?.memberExpiresAt
    ? new Date(billing.wallet.memberExpiresAt).toLocaleDateString()
    : null;

  function checkout(
    p: CatalogProduct,
    quote: ReturnType<typeof presentProduct>,
  ) {
    const subscription = p.kind === "SUBSCRIPTION";
    const active = subscription && member;
    const disabled =
      busy ||
      !!p.preview ||
      !!active ||
      billing.catalogLoading ||
      !!billing.catalogError ||
      storePlatform === "web" ||
      (!!session &&
        (!quote.purchasable || !billing.wallet || billing.storeLoading));
    const title = p.preview
      ? "仅供预览"
      : active
        ? "会员已生效"
        : storePlatform === "web"
          ? "请在 App 内购买"
          : !session
            ? subscription
              ? "登录后订阅"
              : "登录后购买"
            : billing.storeLoading
              ? "正在获取商店价格…"
              : !quote.purchasable
                ? "暂不可购买"
                : subscription
                  ? "订阅会员"
                  : `购买 ${p.credits.toLocaleString()} 积分 · ${quote.price}`;
    const reason =
      quote.reason || (billing.storeLoading ? "正在获取商店价格…" : "");
    return (
      <View style={{ marginTop: "auto", gap: 10 }}>
        {!quote.purchasable && !active && (
          <Text style={styles.availability}>
            {!p.preview && billing.storeLoading ? "正在获取商店价格…" : reason}
          </Text>
        )}
        <Action
          title={title}
          disabled={disabled}
          loading={billing.busy}
          label={
            quote.price
              ? `${title}，${p.name}，${quote.price}${subscription ? `，每 ${quote.period} 自动续费` : "，一次性购买"}`
              : title
          }
          onPress={() => {
            if (!session) {
              router.push("/login");
              return;
            }
            void run(() => billing.buy(p));
          }}
        />
      </View>
    );
  }
  function subscriptionCard(p: CatalogProduct) {
    const quote = presentProduct(
      p,
      billing.items.find((x) => x.id === p.storeProductId),
      storePlatform,
    );
    const reference = Number(p.referencePriceUsd);
    return (
      <View
        key={p.id}
        testID={"store-product-" + p.id}
        style={[styles.productCard, styles.subscriptionCard]}
      >
        <View style={styles.cardTop}>
          <Text style={styles.productName}>{p.name}</Text>
          <View style={styles.renewBadge}>
            <Text style={styles.renewBadgeText}>自动续费</Text>
          </View>
        </View>
        <Text style={styles.productBenefit}>有效期内畅看全部收费剧集</Text>
        <View style={styles.priceBlock}>
          {quote.price ? (
            <>
              <Text style={styles.price}>
                {quote.price}
                <Text style={styles.pricePeriod}>{` / ${quote.period}`}</Text>
              </Text>
              <Text
                style={styles.caption}
              >{`每 ${quote.period} 收取 ${quote.price}`}</Text>
            </>
          ) : (
            <>
              <Text style={styles.referenceLabel}>参考价格 · 非商店结算价</Text>
              <Text style={styles.referencePrice}>
                {Number.isFinite(reference) && reference > 0
                  ? `USD ${reference.toFixed(2)}`
                  : "价格待获取"}
              </Text>
              <Text style={styles.caption}>
                订阅周期及结算价格以商店方案为准
              </Text>
            </>
          )}
        </View>
        <View style={styles.purchaseTerms}>
          <Text style={styles.termsText}>
            {quote.price
              ? `订阅后将每 ${quote.period} 按 ${quote.price} 自动续费，除非取消。`
              : "此商品为自动续费订阅，完整价格与周期加载后方可购买。"}
            请在本期结束前通过{storeName}取消自动续费。
          </Text>
          {!!quote.intro && <Text style={styles.termsText}>{quote.intro}</Text>}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 18 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="查看订阅条款"
              onPress={() => setDocument("user-agreement")}
              style={styles.legalLink}
            >
              <Text style={styles.legalText}>服务条款</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="查看订阅隐私政策"
              onPress={() => setDocument("privacy-policy")}
              style={styles.legalLink}
            >
              <Text style={styles.legalText}>隐私政策</Text>
            </Pressable>
          </View>
        </View>
        {checkout(p, quote)}
      </View>
    );
  }
  return (
    <View style={styles.screen}>
      <ScrollView
        testID="membership-scroll"
        ref={pageScroll}
        contentContainerStyle={{
          alignItems: "center",
          paddingBottom: insets.bottom + 28,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.content} testID="membership-content">
          <View style={styles.hero}>
            <View
              pointerEvents="none"
              accessible={false}
              style={styles.heroOrbit}
            />
            <View
              pointerEvents="none"
              accessible={false}
              style={styles.heroOrbitInner}
            />
            <View style={styles.heroTop}>
              <Text style={styles.eyebrow}>JUGUANG CLUB</Text>
              <View style={styles.statusBadge}>
                <Text style={styles.statusText}>
                  {!session
                    ? "游客"
                    : !billing.wallet
                      ? "权益同步中"
                      : member
                        ? "会员生效中"
                        : "未开通会员"}
                </Text>
              </View>
            </View>
            <Text style={styles.heroTitle}>
              {member ? "每个故事，都能继续。" : "好故事，完整看。"}
            </Text>
            <Text style={styles.heroSubtitle}>
              {member && expiry
                ? `会员有效期至 ${expiry}`
                : "订阅畅看全集，也可用积分按集解锁。"}
            </Text>
            <View style={styles.heroBottom}>
              <Text style={styles.heroHint}>
                免费剧集可直接观看，订阅并非使用 App 的必选项。
              </Text>
            </View>
          </View>
          <View style={styles.walletRow}>
            <View style={styles.walletInfo}>
              {session ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="积分明细"
                  hitSlop={8}
                  onPress={() => router.push("/credits")}
                >
                  <Text style={styles.linkText}>积分明细 ›</Text>
                </Pressable>
              ) : (
                <Text style={styles.caption}>我的积分</Text>
              )}
              <View
                style={{ flexDirection: "row", alignItems: "baseline", gap: 7 }}
              >
                <Text style={styles.walletNumber}>
                  {billing.wallet?.balance.toLocaleString() ?? "—"}
                </Text>
                <Text style={styles.caption}>积分</Text>
              </View>
            </View>
            {session ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="刷新权益"
                disabled={busy}
                onPress={() => void run(billing.refresh)}
                style={styles.smallLink}
              >
                <Text style={styles.linkText}>刷新权益 ↻</Text>
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="登录查看积分"
                onPress={() => router.push("/login")}
                style={styles.smallLink}
              >
                <Text style={styles.linkText}>登录查看 ›</Text>
              </Pressable>
            )}
          </View>
          {!session && (
            <Text style={styles.welcomeNote}>
              首次注册登录赠 100 积分，同一账号仅赠送一次。
            </Text>
          )}
          <View style={styles.quickServices}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="恢复购买"
              disabled={busy || storePlatform === "web"}
              onPress={() => {
                if (!session) {
                  router.push("/login");
                  return;
                }
                void run(billing.restore);
              }}
              style={styles.quickService}
            >
              <Text
                style={[
                  styles.quickText,
                  (busy || storePlatform === "web") && styles.quickDisabled,
                ]}
              >
                恢复购买
              </Text>
            </Pressable>
            <Text accessible={false} style={{ color: "#4F485B" }}>
              ·
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="管理 / 取消订阅"
              disabled={busy || storePlatform === "web"}
              onPress={() => void run(billing.manage)}
              style={styles.quickService}
            >
              <Text
                style={[
                  styles.quickText,
                  (busy || storePlatform === "web") && styles.quickDisabled,
                ]}
              >
                管理 / 取消订阅
              </Text>
            </Pressable>
          </View>
          <View
            style={styles.tabs}
            onLayout={(e) => {
              tabsTop.current = e.nativeEvent.layout.y;
            }}
            accessibilityRole="tablist"
          >
            {(
              [
                ["SUBSCRIPTION", "会员订阅", subscriptions.length],
                ["CREDITS", "积分购买", credits.length],
              ] as const
            ).map(([key, title, count]) => (
              <Pressable
                key={key}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === key }}
                onPress={() => {
                  if (key === "CREDITS" && tab !== key && tabsTop.current > 0) {
                    pageScroll.current?.scrollTo({
                      y: Math.max(0, tabsTop.current - 12),
                      animated: true,
                    });
                  }
                  setTab(key);
                  setError("");
                }}
                style={[styles.tab, tab === key && styles.tabSelected]}
              >
                <Text
                  style={[
                    styles.tabText,
                    tab === key && styles.tabTextSelected,
                  ]}
                >
                  {title}
                  {count ? ` · ${count}` : ""}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.sectionHeading}>
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={styles.sectionTitle}>
                {tab === "SUBSCRIPTION" ? "选一份持续的精彩" : "选择积分档位"}
              </Text>
              <Text style={styles.caption}>
                {tab === "SUBSCRIPTION"
                  ? "会员订阅 · 按商店周期自动续费"
                  : "一次性购买 · 不自动续费"}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="刷新商品"
              disabled={billing.catalogLoading || billing.storeLoading || busy}
              onPress={() => void billing.reloadProducts()}
              style={styles.refresh}
            >
              <Text style={styles.linkText}>刷新</Text>
            </Pressable>
          </View>
          {billing.catalogLoading && !billing.products.length ? (
            <View style={styles.empty}>
              <ActivityIndicator color={colors.accent} />
              <Text style={styles.caption}>正在加载商品…</Text>
            </View>
          ) : billing.catalogError ? (
            <View style={styles.notice} accessibilityRole="alert">
              <Text style={styles.noticeText}>{billing.catalogError}</Text>
              <Action
                title="重新加载商品"
                secondary
                onPress={() => void billing.reloadProducts()}
                disabled={billing.catalogLoading || busy}
              />
            </View>
          ) : null}
          {!billing.catalogLoading &&
            !billing.catalogError &&
            !products.length && (
              <View style={styles.empty}>
                <Text accessible={false} style={styles.emptyMark}>
                  ◇
                </Text>
                <Text style={styles.bodyStrong}>
                  {tab === "SUBSCRIPTION"
                    ? "暂无可订阅的会员方案"
                    : "暂无可购买的积分商品"}
                </Text>
                <Text style={[styles.caption, { textAlign: "center" }]}>
                  商品上架后会在这里展示，你可以继续浏览和观看免费内容。
                </Text>
                <Action
                  title="刷新商品"
                  secondary
                  onPress={() => void billing.reloadProducts()}
                  disabled={busy}
                />
              </View>
            )}
          {!!billing.storeError && !billing.catalogError && (
            <View style={styles.storeNotice}>
              <Text style={styles.noticeText}>{billing.storeError}</Text>
            </View>
          )}
          {tab === "SUBSCRIPTION" ? (
            <View style={styles.subscriptionList}>
              {subscriptions.map(subscriptionCard)}
            </View>
          ) : selected ? (
            <>
              <CreditPicker
                options={options}
                index={selectedIndex}
                busy={busy}
                onSelect={(p) => {
                  setSelectedId(p.id);
                  setError("");
                }}
              />
              <View
                style={styles.creditSummary}
                testID="credit-summary"
                accessibilityLiveRegion="polite"
              >
                <View style={styles.summaryRow}>
                  <Text style={styles.bodyStrong}>
                    已选 {selected.product.credits.toLocaleString()} 积分
                  </Text>
                  {!!selected.quote.price && (
                    <Text style={styles.total}>{selected.quote.price}</Text>
                  )}
                </View>
                {selected.product.name.replace(/[ ,，]/g, "") !==
                  String(selected.product.credits) + "积分" && (
                  <Text style={styles.caption}>{selected.product.name}</Text>
                )}
                <Text style={styles.caption}>
                  购买后一次性到账，不包含会员权益。
                  {!selected.quote.price
                    ? "卡片价格为参考价，非商店结算价。"
                    : ""}
                </Text>
                {checkout(selected.product, selected.quote)}
              </View>
            </>
          ) : null}
          {tab === "SUBSCRIPTION" ? (
            <View style={styles.benefits}>
              <Benefit
                mark="▷"
                title="收费剧集，会员畅看"
                description="会员有效期内观看收费剧集，无需逐集消耗积分。"
              />
              <Benefit
                mark="✦"
                title="弹幕与电视投屏"
                description="VIP 可发送文字弹幕，审核通过后随剧情出现。支持在兼容的电视浏览器输入投屏码观看当前一集。"
              />
              <Benefit
                mark="↻"
                title="跨设备同步权益"
                description="登录同一剧光账号，即可同步已核验的会员权益。"
              />
              <Benefit
                mark="◇"
                title="也可以按集解锁"
                description="不订阅会员也能用积分兑换收费剧集，解锁记录随账号保存。"
              />
            </View>
          ) : (
            <View style={styles.creditExplanation}>
              <Text style={styles.bodyStrong}>积分怎么用？</Text>
              <Text style={styles.detailText}>
                收费剧集按页面标注的积分数兑换，解锁后可在当前账号重复观看。会员有效期内观看收费剧集无需额外积分。
              </Text>
              <Text style={styles.detailText}>
                积分为本应用内虚拟权益，不支持提现；已消耗商品不会因恢复购买重复发放。未到账交易可通过上方“恢复购买”入口重新核验。
              </Text>
            </View>
          )}
          {!!(error || billing.message) && (
            <View style={styles.notice} accessibilityRole="alert">
              <Text style={styles.noticeText}>{error || billing.message}</Text>
            </View>
          )}
          <View style={styles.serviceCard}>
            <Text style={styles.bodyStrong}>购买与订阅服务</Text>
            <Text style={styles.caption}>
              通过{storeName}
              安全结算。可使用上方“恢复购买”同步已购买的权益，不会再次收款；“管理
              / 取消订阅”可前往系统商店处理续费。
            </Text>
          </View>
          <Text style={styles.footerText}>
            订阅和积分分别购买，互不自动转换。扣款、自动续费、取消与退款按对应商店规则处理；退款后相应权益会收回。内容仍受版权期限、地区与上下架状态限制。
          </Text>
          <View style={styles.legalLinks}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setDocument("user-agreement")}
              style={styles.legalLink}
            >
              <Text style={styles.legalText}>用户协议（服务条款）</Text>
            </Pressable>
            <Text accessible={false} style={styles.footerText}>
              ·
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setDocument("privacy-policy")}
              style={styles.legalLink}
            >
              <Text style={styles.legalText}>隐私政策</Text>
            </Pressable>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="继续浏览免费内容"
            style={styles.browse}
            onPress={() =>
              router.canGoBack() ? router.back() : router.replace("/")
            }
          >
            <Text style={styles.browseText}>继续浏览免费内容 →</Text>
          </Pressable>
        </View>
      </ScrollView>
      <LegalDocument id={document} onClose={() => setDocument(null)} />
    </View>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: {
    width: "100%",
    maxWidth: 600,
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  hero: {
    backgroundColor: "#251F32",
    borderWidth: 1,
    borderColor: "#40344F",
    borderRadius: 24,
    padding: 23,
    overflow: "hidden",
  },
  heroOrbit: {
    position: "absolute",
    width: 245,
    height: 245,
    borderRadius: 125,
    borderWidth: 1,
    borderColor: "#59416F",
    right: -104,
    top: 8,
    transform: [{ rotate: "-22deg" }],
  },
  heroOrbitInner: {
    position: "absolute",
    width: 165,
    height: 165,
    borderRadius: 84,
    backgroundColor: "#342840",
    right: -60,
    top: 45,
    opacity: 0.55,
  },
  heroTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 2.4,
    color: "#CEB6EB",
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: "#3A3048",
  },
  statusText: { fontSize: 11, fontWeight: "600", color: "#E1CFEE" },
  heroTitle: {
    color: "#FAF6FF",
    fontSize: 29,
    lineHeight: 40,
    fontWeight: "700",
    marginTop: 24,
    letterSpacing: 0.5,
  },
  heroSubtitle: {
    color: "#C2B4CF",
    fontSize: 13,
    lineHeight: 22,
    marginTop: 8,
  },
  heroBottom: {
    borderTopWidth: 1,
    borderTopColor: "#483A55",
    paddingTop: 16,
    marginTop: 21,
  },
  heroHint: { color: "#BCB0C7", fontSize: 12, lineHeight: 20 },
  walletRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#1A1B23",
    borderRadius: 18,
    paddingHorizontal: 20,
    paddingVertical: 17,
    marginTop: 14,
    borderWidth: 1,
    borderColor: colors.line,
  },
  walletInfo: { gap: 6 },
  walletNumber: {
    color: colors.text,
    fontSize: 28,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  smallLink: { minHeight: 44, justifyContent: "center", paddingLeft: 15 },
  linkText: { color: colors.accent, fontSize: 13, fontWeight: "600" },
  welcomeNote: {
    fontSize: 12,
    lineHeight: 20,
    color: "#B2A4C1",
    paddingHorizontal: 4,
    marginTop: 11,
  },
  quickServices: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    marginTop: 8,
  },
  quickService: {
    minHeight: 44,
    paddingHorizontal: 6,
    justifyContent: "center",
  },
  quickText: { fontSize: 12, color: "#C4B0DF" },
  quickDisabled: { color: "#A5A0B1" },
  tabs: {
    flexDirection: "row",
    padding: 5,
    backgroundColor: "#202129",
    borderRadius: 16,
    marginTop: 5,
    gap: 5,
  },
  tab: {
    flex: 1,
    paddingVertical: 13,
    paddingHorizontal: 8,
    borderRadius: 12,
    alignItems: "center",
  },
  tabSelected: { backgroundColor: "#D4BFEF" },
  tabText: { color: "#AAACBA", fontWeight: "600", fontSize: 14 },
  tabTextSelected: { color: "#261D32", fontWeight: "700" },
  sectionHeading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    marginTop: 26,
    marginBottom: 17,
  },
  sectionTitle: {
    fontSize: 19,
    lineHeight: 28,
    fontWeight: "700",
    color: colors.text,
  },
  refresh: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  productCard: { borderWidth: 1, borderRadius: 20, padding: 19, gap: 13 },
  subscriptionCard: { backgroundColor: "#221D2C", borderColor: "#6D537E" },
  creditSummary: {
    backgroundColor: "#201D2A",
    borderRadius: 18,
    padding: 18,
    gap: 10,
    marginTop: 4,
    borderColor: "#393245",
    borderWidth: 1,
  },
  summaryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 6,
  },
  total: { color: "#E7CCFF", fontSize: 19, fontWeight: "700" },
  cardTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 8,
  },
  productName: {
    fontSize: 17,
    lineHeight: 25,
    fontWeight: "700",
    color: colors.text,
    flexShrink: 1,
  },
  renewBadge: {
    paddingVertical: 5,
    paddingHorizontal: 8,
    backgroundColor: "#3A2C49",
    borderRadius: 7,
  },
  renewBadgeText: { fontSize: 11, fontWeight: "600", color: "#DCC3F2" },
  productBenefit: { fontSize: 13, lineHeight: 21, color: "#B7B1C2" },
  priceBlock: { gap: 7, marginVertical: 3 },
  price: {
    color: "#F2E6FF",
    fontSize: 32,
    lineHeight: 43,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  pricePeriod: { fontSize: 13, fontWeight: "500", color: "#B9ABC8" },
  referenceLabel: { fontSize: 11, lineHeight: 18, color: "#B3ACBF" },
  referencePrice: {
    fontSize: 24,
    lineHeight: 34,
    fontWeight: "600",
    color: "#C4BBD1",
  },
  purchaseTerms: {
    padding: 13,
    backgroundColor: "#18151F",
    borderRadius: 12,
    gap: 9,
  },
  termsText: { fontSize: 12, lineHeight: 21, color: "#C8BED2" },
  availability: { fontSize: 12, lineHeight: 19, color: "#ABA3B5" },
  subscriptionList: { gap: 16 },
  action: {
    minHeight: 48,
    backgroundColor: "#CFB6ED",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  actionSecondary: {
    backgroundColor: "#292832",
    borderWidth: 1,
    borderColor: "#413A4D",
  },
  actionDisabled: { backgroundColor: "#302B38", borderColor: "#3A3442" },
  actionText: {
    fontSize: 14,
    lineHeight: 21,
    fontWeight: "700",
    textAlign: "center",
    color: "#21172C",
    flexShrink: 1,
  },
  benefits: {
    gap: 20,
    padding: 21,
    marginTop: 18,
    borderRadius: 19,
    backgroundColor: "#18191F",
  },
  benefit: { flexDirection: "row", alignItems: "center", gap: 14 },
  benefitIcon: {
    height: 36,
    width: 36,
    borderRadius: 11,
    backgroundColor: "#2C2537",
    alignItems: "center",
    justifyContent: "center",
  },
  bodyStrong: {
    fontSize: 14,
    lineHeight: 22,
    fontWeight: "600",
    color: colors.text,
  },
  caption: { fontSize: 12, lineHeight: 20, color: "#AAA7B5" },
  creditExplanation: {
    gap: 10,
    backgroundColor: "#191A21",
    padding: 20,
    borderRadius: 18,
    marginTop: 18,
  },
  detailText: { fontSize: 13, lineHeight: 23, color: "#B5B0C0" },
  empty: {
    paddingVertical: 30,
    paddingHorizontal: 20,
    gap: 14,
    alignItems: "center",
    backgroundColor: "#1A1B22",
    borderRadius: 18,
  },
  emptyMark: { fontSize: 32, color: "#B39BCE" },
  notice: {
    backgroundColor: "#30251F",
    borderWidth: 1,
    borderColor: "#5B4436",
    padding: 16,
    borderRadius: 14,
    gap: 13,
    marginVertical: 12,
  },
  noticeText: { color: "#E4CCB9", fontSize: 13, lineHeight: 22 },
  storeNotice: {
    backgroundColor: "#24212B",
    padding: 14,
    borderRadius: 12,
    marginBottom: 14,
  },
  serviceCard: {
    marginTop: 24,
    padding: 18,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 15,
  },
  serviceActions: { gap: 10 },
  footerText: { fontSize: 12, lineHeight: 21, color: "#A5A0B1", marginTop: 17 },
  legalLinks: {
    flexDirection: "row",
    gap: 10,
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 12,
  },
  legalLink: { minHeight: 44, justifyContent: "center", paddingHorizontal: 3 },
  legalText: { fontSize: 12, color: "#C8B1E5" },
  browse: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
    marginTop: 3,
  },
  browseText: { fontSize: 13, color: "#BCB6C8" },
});
