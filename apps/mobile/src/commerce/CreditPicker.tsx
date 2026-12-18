import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Platform,
  Pressable,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ViewStyle,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import type {
  CatalogProduct,
  ProductPresentation,
} from "./product-presentation";

type Option = { product: CatalogProduct; quote: ProductPresentation };
const GAP = 3;
const PAGE_MARGIN = 20;
const FOCUS_SCALE = 1.07;
const web = Platform.OS === "web";
const webRail = web
  ? ({ scrollSnapType: "x mandatory" } as ViewStyle)
  : undefined;
const webCard = web ? ({ scrollSnapAlign: "center" } as ViewStyle) : undefined;

function reference(p: CatalogProduct) {
  const price = Number(p.referencePriceUsd);
  return Number.isFinite(price) && price > 0
    ? "USD " + price.toFixed(2)
    : "价格待获取";
}

export default function CreditPicker({
  options,
  index,
  onSelect,
  busy,
}: {
  options: Option[];
  index: number;
  onSelect: (p: CatalogProduct) => void;
  busy: boolean;
}) {
  const scroll = useRef<React.ComponentRef<typeof Animated.ScrollView>>(null);
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const [scrollX] = useState(() => new Animated.Value(0));
  const offset = useRef(0);
  const many = options.length > 1;
  const preferredWidth = Math.min(
    Math.floor(width * 0.88),
    Math.max(
      Math.round(140 * fontScale),
      Math.min(190, Math.round(width * 0.365)),
    ),
  );
  // Allow for the enlarged border, never a half-screen spacer at either end.
  const edge =
    PAGE_MARGIN + Math.ceil((preferredWidth * (FOCUS_SCALE - 1)) / 2);
  const count = options.length;
  const maxOffset = Math.max(
    0,
    2 * edge + count * preferredWidth + (count - 1) * GAP - width,
  );
  const scrollable = many && width > 0 && maxOffset > 0;
  const gap = scrollable ? GAP : 10;
  const inset = !many ? 0 : scrollable ? edge : PAGE_MARGIN;
  const cardWidth = !width
    ? 155
    : scrollable
      ? preferredWidth
      : (width - 2 * inset - (count - 1) * gap) / count;
  const step = cardWidth + gap;
  const offsets = React.useMemo(
    () =>
      Array.from({ length: count }, (_, i) =>
        Math.max(
          0,
          Math.min(maxOffset, inset + i * step + (cardWidth - width) / 2),
        ),
      ),
    [count, maxOffset, inset, step, cardWidth, width],
  );
  const target = scrollable ? offsets[index] : 0;
  const lastWidth = useRef(0);
  const center = React.useCallback((x: number, animated: boolean) => {
    if (Math.abs(offset.current - x) > 0.75)
      scroll.current?.scrollTo({ x, animated });
  }, []);
  useEffect(() => {
    if (!width) return;
    center(target, lastWidth.current === width);
    lastWidth.current = width;
  }, [width, target, options[index].product.id, center]);
  const onScroll = React.useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
        useNativeDriver: !web,
        listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
          offset.current = e.nativeEvent.contentOffset.x;
        },
      }),
    [scrollX],
  );
  function choose(i: number) {
    if (busy || !options[i]) return;
    if (i === index) center(target, true);
    onSelect(options[i].product);
  }
  return (
    <View>
      <Animated.ScrollView
        horizontal
        ref={scroll}
        testID="credit-carousel"
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        showsHorizontalScrollIndicator={false}
        directionalLockEnabled
        decelerationRate="fast"
        nestedScrollEnabled
        onScroll={onScroll}
        scrollEventThrottle={16}
        scrollEnabled={scrollable}
        snapToOffsets={scrollable ? offsets : undefined}
        bounces={false}
        contentContainerStyle={{
          gap,
          paddingHorizontal: inset,
          paddingVertical: many ? Math.ceil(11 * fontScale) : 0,
        }}
        keyboardShouldPersistTaps="handled"
        style={[
          { flexGrow: 0, marginHorizontal: many ? -PAGE_MARGIN : 0 },
          scrollable && webRail,
        ]}
      >
        {options.map(({ product: p, quote }, i) => {
          const active = i === index;
          const price = quote.price ?? reference(p);
          const amount = p.credits.toLocaleString();
          // Edge cards reach full size at their real scroll limit.
          const focus = offsets[i];
          const inputRange = [
            offsets[i - 1] < focus ? offsets[i - 1] : focus - step,
            focus,
            offsets[i + 1] > focus ? offsets[i + 1] : focus + step,
          ];
          const scale = scrollX.interpolate({
            inputRange,
            outputRange: [0.84, FOCUS_SCALE, 0.84],
            extrapolate: "clamp",
          });
          const opacity = scrollX.interpolate({
            inputRange,
            outputRange: [0.8, 1, 0.8],
            extrapolate: "clamp",
          });
          return (
            <Animated.View
              key={p.id}
              style={[
                { width: cardWidth },
                scrollable && webCard,
                scrollable
                  ? { transform: [{ scale }], opacity }
                  : !active && { opacity: 0.8 },
              ]}
            >
              <Pressable
                testID={"store-product-" + p.id}
                accessibilityRole="radio"
                aria-checked={active}
                accessibilityState={{ checked: active, disabled: busy }}
                accessibilityLabel={
                  amount +
                  " 积分，" +
                  (quote.price ? "" : "参考价 ") +
                  price +
                  (p.preview ? "，仅预览" : "")
                }
                disabled={busy}
                onPress={() => choose(i)}
                style={({ pressed }) => [
                  s.card,
                  { flexGrow: 1 },
                  active && s.selected,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <View style={s.top}>
                  <View style={[s.coin, active && s.coinBright]}>
                    <View style={s.diamond} />
                  </View>
                  <View style={[s.check, active && s.checked]}>
                    {active && (
                      <Text accessible={false} style={s.tick}>
                        ✓
                      </Text>
                    )}
                  </View>
                </View>
                <View style={s.amountRow}>
                  <Text
                    style={[s.amount, active && s.highlight]}
                    adjustsFontSizeToFit
                    numberOfLines={1}
                  >
                    {amount}
                  </Text>
                  <Text style={s.unit}>积分</Text>
                </View>
                <View
                  style={[s.divider, active && { backgroundColor: "#554264" }]}
                />
                <Text style={s.note}>
                  {p.preview
                    ? "参考价 · 预览"
                    : quote.price
                      ? "一次性购买"
                      : "参考价格"}
                </Text>
                <Text style={s.price}>{price}</Text>
              </Pressable>
            </Animated.View>
          );
        })}
      </Animated.ScrollView>
      {many && (
        <View style={s.controls}>
          <Text style={s.hint}>
            {scrollable ? "左右滑动，点选档位" : "点选积分档位"}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="上一档"
            disabled={busy || index === 0}
            style={s.arrow}
            onPress={() => choose(index - 1)}
          >
            <Text style={[s.arrowText, index === 0 && s.dim]}>‹</Text>
          </Pressable>
          <Text style={s.count}>
            {index + 1} / {options.length}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="下一档"
            disabled={busy || index === options.length - 1}
            style={s.arrow}
            onPress={() => choose(index + 1)}
          >
            <Text style={[s.arrowText, index === options.length - 1 && s.dim]}>
              ›
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    borderWidth: 1.5,
    borderColor: "#383542",
    backgroundColor: "#1D1D26",
    borderRadius: 18,
    paddingVertical: 16,
    paddingHorizontal: 14,
  },
  selected: { backgroundColor: "#30243F", borderColor: "#D6B5FF" },
  top: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  coin: {
    width: 25,
    height: 25,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: "#53432F",
    borderWidth: 1.5,
    borderColor: "#D8AE6C",
  },
  coinBright: { backgroundColor: "#795731", borderColor: "#FFDB94" },
  diamond: {
    width: 9,
    height: 9,
    transform: [{ rotate: "45deg" }],
    backgroundColor: "#FFDC96",
    borderRadius: 2,
  },
  check: {
    height: 19,
    width: 19,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#71697D",
    alignItems: "center",
    justifyContent: "center",
  },
  checked: { backgroundColor: "#DAC1F6", borderColor: "#DAC1F6" },
  tick: { color: "#281838", fontWeight: "800", fontSize: 13, lineHeight: 16 },
  amountRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 5,
    marginTop: 14,
  },
  amount: {
    fontSize: 27,
    lineHeight: 38,
    fontWeight: "700",
    color: "#F7F3FB",
    fontVariant: ["tabular-nums"],
    flexShrink: 1,
  },
  highlight: { color: "#E7CCFF" },
  unit: { fontSize: 12, color: "#D2C4DC" },
  divider: { height: 1, backgroundColor: "#36323F", marginVertical: 12 },
  note: { color: "#BCB1C8", fontSize: 11, lineHeight: 17 },
  price: {
    color: "#F7F1FF",
    fontSize: 17,
    lineHeight: 24,
    fontWeight: "600",
    marginTop: 3,
  },
  controls: { flexDirection: "row", alignItems: "center", minHeight: 48 },
  hint: { flex: 1, fontSize: 12, color: "#AAA5B8" },
  arrow: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  arrowText: { fontSize: 26, lineHeight: 32, color: "#E3CAFD" },
  count: {
    fontVariant: ["tabular-nums"],
    fontWeight: "600",
    fontSize: 12,
    color: "#D8C3F0",
  },
  dim: { color: "#64616E" },
});
