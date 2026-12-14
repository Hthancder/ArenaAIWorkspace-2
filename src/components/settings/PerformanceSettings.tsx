// Settings › Performance & Battery
//  • this phone: model, chip, memory, screen — read from the system (iOS) / the browser (web)
//  • live: the real frame rate, CPU, memory, heat and battery, measured while the page is open,
//    and a 5-second smoothness test
//  • load: every effect that costs frame time or battery, how much, when, and its switch
//  • one tap: Battery saver / Balanced / Best looks, or "Optimise for this phone" (with Undo)
//  • automatic saver: turns the heaviest effects down during Low Power Mode, heat or low battery
//    — laid over your settings, nothing is lost
//  • an on-screen meter

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Switch, Text, View } from 'react-native';
import { DEFAULT_PREFERENCES, HolySicPreferences } from '../../constants/preferences';
import { useHolySic } from '../../context/HolySicContext';
import { deviceProfile, DeviceProfile, DeviceTier } from '../../services/perf/device';
import {
  benchmark,
  PerfSnapshot,
  usePerfHistory,
  usePerfSnapshot,
} from '../../services/perf/monitor';
import {
  appliesNow,
  changesOf,
  costOf,
  currentOption,
  FEATURES,
  GROUPS,
  lighterOf,
  optionsOf,
  PerfChange,
  PerfFeature,
  PerfProfileId,
  PerfRes,
  PerfWhen,
  profilePatch,
  saverPatch,
  scoreOf,
  valueOf,
} from '../../services/perf/catalog';
import { pauseSaver, SaverReason } from '../../services/perf/saver';
import { LYRICS_EFFECTS } from '../player/LyricsView';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const GOOD = '#34D399';
const WARN = '#FBBF24';
const BAD = '#F87171';

const RES: Record<PerfRes, { vi: string; en: string; icon: IconName; tint: string }> = {
  gpu: { vi: 'GPU', en: 'GPU', icon: 'layers-outline', tint: '#A78BFA' },
  cpu: { vi: 'CPU', en: 'CPU', icon: 'hardware-chip-outline', tint: '#60A5FA' },
  battery: { vi: 'Pin', en: 'Battery', icon: 'battery-half-outline', tint: '#34D399' },
  data: { vi: 'Dữ liệu', en: 'Data', icon: 'cloud-download-outline', tint: '#22D3EE' },
  sensor: { vi: 'Cảm biến', en: 'Sensor', icon: 'compass-outline', tint: '#F472B6' },
  ram: { vi: 'RAM', en: 'RAM', icon: 'server-outline', tint: '#FB923C' },
};

const WHEN: Record<PerfWhen, [string, string]> = {
  always: ['Mọi lúc', 'Always'],
  tabs: ['Ở các tab', 'In the tabs'],
  player: ['Trong trình phát', 'In the player'],
  lyrics: ['Khi xem lời', 'With lyrics'],
  video: ['Khi có MV', 'With a video'],
  background: ['Khi rời app', 'Outside the app'],
};

const TIER: Record<DeviceTier, { vi: string; en: string; tint: string; icon: IconName }> = {
  high: { vi: 'Máy mạnh', en: 'Powerful', tint: GOOD, icon: 'rocket' },
  mid: { vi: 'Tầm trung', en: 'Mid-range', tint: WARN, icon: 'speedometer' },
  low: { vi: 'Máy nhẹ', en: 'Lightweight', tint: '#FB923C', icon: 'leaf' },
};

const THERMAL: Record<string, { vi: string; en: string; tint: string }> = {
  nominal: { vi: 'Mát', en: 'Cool', tint: GOOD },
  fair: { vi: 'Ấm', en: 'Warm', tint: WARN },
  serious: { vi: 'Nóng', en: 'Hot', tint: '#FB923C' },
  critical: { vi: 'Rất nóng', en: 'Very hot', tint: BAD },
  unknown: { vi: '—', en: '—', tint: '' },
};

const PROFILES: {
  id: PerfProfileId;
  vi: string;
  en: string;
  icon: IconName;
  tint: string;
  descVi: string;
  descEn: string;
}[] = [
  {
    id: 'battery',
    vi: 'Tiết kiệm',
    en: 'Battery',
    icon: 'leaf',
    tint: GOOD,
    descVi: 'Giữ giao diện, tắt phần chạy liên tục',
    descEn: 'Keeps the look, stops what runs all the time',
  },
  {
    id: 'balanced',
    vi: 'Cân bằng',
    en: 'Balanced',
    icon: 'options',
    tint: '#60A5FA',
    descVi: 'Đẹp nhất mà máy này vẫn mượt',
    descEn: 'As beautiful as this phone stays smooth',
  },
  {
    id: 'max',
    vi: 'Đẹp nhất',
    en: 'Best looks',
    icon: 'sparkles',
    tint: '#F472B6',
    descVi: 'Mọi hiệu ứng ở mức cao nhất',
    descEn: 'Every effect at its highest',
  },
];

const REASON: Record<SaverReason, [string, string]> = {
  lowPower: ['Chế độ nguồn điện thấp', 'Low Power Mode'],
  thermal: ['máy đang nóng', 'the phone is hot'],
  battery: ['pin yếu', 'low battery'],
};

function impactOf(cost: number, applies: boolean, vi: boolean) {
  if (!applies) return { label: vi ? 'Không dùng' : 'Not used', tint: UI.fg(0.4) };
  if (cost <= 0) return { label: vi ? 'Không tốn' : 'Free', tint: GOOD };
  if (cost <= 1) return { label: vi ? 'Nhẹ' : 'Light', tint: GOOD };
  if (cost <= 2.5) return { label: vi ? 'Vừa' : 'Medium', tint: WARN };
  return { label: vi ? 'Nặng' : 'Heavy', tint: BAD };
}

const levelTint = (score: number) =>
  score < 25 ? GOOD : score < 50 ? '#60A5FA' : score < 75 ? WARN : BAD;

/** the phone, read once */
function useDevice(): DeviceProfile | null {
  const [d, setD] = useState<DeviceProfile | null>(null);
  useEffect(() => {
    let alive = true;
    deviceProfile()
      .then((x) => alive && setD(x))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return d;
}

type Bench = Awaited<ReturnType<typeof benchmark>>;

/** one step lighter when the smoothness test said the phone struggles */
const tierFor = (tier: DeviceTier, bench: Bench | null): DeviceTier =>
  bench && bench.smooth >= 0 && bench.smooth < 0.9 ? (tier === 'high' ? 'mid' : 'low') : tier;

export const PerformanceSettings: React.FC<{ fontFamily?: string }> = ({ fontFamily }) => {
  const { prefs, updatePrefs, palette, haptic, showToast, perfSaver } = useHolySic();
  const vi = prefs.language === 'vi';
  const device = useDevice();
  const snap = usePerfSnapshot();
  const history = usePerfHistory();
  const [bench, setBench] = useState<Bench | null>(null);
  const [benchAt, setBenchAt] = useState(-1);
  const [pending, setPending] = useState<{
    title: string;
    patch: Partial<HolySicPreferences>;
  } | null>(null);
  const [openGroup, setOpenGroup] = useState<string | null>(null);

  const score = useMemo(() => scoreOf(prefs), [prefs]);
  const tier = device ? tierFor(device.tier, bench) : 'mid';

  const runBench = () => {
    if (benchAt >= 0) return;
    haptic('light');
    setBenchAt(0);
    benchmark(5, (f) => setBenchAt(f)).then((r) => {
      setBench(r);
      setBenchAt(-1);
      haptic('medium');
    });
  };

  const ask = (title: string, patch: Partial<HolySicPreferences>) => {
    haptic('selection');
    if (!changesOf(prefs, patch).length) {
      showToast(vi ? 'Đã đúng như vậy rồi' : 'Already set like that');
      return;
    }
    setPending({ title, patch });
  };
  const apply = (patch: Partial<HolySicPreferences>) => {
    const undo: Partial<HolySicPreferences> = {};
    changesOf(prefs, patch).forEach((c) => {
      (undo as any)[c.key] = prefs[c.key];
    });
    updatePrefs({ ...patch, perfUndo: undo });
    setPending(null);
    haptic('medium');
    showToast(vi ? 'Đã áp dụng — có thể hoàn tác' : 'Applied — you can undo it');
  };
  const undo = () => {
    if (!prefs.perfUndo) return;
    haptic('selection');
    updatePrefs({ ...prefs.perfUndo, perfUndo: null });
    showToast(vi ? 'Đã khôi phục như trước' : 'Restored');
  };
  const setFeature = (f: PerfFeature, value: unknown) => {
    haptic('selection');
    updatePrefs({ [f.key]: value } as Partial<HolySicPreferences>);
  };

  const heaviest = useMemo(
    () =>
      FEATURES.map((f) => ({ f, cost: costOf(f, prefs), lighter: lighterOf(f, prefs) }))
        .filter((x) => x.cost > 0 && x.lighter)
        .sort((a, b) => b.cost - a.cost)
        .slice(0, 3),
    [prefs]
  );

  // is the phone keeping up right now? (only from real measurements)
  const struggling =
    snap.thermal === 'serious' ||
    snap.thermal === 'critical' ||
    (bench != null && bench.smooth >= 0 && bench.smooth < 0.9);

  const autoPatch = profilePatch('balanced', tier, prefs);
  const matched = PROFILES.find((p) => !changesOf(prefs, profilePatch(p.id, tier, prefs)).length);

  return (
    <View>
      {/* ── this phone ── */}
      <Text style={[styles.groupTitle, { fontFamily }]}>{vi ? 'Máy của bạn' : 'Your phone'}</Text>
      <DeviceCard device={device} vi={vi} snap={snap} />

      {/* ── live ── */}
      <Text style={[styles.groupTitle, { fontFamily }]}>
        {vi ? 'Đo trực tiếp' : 'Live measurements'}
      </Text>
      <LiveCard
        vi={vi}
        snap={snap}
        history={history}
        maxFps={device?.maxFps || 60}
        native={device?.source === 'native'}
      />
      <View style={[styles.card, { marginTop: 10 }]}>
        <View style={styles.rowCenter}>
          <View style={[styles.icon, { backgroundColor: palette.accent + '26' }]}>
            <Ionicons name="stopwatch" size={17} color={palette.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>{vi ? 'Đo độ mượt' : 'Smoothness test'}</Text>
            <Text style={styles.small}>
              {vi
                ? '5 giây, với đúng những gì đang chạy — mở trình phát rồi quay lại đây để đo khi có hiệu ứng'
                : '5 seconds with what is running now — open the player and come back to measure with effects'}
            </Text>
          </View>
          <Tap
            onPress={runBench}
            disabled={benchAt >= 0}
            style={[styles.pill, { backgroundColor: palette.accent }]}
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Đo độ mượt' : 'Smoothness test'}
          >
            {benchAt >= 0 ? (
              <ActivityIndicator size="small" color={palette.onAccent} />
            ) : (
              <Text style={[styles.pillText, { color: palette.onAccent }]}>
                {bench ? (vi ? 'Đo lại' : 'Again') : vi ? 'Đo' : 'Start'}
              </Text>
            )}
          </Tap>
        </View>
        {benchAt >= 0 && (
          <View style={styles.track}>
            <View
              style={[
                styles.fill,
                { width: `${Math.round(benchAt * 100)}%`, backgroundColor: palette.accent },
              ]}
            />
          </View>
        )}
        {bench && benchAt < 0 && <BenchResult r={bench} vi={vi} maxFps={device?.maxFps || 60} />}
      </View>

      {/* ── load ── */}
      <Text style={[styles.groupTitle, { fontFamily }]}>
        {vi ? 'Mức tải hiệu ứng' : 'Effects load'}
      </Text>
      <View style={styles.card}>
        <View style={styles.rowCenter}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.bigNum, { color: levelTint(score.score) }]}>
              {score.score}
              <Text style={styles.bigUnit}> / 100</Text>
            </Text>
            <Text style={styles.rowTitle}>
              {
                {
                  light: vi ? 'Nhẹ nhàng' : 'Light',
                  balanced: vi ? 'Cân bằng' : 'Balanced',
                  heavy: vi ? 'Nặng' : 'Heavy',
                  max: vi ? 'Tối đa' : 'Maximum',
                }[score.level]
              }
              {matched ? ` · ${vi ? matched.vi : matched.en}` : ''}
            </Text>
          </View>
          {perfSaver.active && (
            <View style={[styles.badge, { backgroundColor: GOOD + '22' }]}>
              <Ionicons name="leaf" size={12} color={GOOD} />
              <Text style={[styles.badgeText, { color: GOOD }]}>
                {vi ? 'Đang tiết kiệm' : 'Saving'}
              </Text>
            </View>
          )}
        </View>
        <Meter value={score.score} tint={levelTint(score.score)} />
        <View style={styles.resGrid}>
          {(Object.keys(RES) as PerfRes[]).map((r) => (
            <View key={r} style={styles.resItem}>
              <View style={styles.rowCenter}>
                <Ionicons name={RES[r].icon} size={13} color={RES[r].tint} />
                <Text style={styles.resLabel}>{vi ? RES[r].vi : RES[r].en}</Text>
                <Text style={styles.resVal}>{score.res[r]}</Text>
              </View>
              <View style={styles.trackThin}>
                <View
                  style={[
                    styles.fill,
                    { width: `${Math.max(2, score.res[r])}%`, backgroundColor: RES[r].tint },
                  ]}
                />
              </View>
            </View>
          ))}
        </View>
        <Text style={styles.note}>
          {vi
            ? 'Điểm ước tính từ những gì mỗi hiệu ứng vẽ mỗi khung hình. Con số đo thật ở phần trên.'
            : 'An estimate from what each effect draws per frame. The real numbers are above.'}
        </Text>
      </View>

      {/* ── one tap ── */}
      <Text style={[styles.groupTitle, { fontFamily }]}>{vi ? 'Tối ưu một chạm' : 'One tap'}</Text>
      <Tap
        onPress={() => ask(vi ? 'Tối ưu cho máy này' : 'Optimise for this phone', autoPatch)}
        style={[styles.hero, { backgroundColor: palette.accent }]}
        accessibilityRole="button"
        accessibilityLabel={vi ? 'Tối ưu cho máy này' : 'Optimise for this phone'}
      >
        <Ionicons name="flash" size={22} color={palette.onAccent} />
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={[styles.heroTitle, { color: palette.onAccent }]}>
            {vi ? 'Tối ưu cho máy này' : 'Optimise for this phone'}
          </Text>
          <Text style={[styles.heroSub, { color: palette.onAccent }]}>
            {device
              ? (vi ? 'Theo ' : 'For ') +
                (device.chip ? `${device.name} · ${device.chip}` : device.name) +
                ` · ${vi ? TIER[tier].vi : TIER[tier].en}` +
                (bench && tier !== device.tier
                  ? vi
                    ? ' (theo kết quả đo)'
                    : ' (from the test)'
                  : '')
              : vi
                ? 'Đang đọc cấu hình…'
                : 'Reading the phone…'}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={palette.onAccent} />
      </Tap>
      <View style={styles.profiles}>
        {PROFILES.map((p) => {
          const patch = profilePatch(p.id, tier, prefs);
          const s = scoreOf({ ...prefs, ...patch }).score;
          const active = matched?.id === p.id;
          return (
            <Tap
              key={p.id}
              onPress={() => ask(vi ? p.vi : p.en, patch)}
              style={[
                styles.profile,
                active && { borderColor: p.tint, backgroundColor: p.tint + '18' },
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={vi ? p.vi : p.en}
            >
              <View style={[styles.icon, { backgroundColor: p.tint + '26', marginRight: 0 }]}>
                <Ionicons name={p.icon} size={17} color={p.tint} />
              </View>
              <Text style={styles.profileTitle} numberOfLines={1} adjustsFontSizeToFit>
                {vi ? p.vi : p.en}
              </Text>
              <Text style={styles.profileDesc} numberOfLines={3}>
                {vi ? p.descVi : p.descEn}
              </Text>
              <Text style={[styles.profileScore, { color: levelTint(s) }]}>
                {vi ? 'Tải ' : 'Load '}
                {s}
              </Text>
            </Tap>
          );
        })}
      </View>
      {pending && (
        <ChangeList
          vi={vi}
          title={pending.title}
          changes={changesOf(prefs, pending.patch)}
          accent={palette.accent}
          onAccent={palette.onAccent}
          before={score.score}
          after={scoreOf({ ...prefs, ...pending.patch }).score}
          onApply={() => apply(pending.patch)}
          onCancel={() => setPending(null)}
        />
      )}
      {prefs.perfUndo && Object.keys(prefs.perfUndo).length > 0 && !pending && (
        <Tap onPress={undo} style={styles.undo} feedback="opacity" accessibilityRole="button">
          <Ionicons name="arrow-undo" size={15} color={palette.accent} />
          <Text style={[styles.undoText, { color: palette.accent }]}>
            {vi
              ? `Hoàn tác lần tối ưu trước (${Object.keys(prefs.perfUndo).length} mục)`
              : `Undo the last optimisation (${Object.keys(prefs.perfUndo).length} settings)`}
          </Text>
        </Tap>
      )}

      {/* ── suggestions ── */}
      {heaviest.length > 0 && (
        <>
          <Text style={[styles.groupTitle, { fontFamily }]}>
            {struggling
              ? vi
                ? 'Gợi ý — máy đang vất vả'
                : 'Suggestions — the phone is struggling'
              : vi
                ? 'Nặng nhất lúc này'
                : 'Heaviest right now'}
          </Text>
          <View style={styles.card}>
            {heaviest.map(({ f, cost, lighter }, i) => {
              const imp = impactOf(cost, true, vi);
              return (
                <View key={f.id} style={[styles.rowCenter, i > 0 && styles.divider]}>
                  <View style={[styles.icon, { backgroundColor: imp.tint + '22' }]}>
                    <Ionicons name={f.icon as IconName} size={16} color={imp.tint} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {vi ? f.vi : f.en}
                    </Text>
                    <Text style={styles.small} numberOfLines={1}>
                      {optLabel(f, currentOption(f, prefs)?.value, vi)} →{' '}
                      {optLabel(f, lighter!.value, vi)}
                    </Text>
                  </View>
                  <Tap
                    onPress={() => setFeature(f, lighter!.value)}
                    style={[styles.pillSmall, { borderColor: palette.accent }]}
                    accessibilityRole="button"
                    accessibilityLabel={(vi ? 'Giảm ' : 'Lower ') + (vi ? f.vi : f.en)}
                  >
                    <Text style={[styles.pillSmallText, { color: palette.accent }]}>
                      {vi ? 'Giảm' : 'Lower'}
                    </Text>
                  </Tap>
                </View>
              );
            })}
          </View>
        </>
      )}

      {/* ── automatic saver ── */}
      <Text style={[styles.groupTitle, { fontFamily }]}>
        {vi ? 'Tự tiết kiệm' : 'Automatic saver'}
      </Text>
      <SaverCard vi={vi} />

      {/* ── every effect ── */}
      <Text style={[styles.groupTitle, { fontFamily }]}>
        {vi ? 'Từng hiệu ứng' : 'Every effect'}
      </Text>
      {GROUPS.map((g) => {
        const list = FEATURES.filter((f) => f.group === g.id);
        const total = list.reduce((a, f) => a + costOf(f, prefs), 0);
        const open = openGroup === g.id;
        const imp = impactOf(total / 1.6, true, vi);
        return (
          <View key={g.id} style={[styles.card, { marginBottom: 10, paddingVertical: 4 }]}>
            <Tap
              feedback="opacity"
              onPress={() => {
                haptic('selection');
                setOpenGroup(open ? null : g.id);
              }}
              style={[styles.rowCenter, { paddingVertical: 10 }]}
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              accessibilityLabel={vi ? g.vi : g.en}
            >
              <View style={[styles.icon, { backgroundColor: imp.tint + '22' }]}>
                <Ionicons name={g.icon as IconName} size={16} color={imp.tint} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{vi ? g.vi : g.en}</Text>
                <Text style={styles.small}>
                  {list.filter((f) => costOf(f, prefs) > 0).length}/{list.length}{' '}
                  {vi ? 'đang tốn tài nguyên' : 'using resources'}
                </Text>
              </View>
              <View style={[styles.badge, { backgroundColor: imp.tint + '22' }]}>
                <Text style={[styles.badgeText, { color: imp.tint }]}>
                  {total > 0 ? imp.label : vi ? 'Không tốn' : 'Free'}
                </Text>
              </View>
              <Ionicons
                name={open ? 'chevron-up' : 'chevron-down'}
                size={16}
                color={UI.fg(0.4)}
                style={{ marginLeft: 8 }}
              />
            </Tap>
            {open &&
              list.map((f) => (
                <FeatureRow
                  key={f.id}
                  f={f}
                  prefs={prefs}
                  vi={vi}
                  accent={palette.accent}
                  onAccent={palette.onAccent}
                  saved={
                    perfSaver.active &&
                    f.key in perfSaver.patch &&
                    perfSaver.patch[f.key] !== valueOf(f, prefs)
                  }
                  onChange={(v) => setFeature(f, v)}
                />
              ))}
          </View>
        );
      })}

      {/* ── tools ── */}
      <Text style={[styles.groupTitle, { fontFamily }]}>{vi ? 'Công cụ' : 'Tools'}</Text>
      <View style={styles.card}>
        <View style={styles.rowCenter}>
          <View style={[styles.icon, { backgroundColor: '#60A5FA26' }]}>
            <Ionicons name="analytics" size={16} color="#60A5FA" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>{vi ? 'Đồng hồ hiệu năng' : 'Performance meter'}</Text>
            <Text style={styles.small}>
              {vi
                ? 'Khung hình · CPU · bộ nhớ ở góc màn hình, trên mọi trang'
                : 'Frame rate · CPU · memory in a corner, on every screen'}
            </Text>
          </View>
          <Switch
            value={!!prefs.perfHud}
            onValueChange={(v) => {
              haptic('selection');
              updatePrefs({ perfHud: v });
            }}
            trackColor={{ true: palette.accent, false: UI.fg(0.16) }}
            accessibilityLabel={vi ? 'Đồng hồ hiệu năng' : 'Performance meter'}
          />
        </View>
        <Tap
          feedback="opacity"
          onPress={() => {
            const patch: Partial<HolySicPreferences> = {};
            FEATURES.forEach((f) => {
              (patch as any)[f.key] = DEFAULT_PREFERENCES[f.key];
            });
            (patch as any).motionTabLevel = DEFAULT_PREFERENCES.motionTabLevel;
            ask(vi ? 'Về mặc định' : 'Back to defaults', patch);
          }}
          style={[styles.rowCenter, styles.divider]}
          accessibilityRole="button"
        >
          <View style={[styles.icon, { backgroundColor: UI.fg(0.08) }]}>
            <Ionicons name="refresh" size={16} color={UI.fg(0.7)} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>
              {vi ? 'Đưa hiệu ứng về mặc định' : 'Effects back to defaults'}
            </Text>
            <Text style={styles.small}>
              {vi ? 'Xem trước thay đổi, có thể hoàn tác' : 'Preview first, can be undone'}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={UI.fg(0.32)} />
        </Tap>
      </View>

      {/* ── what HolySic does by itself ── */}
      <Text style={[styles.groupTitle, { fontFamily }]}>
        {vi ? 'Luôn tối ưu sẵn' : 'Always optimised'}
      </Text>
      <View style={styles.card}>
        {(vi
          ? [
              ['moon', 'Mọi hiệu ứng dừng hẳn khi app ở nền hoặc màn hình tắt'],
              ['eye-off', 'Hiệu ứng ngoài màn hình (trình phát đóng, tab ẩn) không chạy'],
              ['compass', 'Con quay chỉ bật khi thứ dùng nó đang hiện'],
              ['pulse', 'Ánh sáng, nền và thanh tab đọc nhạc 30 lần/giây — trông như 60'],
              ['list', 'Danh sách dài hiện dần, ảnh nhỏ tải theo lúc cuộn'],
            ]
          : [
              ['moon', 'Every effect stops in the background or with the screen off'],
              ['eye-off', 'Effects off screen (player closed, hidden tabs) do not run'],
              ['compass', 'The gyroscope runs only while what uses it is visible'],
              ['pulse', 'The glow, backdrop and tab bar read the music 30×/s — looks like 60'],
              ['list', 'Long lists appear progressively, thumbnails load as you scroll'],
            ]
        ).map(([icon, text], i) => (
          <View key={i} style={[styles.rowCenter, i > 0 && { marginTop: 10 }]}>
            <Ionicons name={icon as IconName} size={15} color={GOOD} style={{ width: 24 }} />
            <Text style={[styles.small, { flex: 1, marginTop: 0 }]}>{text}</Text>
          </View>
        ))}
      </View>
      <View style={{ height: 24 }} />
    </View>
  );
};

function optLabel(f: PerfFeature, v: unknown, vi: boolean): string {
  if (f.id === 'lyricsEffect') {
    const e = LYRICS_EFFECTS.find((x) => x.id === v);
    return e ? (vi ? e.vi : e.en) : String(v);
  }
  const o = optionsOf(f).find((x) => x.value === v);
  return o ? (vi ? o.vi : o.en) : String(v);
}

// ── pieces ──

const Meter: React.FC<{ value: number; tint: string }> = ({ value, tint }) => (
  <View style={styles.meter}>
    {[0, 1, 2, 3].map((i) => {
      const lo = i * 25;
      const part = Math.max(0, Math.min(1, (value - lo) / 25));
      return (
        <View key={i} style={styles.meterSeg}>
          <View style={[styles.fill, { width: `${part * 100}%`, backgroundColor: tint }]} />
        </View>
      );
    })}
  </View>
);

const Spec: React.FC<{ icon: IconName; label: string; value: string }> = ({
  icon,
  label,
  value,
}) => (
  <View style={styles.spec}>
    <Ionicons name={icon} size={14} color={UI.fg(0.5)} />
    <Text style={styles.specVal} numberOfLines={1}>
      {value}
    </Text>
    <Text style={styles.specLabel} numberOfLines={1}>
      {label}
    </Text>
  </View>
);

const DeviceCard: React.FC<{ device: DeviceProfile | null; vi: boolean; snap: PerfSnapshot }> = ({
  device,
  vi,
  snap,
}) => {
  if (!device)
    return (
      <View style={[styles.card, { alignItems: 'center', paddingVertical: 28 }]}>
        <ActivityIndicator color={UI.fg(0.5)} />
      </View>
    );
  const t = TIER[device.tier];
  return (
    <View style={styles.card}>
      <View style={styles.rowCenter}>
        <View style={[styles.deviceIcon, { backgroundColor: t.tint + '22' }]}>
          <Ionicons
            name={Platform.OS === 'web' ? 'laptop-outline' : 'phone-portrait-outline'}
            size={22}
            color={t.tint}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.deviceName} numberOfLines={1}>
            {device.name}
          </Text>
          <Text style={styles.small} numberOfLines={1}>
            {[device.chip, device.os].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <View style={[styles.badge, { backgroundColor: t.tint + '22' }]}>
          <Ionicons name={t.icon} size={12} color={t.tint} />
          <Text style={[styles.badgeText, { color: t.tint }]}>{vi ? t.vi : t.en}</Text>
        </View>
      </View>
      <View style={styles.specs}>
        <Spec
          icon="server-outline"
          label="RAM"
          value={device.ramGB > 0 ? `${device.ramGB} GB` : '—'}
        />
        <Spec
          icon="hardware-chip-outline"
          label={vi ? 'Nhân CPU' : 'CPU cores'}
          value={device.cores > 0 ? String(device.cores) : '—'}
        />
        <Spec icon="tv-outline" label={vi ? 'Màn hình' : 'Screen'} value={`${device.maxFps} Hz`} />
        <Spec
          icon={snap.lowPower ? 'battery-dead-outline' : 'battery-full-outline'}
          label={vi ? 'Nguồn' : 'Power'}
          value={snap.lowPower ? (vi ? 'Tiết kiệm' : 'Low') : vi ? 'Thường' : 'Normal'}
        />
      </View>
      <Text style={styles.note}>
        {device.source === 'native'
          ? `${device.id} · ${device.screen}`
          : vi
            ? `Bản web: số liệu trình duyệt cho biết (${device.screen}). Trên iPhone app đọc trực tiếp từ hệ thống.`
            : `Web build: what the browser reports (${device.screen}). On iPhone the app reads the system directly.`}
      </Text>
    </View>
  );
};

const Tile: React.FC<{
  label: string;
  value: string;
  unit?: string;
  tint: string;
  part?: number;
  sub?: string;
}> = ({ label, value, unit, tint, part, sub }) => (
  <View style={styles.tile}>
    <Text style={styles.tileLabel} numberOfLines={1}>
      {label}
    </Text>
    <Text style={[styles.tileVal, { color: tint }]} numberOfLines={1}>
      {value}
      {unit ? <Text style={styles.tileUnit}> {unit}</Text> : null}
    </Text>
    {part != null && part >= 0 ? (
      <View style={styles.trackThin}>
        <View
          style={[
            styles.fill,
            { width: `${Math.max(3, Math.min(100, part * 100))}%`, backgroundColor: tint },
          ]}
        />
      </View>
    ) : (
      <Text style={styles.tileSub} numberOfLines={1}>
        {sub || ' '}
      </Text>
    )}
  </View>
);

const fpsTint = (fps: number, max: number) =>
  fps < 0 ? UI.fg(0.4) : fps >= max * 0.9 ? GOOD : fps >= max * 0.7 ? WARN : BAD;

const LiveCard: React.FC<{
  vi: boolean;
  snap: PerfSnapshot;
  history: PerfSnapshot[];
  maxFps: number;
  native: boolean;
}> = ({ vi, snap, history, maxFps, native }) => {
  const th = THERMAL[snap.thermal] || THERMAL.unknown;
  const bars = history.slice(-40);
  const memPart =
    snap.memMB > 0 && snap.availMB > 0 ? snap.memMB / (snap.memMB + snap.availMB) : -1;
  const waiting = snap.at === 0;
  return (
    <View style={styles.card}>
      <View style={styles.rowCenter}>
        <View style={[styles.liveDot, { backgroundColor: waiting ? UI.fg(0.3) : GOOD }]} />
        <Text style={[styles.small, { marginTop: 0, flex: 1 }]}>
          {waiting
            ? vi
              ? 'Đang bắt đầu đo…'
              : 'Starting…'
            : vi
              ? 'Cập nhật mỗi giây · chỉ đo khi trang này mở'
              : 'Every second · measured only while this page is open'}
        </Text>
      </View>
      <View style={styles.tiles}>
        <Tile
          label={vi ? 'Khung hình' : 'Frame rate'}
          value={snap.fps >= 0 ? String(snap.fps) : '—'}
          unit="fps"
          tint={fpsTint(snap.fps, maxFps)}
          part={snap.fps >= 0 ? snap.fps / maxFps : -1}
        />
        <Tile
          label="CPU"
          value={snap.cpu >= 0 ? String(snap.cpu) : '—'}
          unit={snap.cpu >= 0 ? '%' : undefined}
          tint={snap.cpu < 0 ? UI.fg(0.4) : snap.cpu < 40 ? GOOD : snap.cpu < 80 ? WARN : BAD}
          part={snap.cpu >= 0 ? snap.cpu / 100 : -1}
          sub={snap.cpu < 0 ? (vi ? 'chỉ trên iPhone' : 'iPhone only') : undefined}
        />
        <Tile
          label={vi ? 'Bộ nhớ' : 'Memory'}
          value={snap.memMB >= 0 ? String(snap.memMB) : '—'}
          unit={snap.memMB >= 0 ? 'MB' : undefined}
          tint={memPart < 0 ? '#60A5FA' : memPart < 0.6 ? GOOD : memPart < 0.85 ? WARN : BAD}
          part={memPart}
          sub={
            snap.memMB < 0
              ? vi
                ? 'không có số liệu'
                : 'not available'
              : snap.availMB >= 0
                ? `${vi ? 'còn' : 'free'} ${snap.availMB} MB`
                : undefined
          }
        />
        <Tile
          label={vi ? 'Nhiệt độ' : 'Heat'}
          value={vi ? th.vi : th.en}
          tint={th.tint || UI.fg(0.4)}
          sub={snap.thermal === 'unknown' ? (vi ? 'chỉ trên iPhone' : 'iPhone only') : 'iOS'}
        />
        <Tile
          label={vi ? 'Pin' : 'Battery'}
          value={snap.battery >= 0 ? String(Math.round(snap.battery * 100)) : '—'}
          unit={snap.battery >= 0 ? '%' : undefined}
          tint={snap.battery < 0 ? UI.fg(0.4) : snap.battery > 0.2 ? GOOD : BAD}
          part={snap.battery}
          sub={vi ? 'không rõ' : 'unknown'}
        />
        <Tile
          label={vi ? 'Độ trễ JS' : 'JS delay'}
          value={snap.jsLag >= 0 ? String(snap.jsLag) : '—'}
          unit="ms"
          tint={snap.jsLag < 0 ? UI.fg(0.4) : snap.jsLag < 8 ? GOOD : snap.jsLag < 30 ? WARN : BAD}
          sub={snap.jsFps >= 0 ? `JS ${snap.jsFps} fps` : undefined}
        />
      </View>
      {/* the last 40 seconds of frame rate */}
      <View
        style={styles.spark}
        accessibilityLabel={vi ? 'Biểu đồ khung hình' : 'Frame rate chart'}
      >
        {Array.from({ length: 40 }).map((_, i) => {
          const s = bars[i - (40 - bars.length)];
          const v = s && s.fps > 0 ? s.fps / maxFps : 0;
          return (
            <View
              key={i}
              style={[
                styles.sparkBar,
                {
                  height: `${Math.max(4, Math.min(100, v * 100))}%`,
                  backgroundColor: s ? fpsTint(s.fps, maxFps) : UI.fg(0.08),
                  opacity: s ? 0.9 : 1,
                },
              ]}
            />
          );
        })}
      </View>
      <View style={[styles.rowCenter, { marginTop: 6 }]}>
        <Text style={[styles.note, { marginTop: 0, flex: 1 }]}>
          {vi ? '40 giây gần nhất' : 'Last 40 seconds'}
        </Text>
        <Text style={[styles.note, { marginTop: 0 }]}>
          {snap.charging ? (vi ? '⚡ đang sạc · ' : '⚡ charging · ') : ''}
          {native
            ? vi
              ? `mục tiêu ${maxFps} fps`
              : `target ${maxFps} fps`
            : vi
              ? `trình duyệt · ${maxFps} Hz`
              : `browser · ${maxFps} Hz`}
        </Text>
      </View>
    </View>
  );
};

const BenchResult: React.FC<{ r: Bench; vi: boolean; maxFps: number }> = ({ r, vi, maxFps }) => {
  const smooth = r.smooth >= 0 ? Math.round(r.smooth * 100) : -1;
  const great = smooth >= 97 || (smooth < 0 && r.fps >= maxFps * 0.9);
  const ok = smooth >= 90 || (smooth < 0 && r.fps >= maxFps * 0.7);
  const tint = great ? GOOD : ok ? WARN : BAD;
  const verdict = great
    ? vi
      ? 'Rất mượt — máy dư sức cho các hiệu ứng hiện tại'
      : 'Very smooth — plenty of headroom for these effects'
    : ok
      ? vi
        ? 'Khá mượt — thỉnh thoảng hụt khung hình'
        : 'Mostly smooth — the odd missed frame'
      : vi
        ? 'Hơi giật — nên giảm vài hiệu ứng nặng (xem gợi ý bên dưới)'
        : 'Stuttering — lower a few heavy effects (see the suggestions below)';
  return (
    <View style={{ marginTop: 12 }}>
      <View style={styles.tiles}>
        <Tile
          label={vi ? 'Trung bình' : 'Average'}
          value={r.fps >= 0 ? String(r.fps) : '—'}
          unit="fps"
          tint={fpsTint(r.fps, maxFps)}
        />
        <Tile
          label={vi ? 'Thấp nhất' : 'Lowest'}
          value={r.worstFps >= 0 ? String(r.worstFps) : '—'}
          unit="fps"
          tint={fpsTint(r.worstFps, maxFps)}
        />
        <Tile
          label={vi ? 'Độ mượt' : 'Smoothness'}
          value={smooth >= 0 ? String(smooth) : '—'}
          unit={smooth >= 0 ? '%' : undefined}
          tint={tint}
          sub={r.dropped > 0 ? `${r.dropped} ${vi ? 'khung hụt' : 'missed'}` : undefined}
        />
      </View>
      <View style={[styles.verdict, { backgroundColor: tint + '1F' }]}>
        <Ionicons
          name={great ? 'checkmark-circle' : ok ? 'information-circle' : 'warning'}
          size={16}
          color={tint}
        />
        <Text style={[styles.small, { marginTop: 0, flex: 1, color: UI.text }]}>{verdict}</Text>
      </View>
    </View>
  );
};

const ChangeList: React.FC<{
  vi: boolean;
  title: string;
  changes: PerfChange[];
  accent: string;
  onAccent: string;
  before: number;
  after: number;
  onApply: () => void;
  onCancel: () => void;
}> = ({ vi, title, changes, accent, onAccent, before, after, onApply, onCancel }) => (
  <View style={[styles.card, { marginTop: 10, borderColor: accent + '66' }]}>
    <Text style={styles.rowTitle}>{title}</Text>
    <Text style={styles.small}>
      {vi
        ? `${changes.length} thay đổi · mức tải ${before} → ${after}`
        : `${changes.length} changes · load ${before} → ${after}`}
    </Text>
    <View style={{ marginTop: 8 }}>
      {changes.map((c) => (
        <View key={String(c.key)} style={[styles.changeRow, !c.applies && { opacity: 0.45 }]}>
          <Text style={[styles.changeName]} numberOfLines={1}>
            {vi ? c.vi : c.en}
          </Text>
          <Text style={styles.changeFrom} numberOfLines={1}>
            {vi ? c.fromVi : c.fromEn}
          </Text>
          <Ionicons name="arrow-forward" size={12} color={UI.fg(0.4)} />
          <Text style={[styles.changeTo, { color: accent }]} numberOfLines={1}>
            {vi ? c.toVi : c.toEn}
          </Text>
        </View>
      ))}
    </View>
    <Text style={styles.note}>
      {(changes.some((c) => !c.applies)
        ? vi
          ? 'Mục mờ: chưa dùng tới với cài đặt hiện tại. '
          : 'Dimmed: not in use with your current settings. '
        : '') +
        (vi
          ? 'Màu, giao diện, kiểu trình phát và lời bài hát của bạn được giữ nguyên.'
          : 'Your colours, theme, player style and lyrics stay as they are.')}
    </Text>
    <View style={[styles.rowCenter, { marginTop: 12, gap: 10 }]}>
      <Tap onPress={onCancel} style={[styles.btn, { backgroundColor: UI.fg(0.08) }]}>
        <Text style={[styles.pillText, { color: UI.text }]}>{vi ? 'Huỷ' : 'Cancel'}</Text>
      </Tap>
      <Tap onPress={onApply} style={[styles.btn, { backgroundColor: accent }]}>
        <Text style={[styles.pillText, { color: onAccent }]}>{vi ? 'Áp dụng' : 'Apply'}</Text>
      </Tap>
    </View>
  </View>
);

const SaverCard: React.FC<{ vi: boolean }> = ({ vi }) => {
  const { prefs, updatePrefs, palette, haptic, perfSaver } = useHolySic();
  const set = (patch: Partial<HolySicPreferences>) => {
    haptic('selection');
    updatePrefs(patch);
  };
  const level = prefs.perfSaverLevel === 'strong' ? 'strong' : 'light';
  const turnsDown = changesOf(prefs, saverPatch(level)).filter((c) => c.applies);
  const rows: [keyof HolySicPreferences, IconName, string, string, boolean][] = [
    [
      'perfAutoLowPower',
      'battery-dead',
      vi ? 'Khi bật Chế độ nguồn điện thấp' : 'In Low Power Mode',
      vi ? 'Theo cài đặt Pin của iOS' : 'From iOS Settings › Battery',
      prefs.perfAutoLowPower !== false,
    ],
    [
      'perfAutoThermal',
      'thermometer',
      vi ? 'Khi máy nóng' : 'When the phone is hot',
      vi ? 'iOS báo nhiệt “nóng” trở lên' : 'iOS reports “serious” heat or more',
      prefs.perfAutoThermal !== false,
    ],
    [
      'perfAutoBattery',
      'battery-half',
      vi
        ? `Khi pin dưới ${prefs.perfBatteryAt ?? 20}%`
        : `Under ${prefs.perfBatteryAt ?? 20}% battery`,
      vi ? 'Trừ lúc đang sạc' : 'Not while charging',
      !!prefs.perfAutoBattery,
    ],
  ];
  return (
    <View style={styles.card}>
      {(perfSaver.active || perfSaver.paused) && (
        <View
          style={[
            styles.verdict,
            {
              backgroundColor: (perfSaver.active ? GOOD : WARN) + '1F',
              marginTop: 0,
              marginBottom: 12,
            },
          ]}
        >
          <Ionicons
            name={perfSaver.active ? 'leaf' : 'pause-circle'}
            size={16}
            color={perfSaver.active ? GOOD : WARN}
          />
          <Text style={[styles.small, { marginTop: 0, flex: 1, color: UI.text }]}>
            {(perfSaver.active
              ? vi
                ? 'Đang tiết kiệm vì '
                : 'Saving because of '
              : vi
                ? 'Đã tạm dừng (dù có '
                : 'Paused (despite ') +
              perfSaver.reasons.map((r) => (vi ? REASON[r][0] : REASON[r][1])).join(', ') +
              (perfSaver.active ? '' : ')')}
          </Text>
          <Tap
            onPress={() => {
              haptic('selection');
              pauseSaver(perfSaver.active);
            }}
            style={[styles.pillSmall, { borderColor: perfSaver.active ? GOOD : WARN }]}
            accessibilityRole="button"
          >
            <Text style={[styles.pillSmallText, { color: perfSaver.active ? GOOD : WARN }]}>
              {perfSaver.active ? (vi ? 'Lúc này thôi' : 'Not now') : vi ? 'Bật lại' : 'Resume'}
            </Text>
          </Tap>
        </View>
      )}
      {rows.map(([key, icon, title, sub, value], i) => (
        <View key={String(key)} style={[styles.rowCenter, i > 0 && styles.divider]}>
          <View style={[styles.icon, { backgroundColor: GOOD + '22' }]}>
            <Ionicons name={icon} size={16} color={GOOD} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>{title}</Text>
            <Text style={styles.small}>{sub}</Text>
          </View>
          <Switch
            value={value}
            onValueChange={(v) => set({ [key]: v } as Partial<HolySicPreferences>)}
            trackColor={{ true: palette.accent, false: UI.fg(0.16) }}
            accessibilityLabel={title}
          />
        </View>
      ))}
      {prefs.perfAutoBattery && (
        <Segment
          options={[10, 20, 30, 40].map((n) => ({ value: n, label: `${n}%` }))}
          value={prefs.perfBatteryAt ?? 20}
          onChange={(v) => set({ perfBatteryAt: v as number })}
          accent={palette.accent}
          onAccent={palette.onAccent}
        />
      )}
      <View style={styles.divider}>
        <Text style={styles.rowTitle}>{vi ? 'Mức giảm' : 'How much'}</Text>
        <Segment
          options={[
            { value: 'light', label: vi ? 'Nhẹ · giữ 3D' : 'Light · keeps 3D' },
            { value: 'strong', label: vi ? 'Mạnh · tối đa pin' : 'Strong · max battery' },
          ]}
          value={level}
          onChange={(v) => set({ perfSaverLevel: v as 'light' | 'strong' })}
          accent={palette.accent}
          onAccent={palette.onAccent}
        />
        <Text style={styles.note}>
          {turnsDown.length
            ? (vi ? 'Sẽ tạm giảm: ' : 'Turns down: ') +
              turnsDown.map((c) => (vi ? c.vi : c.en)).join(' · ')
            : vi
              ? 'Cài đặt hiện tại đã nhẹ sẵn — không cần giảm gì.'
              : 'Your settings are already light — nothing to turn down.'}
          {vi
            ? '. Cài đặt của bạn không bị đổi — mọi thứ tự trở lại khi hết lý do.'
            : '. Your settings are not changed — everything comes back by itself.'}
        </Text>
      </View>
    </View>
  );
};

const Segment: React.FC<{
  options: { value: unknown; label: string; dot?: string; disabled?: boolean }[];
  value: unknown;
  onChange: (v: unknown) => void;
  accent: string;
  onAccent: string;
  wrap?: boolean;
}> = ({ options, value, onChange, accent, onAccent, wrap }) => (
  <View style={[styles.segment, wrap && styles.chips]}>
    {options.map((o) => {
      const active = o.value === value;
      return (
        <Tap
          key={String(o.value)}
          disabled={o.disabled}
          onPress={() => onChange(o.value)}
          style={[
            wrap ? styles.chip : styles.segBtn,
            active && { backgroundColor: accent },
            o.disabled && { opacity: 0.35 },
          ]}
          accessibilityRole="button"
          accessibilityState={{ selected: active, disabled: !!o.disabled }}
          accessibilityLabel={o.label}
        >
          {o.dot ? (
            <View style={[styles.dot, { backgroundColor: active ? onAccent : o.dot }]} />
          ) : null}
          <Text style={[styles.segText, { color: active ? onAccent : UI.text }]} numberOfLines={1}>
            {o.label}
          </Text>
        </Tap>
      );
    })}
  </View>
);

const costTint = (c: number) => (c <= 0 ? GOOD : c <= 1 ? GOOD : c <= 2.5 ? WARN : BAD);

const FeatureRow: React.FC<{
  f: PerfFeature;
  prefs: HolySicPreferences;
  vi: boolean;
  accent: string;
  onAccent: string;
  saved: boolean;
  onChange: (v: unknown) => void;
}> = ({ f, prefs, vi, accent, onAccent, saved, onChange }) => {
  const applies = appliesNow(f, prefs);
  const cost = costOf(f, prefs);
  const imp = impactOf(cost, applies, vi);
  const v = valueOf(f, prefs);
  const opts = optionsOf(f).filter(o => f.id !== 'lyricsEffect' ||
    !prefs.hiddenLyricEffects.some(id => id === o.value)).map((o) => ({
    value: o.value,
    label: optLabel(f, o.value, vi),
    dot: f.kind === 'chips' ? costTint(o.cost) : undefined,
    disabled: f.id === 'appBackdrop' && o.value === 'media' && !prefs.appBgMedia,
  }));
  return (
    <View style={[styles.feature, !applies && { opacity: 0.55 }]}>
      <View style={styles.rowCenter}>
        <Ionicons name={f.icon as IconName} size={16} color={imp.tint} style={{ width: 26 }} />
        <View style={{ flex: 1 }}>
          <Text style={styles.featureTitle}>{vi ? f.vi : f.en}</Text>
        </View>
        <View style={[styles.badge, { backgroundColor: imp.tint + '22' }]}>
          <Text style={[styles.badgeText, { color: imp.tint }]}>{imp.label}</Text>
        </View>
        {f.kind === 'switch' && (
          <Switch
            value={v === true}
            onValueChange={onChange}
            trackColor={{ true: accent, false: UI.fg(0.16) }}
            style={{ marginLeft: 8 }}
            accessibilityLabel={vi ? f.vi : f.en}
          />
        )}
      </View>
      <Text style={styles.featureDesc}>
        {applies ? (vi ? f.descVi : f.descEn) : vi ? f.idleVi : f.idleEn}
      </Text>
      <View style={styles.tags}>
        {f.res.map((r) => (
          <View key={r} style={[styles.tag, { backgroundColor: RES[r].tint + '1C' }]}>
            <Ionicons name={RES[r].icon} size={10} color={RES[r].tint} />
            <Text style={[styles.tagText, { color: RES[r].tint }]}>
              {vi ? RES[r].vi : RES[r].en}
            </Text>
          </View>
        ))}
        <View style={[styles.tag, { backgroundColor: UI.fg(0.06) }]}>
          <Ionicons name="time-outline" size={10} color={UI.fg(0.55)} />
          <Text style={[styles.tagText, { color: UI.fg(0.6) }]}>
            {vi ? WHEN[f.when][0] : WHEN[f.when][1]}
          </Text>
        </View>
        {saved && (
          <View style={[styles.tag, { backgroundColor: GOOD + '22' }]}>
            <Ionicons name="leaf" size={10} color={GOOD} />
            <Text style={[styles.tagText, { color: GOOD }]}>
              {vi ? 'Đang tạm giảm' : 'Turned down now'}
            </Text>
          </View>
        )}
      </View>
      {f.kind !== 'switch' && (
        <Segment
          options={opts}
          value={currentOption(f, prefs)?.value ?? v}
          onChange={onChange}
          accent={accent}
          onAccent={onAccent}
          wrap={f.kind === 'chips'}
        />
      )}
    </View>
  );
};

const styles = themedSheet(() => ({
  groupTitle: {
    color: UI.fg(0.6),
    fontSize: 12.5,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginTop: 20,
    marginBottom: 8,
    marginLeft: 4,
  },
  card: {
    padding: 15,
    borderRadius: 22,
    backgroundColor: UI.fg(0.045),
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  rowCenter: { flexDirection: 'row', alignItems: 'center' },
  divider: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: UI.fg(0.07),
  },
  icon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  rowTitle: { color: UI.text, fontSize: 14.5, fontWeight: '700' },
  small: { color: UI.text2, fontSize: 12, lineHeight: 16.5, marginTop: 2 },
  note: { color: UI.text3, fontSize: 11.5, lineHeight: 16, marginTop: 10 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: { fontSize: 11, fontWeight: '800' },
  // device
  deviceIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  deviceName: { color: UI.text, fontSize: 17, fontWeight: '800' },
  specs: { flexDirection: 'row', marginTop: 14, gap: 8 },
  spec: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: UI.fg(0.05),
  },
  specVal: { color: UI.text, fontSize: 13.5, fontWeight: '800', marginTop: 4 },
  specLabel: { color: UI.text3, fontSize: 10.5, fontWeight: '600', marginTop: 1 },
  // live
  liveDot: { width: 7, height: 7, borderRadius: 4, marginRight: 8 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 10, marginHorizontal: -4 },
  tile: {
    width: '33.333%',
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  tileLabel: { color: UI.text3, fontSize: 11, fontWeight: '700' },
  tileVal: { fontSize: 20, fontWeight: '800', marginTop: 2, fontVariant: ['tabular-nums'] },
  tileUnit: { color: UI.text3, fontSize: 11, fontWeight: '700' },
  tileSub: { color: UI.text3, fontSize: 10.5, marginTop: 4 },
  spark: {
    height: 46,
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
    padding: 6,
    borderRadius: 12,
    backgroundColor: UI.fg(0.04),
  },
  sparkBar: { flex: 1, borderRadius: 2 },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: UI.fg(0.08),
    overflow: 'hidden',
    marginTop: 12,
  },
  trackThin: {
    height: 4,
    borderRadius: 2,
    backgroundColor: UI.fg(0.08),
    overflow: 'hidden',
    marginTop: 6,
  },
  fill: { height: '100%', borderRadius: 3 },
  verdict: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 12,
    marginTop: 10,
  },
  pill: {
    minWidth: 64,
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  pillText: { fontSize: 13.5, fontWeight: '800' },
  pillSmall: {
    paddingHorizontal: 12,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  pillSmallText: { fontSize: 12.5, fontWeight: '800' },
  // load
  bigNum: { fontSize: 34, fontWeight: '800', fontVariant: ['tabular-nums'], letterSpacing: -1 },
  bigUnit: { fontSize: 14, color: UI.text3, fontWeight: '700', letterSpacing: 0 },
  meter: { flexDirection: 'row', gap: 4, marginTop: 12 },
  meterSeg: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    backgroundColor: UI.fg(0.08),
    overflow: 'hidden',
  },
  resGrid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 12, marginHorizontal: -6 },
  resItem: { width: '50%', paddingHorizontal: 6, paddingVertical: 5 },
  resLabel: { color: UI.text2, fontSize: 12, fontWeight: '700', marginLeft: 6, flex: 1 },
  resVal: { color: UI.text3, fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  // one tap
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 22,
  },
  heroTitle: { fontSize: 16, fontWeight: '800' },
  heroSub: { fontSize: 12, opacity: 0.8, marginTop: 2 },
  profiles: { flexDirection: 'row', gap: 8, marginTop: 10 },
  profile: {
    flex: 1,
    padding: 12,
    borderRadius: 18,
    backgroundColor: UI.fg(0.045),
    borderWidth: 1.5,
    borderColor: UI.fg(0.08),
  },
  profileTitle: { color: UI.text, fontSize: 13.5, fontWeight: '800', marginTop: 8 },
  profileDesc: { color: UI.text3, fontSize: 11, lineHeight: 14.5, marginTop: 3, minHeight: 43 },
  profileScore: { fontSize: 11.5, fontWeight: '800', marginTop: 6 },
  changeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  changeName: { color: UI.text, fontSize: 12.5, fontWeight: '600', flex: 1 },
  changeFrom: { color: UI.text3, fontSize: 12, maxWidth: 90 },
  changeTo: { fontSize: 12, fontWeight: '800', maxWidth: 90 },
  btn: { flex: 1, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  undo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'center',
    marginTop: 12,
    padding: 6,
  },
  undoText: { fontSize: 13, fontWeight: '700' },
  // features
  feature: {
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: UI.fg(0.07),
  },
  featureTitle: { color: UI.text, fontSize: 14, fontWeight: '700' },
  featureDesc: { color: UI.text2, fontSize: 12, lineHeight: 16.5, marginTop: 4, marginLeft: 26 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 7, marginLeft: 26 },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  tagText: { fontSize: 10.5, fontWeight: '700' },
  segment: {
    flexDirection: 'row',
    marginTop: 10,
    padding: 3,
    borderRadius: 12,
    backgroundColor: UI.fg(0.06),
    gap: 3,
  },
  segBtn: {
    flex: 1,
    height: 32,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    paddingHorizontal: 4,
  },
  chips: { flexWrap: 'wrap', backgroundColor: 'transparent', padding: 0, gap: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 30,
    paddingHorizontal: 11,
    borderRadius: 15,
    backgroundColor: UI.fg(0.07),
  },
  segText: { fontSize: 12.5, fontWeight: '700' },
  dot: { width: 6, height: 6, borderRadius: 3, marginRight: 6 },
}));
