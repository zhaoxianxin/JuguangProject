import type { ProductOrSubscription, SubscriptionOffer } from "expo-iap";

export type CatalogProduct = {
  id: string;
  name: string;
  kind: "SUBSCRIPTION" | "CREDITS";
  credits: number;
  referencePriceUsd: number;
  storeProductId: string;
  basePlanId: string | null;
  available: boolean;
  preview?: boolean;
};
export type StorePlatform = "ios" | "android" | "web";
export type ProductPresentation = {
  price: string | null;
  period: string | null;
  intro: string | null;
  offerToken?: string;
  billingPlanType?: "up-front";
  purchasable: boolean;
  reason: string;
};
const units: Record<string, string> = {
  day: "天",
  week: "周",
  month: "个月",
  year: "年",
};
function periodText(unit: string | null | undefined, value: number) {
  return unit && units[unit] && Number.isSafeInteger(value) && value > 0
    ? `${value} ${units[unit]}`
    : null;
}
function googlePeriod(value: string) {
  const match = /^P([1-9]\d*)([DWMY])$/.exec(value);
  return match
    ? periodText(
        (
          { D: "day", W: "week", M: "month", Y: "year" } as Record<
            string,
            string
          >
        )[match[2]],
        Number(match[1]),
      )
    : null;
}
function appleIntro(
  offers: SubscriptionOffer[] | null | undefined,
  renewal: string,
) {
  const offer = offers?.find((x) => x.type === "introductory");
  if (!offer) return null;
  const period = periodText(offer.period?.unit, offer.period?.value ?? 0);
  const count = offer.periodCount;
  if (
    !period ||
    !count ||
    !Number.isSafeInteger(count) ||
    count <= 0 ||
    !offer.displayPrice
  )
    return undefined;
  if (offer.paymentMode === "free-trial")
    return `如符合首购优惠：免费试用 ${count} 期，每期 ${period}；之后${renewal}。首购资格由 App Store 确认。`;
  if (offer.paymentMode === "pay-as-you-go")
    return `如符合首购优惠：前 ${count} 期每期 ${period}、${offer.displayPrice}；之后${renewal}。首购资格由 App Store 确认。`;
  if (offer.paymentMode === "pay-up-front")
    return `如符合首购优惠：前 ${count} 期（每期 ${period}）共 ${offer.displayPrice}；之后${renewal}。首购资格由 App Store 确认。`;
  return undefined;
}

/** The UI and purchase request must choose the exact same native price/offer. */
export function presentProduct(
  product: CatalogProduct,
  item: ProductOrSubscription | undefined,
  platform: StorePlatform,
): ProductPresentation {
  const unavailable = (reason: string): ProductPresentation => ({
    price: null,
    period: null,
    intro: null,
    purchasable: false,
    reason,
  });
  if (product.preview) return unavailable("本地预览，商品尚未启用");
  if (platform === "web") return unavailable("请在 iOS 或 Android App 内购买");
  if (!item || item.id !== product.storeProductId || item.platform !== platform)
    return unavailable("暂未获取商店价格，请刷新后重试");
  if (item.type !== (product.kind === "SUBSCRIPTION" ? "subs" : "in-app"))
    return unavailable("此商品暂不可购买");
  let price = item.displayPrice,
    period: string | null = null,
    intro: string | null | undefined = null;
  let offerToken: string | undefined, billingPlanType: "up-front" | undefined;
  if (
    item.platform === "android" &&
    item.productStatusAndroid &&
    item.productStatusAndroid !== "ok"
  )
    return unavailable("此商品暂未在当前商店提供");
  if (product.kind === "CREDITS") {
    if (item.platform === "ios" && item.typeIOS !== "consumable")
      return unavailable("此积分商品暂不可购买");
    if (
      item.platform === "android" &&
      item.type === "in-app" &&
      item.discountOffers?.length
    ) {
      const offer = item.discountOffers.find(
        (x) =>
          x.offerTokenAndroid &&
          !x.rentalDetailsAndroid &&
          !x.preorderDetailsAndroid &&
          !x.validTimeWindowAndroid &&
          !x.limitedQuantityInfoAndroid &&
          !x.percentageDiscountAndroid &&
          !x.discountAmountMicrosAndroid,
      );
      if (!offer) return unavailable("此积分商品暂不可购买");
      price = offer.displayPrice;
      offerToken = offer.offerTokenAndroid!;
    }
  } else if (item.type === "subs" && item.platform === "android") {
    const offer = item.subscriptionOffers.find((x) => {
      const phases = x.pricingPhasesAndroid?.pricingPhaseList;
      return (
        x.basePlanIdAndroid === product.basePlanId &&
        x.offerTokenAndroid &&
        !x.installmentPlanDetailsAndroid &&
        phases?.length === 1 &&
        phases[0].recurrenceMode === 1 &&
        Number(phases[0].priceAmountMicros) > 0 &&
        googlePeriod(phases[0].billingPeriod)
      );
    });
    if (!offer) return unavailable("当前暂无可购买的标准续费方案");
    const phase = offer.pricingPhasesAndroid!.pricingPhaseList[0];
    price = phase.formattedPrice;
    period = googlePeriod(phase.billingPeriod);
    offerToken = offer.offerTokenAndroid!;
  } else if (item.type === "subs" && item.platform === "ios") {
    if (item.typeIOS !== "auto-renewable-subscription")
      return unavailable("此订阅方案暂不可购买");
    period = periodText(
      item.subscriptionPeriodUnitIOS,
      Number(item.subscriptionPeriodNumberIOS),
    );
    let offers = item.subscriptionOffers;
    if (item.pricingTermsIOS?.length) {
      const terms = item.pricingTermsIOS.find(
        (x) =>
          x.billingPlanType === "up-front" &&
          x.billingPeriod.unit === x.commitmentInfo.period.unit &&
          x.billingPeriod.value === x.commitmentInfo.period.value,
      );
      if (!terms) return unavailable("此订阅方案暂不可购买");
      price = terms.billingDisplayPrice;
      period = periodText(terms.billingPeriod.unit, terms.billingPeriod.value);
      billingPlanType = "up-front";
      offers = terms.subscriptionOffers;
    }
    if (!period) return unavailable("暂未获取完整的订阅周期，请稍后重试");
    intro = appleIntro(offers, `每 ${period} 按 ${price} 自动续费`);
    if (
      intro === undefined ||
      (!offers?.some((x) => x.type === "introductory") &&
        item.introductoryPriceIOS)
    )
      return unavailable("此方案的优惠信息暂不可用，请稍后重试");
  }
  if (!price?.trim() || (product.kind === "SUBSCRIPTION" && !period))
    return unavailable("商店价格暂不可用，请稍后重试");
  return {
    price,
    period,
    intro: intro ?? null,
    offerToken,
    billingPlanType,
    purchasable: product.available,
    reason: product.available ? "" : "此商品暂不可购买，请稍后再试",
  };
}
