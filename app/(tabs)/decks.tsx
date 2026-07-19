import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View as RNView } from 'react-native';
import { useRouter } from 'expo-router';

import { CloudSyncCard } from '@/components/CloudSyncCard';
import { DataBackupCard } from '@/components/DataBackupCard';
import { ExtensionHelpCard } from '@/components/ExtensionHelpCard';
import { Text, View } from '@/components/Themed';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import type { Card } from '@/src/domain/types';
import { deckHasUnitSubdecks, groupDeckByUnitWithLevels, UNTAGGED_LESSON_KEY } from '@/src/domain/wordTags';
import { useAppState } from '@/src/state/AppState';

function PrimaryButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const scheme = useColorScheme() ?? 'light';
  const bg = Colors[scheme].tint;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
      ]}>
      <Text style={styles.btnText} lightColor="#fff" darkColor="#fff">
        {label}
      </Text>
    </Pressable>
  );
}

function dueCountForCards(cards: Card[], now: number): number {
  return cards.filter((c) => !c.suspended && c.srs.dueAt <= now).length;
}

export default function DecksScreen() {
  const router = useRouter();
  const { state, addDeck, getDecks, getDueCountByDeck, getCardsByDeck, addCard } = useAppState();
  const scheme = useColorScheme() ?? 'light';

  const now = Date.now();
  const decks = getDecks();
  const dueMap = useMemo(() => getDueCountByDeck(now), [getDueCountByDeck, now, state.data.cards]);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [expandedDeckIds, setExpandedDeckIds] = useState<Record<string, boolean>>({});

  const createDeck = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    addDeck(trimmed, description.trim() || undefined);
    setName('');
    setDescription('');
  };

  const createSample = () => {
    addDeck('Spanish basics', 'High-frequency starter phrases');
    const created = getDecks()[0];
    if (!created) return;
    addCard(created.id, 'Hello', 'Hola');
    addCard(created.id, 'Thank you', 'Gracias');
    addCard(created.id, 'Please', 'Por favor');
    addCard(created.id, 'Yes', 'Sí');
    addCard(created.id, 'No', 'No');
  };

  const inputStyle = useMemo(
    () => [
      styles.input,
      scheme === 'dark'
        ? { backgroundColor: 'rgba(0,0,0,0.35)', color: '#fff', borderColor: 'rgba(255,255,255,0.18)' }
        : { backgroundColor: 'rgba(255,255,255,0.9)', color: '#111', borderColor: 'rgba(0,0,0,0.12)' },
    ],
    [scheme]
  );

  const toggleExpanded = (deckId: string) => {
    setExpandedDeckIds((prev) => ({ ...prev, [deckId]: !prev[deckId] }));
  };

  return (
    <View style={styles.outer}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag">
        <Text style={styles.title}>Decks</Text>

        {!state.hydrated ? (
          <Text style={styles.muted}>Loading…</Text>
        ) : (
          <>
            <RNView style={styles.card}>
              <Text style={styles.sectionTitle}>Create a deck</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Deck name (e.g., Japanese N5)"
                autoCapitalize="sentences"
                style={inputStyle as any}
              />
              <TextInput
                value={description}
                onChangeText={setDescription}
                placeholder="Optional description"
                autoCapitalize="sentences"
                style={inputStyle as any}
              />
              <PrimaryButton label="Add deck" onPress={createDeck} disabled={!name.trim()} />
            </RNView>

            <RNView style={{ height: 12 }} />
            <ExtensionHelpCard />
            <RNView style={{ height: 12 }} />
            <CloudSyncCard />
            <RNView style={{ height: 12 }} />
            <DataBackupCard />

            {decks.length === 0 ? (
              <RNView style={styles.card}>
                <Text style={styles.sectionTitle}>No decks yet</Text>
                <Text style={styles.muted}>Create your first deck, or start with a small sample.</Text>
                <RNView style={{ height: 12 }} />
                <PrimaryButton label="Create sample deck" onPress={createSample} />
              </RNView>
            ) : (
              decks.map((item) => {
                const due = dueMap[item.id] ?? 0;
                const deckCards = getCardsByDeck(item.id);
                const unitBreakdown = groupDeckByUnitWithLevels(deckCards);
                const hasUnits = deckHasUnitSubdecks(deckCards);
                const unitCount = unitBreakdown.filter((g) => g.key !== UNTAGGED_LESSON_KEY).length;
                const levelCount = unitBreakdown.reduce((n, u) => n + u.levels.length, 0);
                const expanded = expandedDeckIds[item.id] ?? hasUnits;

                return (
                  <RNView key={item.id} style={styles.deckBlock}>
                    <RNView style={styles.deckRow}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() =>
                          router.push({ pathname: '/deck/[deckId]', params: { deckId: item.id } })
                        }
                        style={({ pressed }) => [{ flex: 1, opacity: pressed ? 0.85 : 1 }]}>
                        <Text style={styles.deckName}>{item.name}</Text>
                        {item.description ? <Text style={styles.muted}>{item.description}</Text> : null}
                        <Text style={[styles.muted, { fontSize: 12, marginTop: 4 }]}>
                          {deckCards.length} cards
                          {hasUnits
                            ? ` · ${unitCount} unit${unitCount === 1 ? '' : 's'} · ${levelCount} level${levelCount === 1 ? '' : 's'}`
                            : ''}
                        </Text>
                      </Pressable>
                      {hasUnits ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={expanded ? 'Collapse units' : 'Expand units'}
                          onPress={() => toggleExpanded(item.id)}
                          style={styles.expandBtn}>
                          <Text style={styles.expandBtnText}>{expanded ? '▾' : '▸'}</Text>
                        </Pressable>
                      ) : null}
                      <RNView style={styles.pill}>
                        <Text style={styles.pillText}>{due} due</Text>
                      </RNView>
                    </RNView>

                    {hasUnits && expanded
                      ? unitBreakdown.map((unit) => {
                          if (unit.key === UNTAGGED_LESSON_KEY) {
                            const level = unit.levels[0];
                            if (!level) return null;
                            const groupDue = dueCountForCards(level.cards, now);
                            return (
                              <Pressable
                                key={unit.key}
                                accessibilityRole="button"
                                onPress={() =>
                                  router.push({
                                    pathname: '/deck/[deckId]',
                                    params: { deckId: item.id, groupKey: unit.key },
                                  })
                                }
                                style={({ pressed }) => [
                                  styles.subdeckRow,
                                  { opacity: pressed ? 0.85 : 1 },
                                ]}>
                                <RNView style={{ flex: 1 }}>
                                  <Text style={styles.subdeckName}>{unit.label}</Text>
                                  <Text style={[styles.muted, { fontSize: 12 }]}>
                                    {unit.cardCount} cards
                                  </Text>
                                </RNView>
                                <RNView style={styles.subdeckPill}>
                                  <Text style={styles.subdeckPillText}>{groupDue} due</Text>
                                </RNView>
                              </Pressable>
                            );
                          }

                          const showNestedLevels = unit.isUnitRollup && unit.levels.length > 1;
                          if (!showNestedLevels) {
                            const level = unit.levels[0];
                            if (!level) return null;
                            const groupDue = dueCountForCards(level.cards, now);
                            return (
                              <Pressable
                                key={unit.key}
                                accessibilityRole="button"
                                onPress={() =>
                                  router.push({
                                    pathname: '/deck/[deckId]',
                                    params: { deckId: item.id, groupKey: level.key },
                                  })
                                }
                                style={({ pressed }) => [
                                  styles.subdeckRow,
                                  { opacity: pressed ? 0.85 : 1 },
                                ]}>
                                <RNView style={{ flex: 1 }}>
                                  <Text style={styles.subdeckName}>{level.label}</Text>
                                  <Text style={[styles.muted, { fontSize: 12 }]}>
                                    {[unit.label, level.subtitle].filter(Boolean).join(' · ') || `${unit.cardCount} cards`}
                                  </Text>
                                  <Text style={[styles.muted, { fontSize: 12 }]}>
                                    {unit.cardCount} cards
                                  </Text>
                                </RNView>
                                <RNView style={styles.subdeckPill}>
                                  <Text style={styles.subdeckPillText}>{groupDue} due</Text>
                                </RNView>
                              </Pressable>
                            );
                          }

                          const unitDue = dueCountForCards(unit.levels.flatMap((l) => l.cards), now);
                          return (
                            <RNView key={unit.key} style={styles.unitBlock}>
                              <RNView style={styles.unitHeaderRow}>
                                <RNView style={{ flex: 1 }}>
                                  <Text style={styles.unitHeaderName}>{unit.label}</Text>
                                  <Text style={[styles.muted, { fontSize: 12 }]}>
                                    {unit.cardCount} cards · {unit.levels.length} levels
                                  </Text>
                                </RNView>
                                <RNView style={styles.subdeckPill}>
                                  <Text style={styles.subdeckPillText}>{unitDue} due</Text>
                                </RNView>
                              </RNView>
                              {unit.levels.map((level) => {
                                const levelDue = dueCountForCards(level.cards, now);
                                return (
                                  <Pressable
                                    key={level.key}
                                    accessibilityRole="button"
                                    onPress={() =>
                                      router.push({
                                        pathname: '/deck/[deckId]',
                                        params: { deckId: item.id, groupKey: level.key },
                                      })
                                    }
                                    style={({ pressed }) => [
                                      styles.levelRow,
                                      { opacity: pressed ? 0.85 : 1 },
                                    ]}>
                                    <RNView style={{ flex: 1 }}>
                                      <Text style={styles.levelName}>{level.label}</Text>
                                      <Text style={[styles.muted, { fontSize: 12 }]}>
                                        {[level.subtitle, `${level.cards.length} cards`].filter(Boolean).join(' · ')}
                                      </Text>
                                    </RNView>
                                    <RNView style={styles.subdeckPill}>
                                      <Text style={styles.subdeckPillText}>{levelDue} due</Text>
                                    </RNView>
                                  </Pressable>
                                );
                              })}
                            </RNView>
                          );
                        })
                      : null}
                  </RNView>
                );
              })
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 32, gap: 12 },
  title: { fontSize: 28, fontWeight: '700' },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  muted: { opacity: 0.7 },
  card: {
    backgroundColor: 'rgba(127,127,127,0.08)',
    borderRadius: 16,
    padding: 14,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
  },
  btn: { borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  btnText: { fontWeight: '700' },
  deckBlock: { marginBottom: 10, gap: 6 },
  deckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: 'rgba(127,127,127,0.08)',
  },
  deckName: { fontSize: 16, fontWeight: '700' },
  expandBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(127,127,127,0.14)',
  },
  expandBtnText: { fontSize: 16, fontWeight: '700' },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(127,127,127,0.18)',
  },
  pillText: { fontWeight: '700' },
  subdeckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginLeft: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(127,127,127,0.06)',
    borderLeftWidth: 3,
    borderLeftColor: 'rgba(127,127,127,0.22)',
  },
  subdeckName: { fontSize: 14, fontWeight: '700' },
  unitBlock: { marginLeft: 12, gap: 4 },
  unitHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(127,127,127,0.1)',
    borderLeftWidth: 3,
    borderLeftColor: 'rgba(127,127,127,0.35)',
  },
  unitHeaderName: { fontSize: 14, fontWeight: '800' },
  levelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginLeft: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: 'rgba(127,127,127,0.06)',
    borderLeftWidth: 2,
    borderLeftColor: 'rgba(127,127,127,0.18)',
  },
  levelName: { fontSize: 13, fontWeight: '700' },
  subdeckPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(127,127,127,0.14)',
  },
  subdeckPillText: { fontWeight: '700', fontSize: 12 },
});
