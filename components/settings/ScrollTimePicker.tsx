import React, { useCallback, useEffect, useMemo, useRef } from "react";
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";
import { to12HourParts, to24Hour } from "../../utils/studyReminder";

const ITEM_HEIGHT = 42;
const VISIBLE_ITEMS = 3;
const WHEEL_HEIGHT = ITEM_HEIGHT * VISIBLE_ITEMS;

const HOURS: readonly string[] = Array.from({ length: 12 }, (_, i) =>
  String(i + 1),
);
const MINUTES: readonly string[] = Array.from({ length: 60 }, (_, i) =>
  String(i).padStart(2, "0"),
);
const PERIODS: readonly string[] = ["AM", "PM"];

type WheelColumnProps = {
  items: readonly string[];
  selectedIndex: number;
  accentColor: string;
  width: number;
  accessibilityLabel: string;
  selectedColor?: string;
  onSelectIndex: (index: number) => void;
  onDragStateChange?: (dragging: boolean) => void;
};

function WheelColumn({
  items,
  selectedIndex,
  accentColor,
  width,
  accessibilityLabel,
  selectedColor,
  onSelectIndex,
  onDragStateChange,
}: WheelColumnProps) {
  const scrollRef = useRef<ScrollView>(null);
  const hasLaidOutRef = useRef(false);
  const selectedIndexRef = useRef(selectedIndex);
  selectedIndexRef.current = selectedIndex;
  const lastScrolledIndexRef = useRef(selectedIndex);
  const programmaticTargetRef = useRef<number | null>(null);
  const programmaticTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const isMomentumRef = useRef(false);
  const dragEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearProgrammaticTimer = useCallback(() => {
    if (programmaticTimerRef.current) {
      clearTimeout(programmaticTimerRef.current);
      programmaticTimerRef.current = null;
    }
  }, []);

  const clearDragEndTimer = useCallback(() => {
    if (dragEndTimerRef.current) {
      clearTimeout(dragEndTimerRef.current);
      dragEndTimerRef.current = null;
    }
  }, []);

  const scrollToIndex = useCallback(
    (index: number, animated: boolean) => {
      const clamped = Math.max(0, Math.min(items.length - 1, index));
      programmaticTargetRef.current = clamped;
      clearProgrammaticTimer();
      programmaticTimerRef.current = setTimeout(() => {
        programmaticTargetRef.current = null;
        programmaticTimerRef.current = null;
      }, 350);
      scrollRef.current?.scrollTo({ y: clamped * ITEM_HEIGHT, animated });
    },
    [items.length, clearProgrammaticTimer],
  );

  const commitOffset = useCallback(
    (offsetY: number, snapIfNeeded: boolean) => {
      const idx = Math.max(
        0,
        Math.min(items.length - 1, Math.round(offsetY / ITEM_HEIGHT)),
      );
      if (programmaticTargetRef.current !== null) {
        const target = programmaticTargetRef.current;
        programmaticTargetRef.current = null;
        clearProgrammaticTimer();
        if (idx === target) {
          return;
        }
      }

      if (snapIfNeeded && Math.abs(offsetY - idx * ITEM_HEIGHT) > 1) {
        scrollToIndex(idx, true);
      }

      lastScrolledIndexRef.current = idx;
      if (idx !== selectedIndexRef.current) {
        void Haptics.selectionAsync().catch(() => {});
        onSelectIndex(idx);
      }
    },
    [items.length, clearProgrammaticTimer, scrollToIndex, onSelectIndex],
  );

  useEffect(() => {
    if (
      hasLaidOutRef.current &&
      lastScrolledIndexRef.current !== selectedIndex
    ) {
      lastScrolledIndexRef.current = selectedIndex;
      scrollToIndex(selectedIndex, true);
    }
  }, [selectedIndex, scrollToIndex]);

  useEffect(() => {
    return () => {
      clearProgrammaticTimer();
      clearDragEndTimer();
    };
  }, [clearProgrammaticTimer, clearDragEndTimer]);

  const handleLayout = useCallback(() => {
    if (!hasLaidOutRef.current) {
      hasLaidOutRef.current = true;
      lastScrolledIndexRef.current = selectedIndexRef.current;
      scrollToIndex(selectedIndexRef.current, false);
    }
  }, [scrollToIndex]);

  const handleScrollBeginDrag = useCallback(() => {
    clearDragEndTimer();
    programmaticTargetRef.current = null;
    clearProgrammaticTimer();
    isMomentumRef.current = false;
    onDragStateChange?.(true);
  }, [clearDragEndTimer, clearProgrammaticTimer, onDragStateChange]);

  const handleMomentumScrollBegin = useCallback(() => {
    isMomentumRef.current = true;
    clearDragEndTimer();
  }, [clearDragEndTimer]);

  const handleScrollEndDrag = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = e.nativeEvent.contentOffset.y;
      clearDragEndTimer();
      dragEndTimerRef.current = setTimeout(() => {
        dragEndTimerRef.current = null;
        if (!isMomentumRef.current) {
          commitOffset(y, true);
          onDragStateChange?.(false);
        }
      }, 70);
    },
    [clearDragEndTimer, commitOffset, onDragStateChange],
  );

  const handleMomentumScrollEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      clearDragEndTimer();
      isMomentumRef.current = false;
      commitOffset(e.nativeEvent.contentOffset.y, false);
      onDragStateChange?.(false);
    },
    [clearDragEndTimer, commitOffset, onDragStateChange],
  );

  const handlePressItem = useCallback(
    (idx: number) => {
      lastScrolledIndexRef.current = idx;
      scrollToIndex(idx, true);
      if (idx !== selectedIndexRef.current) {
        void Haptics.selectionAsync().catch(() => {});
        onSelectIndex(idx);
      }
    },
    [scrollToIndex, onSelectIndex],
  );

  return (
    <ScrollView
      ref={scrollRef}
      style={{ height: WHEEL_HEIGHT, width }}
      contentContainerStyle={{ paddingVertical: ITEM_HEIGHT }}
      showsVerticalScrollIndicator={false}
      snapToInterval={ITEM_HEIGHT}
      decelerationRate="fast"
      overScrollMode="never"
      bounces={false}
      nestedScrollEnabled
      accessibilityLabel={accessibilityLabel}
      onLayout={handleLayout}
      onTouchStart={() => onDragStateChange?.(true)}
      onTouchEnd={() => onDragStateChange?.(false)}
      onTouchCancel={() => onDragStateChange?.(false)}
      onScrollBeginDrag={handleScrollBeginDrag}
      onMomentumScrollBegin={handleMomentumScrollBegin}
      onScrollEndDrag={handleScrollEndDrag}
      onMomentumScrollEnd={handleMomentumScrollEnd}
    >
      {items.map((label, idx) => {
        const isSelected = idx === selectedIndex;
        return (
          <Pressable
            key={label}
            onPress={() => handlePressItem(idx)}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            style={{
              height: ITEM_HEIGHT,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text
              className={
                isSelected
                  ? "text-xl font-outfit-bold text-mine-white"
                  : "text-base font-outfit-medium text-mine-dim"
              }
              style={{
                opacity: isSelected ? 1 : 0.55,
                includeFontPadding: false,
                ...(isSelected && selectedColor
                  ? { color: selectedColor }
                  : undefined),
              }}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

type ScrollTimePickerProps = {
  hour: number; // 0..23
  minute: number; // 0..59
  accentColor: string;
  onChange: (hour: number, minute: number) => void;
  onDragStateChange?: (dragging: boolean) => void;
};

export function ScrollTimePicker({
  hour,
  minute,
  accentColor,
  onChange,
  onDragStateChange,
}: ScrollTimePickerProps) {
  const { hour12, period } = useMemo(() => to12HourParts(hour), [hour]);
  const safeMinute = ((Math.floor(minute) % 60) + 60) % 60;
  const periodIndex = period === "AM" ? 0 : 1;

  const handleSelectHour = useCallback(
    (idx: number) => {
      onChange(to24Hour(idx + 1, period), safeMinute);
    },
    [onChange, period, safeMinute],
  );

  const handleSelectMinute = useCallback(
    (idx: number) => {
      onChange(hour, idx);
    },
    [onChange, hour],
  );

  const handleSelectPeriod = useCallback(
    (idx: number) => {
      const nextPeriod: "AM" | "PM" = idx === 0 ? "AM" : "PM";
      onChange(to24Hour(hour12, nextPeriod), safeMinute);
    },
    [onChange, hour12, safeMinute],
  );

  return (
    <View
      className="relative flex-row items-center justify-center px-3 overflow-hidden border rounded-2xl border-mine-border bg-mine-bg"
      style={{ height: WHEEL_HEIGHT }}
    >
      {/* Centered selection highlight band */}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: ITEM_HEIGHT,
          left: 10,
          right: 10,
          height: ITEM_HEIGHT,
          borderRadius: 12,
          backgroundColor: `${accentColor}1E`,
          borderWidth: 1,
          borderColor: `${accentColor}55`,
        }}
      />

      <WheelColumn
        items={HOURS}
        selectedIndex={hour12 - 1}
        accentColor={accentColor}
        width={68}
        accessibilityLabel="Reminder hour"
        onSelectIndex={handleSelectHour}
        onDragStateChange={onDragStateChange}
      />

      <Text
        className="mx-1 text-lg font-outfit-bold"
        style={{ color: accentColor, includeFontPadding: false }}
      >
        :
      </Text>

      <WheelColumn
        items={MINUTES}
        selectedIndex={safeMinute}
        accentColor={accentColor}
        width={68}
        accessibilityLabel="Reminder minute"
        onSelectIndex={handleSelectMinute}
        onDragStateChange={onDragStateChange}
      />

      <View className="ml-3">
        <WheelColumn
          items={PERIODS}
          selectedIndex={periodIndex}
          accentColor={accentColor}
          width={64}
          selectedColor={accentColor}
          accessibilityLabel="AM or PM"
          onSelectIndex={handleSelectPeriod}
          onDragStateChange={onDragStateChange}
        />
      </View>
    </View>
  );
}
